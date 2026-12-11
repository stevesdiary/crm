import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { InteractionsService } from '../omnichannel/interactions.service';
import { isOutboundDryRun, mergeTokens, slugify } from '../common/utils';
import * as D from './engagement.dto';

const WORK_START_HOUR = 9;  // UTC
const WORK_END_HOUR = 17;   // UTC

@Injectable()
export class EngagementService {
  private readonly logger = new Logger(EngagementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly interactions: InteractionsService,
  ) {}

  // -------------------------------------------------------------- templates

  listTemplates(tenantId: string) { return this.prisma.emailTemplate.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }); }
  createTemplate(tenantId: string, dto: D.TemplateDto) { return this.prisma.emailTemplate.create({ data: { ...dto, tenantId } }); }
  async updateTemplate(tenantId: string, id: string, dto: D.UpdateTemplateDto) {
    await this.template(tenantId, id);
    return this.prisma.emailTemplate.update({ where: { id }, data: dto });
  }
  async deleteTemplate(tenantId: string, id: string) {
    await this.template(tenantId, id);
    await this.prisma.emailTemplate.delete({ where: { id } });
    return { deleted: true };
  }
  private async template(tenantId: string, id: string) {
    const t = await this.prisma.emailTemplate.findFirst({ where: { id, tenantId } });
    if (!t) throw new NotFoundException('Template not found');
    return t;
  }

  /** Merge fields: {{firstName}} {{lastName}} {{company}} {{email}} {{jobTitle}} {{senderName}} */
  async render(tenantId: string, userId: string, id: string, dto: D.RenderTemplateDto) {
    const t = await this.template(tenantId, id);
    const values = await this.mergeValues(tenantId, userId, dto.contactId, dto.leadId);
    return { subject: mergeTokens(t.subject, values), html: mergeTokens(t.body, values, true) };
  }

  private async mergeValues(tenantId: string, userId: string | null, contactId?: string | null, leadId?: string | null) {
    const person = contactId
      ? await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } })
      : leadId ? await this.prisma.lead.findFirst({ where: { id: leadId, tenantId } }) : null;
    const sender = userId ? await this.prisma.user.findFirst({ where: { id: userId, tenantId }, select: { name: true } }) : null;
    return {
      firstName: person?.firstName, lastName: person?.lastName, company: person?.company,
      email: person?.email, jobTitle: person?.jobTitle, senderName: sender?.name,
    };
  }

  // -------------------------------------------------------------- sequences

  async listSequences(tenantId: string) {
    const rows = await this.prisma.sequence.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { enrollments: true } } } });
    return rows;
  }

  async createSequence(tenantId: string, dto: D.SequenceDto) {
    await this.assertTemplates(tenantId, dto.steps);
    return this.prisma.sequence.create({ data: { tenantId, name: dto.name, steps: dto.steps as any } });
  }

  async updateSequence(tenantId: string, id: string, dto: D.UpdateSequenceDto) {
    await this.sequence(tenantId, id);
    if (dto.steps) await this.assertTemplates(tenantId, dto.steps);
    return this.prisma.sequence.update({ where: { id }, data: { ...(dto.name ? { name: dto.name } : {}), ...(dto.status ? { status: dto.status } : {}), ...(dto.steps ? { steps: dto.steps as any } : {}) } });
  }

  async deleteSequence(tenantId: string, id: string) {
    await this.sequence(tenantId, id);
    await this.prisma.sequence.delete({ where: { id } });
    return { deleted: true };
  }

  private async sequence(tenantId: string, id: string) {
    const s = await this.prisma.sequence.findFirst({ where: { id, tenantId } });
    if (!s) throw new NotFoundException('Sequence not found');
    return s;
  }

  private async assertTemplates(tenantId: string, steps: D.StepDto[]) {
    const ids = [...new Set(steps.map((s) => s.templateId).filter(Boolean))] as string[];
    if (steps.some((s) => s.type === 'email' && !s.templateId)) throw new BadRequestException('Email steps need a template');
    if (ids.length && (await this.prisma.emailTemplate.count({ where: { id: { in: ids }, tenantId } })) !== ids.length) {
      throw new BadRequestException('One or more templates do not exist');
    }
  }

  async enroll(tenantId: string, id: string, dto: D.EnrollDto) {
    const seq = await this.sequence(tenantId, id);
    if (seq.status !== 'active') throw new ConflictException('Sequence is paused');
    const steps = seq.steps as unknown as D.StepDto[];
    const contactIds = dto.contactIds ?? [];
    const leadIds = dto.leadIds ?? [];
    if (!contactIds.length && !leadIds.length) throw new BadRequestException('Select at least one contact or lead');

    const [contacts, leads, existing] = await Promise.all([
      this.prisma.contact.findMany({ where: { id: { in: contactIds }, tenantId }, select: { id: true } }),
      this.prisma.lead.findMany({ where: { id: { in: leadIds }, tenantId }, select: { id: true } }),
      this.prisma.sequenceEnrollment.findMany({ where: { sequenceId: id, tenantId, status: 'active' }, select: { contactId: true, leadId: true } }),
    ]);
    const taken = new Set(existing.map((e) => e.contactId ?? e.leadId));
    const nextRunAt = new Date(Date.now() + steps[0].dayOffset * 86_400_000);
    const data = [
      ...contacts.filter((c) => !taken.has(c.id)).map((c) => ({ tenantId, sequenceId: id, contactId: c.id, nextRunAt })),
      ...leads.filter((l) => !taken.has(l.id)).map((l) => ({ tenantId, sequenceId: id, leadId: l.id, nextRunAt })),
    ];
    if (data.length) await this.prisma.sequenceEnrollment.createMany({ data });
    return { enrolled: data.length, skipped: contacts.length + leads.length - data.length };
  }

  /** Executes every enrolment that is due. Safe to call concurrently: each row is claimed atomically. */
  async runDue(tenantId?: string) {
    const due = await this.prisma.sequenceEnrollment.findMany({
      where: { status: 'active', nextRunAt: { lte: new Date() }, sequence: { status: 'active' }, ...(tenantId ? { tenantId } : {}) },
      include: { sequence: true }, take: 200,
    });
    let executed = 0;
    for (const e of due) {
      const claimed = await this.prisma.sequenceEnrollment.updateMany({
        where: { id: e.id, currentStep: e.currentStep, status: 'active', nextRunAt: e.nextRunAt },
        data: { nextRunAt: null },
      });
      if (claimed.count !== 1) continue;
      const steps = e.sequence.steps as unknown as D.StepDto[];
      const step = steps[e.currentStep];
      try {
        if (step) await this.execStep(e.tenantId, e.contactId, e.leadId, step);
        executed++;
      } catch (err) {
        this.logger.warn(`sequence step failed (${e.id}): ${(err as Error).message}`);
      }
      const next = steps[e.currentStep + 1];
      await this.prisma.sequenceEnrollment.update({
        where: { id: e.id },
        data: next
          ? { currentStep: e.currentStep + 1, nextRunAt: new Date(Date.now() + next.dayOffset * 86_400_000) }
          : { currentStep: e.currentStep + 1, status: 'completed', nextRunAt: null },
      });
    }
    return { due: due.length, executed };
  }

  private async execStep(tenantId: string, contactId: string | null, leadId: string | null, step: D.StepDto) {
    const person = contactId
      ? await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } })
      : await this.prisma.lead.findFirst({ where: { id: leadId!, tenantId } });
    if (!person) return;
    const name = `${person.firstName} ${person.lastName}`;

    if (step.type === 'email') {
      const t = step.templateId ? await this.prisma.emailTemplate.findFirst({ where: { id: step.templateId, tenantId } }) : null;
      if (!t || !person.email) throw new Error('missing template or email address');
      const values = await this.mergeValues(tenantId, null, contactId, leadId);
      const subject = mergeTokens(t.subject, values);
      const html = mergeTokens(t.body, values, true);
      let delivery = 'logged';
      if (isOutboundDryRun()) delivery = 'dry-run';
      else if (this.email.isConfigured()) { await this.email.sendMail(person.email, subject, html); delivery = 'sent'; }
      await this.interactions.log(tenantId, null, { channel: 'email', direction: 'outbound', subject, body: html.replace(/<[^>]+>/g, ' ').slice(0, 2000), contactId: contactId ?? undefined, leadId: leadId ?? undefined, outcome: 'none' });
      this.logger.debug(`sequence email ${delivery}`);
    } else {
      await this.prisma.task.create({
        data: {
          tenantId, title: step.type === 'call' ? `Call ${name}` : `Follow up with ${name}`,
          description: step.note, priority: 'medium', contactId: contactId ?? undefined,
          dueDate: new Date(Date.now() + 86_400_000),
        },
      });
    }
  }

  // --------------------------------------------------------- dialer / calls

  /** Power-dialer queue: callable leads, highest score first, least recently called first. */
  async dialerQueue(tenantId: string, limit = 25) {
    const leads = await this.prisma.lead.findMany({
      where: { tenantId, phone: { not: null }, status: { notIn: ['unqualified', 'converted'] } },
      orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 200,
    });
    const last = await this.prisma.interaction.groupBy({
      by: ['leadId'], where: { tenantId, channel: 'call', leadId: { in: leads.map((l) => l.id) } }, _max: { occurredAt: true },
    });
    const lastMap = new Map(last.map((l) => [l.leadId, l._max.occurredAt]));
    return leads
      .map((l) => ({ id: l.id, name: `${l.firstName} ${l.lastName}`, company: l.company, phone: l.phone, score: l.score, status: l.status, lastCalledAt: lastMap.get(l.id) ?? null }))
      .sort((a, b) => (a.lastCalledAt ? a.lastCalledAt.getTime() : 0) - (b.lastCalledAt ? b.lastCalledAt.getTime() : 0) || (b.score ?? 0) - (a.score ?? 0))
      .slice(0, Math.min(limit, 100));
  }

  logCall(tenantId: string, userId: string, dto: D.LogCallDto) {
    return this.interactions.log(tenantId, userId, {
      channel: 'call', direction: dto.direction ?? 'outbound', subject: `Call (${dto.outcome.replace('_', ' ')})`,
      body: dto.notes, contactId: dto.contactId, leadId: dto.leadId, durationSec: dto.durationSec, outcome: dto.outcome,
    });
  }

  // --------------------------------------------------------------- meetings

  listMeetingTypes(tenantId: string) { return this.prisma.meetingType.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }); }

  async createMeetingType(tenantId: string, hostId: string, dto: D.MeetingTypeDto) {
    const base = slugify(dto.name);
    for (let i = 0; i < 5; i++) {
      try {
        return await this.prisma.meetingType.create({ data: { tenantId, hostId, name: dto.name, durationMin: dto.durationMin, slug: i ? `${base}-${i + 1}` : base } });
      } catch (e: any) { if (e?.code !== 'P2002') throw e; }
    }
    throw new ConflictException('Could not create a unique link');
  }

  /** Free slots for a host on a day (UTC working hours 09:00-17:00). */
  async slots(tenantId: string, meetingTypeId: string, date: string) {
    const type = await this.prisma.meetingType.findFirst({ where: { id: meetingTypeId, tenantId } });
    if (!type) throw new NotFoundException('Meeting type not found');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('date must be YYYY-MM-DD');
    const start = new Date(`${date}T${String(WORK_START_HOUR).padStart(2, '0')}:00:00Z`);
    const end = new Date(`${date}T${String(WORK_END_HOUR).padStart(2, '0')}:00:00Z`);
    if (Number.isNaN(start.getTime())) throw new BadRequestException('Invalid date');
    const busy = await this.prisma.meeting.findMany({ where: { tenantId, hostId: type.hostId, status: 'scheduled', startsAt: { lt: end }, endsAt: { gt: start } } });
    const out: string[] = [];
    for (let t = start.getTime(); t + type.durationMin * 60_000 <= end.getTime(); t += type.durationMin * 60_000) {
      const s = new Date(t), e = new Date(t + type.durationMin * 60_000);
      if (s > new Date() && !busy.some((m) => m.startsAt < e && m.endsAt > s)) out.push(s.toISOString());
    }
    return { hostId: type.hostId, durationMin: type.durationMin, slots: out };
  }

  listMeetings(tenantId: string, from?: string, to?: string) {
    return this.prisma.meeting.findMany({
      where: { tenantId, ...(from || to ? { startsAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) },
      orderBy: { startsAt: 'asc' }, take: 500,
    });
  }

  async book(tenantId: string, userId: string, dto: D.MeetingDto) {
    const type = dto.meetingTypeId ? await this.prisma.meetingType.findFirst({ where: { id: dto.meetingTypeId, tenantId } }) : null;
    if (dto.meetingTypeId && !type) throw new BadRequestException('Unknown meeting type');
    const hostId = dto.hostId ?? type?.hostId ?? userId;
    if (!(await this.prisma.user.count({ where: { id: hostId, tenantId } }))) throw new BadRequestException('Unknown host');
    if (dto.contactId && !(await this.prisma.contact.count({ where: { id: dto.contactId, tenantId } }))) throw new BadRequestException('Unknown contact');
    if (dto.leadId && !(await this.prisma.lead.count({ where: { id: dto.leadId, tenantId } }))) throw new BadRequestException('Unknown lead');

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(startsAt.getTime() + (dto.durationMin ?? type?.durationMin ?? 30) * 60_000);
    return this.prisma.$transaction(async (tx) => {
      const clash = await tx.meeting.count({ where: { tenantId, hostId, status: 'scheduled', startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
      if (clash) throw new ConflictException('The host already has a meeting at that time');
      return tx.meeting.create({ data: { tenantId, hostId, title: dto.title, meetingTypeId: dto.meetingTypeId, contactId: dto.contactId, leadId: dto.leadId, startsAt, endsAt, location: dto.location } });
    }, { isolationLevel: 'Serializable' });
  }

  async setMeetingStatus(tenantId: string, id: string, status: string) {
    const m = await this.prisma.meeting.findFirst({ where: { id, tenantId } });
    if (!m) throw new NotFoundException('Meeting not found');
    return this.prisma.meeting.update({ where: { id }, data: { status } });
  }
}
