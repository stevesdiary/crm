import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface ScoreFactor { factor: string; points: number }

const SENIOR = /\b(chief|ceo|cto|cfo|coo|cmo|founder|owner|president|vp|vice president|head|director)\b/i;
const MANAGER = /\b(manager|lead|principal)\b/i;
const SOURCE_POINTS: Record<string, number> = {
  referral: 20, webinar: 15, event: 10, website: 10, landing_page: 10, partner: 10, social: 5, cold: 0,
};
const STATUS_POINTS: Record<string, number> = { qualified: 15, contacted: 5, new: 0, unqualified: -30 };

@Injectable()
export class LeadScoringService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pure rule-based scoring so the result is explainable (every point has a named factor). */
  compute(
    lead: { email: string | null; phone: string | null; company: string | null; jobTitle: string | null; leadSource: string | null; status: string; createdAt: Date },
    recentInteractions: number,
    lastInteractionAt: Date | null,
    now = new Date(),
  ) {
    const f: ScoreFactor[] = [];
    const add = (factor: string, points: number) => points !== 0 && f.push({ factor, points });

    add('Has email', lead.email ? 10 : 0);
    add('Has phone', lead.phone ? 5 : 0);
    add('Has company', lead.company ? 10 : 0);
    if (lead.jobTitle) add('Senior title', SENIOR.test(lead.jobTitle) ? 20 : MANAGER.test(lead.jobTitle) ? 10 : 0);
    add(`Source: ${lead.leadSource ?? 'unknown'}`, SOURCE_POINTS[(lead.leadSource ?? '').toLowerCase()] ?? 0);
    add(`Status: ${lead.status}`, STATUS_POINTS[lead.status] ?? 0);
    add(`${recentInteractions} interactions in 30 days`, Math.min(recentInteractions * 5, 25));
    const ageDays = (now.getTime() - lead.createdAt.getTime()) / 86_400_000;
    add('Created in last 7 days', ageDays <= 7 ? 5 : 0);
    const idleDays = lastInteractionAt ? (now.getTime() - lastInteractionAt.getTime()) / 86_400_000 : ageDays;
    add('No contact in 60+ days', idleDays > 60 ? -10 : 0);

    const raw = f.reduce((a, x) => a + x.points, 0);
    return { score: Math.max(0, Math.min(100, raw)), factors: f };
  }

  async scoreLead(tenantId: string, id: string) {
    const lead = await this.prisma.lead.findFirst({ where: { id, tenantId } });
    if (!lead) throw new NotFoundException('Lead not found');
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [recent, last] = await Promise.all([
      this.prisma.interaction.count({ where: { tenantId, leadId: id, occurredAt: { gte: since } } }),
      this.prisma.interaction.findFirst({ where: { tenantId, leadId: id }, orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } }),
    ]);
    const { score, factors } = this.compute(lead, recent, last?.occurredAt ?? null);
    return this.prisma.lead.update({ where: { id }, data: { score, scoreFactors: factors as any, scoredAt: new Date() } });
  }

  async recalculateAll(tenantId: string) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const leads = await this.prisma.lead.findMany({ where: { tenantId }, take: 5000 });
    const ids = leads.map((l) => l.id);
    const [recent, last] = await Promise.all([
      this.prisma.interaction.groupBy({ by: ['leadId'], where: { tenantId, leadId: { in: ids }, occurredAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.interaction.groupBy({ by: ['leadId'], where: { tenantId, leadId: { in: ids } }, _max: { occurredAt: true } }),
    ]);
    const recentMap = new Map(recent.map((r) => [r.leadId, r._count._all]));
    const lastMap = new Map(last.map((r) => [r.leadId, r._max.occurredAt]));
    const now = new Date();

    const ops = leads.map((l) => {
      const { score, factors } = this.compute(l, recentMap.get(l.id) ?? 0, lastMap.get(l.id) ?? null, now);
      return this.prisma.lead.update({ where: { id: l.id }, data: { score, scoreFactors: factors as any, scoredAt: now } });
    });
    for (let i = 0; i < ops.length; i += 200) await this.prisma.$transaction(ops.slice(i, i + 200));
    return { updated: leads.length };
  }
}
