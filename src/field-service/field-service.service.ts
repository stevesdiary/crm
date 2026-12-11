import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { createWithNumber } from '../common/utils';
import * as D from './field-service.dto';

const normSkills = (s?: string[]) => [...new Set((s ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))];
const skillsOf = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);

@Injectable()
export class FieldServiceService {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ technicians

  listTechnicians(tenantId: string) { return this.prisma.technician.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }); }

  async createTechnician(tenantId: string, dto: D.TechnicianDto) {
    if (dto.userId && !(await this.prisma.user.count({ where: { id: dto.userId, tenantId } }))) throw new BadRequestException('Unknown user');
    return this.prisma.technician.create({ data: { tenantId, name: dto.name, email: dto.email, phone: dto.phone, userId: dto.userId, skills: normSkills(dto.skills) } });
  }

  async updateTechnician(tenantId: string, id: string, dto: D.UpdateTechnicianDto) {
    await this.technician(tenantId, id);
    const { skills, ...rest } = dto;
    return this.prisma.technician.update({ where: { id }, data: { ...rest, ...(skills ? { skills: normSkills(skills) } : {}) } });
  }

  private async technician(tenantId: string, id: string) {
    const t = await this.prisma.technician.findFirst({ where: { id, tenantId } });
    if (!t) throw new NotFoundException('Technician not found');
    return t;
  }

  // ------------------------------------------------------------- work orders

  async createWorkOrder(tenantId: string, dto: D.WorkOrderDto) {
    if (dto.contactId && !(await this.prisma.contact.count({ where: { id: dto.contactId, tenantId } }))) throw new BadRequestException('Unknown contact');
    if (dto.ticketId && !(await this.prisma.ticket.count({ where: { id: dto.ticketId, tenantId } }))) throw new BadRequestException('Unknown ticket');
    return createWithNumber('WO', () => this.prisma.workOrder.count({ where: { tenantId } }), (number) =>
      this.prisma.workOrder.create({
        data: { tenantId, number, title: dto.title, description: dto.description, priority: dto.priority ?? 'medium', requiredSkills: normSkills(dto.requiredSkills), address: dto.address, contactId: dto.contactId, ticketId: dto.ticketId },
      }),
    );
  }

  listWorkOrders(tenantId: string, q: { status?: string; technicianId?: string; from?: string; to?: string }) {
    return this.prisma.workOrder.findMany({
      where: {
        tenantId, ...(q.status ? { status: q.status } : {}), ...(q.technicianId ? { technicianId: q.technicianId } : {}),
        ...(q.from || q.to ? { scheduledStart: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
      },
      include: { technician: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: 500,
    });
  }

  async getWorkOrder(tenantId: string, id: string) {
    const w = await this.prisma.workOrder.findFirst({ where: { id, tenantId }, include: { technician: true } });
    if (!w) throw new NotFoundException('Work order not found');
    return w;
  }

  async updateWorkOrder(tenantId: string, id: string, dto: D.UpdateWorkOrderDto) {
    const w = await this.getWorkOrder(tenantId, id);
    if (['completed', 'cancelled'].includes(w.status)) throw new ConflictException(`A ${w.status} work order cannot be edited`);
    const { requiredSkills, ...rest } = dto;
    return this.prisma.workOrder.update({ where: { id }, data: { ...rest, ...(requiredSkills ? { requiredSkills: normSkills(requiredSkills) } : {}) } });
  }

  // ---------------------------------------------------------------- matching

  /**
   * Rank technicians for a job. Fully skilled and free technicians come first;
   * ties are broken by the lightest upcoming workload.
   */
  async matches(tenantId: string, workOrderId: string, start?: string, end?: string) {
    const wo = await this.getWorkOrder(tenantId, workOrderId);
    const required = skillsOf(wo.requiredSkills);
    const s = start ? new Date(start) : wo.scheduledStart;
    const e = end ? new Date(end) : wo.scheduledEnd ?? (s ? new Date(s.getTime() + 3_600_000) : null);

    const techs = await this.prisma.technician.findMany({ where: { tenantId, active: true } });
    const upcoming = await this.prisma.workOrder.groupBy({
      by: ['technicianId'], where: { tenantId, status: { in: ['scheduled', 'in_progress'] }, scheduledStart: { gte: new Date() } }, _count: { _all: true },
    });
    const load = new Map(upcoming.map((u) => [u.technicianId, u._count._all]));

    const rows = await Promise.all(techs.map(async (t) => {
      const have = skillsOf(t.skills);
      const missing = required.filter((r) => !have.includes(r));
      const busy = s && e ? await this.overlaps(tenantId, t.id, s, e, wo.id) : false;
      return { technician: { id: t.id, name: t.name, skills: have }, missingSkills: missing, skillMatch: missing.length === 0, available: !busy, upcomingJobs: load.get(t.id) ?? 0 };
    }));
    return rows.sort((a, b) => Number(b.skillMatch) - Number(a.skillMatch) || Number(b.available) - Number(a.available) || a.missingSkills.length - b.missingSkills.length || a.upcomingJobs - b.upcomingJobs);
  }

  private async overlaps(tenantId: string, technicianId: string, start: Date, end: Date, excludeId?: string, db: Pick<PrismaService, 'workOrder'> = this.prisma) {
    return (await db.workOrder.count({
      where: { tenantId, technicianId, status: { in: ['scheduled', 'in_progress'] }, ...(excludeId ? { id: { not: excludeId } } : {}), scheduledStart: { lt: end }, scheduledEnd: { gt: start } },
    })) > 0;
  }

  async schedule(tenantId: string, id: string, dto: D.ScheduleDto) {
    const start = new Date(dto.start), end = new Date(dto.end);
    if (!(end > start)) throw new BadRequestException('End must be after start');
    return this.prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findFirst({ where: { id, tenantId } });
      if (!wo) throw new NotFoundException('Work order not found');
      if (['completed', 'cancelled', 'in_progress'].includes(wo.status)) throw new ConflictException(`A ${wo.status} work order cannot be rescheduled`);
      const tech = await tx.technician.findFirst({ where: { id: dto.technicianId, tenantId, active: true } });
      if (!tech) throw new BadRequestException('Technician not found or inactive');
      const missing = skillsOf(wo.requiredSkills).filter((r) => !skillsOf(tech.skills).includes(r));
      if (missing.length) throw new BadRequestException(`${tech.name} lacks required skills: ${missing.join(', ')}`);
      if (await this.overlaps(tenantId, tech.id, start, end, wo.id, tx)) throw new ConflictException(`${tech.name} already has a job in that window`);
      return tx.workOrder.update({ where: { id }, data: { technicianId: tech.id, scheduledStart: start, scheduledEnd: end, status: 'scheduled' }, include: { technician: { select: { id: true, name: true } } } });
    }, { isolationLevel: 'Serializable' });
  }

  async autoAssign(tenantId: string, id: string, dto: D.AutoAssignDto) {
    const start = new Date(dto.start);
    const end = new Date(start.getTime() + (dto.durationMin ?? 60) * 60_000);
    const best = (await this.matches(tenantId, id, start.toISOString(), end.toISOString())).find((m) => m.skillMatch && m.available);
    if (!best) throw new ConflictException('No technician with the required skills is free in that window');
    return this.schedule(tenantId, id, { technicianId: best.technician.id, start: start.toISOString(), end: end.toISOString() });
  }

  async start(tenantId: string, id: string) {
    const w = await this.getWorkOrder(tenantId, id);
    if (w.status !== 'scheduled') throw new ConflictException('Only scheduled work orders can be started');
    return this.prisma.workOrder.update({ where: { id }, data: { status: 'in_progress' } });
  }

  async complete(tenantId: string, id: string, notes?: string) {
    const w = await this.getWorkOrder(tenantId, id);
    if (!['scheduled', 'in_progress'].includes(w.status)) throw new ConflictException('Only scheduled or in-progress work orders can be completed');
    return this.prisma.workOrder.update({ where: { id }, data: { status: 'completed', completedAt: new Date(), completionNotes: notes } });
  }

  async cancel(tenantId: string, id: string) {
    const w = await this.getWorkOrder(tenantId, id);
    if (['completed', 'cancelled'].includes(w.status)) throw new ConflictException(`Already ${w.status}`);
    return this.prisma.workOrder.update({ where: { id }, data: { status: 'cancelled' } });
  }

  /** Calendar feed: technicians with their jobs in a range. */
  async schedulerBoard(tenantId: string, from: string, to: string) {
    const f = new Date(from), t = new Date(to);
    if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) throw new BadRequestException('from and to must be ISO dates');
    const [techs, jobs, unassigned] = await Promise.all([
      this.prisma.technician.findMany({ where: { tenantId, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.workOrder.findMany({ where: { tenantId, status: { in: ['scheduled', 'in_progress', 'completed'] }, scheduledStart: { gte: f, lte: t } }, orderBy: { scheduledStart: 'asc' } }),
      this.prisma.workOrder.findMany({ where: { tenantId, status: 'unassigned' }, orderBy: { createdAt: 'asc' }, take: 100 }),
    ]);
    return { technicians: techs.map((x) => ({ ...x, jobs: jobs.filter((j) => j.technicianId === x.id) })), unassigned };
  }
}
