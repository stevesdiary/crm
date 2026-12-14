import { EventsService } from '../events/events.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { daysBetween, num, round2 } from '../common/utils';
import { StageDto } from './pipeline.dto';

export const DEFAULT_STAGES: StageDto[] = [
  { name: 'Prospecting', probability: 10 },
  { name: 'Qualification', probability: 25 },
  { name: 'Proposal', probability: 50 },
  { name: 'Negotiation', probability: 75 },
  { name: 'Closed Won', probability: 100, isWon: true },
  { name: 'Closed Lost', probability: 0, isLost: true },
];

const STALL_DEFAULT_DAYS = 30;

@Injectable()
export class PipelineService {
  constructor(private readonly prisma: PrismaService, private readonly events: EventsService) {}

  // ---------------------------------------------------------------- stages

  async getStages(tenantId: string) {
    let stages = await this.prisma.pipelineStage.findMany({ where: { tenantId }, orderBy: { position: 'asc' } });
    if (stages.length === 0) {
      await this.prisma.pipelineStage.createMany({
        data: DEFAULT_STAGES.map((s, i) => ({
          tenantId, name: s.name, position: i, probability: s.probability,
          isWon: !!s.isWon, isLost: !!s.isLost,
        })),
        skipDuplicates: true,
      });
      stages = await this.prisma.pipelineStage.findMany({ where: { tenantId }, orderBy: { position: 'asc' } });
    }
    return stages;
  }

  async replaceStages(tenantId: string, stages: StageDto[]) {
    const names = stages.map((s) => s.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new BadRequestException('Stage names must be unique');
    if (!stages.some((s) => s.isWon)) throw new BadRequestException('At least one stage must be marked as won');
    if (stages.some((s) => s.isWon && s.isLost)) throw new BadRequestException('A stage cannot be both won and lost');

    await this.prisma.$transaction([
      this.prisma.pipelineStage.deleteMany({ where: { tenantId } }),
      this.prisma.pipelineStage.createMany({
        data: stages.map((s, i) => ({
          tenantId, name: s.name.trim(), position: i, probability: s.probability,
          isWon: !!s.isWon, isLost: !!s.isLost,
        })),
      }),
    ]);
    return this.getStages(tenantId);
  }

  // ----------------------------------------------------------------- board

  async board(tenantId: string) {
    const stages = await this.getStages(tenantId);
    const opps = await this.prisma.opportunity.findMany({ where: { tenantId }, orderBy: { updatedAt: 'desc' }, take: 1000 });
    const lastChange = await this.lastStageChange(tenantId, opps.map((o) => o.id));
    const now = new Date();

    const byStage = new Map<string, any[]>();
    for (const s of stages) byStage.set(s.name.toLowerCase(), []);
    const unstaged: any[] = [];
    for (const o of opps) {
      const card = {
        id: o.id, name: o.name, amount: num(o.amount), stage: o.stage, probability: o.probability,
        expectedClose: o.expectedClose, contactId: o.contactId, assignedTo: o.assignedTo,
        daysInStage: Math.floor(daysBetween(lastChange.get(o.id) ?? o.createdAt, now)),
      };
      const bucket = byStage.get(o.stage.toLowerCase());
      (bucket ?? unstaged).push(card);
    }

    const columns = stages.map((s) => {
      const cards = byStage.get(s.name.toLowerCase()) ?? [];
      const total = cards.reduce((a, c) => a + c.amount, 0);
      const prob = s.probability / 100;
      return {
        stage: s.name, probability: s.probability, isWon: s.isWon, isLost: s.isLost,
        count: cards.length, total: round2(total), weighted: round2(total * prob), cards,
      };
    });
    if (unstaged.length) {
      const total = unstaged.reduce((a, c) => a + c.amount, 0);
      columns.push({ stage: 'Unstaged', probability: 0, isWon: false, isLost: false, count: unstaged.length, total: round2(total), weighted: 0, cards: unstaged });
    }
    return { columns };
  }

  // ------------------------------------------------------------- move deal

  async moveStage(tenantId: string, userId: string | null, opportunityId: string, stageName: string) {
    const opp = await this.prisma.opportunity.findFirst({ where: { id: opportunityId, tenantId } });
    if (!opp) throw new NotFoundException('Opportunity not found');
    const stages = await this.getStages(tenantId);
    const target = stages.find((s) => s.name.toLowerCase() === stageName.trim().toLowerCase());
    if (!target) throw new BadRequestException(`Unknown stage "${stageName}"`);
    if (opp.stage === target.name) return opp;

    const [updated] = await this.prisma.$transaction([
      this.prisma.opportunity.update({ where: { id: opp.id }, data: { stage: target.name, probability: target.probability } }),
      this.prisma.stageHistory.create({
        data: { tenantId, opportunityId: opp.id, fromStage: opp.stage, toStage: target.name, changedBy: userId },
      }),
    ]);
    this.events.emit(tenantId, 'opportunity.stage_changed', {
      id: updated.id, name: updated.name, amount: updated.amount === null ? null : Number(updated.amount),
      fromStage: opp.stage, toStage: target.name, contactId: updated.contactId, assignedTo: updated.assignedTo,
    });
    return updated;
  }

  /** Move to the tenant's first "won" stage (used when a quote is accepted). */
  async markWon(tenantId: string, userId: string | null, opportunityId: string) {
    const stages = await this.getStages(tenantId);
    const won = stages.find((s) => s.isWon);
    if (!won) return null;
    return this.moveStage(tenantId, userId, opportunityId, won.name);
  }

  // ----------------------------------------------------------- bottlenecks

  async bottlenecks(tenantId: string) {
    const stages = await this.getStages(tenantId);
    const open = stages.filter((s) => !s.isWon && !s.isLost);
    const history = await this.prisma.stageHistory.findMany({ where: { tenantId }, orderBy: { changedAt: 'asc' } });
    const opps = await this.prisma.opportunity.findMany({ where: { tenantId } });
    const now = new Date();

    // Time spent in each stage for deals that already left it
    const entered = new Map<string, { stage: string; at: Date }>();
    const spent = new Map<string, number[]>();
    for (const o of opps) entered.set(o.id, { stage: o.stage, at: o.createdAt }); // overwritten below if history exists
    const seen = new Set<string>();
    for (const h of history) {
      if (!seen.has(h.opportunityId)) {
        seen.add(h.opportunityId);
        const o = opps.find((x) => x.id === h.opportunityId);
        if (o && h.fromStage) entered.set(h.opportunityId, { stage: h.fromStage, at: o.createdAt });
      }
      const cur = entered.get(h.opportunityId);
      if (cur && h.fromStage) {
        const arr = spent.get(h.fromStage.toLowerCase()) ?? [];
        arr.push(daysBetween(cur.at, h.changedAt));
        spent.set(h.fromStage.toLowerCase(), arr);
      }
      entered.set(h.opportunityId, { stage: h.toStage, at: h.changedAt });
    }

    const report = open.map((s) => {
      const key = s.name.toLowerCase();
      const samples = spent.get(key) ?? [];
      const avgDays = samples.length ? round2(samples.reduce((a, b) => a + b, 0) / samples.length) : null;
      const threshold = avgDays ? Math.max(avgDays * 2, 7) : STALL_DEFAULT_DAYS;
      const here = opps.filter((o) => o.stage.toLowerCase() === key);
      const stalled = here
        .map((o) => ({ o, days: daysBetween(entered.get(o.id)?.at ?? o.createdAt, now) }))
        .filter((x) => x.days > threshold)
        .sort((a, b) => b.days - a.days);
      return {
        stage: s.name,
        openDeals: here.length,
        avgDaysInStage: avgDays,
        stallThresholdDays: round2(threshold),
        stalledCount: stalled.length,
        stalledValue: round2(stalled.reduce((a, x) => a + num(x.o.amount), 0)),
        stalledDeals: stalled.slice(0, 5).map((x) => ({ id: x.o.id, name: x.o.name, amount: num(x.o.amount), daysInStage: Math.floor(x.days) })),
      };
    });

    const worst = [...report].sort((a, b) => b.stalledValue - a.stalledValue || b.stalledCount - a.stalledCount)[0];
    return { stages: report, bottleneckStage: worst && worst.stalledCount > 0 ? worst.stage : null };
  }

  // -------------------------------------------------------------- forecast

  async forecast(tenantId: string, months = 6) {
    const stages = await this.getStages(tenantId);
    const closedNames = new Set(stages.filter((s) => s.isWon || s.isLost).map((s) => s.name.toLowerCase()));
    const wonNames = new Set(stages.filter((s) => s.isWon).map((s) => s.name.toLowerCase()));
    const opps = await this.prisma.opportunity.findMany({ where: { tenantId } });
    const now = new Date();
    const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

    const buckets = new Map<string, { month: string; deals: number; pipeline: number; weighted: number; commit: number; won: number }>();
    for (let i = 0; i < months; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
      buckets.set(key(d), { month: key(d), deals: 0, pipeline: 0, weighted: 0, commit: 0, won: 0 });
    }
    let unscheduled = 0;
    for (const o of opps) {
      const amount = num(o.amount);
      const stageKey = o.stage.toLowerCase();
      const prob = (o.probability ?? stages.find((s) => s.name.toLowerCase() === stageKey)?.probability ?? 0) / 100;
      if (wonNames.has(stageKey)) {
        const b = buckets.get(key(o.expectedClose ?? o.updatedAt));
        if (b) b.won += amount;
        continue;
      }
      if (closedNames.has(stageKey)) continue;
      if (!o.expectedClose) { unscheduled += amount; continue; }
      const b = buckets.get(key(o.expectedClose));
      if (!b) continue;
      b.deals += 1;
      b.pipeline += amount;
      b.weighted += amount * prob;
      if (prob >= 0.75) b.commit += amount;
    }
    const rows = [...buckets.values()].map((b) => ({
      ...b, pipeline: round2(b.pipeline), weighted: round2(b.weighted), commit: round2(b.commit), won: round2(b.won),
    }));
    return {
      months: rows,
      totals: {
        pipeline: round2(rows.reduce((a, r) => a + r.pipeline, 0)),
        weighted: round2(rows.reduce((a, r) => a + r.weighted, 0)),
        commit: round2(rows.reduce((a, r) => a + r.commit, 0)),
        won: round2(rows.reduce((a, r) => a + r.won, 0)),
        unscheduled: round2(unscheduled),
      },
    };
  }

  // ---------------------------------------------------------------- helpers

  private async lastStageChange(tenantId: string, ids: string[]): Promise<Map<string, Date>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.stageHistory.groupBy({
      by: ['opportunityId'],
      where: { tenantId, opportunityId: { in: ids } },
      _max: { changedAt: true },
    });
    return new Map(rows.filter((r) => r._max.changedAt).map((r) => [r.opportunityId, r._max.changedAt as Date]));
  }
}
