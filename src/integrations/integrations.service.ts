import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CATALOG, ProviderDef, providerDef } from './catalog';
import { decryptJson, encryptJson } from './crypto.util';

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  catalog() {
    return CATALOG.map(({ allowedHosts, ...c }) => c);
  }

  async list(tenantId: string) {
    const rows = await this.prisma.integration.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => this.sanitize(r));
  }

  async connect(tenantId: string, dto: { provider: string; name?: string; credentials: Record<string, string>; config?: Record<string, unknown> }) {
    const def = providerDef(dto.provider);
    if (!def) throw new BadRequestException('Unknown provider');
    const credentials = this.validateCredentials(def, dto.credentials);

    const data = {
      name: dto.name?.trim() || def.label,
      category: def.category,
      status: 'connected',
      config: (dto.config ?? {}) as any,
      credentials: encryptJson(credentials),
      lastError: null,
    };
    const saved = await this.prisma.integration.upsert({
      where: { tenantId_provider: { tenantId, provider: def.provider } },
      create: { tenantId, provider: def.provider, ...data },
      update: data,
    });
    return this.sanitize(saved);
  }

  async remove(tenantId: string, id: string) {
    const found = await this.prisma.integration.findFirst({ where: { id, tenantId } });
    if (!found) throw new NotFoundException('Integration not found');
    await this.prisma.integration.delete({ where: { id } });
    return { deleted: true };
  }

  /** Send a test message through a live chat connector. */
  async test(tenantId: string, id: string) {
    const row = await this.prisma.integration.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Integration not found');
    const def = providerDef(row.provider)!;
    if (!def.live) {
      return { success: false, message: `${def.label} credentials are stored securely, but the live connector is not available yet.` };
    }
    try {
      await this.postToWebhook(row, 'Test message from your CRM: the connection works.');
      await this.prisma.integration.update({ where: { id }, data: { status: 'connected', lastError: null, lastSyncAt: new Date() } });
      return { success: true, message: 'Test message sent.' };
    } catch (e) {
      const message = (e as Error).message;
      await this.prisma.integration.update({ where: { id }, data: { status: 'error', lastError: message.slice(0, 300) } });
      return { success: false, message };
    }
  }

  /** Fire-and-forget alert to every connected chat integration; never throws. */
  async notify(tenantId: string, text: string): Promise<void> {
    try {
      const rows = await this.prisma.integration.findMany({ where: { tenantId, category: 'chat', status: 'connected' } });
      await Promise.allSettled(rows.map((r) => this.postToWebhook(r, text)));
    } catch (e) {
      this.logger.warn(`notify failed: ${(e as Error).message}`);
    }
  }

  // ----------------------------------------------------------------- impl

  private async postToWebhook(row: { provider: string; credentials: string | null }, text: string) {
    const def = providerDef(row.provider);
    if (!def?.live || !row.credentials) throw new Error('Connector is not configured');
    const { webhookUrl } = decryptJson<{ webhookUrl: string }>(row.credentials);
    this.assertSafeWebhook(def, webhookUrl); // re-check at send time too

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        redirect: 'error', // a redirect could point at an internal address
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`${def.label} responded with HTTP ${res.status}`);
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error(`${def.label} did not respond in time`);
      throw new Error(e?.message?.startsWith(def.label) ? e.message : `Could not reach ${def.label}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private validateCredentials(def: ProviderDef, input: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of def.fields) {
      const v = input?.[f.key];
      if (typeof v !== 'string' || !v.trim() || v.length > 2048) throw new BadRequestException(`${f.label} is required`);
      out[f.key] = v.trim();
    }
    if (def.allowedHosts) this.assertSafeWebhook(def, out['webhookUrl']);
    return out;
  }

  private assertSafeWebhook(def: ProviderDef, raw: string) {
    let u: URL;
    try { u = new URL(raw); } catch { throw new BadRequestException('Webhook URL is not a valid URL'); }
    const host = u.hostname.toLowerCase();
    const hosts = def.allowedHosts ?? {};
    const ok =
      u.protocol === 'https:' && !u.username && !u.password && (u.port === '' || u.port === '443') &&
      ((hosts.exact ?? []).includes(host) || (hosts.suffix ?? []).some((s) => host.endsWith(s)));
    if (!ok) throw new BadRequestException(`Webhook URL must be an https URL on an official ${def.label} domain`);
  }

  /** Strip secrets: callers only learn that credentials exist. */
  private sanitize(r: any) {
    const { credentials, ...rest } = r;
    return { ...rest, hasCredentials: !!credentials, live: !!providerDef(r.provider)?.live };
  }
}
