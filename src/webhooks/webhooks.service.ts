import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { DomainEventName, EVENT_NAMES, EventsService } from '../events/events.service';
import { decryptJson, encryptJson } from '../integrations/crypto.util';
import { assertWebhookUrl, postJson } from './safe-http';

const MAX_WEBHOOKS = 20;
const MAX_ATTEMPTS = 3;
const AUTO_DISABLE_AFTER = 10;
const KEEP_DELIVERIES = 200;

export interface WebhookInput {
  name?: string;
  url?: string;
  events?: string[];
  active?: boolean;
}

/** Retry waits in ms; overridable so tests do not sit through real backoff. */
const retryDelays = (): number[] =>
  (process.env.WEBHOOK_RETRY_DELAYS_MS ?? '1000,5000').split(',').map((n) => Math.max(0, parseInt(n, 10) || 0));

@Injectable()
export class WebhooksService implements OnModuleInit {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.events.on((tenantId, event, payload) => this.dispatch(tenantId, event, payload));
  }

  /** Never return the signing secret after creation. */
  private view<T extends { secret?: string }>(w: T): Omit<T, 'secret'> {
    const { secret: _s, ...rest } = w;
    return rest;
  }

  private validateEvents(events: string[] | undefined): string[] {
    const list = Array.from(new Set(events ?? []));
    if (!list.length) throw new BadRequestException('Choose at least one event');
    if (list.length > 30) throw new BadRequestException('Too many events');
    const bad = list.filter((e) => e !== '*' && !EVENT_NAMES.includes(e));
    if (bad.length) throw new BadRequestException(`Unknown event: ${bad[0]}`);
    return list.includes('*') ? ['*'] : list;
  }

  private newSecret() {
    return `whsec_${randomBytes(24).toString('base64url')}`;
  }

  async list(tenantId: string) {
    const rows = await this.prisma.webhook.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    return rows.map((w) => this.view(w));
  }

  async get(tenantId: string, id: string) {
    const w = await this.prisma.webhook.findFirst({ where: { id, tenantId } });
    if (!w) throw new NotFoundException('Webhook not found');
    return w;
  }

  async create(tenantId: string, dto: Required<Pick<WebhookInput, 'name' | 'url' | 'events'>>) {
    if ((await this.prisma.webhook.count({ where: { tenantId } })) >= MAX_WEBHOOKS) {
      throw new ConflictException(`You can have up to ${MAX_WEBHOOKS} webhooks`);
    }
    const url = (await assertWebhookUrl(dto.url)).toString();
    const secret = this.newSecret();
    const row = await this.prisma.webhook.create({
      data: { tenantId, name: dto.name.trim(), url, events: this.validateEvents(dto.events), secret: encryptJson({ s: secret }) },
    });
    return { ...this.view(row), secret }; // the only time the secret is shown
  }

  async update(tenantId: string, id: string, dto: WebhookInput) {
    const existing = await this.get(tenantId, id);
    const data: Prisma.WebhookUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.url !== undefined) data.url = (await assertWebhookUrl(dto.url)).toString();
    if (dto.events !== undefined) data.events = this.validateEvents(dto.events);
    if (dto.active !== undefined) {
      data.active = dto.active;
      if (dto.active && !existing.active) data.failureCount = 0; // re-enabling gives a clean slate
    }
    return this.view(await this.prisma.webhook.update({ where: { id }, data }));
  }

  async remove(tenantId: string, id: string) {
    await this.get(tenantId, id);
    await this.prisma.webhook.delete({ where: { id } });
    return { deleted: true };
  }

  async rotateSecret(tenantId: string, id: string) {
    await this.get(tenantId, id);
    const secret = this.newSecret();
    await this.prisma.webhook.update({ where: { id }, data: { secret: encryptJson({ s: secret }) } });
    return { secret };
  }

  async deliveries(tenantId: string, id: string) {
    await this.get(tenantId, id);
    return this.prisma.webhookDelivery.findMany({ where: { webhookId: id, tenantId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** Synchronous test delivery with a sample payload; reports what happened. */
  async test(tenantId: string, id: string) {
    const w = await this.get(tenantId, id);
    const result = await this.deliverOnce(w, 'ping', { message: 'This is a test delivery from your CRM.' });
    return { success: result.success, status: result.status, error: result.error, durationMs: result.durationMs };
  }

  // ---- delivery ------------------------------------------------------------

  private async dispatch(tenantId: string, event: DomainEventName, payload: Record<string, unknown>) {
    const hooks = await this.prisma.webhook.findMany({
      where: { tenantId, active: true, OR: [{ events: { has: event } }, { events: { has: '*' } }] },
    });
    await Promise.all(hooks.map((w) => this.deliverWithRetry(w, event, payload)));
  }

  private async deliverWithRetry(w: Awaited<ReturnType<WebhooksService['get']>>, event: string, payload: Record<string, unknown>) {
    const delays = retryDelays();
    let last = await this.deliverOnce(w, event, payload);
    for (let attempt = 1; attempt < MAX_ATTEMPTS && !last.success; attempt++) {
      await new Promise((r) => setTimeout(r, delays[attempt - 1] ?? 1000));
      last = await this.deliverOnce(w, event, payload);
    }
    await this.recordOutcome(w, last.success);
  }

  private async deliverOnce(w: { id: string; url: string; secret: string; tenantId: string }, event: string, data: Record<string, unknown>) {
    const id = randomUUID();
    const body = JSON.stringify({ id, event, createdAt: new Date().toISOString(), data });
    const ts = Math.floor(Date.now() / 1000).toString();
    const { s } = decryptJson<{ s: string }>(w.secret);
    const signature = createHmac('sha256', s).update(`${ts}.${body}`).digest('hex');

    let status: number | undefined;
    let error: string | undefined;
    let durationMs: number | undefined;
    try {
      const r = await postJson(w.url, body, {
        'Content-Type': 'application/json',
        'User-Agent': 'CRM-Webhooks/1.0',
        'X-CRM-Event': event,
        'X-CRM-Delivery': id,
        'X-CRM-Timestamp': ts,
        'X-CRM-Signature': `v1=${signature}`,
      });
      status = r.status;
      durationMs = r.durationMs;
      if (r.status < 200 || r.status >= 300) error = `Receiver answered ${r.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : 'Request failed';
    }
    const success = !error;
    try {
      await this.prisma.webhookDelivery.create({
        data: {
          id, webhookId: w.id, tenantId: w.tenantId, event, payload: JSON.parse(body) as Prisma.InputJsonValue,
          status: success ? 'success' : 'failed', responseStatus: status, error, durationMs,
        },
      });
      await this.prune(w.id);
    } catch (e) {
      this.logger.warn(`Could not record webhook delivery: ${e instanceof Error ? e.message : e}`);
    }
    return { success, status, error, durationMs };
  }

  private async prune(webhookId: string) {
    const old = await this.prisma.webhookDelivery.findMany({ where: { webhookId }, orderBy: { createdAt: 'desc' }, skip: KEEP_DELIVERIES, select: { id: true } });
    if (old.length) await this.prisma.webhookDelivery.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }

  private async recordOutcome(w: { id: string; tenantId: string; name: string }, success: boolean) {
    if (success) {
      await this.prisma.webhook.update({ where: { id: w.id }, data: { failureCount: 0, lastDeliveryAt: new Date(), lastStatus: 'success' } }).catch(() => undefined);
      return;
    }
    const updated = await this.prisma.webhook
      .update({ where: { id: w.id }, data: { failureCount: { increment: 1 }, lastDeliveryAt: new Date(), lastStatus: 'failed' } })
      .catch(() => null);
    if (updated && updated.failureCount >= AUTO_DISABLE_AFTER && updated.active) {
      await this.prisma.webhook.update({ where: { id: w.id }, data: { active: false } });
      await this.audit.record({ tenantId: w.tenantId, action: 'webhook.auto_disabled', entityType: 'webhook', entityId: w.id, metadata: { name: w.name, failures: updated.failureCount } });
    }
  }
}
