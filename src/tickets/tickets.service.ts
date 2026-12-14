import { EventsService } from '../events/events.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { TicketsRepository } from './tickets.repository';
import { SlaService } from './sla.service';
import { CommentDto, CreateTicketDto, UpdateTicketDto } from './tickets.dto';

@Injectable()
export class TicketsService {
  constructor(
    private readonly ticketsRepository: TicketsRepository,
    private readonly prisma: PrismaService,
    private readonly sla: SlaService,
    private readonly integrations: IntegrationsService,
    private readonly events: EventsService,
  ) {}

  private ticketPayload(t: { id: string; subject: string; priority: string; status: string; channel: string; contactId: string | null; assignedTo: string | null; requesterEmail: string | null }) {
    return { id: t.id, subject: t.subject, priority: t.priority, status: t.status, channel: t.channel, contactId: t.contactId, assignedTo: t.assignedTo, requesterEmail: t.requesterEmail };
  }

  private withSla<T extends { status: string; firstResponseDueAt: Date | null; resolutionDueAt: Date | null; firstRespondedAt: Date | null; resolvedAt: Date | null }>(t: T) {
    const { portalToken, ...safe } = t as any;
    return { ...safe, sla: this.sla.state(t) } as Omit<T, 'portalToken'> & { sla: ReturnType<SlaService['state']> };
  }

  private async assertRefs(tenantId: string, dto: { contactId?: string; assignedTo?: string }) {
    if (dto.contactId && !(await this.prisma.contact.count({ where: { id: dto.contactId, tenantId } }))) throw new BadRequestException('Unknown contact');
    if (dto.assignedTo && !(await this.prisma.user.count({ where: { id: dto.assignedTo, tenantId } }))) throw new BadRequestException('Unknown assignee');
  }

  async create(tenantId: string, dto: CreateTicketDto) {
    await this.assertRefs(tenantId, dto);
    const priority = dto.priority ?? 'medium';
    const ticket = await this.prisma.ticket.create({
      data: {
        tenantId, subject: dto.subject, description: dto.description, priority,
        category: dto.category, channel: dto.channel ?? 'web', contactId: dto.contactId,
        assignedTo: dto.assignedTo, requesterEmail: dto.requesterEmail,
        portalToken: randomBytes(32).toString('hex'),
        ...(await this.sla.deadlines(tenantId, priority)),
      },
    });
    if (priority === 'urgent') void this.integrations.notify(tenantId, `Urgent ticket: ${ticket.subject}`);
    this.events.emit(tenantId, 'ticket.created', this.ticketPayload(ticket));
    return this.withSla(ticket);
  }

  async findAll(tenantId: string, q: { status?: string; priority?: string; assignedTo?: string; search?: string; breached?: boolean } = {}) {
    const rows = await this.prisma.ticket.findMany({
      where: {
        tenantId,
        ...(q.status ? { status: q.status } : {}), ...(q.priority ? { priority: q.priority } : {}),
        ...(q.assignedTo ? { assignedTo: q.assignedTo } : {}),
        ...(q.search ? { OR: [{ subject: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { createdAt: 'desc' }, take: 500,
    });
    const out = rows.map((t) => this.withSla(t));
    return q.breached ? out.filter((t) => t.sla.state === 'breached') : out;
  }

  async findOne(tenantId: string, id: string) {
    const t = await this.prisma.ticket.findFirst({ where: { id, tenantId }, include: { comments: { orderBy: { createdAt: 'asc' } } } });
    if (!t) throw new NotFoundException('Ticket not found');
    return this.withSla(t);
  }

  async update(tenantId: string, id: string, dto: UpdateTicketDto) {
    const existing = await this.prisma.ticket.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Ticket not found');
    await this.assertRefs(tenantId, dto);

    const data: Record<string, unknown> = { ...dto };
    if (dto.status && dto.status !== existing.status) {
      const closing = ['resolved', 'closed'].includes(dto.status);
      data.resolvedAt = closing ? existing.resolvedAt ?? new Date() : null; // reopening clears it
    }
    if (dto.priority && dto.priority !== existing.priority && !existing.resolvedAt) {
      Object.assign(data, await this.sla.deadlines(tenantId, dto.priority, existing.createdAt));
    }
    const saved = await this.prisma.ticket.update({ where: { id }, data });
    if (dto.status && dto.status !== existing.status && ['resolved', 'closed'].includes(dto.status) && !['resolved', 'closed'].includes(existing.status)) {
      this.events.emit(tenantId, 'ticket.resolved', this.ticketPayload(saved));
    }
    return this.withSla(saved);
  }

  async remove(tenantId: string, id: string) {
    const existing = await this.prisma.ticket.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Ticket not found');
    await this.prisma.ticket.delete({ where: { id } });
    return { deleted: true };
  }

  async addComment(tenantId: string, id: string, userId: string, dto: CommentDto) {
    const t = await this.prisma.ticket.findFirst({ where: { id, tenantId } });
    if (!t) throw new NotFoundException('Ticket not found');
    const isInternal = !!dto.isInternal;
    const [comment] = await this.prisma.$transaction([
      this.prisma.ticketComment.create({ data: { tenantId, ticketId: id, authorType: 'agent', authorId: userId, body: dto.body, isInternal } }),
      // The first public agent reply stops the first-response clock
      ...(!isInternal && !t.firstRespondedAt ? [this.prisma.ticket.update({ where: { id }, data: { firstRespondedAt: new Date() } })] : []),
    ]);
    return comment;
  }

  async slaSummary(tenantId: string) {
    const open = await this.prisma.ticket.findMany({ where: { tenantId, status: { in: ['open', 'pending'] } } });
    const counts = { ok: 0, at_risk: 0, breached: 0, none: 0 } as Record<string, number>;
    for (const t of open) { const s = this.sla.state(t).state; counts[s === 'met' ? 'ok' : s] += 1; }
    const responded = await this.prisma.ticket.findMany({ where: { tenantId, firstRespondedAt: { not: null } }, select: { createdAt: true, firstRespondedAt: true }, take: 500, orderBy: { createdAt: 'desc' } });
    const avg = responded.length ? responded.reduce((a, t) => a + (t.firstRespondedAt!.getTime() - t.createdAt.getTime()), 0) / responded.length / 60_000 : null;
    return { openTickets: open.length, ...counts, avgFirstResponseMins: avg === null ? null : Math.round(avg) };
  }

  // ---- legacy repository-backed helpers kept for existing callers
  findByStatus(tenantId: string, status: string) { return this.ticketsRepository.findByStatus(tenantId, status); }
  findByPriority(tenantId: string, priority: string) { return this.ticketsRepository.findByPriority(tenantId, priority); }
  findByAssignee(tenantId: string, assignedTo: string) { return this.ticketsRepository.findByAssignee(tenantId, assignedTo); }
}
