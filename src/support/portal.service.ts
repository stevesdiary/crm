import { EventsService } from '../events/events.service';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SlaService } from '../tickets/sla.service';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class PortalTicketDto {
  @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @IsString() @MinLength(1) @MaxLength(5000) description!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  /** honeypot: real users leave it empty */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}
export class PortalReplyDto {
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}

/** Public, unauthenticated self-service. Exposes whitelisted fields only. */
@Injectable()
export class PortalService {
  constructor(private readonly prisma: PrismaService, private readonly sla: SlaService, private readonly events: EventsService) {}

  private async tenant(domain: string) {
    const t = await this.prisma.tenant.findUnique({ where: { domain: domain.toLowerCase() }, select: { id: true, name: true, status: true } });
    if (!t || t.status !== 'active') throw new NotFoundException('Not found');
    return t;
  }

  async listArticles(domain: string, search?: string) {
    const t = await this.tenant(domain);
    const rows = await this.prisma.kbArticle.findMany({
      where: { tenantId: t.id, published: true, ...(search ? { OR: [{ title: { contains: search.slice(0, 100), mode: 'insensitive' } }, { body: { contains: search.slice(0, 100), mode: 'insensitive' } }] } : {}) },
      orderBy: [{ helpful: 'desc' }, { updatedAt: 'desc' }], take: 100,
      select: { title: true, slug: true, category: true, body: true, updatedAt: true },
    });
    return { company: t.name, articles: rows.map(({ body, ...r }) => ({ ...r, excerpt: body.slice(0, 180) })) };
  }

  async article(domain: string, slug: string) {
    const t = await this.tenant(domain);
    const a = await this.prisma.kbArticle.findFirst({ where: { tenantId: t.id, slug, published: true }, select: { id: true, title: true, slug: true, category: true, body: true, updatedAt: true } });
    if (!a) throw new NotFoundException('Not found');
    await this.prisma.kbArticle.update({ where: { id: a.id }, data: { views: { increment: 1 } } });
    const { id, ...out } = a;
    return out;
  }

  async markHelpful(domain: string, slug: string) {
    const t = await this.tenant(domain);
    const r = await this.prisma.kbArticle.updateMany({ where: { tenantId: t.id, slug, published: true }, data: { helpful: { increment: 1 } } });
    if (!r.count) throw new NotFoundException('Not found');
    return { ok: true };
  }

  async submitTicket(domain: string, dto: PortalTicketDto) {
    if (dto.website) return { reference: null }; // bot: pretend success, store nothing
    const t = await this.tenant(domain);
    const contact = await this.prisma.contact.findFirst({ where: { tenantId: t.id, email: dto.email }, select: { id: true } });
    const { randomBytes } = await import('crypto');
    const ticket = await this.prisma.ticket.create({
      data: {
        tenantId: t.id, subject: dto.subject, description: dto.name ? `From ${dto.name}\n\n${dto.description}` : dto.description,
        channel: 'portal', requesterEmail: dto.email, contactId: contact?.id, priority: 'medium',
        portalToken: randomBytes(32).toString('hex'), ...(await this.sla.deadlines(t.id, 'medium')),
      },
      select: { id: true, portalToken: true },
    });
    this.events.emit(t.id, 'ticket.created', { id: ticket.id, subject: dto.subject, priority: 'medium', status: 'open', channel: 'portal', contactId: contact?.id ?? null, assignedTo: null, requesterEmail: dto.email });
    return { reference: ticket.portalToken };
  }

  private async byToken(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new NotFoundException('Not found');
    const t = await this.prisma.ticket.findUnique({ where: { portalToken: token } });
    if (!t) throw new NotFoundException('Not found');
    return t;
  }

  async viewTicket(token: string) {
    const t = await this.byToken(token);
    const comments = await this.prisma.ticketComment.findMany({ where: { ticketId: t.id, isInternal: false }, orderBy: { createdAt: 'asc' }, select: { authorType: true, body: true, createdAt: true } });
    return { subject: t.subject, status: t.status, priority: t.priority, createdAt: t.createdAt, resolvedAt: t.resolvedAt, comments };
  }

  async reply(token: string, dto: PortalReplyDto) {
    const t = await this.byToken(token);
    if (t.status === 'closed') throw new ForbiddenException('This ticket is closed. Please open a new request.');
    await this.prisma.$transaction([
      this.prisma.ticketComment.create({ data: { tenantId: t.tenantId, ticketId: t.id, authorType: 'customer', body: dto.body, isInternal: false } }),
      ...(t.status === 'resolved' || t.status === 'pending' ? [this.prisma.ticket.update({ where: { id: t.id }, data: { status: 'open', resolvedAt: null } })] : []),
    ]);
    return { ok: true };
  }
}
