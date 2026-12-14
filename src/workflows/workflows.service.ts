import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DomainEventName, EVENT_CATALOG, EventsService } from '../events/events.service';
import { SlaService } from '../tickets/sla.service';
import { ACTION_TYPES, Action, CONDITION_OPS, Condition, UPDATABLE, allMatch, entityOf, render, validateDefinition } from './workflow.engine';

const MAX_WORKFLOWS = 50;
const MAX_RUNS_PER_HOUR = 100;
const KEEP_EXECUTIONS = 100;

@Injectable()
export class WorkflowsService implements OnModuleInit {
  private readonly logger = new Logger(WorkflowsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly sla: SlaService,
  ) {}

  onModuleInit() {
    this.events.on((tenantId, event, payload) => this.handle(tenantId, event, payload));
  }

  meta() {
    return {
      triggers: EVENT_CATALOG,
      conditionOps: CONDITION_OPS,
      actionTypes: ACTION_TYPES,
      updatable: UPDATABLE,
      fields: {
        'contact.created': ['id', 'firstName', 'lastName', 'email', 'company'],
        'lead.created': ['id', 'firstName', 'lastName', 'email', 'company', 'leadSource', 'status'],
        'lead.converted': ['id', 'contactId', 'firstName', 'lastName', 'email', 'company'],
        'opportunity.stage_changed': ['id', 'name', 'amount', 'fromStage', 'toStage', 'contactId', 'assignedTo'],
        'quote.accepted': ['id', 'number', 'total', 'currency', 'contactId', 'opportunityId', 'orderNumber'],
        'ticket.created': ['id', 'subject', 'priority', 'status', 'channel', 'contactId', 'assignedTo', 'requesterEmail'],
        'ticket.resolved': ['id', 'subject', 'priority', 'status', 'channel', 'contactId', 'assignedTo', 'requesterEmail'],
      },
    };
  }

  list(tenantId: string) {
    return this.prisma.workflow.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
  }

  async get(tenantId: string, id: string) {
    const w = await this.prisma.workflow.findFirst({ where: { id, tenantId } });
    if (!w) throw new NotFoundException('Workflow not found');
    return w;
  }

  async create(tenantId: string, dto: { name: string; description?: string; trigger: string; conditions?: unknown; actions: unknown; active?: boolean }) {
    if ((await this.prisma.workflow.count({ where: { tenantId } })) >= MAX_WORKFLOWS) throw new ConflictException(`You can have up to ${MAX_WORKFLOWS} workflows`);
    const def = validateDefinition(dto);
    return this.prisma.workflow.create({
      data: {
        tenantId, name: dto.name.trim(), description: dto.description?.trim() || null, active: dto.active ?? true,
        trigger: def.trigger, conditions: def.conditions as unknown as Prisma.InputJsonValue, actions: def.actions as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async update(tenantId: string, id: string, dto: { name?: string; description?: string; trigger?: string; conditions?: unknown; actions?: unknown; active?: boolean }) {
    const existing = await this.get(tenantId, id);
    const data: Prisma.WorkflowUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.description !== undefined) data.description = dto.description.trim() || null;
    if (dto.active !== undefined) data.active = dto.active;
    if (dto.trigger !== undefined || dto.conditions !== undefined || dto.actions !== undefined) {
      // Re-validate the whole definition: an action can depend on the trigger
      const def = validateDefinition({
        trigger: dto.trigger ?? existing.trigger,
        conditions: dto.conditions ?? existing.conditions,
        actions: dto.actions ?? existing.actions,
      });
      data.trigger = def.trigger;
      data.conditions = def.conditions as unknown as Prisma.InputJsonValue;
      data.actions = def.actions as unknown as Prisma.InputJsonValue;
    }
    return this.prisma.workflow.update({ where: { id }, data });
  }

  async remove(tenantId: string, id: string) {
    await this.get(tenantId, id);
    await this.prisma.workflow.delete({ where: { id } });
    return { deleted: true };
  }

  async executions(tenantId: string, id: string) {
    await this.get(tenantId, id);
    return this.prisma.workflowExecution.findMany({ where: { workflowId: id, tenantId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** Dry run: would these conditions match this sample, and what would the actions do? Nothing is changed. */
  async test(tenantId: string, id: string, sample: Record<string, unknown>) {
    const w = await this.get(tenantId, id);
    const conditions = w.conditions as unknown as Condition[];
    const matched = allMatch(conditions, sample);
    const actions = (w.actions as unknown as Action[]).map((a) => this.describe(a, sample));
    return { matched, wouldRun: matched ? actions : [] };
  }

  private describe(a: Action, data: Record<string, unknown>) {
    if (a.type === 'create_task') return { type: a.type, title: render(String(a.title), data), dueInDays: a.dueInDays ?? null, assignTo: a.assignTo ?? 'nobody' };
    if (a.type === 'notify') return { type: a.type, title: render(String(a.title), data), message: render(String(a.message), data), to: a.userId };
    return { type: a.type, set: `${a.entity}.${String(a.field)} = ${String(a.value)}` };
  }

  // ---- running -------------------------------------------------------------

  private async handle(tenantId: string, event: DomainEventName, data: Record<string, unknown>) {
    const workflows = await this.prisma.workflow.findMany({ where: { tenantId, trigger: event, active: true } });
    for (const w of workflows) {
      if (!allMatch(w.conditions as unknown as Condition[], data)) continue;
      const recent = await this.prisma.workflowExecution.count({ where: { workflowId: w.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
      if (recent >= MAX_RUNS_PER_HOUR) {
        this.logger.warn(`Workflow ${w.id} hit its hourly limit; skipping`);
        continue;
      }
      await this.run(w, event, data);
    }
  }

  private async run(w: { id: string; tenantId: string; actions: Prisma.JsonValue }, event: string, data: Record<string, unknown>) {
    const results: unknown[] = [];
    let error: string | undefined;
    for (const a of w.actions as unknown as Action[]) {
      try {
        results.push(await this.perform(w.tenantId, a, event, data));
      } catch (e) {
        error = e instanceof Error ? e.message.slice(0, 300) : 'Action failed';
        results.push({ type: a.type, error });
        break; // later actions often depend on earlier ones
      }
    }
    await this.prisma.workflowExecution.create({
      data: { workflowId: w.id, tenantId: w.tenantId, event, status: error ? 'failed' : 'success', result: results as Prisma.InputJsonValue, error },
    });
    await this.prisma.workflow.update({ where: { id: w.id }, data: { runCount: { increment: 1 }, lastRunAt: new Date() } });
    const old = await this.prisma.workflowExecution.findMany({ where: { workflowId: w.id }, orderBy: { createdAt: 'desc' }, skip: KEEP_EXECUTIONS, select: { id: true } });
    if (old.length) await this.prisma.workflowExecution.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }

  private async user(tenantId: string, id: string) {
    const u = await this.prisma.user.findFirst({ where: { id, tenantId, status: 'active' }, select: { id: true } });
    if (!u) throw new BadRequestException('The chosen user no longer exists');
    return u.id;
  }

  private async perform(tenantId: string, a: Action, event: string, data: Record<string, unknown>) {
    switch (a.type) {
      case 'create_task': {
        const assignedTo = a.assignTo === 'record_owner'
          ? (typeof data.assignedTo === 'string' ? await this.user(tenantId, data.assignedTo).catch(() => null) : null)
          : typeof a.assignTo === 'string' ? await this.user(tenantId, a.assignTo) : null;
        const contactCandidate = typeof data.contactId === 'string' ? data.contactId : event.startsWith('contact.') && typeof data.id === 'string' ? data.id : null;
        const contact = contactCandidate ? await this.prisma.contact.findFirst({ where: { id: contactCandidate, tenantId }, select: { id: true } }) : null;
        const task = await this.prisma.task.create({
          data: {
            tenantId, title: render(String(a.title), data).slice(0, 200), description: a.description ? render(String(a.description), data) : null,
            priority: String(a.priority ?? 'medium'), assignedTo, contactId: contact?.id ?? null,
            dueDate: typeof a.dueInDays === 'number' ? new Date(Date.now() + a.dueInDays * 86_400_000) : null,
          },
        });
        return { type: a.type, taskId: task.id };
      }
      case 'notify': {
        const title = render(String(a.title), data).slice(0, 120);
        const message = render(String(a.message), data).slice(0, 1000);
        const recipients = a.userId === 'admins'
          ? (await this.prisma.user.findMany({ where: { tenantId, role: 'admin', status: 'active' }, select: { id: true } })).map((u) => u.id)
          : [await this.user(tenantId, String(a.userId))];
        if (recipients.length) await this.prisma.notification.createMany({ data: recipients.map((userId) => ({ tenantId, userId, title, message, type: 'workflow' })) });
        return { type: a.type, notified: recipients.length };
      }
      case 'update_field': {
        if (entityOf(event) !== a.entity || typeof data.id !== 'string') throw new BadRequestException('This event is not about that kind of record');
        const id = data.id;
        if (a.entity === 'lead') {
          const res = await this.prisma.lead.updateMany({ where: { id, tenantId }, data: { [String(a.field)]: a.value } as Prisma.LeadUpdateManyMutationInput });
          return { type: a.type, updated: res.count };
        }
        const t = await this.prisma.ticket.findFirst({ where: { id, tenantId } });
        if (!t) throw new BadRequestException('Ticket not found');
        const patch: Record<string, unknown> = { [String(a.field)]: a.value };
        if (a.field === 'priority' && !t.resolvedAt) Object.assign(patch, await this.sla.deadlines(tenantId, String(a.value), t.createdAt));
        if (a.field === 'status') patch.resolvedAt = ['resolved', 'closed'].includes(String(a.value)) ? t.resolvedAt ?? new Date() : null;
        await this.prisma.ticket.update({ where: { id }, data: patch });
        return { type: a.type, updated: 1 };
      }
      default:
        throw new BadRequestException('Unknown action');
    }
  }
}
