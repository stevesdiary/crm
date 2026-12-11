import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SlaPolicyDto } from './tickets.dto';

export const DEFAULT_SLA = [
  { priority: 'urgent', name: 'Urgent', firstResponseMins: 60, resolutionMins: 240 },
  { priority: 'high', name: 'High', firstResponseMins: 120, resolutionMins: 480 },
  { priority: 'medium', name: 'Standard', firstResponseMins: 480, resolutionMins: 1440 },
  { priority: 'low', name: 'Low', firstResponseMins: 1440, resolutionMins: 4320 },
];

export type SlaState = 'ok' | 'at_risk' | 'breached' | 'met' | 'none';

@Injectable()
export class SlaService {
  constructor(private readonly prisma: PrismaService) {}

  async policies(tenantId: string) {
    let rows = await this.prisma.slaPolicy.findMany({ where: { tenantId } });
    if (rows.length === 0) {
      await this.prisma.slaPolicy.createMany({ data: DEFAULT_SLA.map((p) => ({ ...p, tenantId })), skipDuplicates: true });
      rows = await this.prisma.slaPolicy.findMany({ where: { tenantId } });
    }
    const order = ['urgent', 'high', 'medium', 'low'];
    return rows.sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority));
  }

  upsert(tenantId: string, dto: SlaPolicyDto) {
    const name = dto.name ?? dto.priority;
    return this.prisma.slaPolicy.upsert({
      where: { tenantId_priority: { tenantId, priority: dto.priority } },
      create: { tenantId, priority: dto.priority, name, firstResponseMins: dto.firstResponseMins, resolutionMins: dto.resolutionMins },
      update: { name, firstResponseMins: dto.firstResponseMins, resolutionMins: dto.resolutionMins },
    });
  }

  /** Deadlines for a newly created ticket (or after a priority change). */
  async deadlines(tenantId: string, priority: string, from = new Date()) {
    const policy = (await this.policies(tenantId)).find((p) => p.priority === priority);
    if (!policy) return { firstResponseDueAt: null, resolutionDueAt: null };
    return {
      firstResponseDueAt: new Date(from.getTime() + policy.firstResponseMins * 60_000),
      resolutionDueAt: new Date(from.getTime() + policy.resolutionMins * 60_000),
    };
  }

  /** Derived, never stored, so it cannot go stale. */
  state(t: { status: string; firstResponseDueAt: Date | null; resolutionDueAt: Date | null; firstRespondedAt: Date | null; resolvedAt: Date | null }, now = new Date()): { state: SlaState; firstResponse: SlaState; resolution: SlaState } {
    if (!t.firstResponseDueAt && !t.resolutionDueAt) return { state: 'none', firstResponse: 'none', resolution: 'none' };
    const check = (due: Date | null, doneAt: Date | null, windowStart: Date | null): SlaState => {
      if (!due) return 'none';
      if (doneAt) return doneAt <= due ? 'met' : 'breached';
      if (now > due) return 'breached';
      const total = windowStart ? due.getTime() - windowStart.getTime() : 3_600_000;
      return due.getTime() - now.getTime() < Math.max(total * 0.2, 0) ? 'at_risk' : 'ok';
    };
    const closed = ['resolved', 'closed'].includes(t.status);
    const firstResponse = check(t.firstResponseDueAt, t.firstRespondedAt, null);
    const resolution = check(t.resolutionDueAt, closed ? t.resolvedAt ?? now : null, null);
    const rank: SlaState[] = ['breached', 'at_risk', 'ok', 'met', 'none'];
    return { state: rank[Math.min(rank.indexOf(firstResponse), rank.indexOf(resolution))], firstResponse, resolution };
  }
}
