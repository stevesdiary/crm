import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { EmailService } from '../email/email.service';
import { escapeHtml, isOutboundDryRun } from '../common/utils';
import { PrismaService } from '../prisma/prisma.service';
import { LogInteractionDto, SendEmailDto } from './omnichannel.dto';

@Injectable()
export class InteractionsService {
  private readonly logger = new Logger(InteractionsService.name);

  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  /**
   * One-to-one email from a person to a contact or lead, recorded on their timeline.
   * Honours OUTBOUND_DRY_RUN (nothing leaves the server) and says plainly when SMTP is missing.
   * Replies go to the sender's own address; the body is sent as plain, escaped text.
   */
  async sendEmail(tenantId: string, user: { id: string; email: string }, dto: SendEmailDto) {
    if (!!dto.contactId === !!dto.leadId) throw new BadRequestException('Choose either a contact or a lead');
    const person = dto.contactId
      ? await this.prisma.contact.findFirst({ where: { id: dto.contactId, tenantId }, select: { email: true, firstName: true } })
      : await this.prisma.lead.findFirst({ where: { id: dto.leadId, tenantId }, select: { email: true, firstName: true } });
    if (!person) throw new NotFoundException(dto.contactId ? 'Contact not found' : 'Lead not found');
    if (!person.email) throw new BadRequestException('That person has no email address');

    const dryRun = isOutboundDryRun();
    if (!dryRun && !this.email.isConfigured()) throw new ServiceUnavailableException('Email is not set up on this server yet');

    let status: 'sent' | 'failed' = 'sent';
    if (!dryRun) {
      try {
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(dto.body)}</div>`;
        await this.email.sendMail(person.email, dto.subject, html, dto.body, user.email);
      } catch (e) {
        status = 'failed';
        this.logger.error(`Email to a ${dto.contactId ? 'contact' : 'lead'} failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    const interaction = await this.prisma.interaction.create({
      data: {
        tenantId, userId: user.id, channel: 'email', direction: 'outbound', subject: dto.subject, body: dto.body,
        contactId: dto.contactId, leadId: dto.leadId, outcome: 'none', occurredAt: new Date(), metadata: { status, dryRun },
      },
    });
    if (status === 'failed') throw new BadGatewayException('The email could not be sent. It was saved on the timeline as failed.');
    return { ...interaction, delivery: dryRun ? 'dry_run' : 'sent' };
  }

  async log(tenantId: string, userId: string | null, dto: LogInteractionDto) {
    if (!dto.contactId && !dto.leadId && !dto.ticketId) {
      throw new BadRequestException('Provide a contactId, leadId or ticketId');
    }
    await this.assertOwned(tenantId, dto);
    const interaction = await this.prisma.interaction.create({
      data: {
        tenantId, userId,
        channel: dto.channel, direction: dto.direction ?? 'outbound',
        subject: dto.subject, body: dto.body,
        contactId: dto.contactId, leadId: dto.leadId, ticketId: dto.ticketId,
        durationSec: dto.durationSec, outcome: dto.outcome,
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
      },
    });
    // A connected outbound call/reply on a brand-new lead moves it forward
    if (dto.leadId && dto.direction !== 'inbound' && (dto.outcome === 'connected' || dto.outcome === 'replied')) {
      await this.prisma.lead.updateMany({ where: { id: dto.leadId, tenantId, status: 'new' }, data: { status: 'contacted' } });
    }
    return interaction;
  }

  list(tenantId: string, q: { contactId?: string; leadId?: string; ticketId?: string; channel?: string; take?: number }) {
    return this.prisma.interaction.findMany({
      where: {
        tenantId,
        ...(q.contactId ? { contactId: q.contactId } : {}),
        ...(q.leadId ? { leadId: q.leadId } : {}),
        ...(q.ticketId ? { ticketId: q.ticketId } : {}),
        ...(q.channel ? { channel: q.channel } : {}),
      },
      orderBy: { occurredAt: 'desc' },
      take: Math.min(q.take ?? 100, 500),
    });
  }

  /** One chronological feed per contact: interactions, tickets, meetings and activity records. */
  async contactTimeline(tenantId: string, contactId: string) {
    const [interactions, tickets, meetings, activities] = await Promise.all([
      this.prisma.interaction.findMany({ where: { tenantId, contactId }, orderBy: { occurredAt: 'desc' }, take: 200 }),
      this.prisma.ticket.findMany({ where: { tenantId, contactId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.meeting.findMany({ where: { tenantId, contactId }, orderBy: { startsAt: 'desc' }, take: 50 }),
      this.prisma.activity.findMany({ where: { tenantId, entityType: 'contact', entityId: contactId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    const items = [
      ...interactions.map((i) => ({ kind: 'interaction', channel: i.channel, direction: i.direction, title: i.subject ?? `${i.channel} ${i.direction}`, body: i.body, outcome: i.outcome, at: i.occurredAt, id: i.id })),
      ...tickets.map((t) => ({ kind: 'ticket', channel: t.channel, direction: 'inbound', title: `Ticket: ${t.subject}`, body: t.description, outcome: t.status, at: t.createdAt, id: t.id })),
      ...meetings.map((m) => ({ kind: 'meeting', channel: 'meeting', direction: 'outbound', title: m.title, body: m.location, outcome: m.status, at: m.startsAt, id: m.id })),
      ...activities.map((a) => ({ kind: 'activity', channel: 'note', direction: 'outbound', title: a.type, body: a.description, outcome: null, at: a.createdAt, id: a.id })),
    ];
    return items.sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  async stats(tenantId: string, days = 30) {
    const since = new Date(Date.now() - days * 86_400_000);
    const [byChannel, calls] = await Promise.all([
      this.prisma.interaction.groupBy({ by: ['channel', 'direction'], where: { tenantId, occurredAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.interaction.aggregate({ where: { tenantId, channel: 'call', occurredAt: { gte: since }, durationSec: { not: null } }, _avg: { durationSec: true }, _count: { _all: true } }),
    ]);
    const channels: Record<string, { inbound: number; outbound: number; total: number }> = {};
    for (const r of byChannel) {
      const c = (channels[r.channel] ??= { inbound: 0, outbound: 0, total: 0 });
      c[r.direction as 'inbound' | 'outbound'] += r._count._all;
      c.total += r._count._all;
    }
    return { days, channels, calls: { count: calls._count._all, avgDurationSec: Math.round(calls._avg.durationSec ?? 0) } };
  }

  private async assertOwned(tenantId: string, dto: LogInteractionDto) {
    const checks: Promise<unknown>[] = [];
    if (dto.contactId) checks.push(this.prisma.contact.count({ where: { id: dto.contactId, tenantId } }).then((n) => n || Promise.reject(new BadRequestException('Unknown contact'))));
    if (dto.leadId) checks.push(this.prisma.lead.count({ where: { id: dto.leadId, tenantId } }).then((n) => n || Promise.reject(new BadRequestException('Unknown lead'))));
    if (dto.ticketId) checks.push(this.prisma.ticket.count({ where: { id: dto.ticketId, tenantId } }).then((n) => n || Promise.reject(new BadRequestException('Unknown ticket'))));
    await Promise.all(checks);
  }
}
