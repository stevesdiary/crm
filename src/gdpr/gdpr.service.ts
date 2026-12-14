import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type SubjectType = 'contacts' | 'leads';
export const SUBJECT_TYPES: SubjectType[] = ['contacts', 'leads'];

/**
 * Data-subject requests: find, export, anonymise and erase everything the CRM
 * holds about one contact or lead. Every query is scoped to the tenant.
 *
 * Anonymise keeps the record (and business history such as deal values) but
 * removes who it was about. Erase removes the person and every free-text record
 * that mentions them; commercial records (deals, quotes, orders, tickets, work
 * orders) are kept for accounting but detached from the person.
 */
@Injectable()
export class GdprService {
  constructor(private readonly prisma: PrismaService) {}

  async search(tenantId: string, email: string) {
    const where = { tenantId, email: { equals: email.trim(), mode: 'insensitive' as const } };
    const select = { id: true, firstName: true, lastName: true, email: true, company: true, createdAt: true };
    const [contacts, leads] = await Promise.all([
      this.prisma.contact.findMany({ where, select: { ...select, anonymizedAt: true }, take: 50 }),
      this.prisma.lead.findMany({ where, select, take: 50 }),
    ]);
    return { contacts, leads };
  }

  private async subject(tenantId: string, type: SubjectType, id: string) {
    const row = type === 'contacts'
      ? await this.prisma.contact.findFirst({ where: { id, tenantId } })
      : await this.prisma.lead.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Record not found');
    return row;
  }

  /** `contactId` or `leadId` filter shared by the related tables */
  private link(type: SubjectType, id: string, tenantId: string) {
    return type === 'contacts' ? { contactId: id, tenantId } : { leadId: id, tenantId };
  }

  async export(tenantId: string, type: SubjectType, id: string) {
    const subject = await this.subject(tenantId, type, id);
    const l = this.link(type, id, tenantId);
    const [interactions, meetings, enrollments] = await Promise.all([
      this.prisma.interaction.findMany({ where: l, orderBy: { createdAt: 'asc' } }),
      this.prisma.meeting.findMany({ where: l }),
      this.prisma.sequenceEnrollment.findMany({ where: l }),
    ]);
    const bundle: Record<string, unknown> = { exportedAt: new Date().toISOString(), subjectType: type, subject, interactions, meetings, sequenceEnrollments: enrollments };
    if (type === 'contacts') {
      const c = { contactId: id, tenantId };
      Object.assign(bundle, {
        opportunities: await this.prisma.opportunity.findMany({ where: c }),
        tasks: await this.prisma.task.findMany({ where: c }),
        tickets: await this.prisma.ticket.findMany({ where: c, include: { comments: { where: { isInternal: false } } } }),
        quotes: await this.prisma.quote.findMany({ where: c, include: { items: true } }),
        orders: await this.prisma.order.findMany({ where: c }),
        workOrders: await this.prisma.workOrder.findMany({ where: c }),
        campaignRecipients: await this.prisma.campaignRecipient.findMany({ where: c, select: { campaignId: true, address: true, status: true, openedAt: true, clickedAt: true, convertedAt: true } }),
        healthMetrics: await this.prisma.healthMetric.findMany({ where: c }),
      });
    }
    return bundle;
  }

  async anonymize(tenantId: string, type: SubjectType, id: string) {
    const subject = await this.subject(tenantId, type, id);
    if (type === 'contacts' && (subject as { anonymizedAt?: Date | null }).anonymizedAt) {
      throw new BadRequestException('This contact is already anonymised');
    }
    const l = this.link(type, id, tenantId);
    const scrubbed = { firstName: 'Anonymised', lastName: type === 'contacts' ? 'Contact' : 'Lead', email: null, phone: null, company: null, jobTitle: null, customFields: Prisma.DbNull };
    await this.prisma.$transaction(async (tx) => {
      if (type === 'contacts') {
        await tx.contact.update({ where: { id }, data: { ...scrubbed, tags: Prisma.DbNull, anonymizedAt: new Date() } });
        await tx.campaignRecipient.updateMany({ where: { contactId: id, tenantId }, data: { address: null } });
        await tx.ticket.updateMany({ where: { contactId: id, tenantId }, data: { requesterEmail: null } });
      } else {
        await tx.lead.update({ where: { id }, data: scrubbed });
      }
      await tx.interaction.updateMany({ where: l, data: { subject: null, body: null, metadata: Prisma.DbNull } });
      await tx.sequenceEnrollment.updateMany({ where: l, data: { status: 'stopped', nextRunAt: null } });
    });
    return { anonymized: true, subjectType: type, id };
  }

  async erase(tenantId: string, type: SubjectType, id: string) {
    await this.subject(tenantId, type, id);
    const l = this.link(type, id, tenantId);
    const detach = { contactId: null };
    await this.prisma.$transaction(async (tx) => {
      await tx.interaction.deleteMany({ where: l });
      await tx.meeting.deleteMany({ where: l });
      await tx.sequenceEnrollment.deleteMany({ where: l });
      if (type === 'contacts') {
        const c = { contactId: id, tenantId };
        await tx.campaignRecipient.deleteMany({ where: c });
        await tx.healthMetric.deleteMany({ where: c });
        await tx.opportunity.updateMany({ where: c, data: detach });
        await tx.task.updateMany({ where: c, data: detach });
        await tx.ticket.updateMany({ where: c, data: { ...detach, requesterEmail: null } });
        await tx.quote.updateMany({ where: c, data: detach });
        await tx.order.updateMany({ where: c, data: detach });
        await tx.workOrder.updateMany({ where: c, data: detach });
        await tx.contact.delete({ where: { id } });
      } else {
        await tx.lead.delete({ where: { id } });
      }
    });
    return { erased: true, subjectType: type, id };
  }
}
