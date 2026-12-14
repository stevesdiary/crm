import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEvent {
  tenantId: string;
  action: string;
  actorId?: string | null;
  actorEmail?: string | null;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

const SECRET_KEY = /pass|secret|token|credential|authorization|cookie|key|otp|code/i;

/** Drops anything that looks like a secret so it can never reach the audit trail. */
export function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrub(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[redacted]' : scrub(v, depth + 1)]),
    );
  }
  if (typeof value === 'string' && value.length > 500) return value.slice(0, 500) + '…';
  return value;
}

/** Cells starting with = + - @ are executed as formulas by spreadsheets. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Never throws: auditing must not break the action being audited. */
  async record(e: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId: e.tenantId,
          action: e.action,
          actorId: e.actorId ?? null,
          actorEmail: e.actorEmail ?? null,
          entityType: e.entityType,
          entityId: e.entityId,
          metadata: e.metadata ? (scrub(e.metadata) as Prisma.InputJsonValue) : undefined,
          ip: e.ip,
        },
      });
    } catch (err) {
      this.logger.error(`Failed to write audit entry ${e.action}: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Convenience for controllers: pulls tenant, actor and IP from the request. */
  fromRequest(req: any, action: string, entityType?: string, entityId?: string, metadata?: Record<string, unknown>): Promise<void> {
    return this.record({
      tenantId: req.tenantId,
      actorId: req.user?.id,
      actorEmail: req.user?.email,
      action,
      entityType,
      entityId,
      metadata,
      ip: req.ip,
    });
  }

  private where(tenantId: string, q: { action?: string; actor?: string; entityType?: string; from?: string; to?: string }): Prisma.AuditLogWhereInput {
    const createdAt: Prisma.DateTimeFilter = {};
    if (q.from && !isNaN(Date.parse(q.from))) createdAt.gte = new Date(q.from);
    if (q.to && !isNaN(Date.parse(q.to))) createdAt.lte = new Date(q.to);
    return {
      tenantId,
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.actor ? { actorEmail: { contains: q.actor, mode: 'insensitive' } } : {}),
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    };
  }

  async list(tenantId: string, q: { action?: string; actor?: string; entityType?: string; from?: string; to?: string; page?: number; pageSize?: number }) {
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const page = Math.max(q.page ?? 1, 1);
    const where = this.where(tenantId, q);
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async actions(tenantId: string) {
    const rows = await this.prisma.auditLog.findMany({ where: { tenantId }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } });
    return rows.map((r) => r.action);
  }

  async exportCsv(tenantId: string, q: Parameters<AuditService['where']>[1]): Promise<string> {
    const rows = await this.prisma.auditLog.findMany({ where: this.where(tenantId, q), orderBy: { createdAt: 'desc' }, take: 10_000 });
    const head = ['time', 'action', 'actor', 'entity_type', 'entity_id', 'ip', 'details'];
    const lines = rows.map((r) => [r.createdAt.toISOString(), r.action, r.actorEmail, r.entityType, r.entityId, r.ip, r.metadata].map(csvCell).join(','));
    return [head.map(csvCell).join(','), ...lines].join('\n');
  }
}
