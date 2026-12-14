import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PipelineService } from '../pipeline/pipeline.service';
import { LeadsRepository } from './leads.repository';
import { EventsService } from '../events/events.service';

@Injectable()
export class LeadsService {
  constructor(
    private readonly leadsRepository: LeadsRepository,
    private readonly events: EventsService,
    private readonly prisma: PrismaService,
    private readonly pipeline: PipelineService,
  ) {}

  async create(tenantId: string, data: any) {
    const lead = await this.leadsRepository.create(tenantId, data);
    this.events.emit(tenantId, 'lead.created', { id: lead.id, firstName: lead.firstName, lastName: lead.lastName, email: lead.email, company: lead.company, leadSource: lead.leadSource, status: lead.status });
    return lead;
  }

  async findAll(tenantId: string) {
    return this.leadsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.leadsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.leadsRepository.update(tenantId, id, data);
  }

  async remove(tenantId: string, id: string) {
    return this.leadsRepository.delete(tenantId, id);
  }

  async findByStatus(tenantId: string, status: string) {
    return this.leadsRepository.findByStatus(tenantId, status);
  }

  async findByAssignee(tenantId: string, assignedTo: string) {
    return this.leadsRepository.findByAssignee(tenantId, assignedTo);
  }

  async updateScore(tenantId: string, id: string, score: number) {
    return this.leadsRepository.updateScore(tenantId, id, score);
  }

  /**
   * Turns a lead into a contact (re-using an existing contact with the same email),
   * optionally opens a deal, moves the lead's history across and marks it converted.
   */
  async convert(tenantId: string, userId: string, id: string, opts: { createDeal?: boolean; dealName?: string; dealAmount?: number }) {
    const lead = await this.prisma.lead.findFirst({ where: { id, tenantId } });
    if (!lead) throw new NotFoundException('Lead not found');
    if (lead.convertedAt) throw new ConflictException('This lead has already been converted');

    const stages = opts.createDeal ? await this.pipeline.getStages(tenantId) : [];
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = lead.email
        ? await tx.contact.findFirst({ where: { tenantId, email: { equals: lead.email, mode: 'insensitive' } } })
        : null;
      const contact = existing ?? (await tx.contact.create({
        data: {
          tenantId, firstName: lead.firstName, lastName: lead.lastName, email: lead.email, phone: lead.phone,
          company: lead.company, jobTitle: lead.jobTitle, leadSource: lead.leadSource ?? undefined,
          customFields: lead.customFields ?? undefined,
        },
      }));

      let opportunity = null;
      if (opts.createDeal && stages.length) {
        const stage = stages[0];
        opportunity = await tx.opportunity.create({
          data: {
            tenantId, name: opts.dealName?.trim() || `${lead.company || `${lead.firstName} ${lead.lastName}`} deal`,
            amount: opts.dealAmount ?? null, stage: stage.name, probability: stage.probability,
            contactId: contact.id, assignedTo: lead.assignedTo ?? userId,
          },
        });
        await tx.stageHistory.create({ data: { tenantId, opportunityId: opportunity.id, fromStage: null, toStage: stage.name, changedBy: userId } });
      }

      await tx.interaction.updateMany({ where: { tenantId, leadId: id, contactId: null }, data: { contactId: contact.id } });
      await tx.sequenceEnrollment.updateMany({ where: { tenantId, leadId: id, status: 'active' }, data: { status: 'stopped', nextRunAt: null } });
      const updated = await tx.lead.update({ where: { id }, data: { status: 'converted', convertedAt: new Date(), convertedContactId: contact.id } });
      return { lead: updated, contact, opportunity, existingContact: !!existing };
    });

    this.events.emit(tenantId, 'lead.converted', {
      id, contactId: result.contact.id, firstName: lead.firstName, lastName: lead.lastName, email: lead.email, company: lead.company,
    });
    return result;
  }

  /** Where leads come from and how many of each source converted. */
  async sourceSummary(tenantId: string) {
    const [all, converted] = await Promise.all([
      this.prisma.lead.groupBy({ by: ['leadSource'], where: { tenantId }, _count: { _all: true } }),
      this.prisma.lead.groupBy({ by: ['leadSource'], where: { tenantId, convertedAt: { not: null } }, _count: { _all: true } }),
    ]);
    const convertedBy = new Map(converted.map((c) => [c.leadSource ?? 'unknown', c._count._all]));
    return all
      .map((a) => {
        const source = a.leadSource ?? 'unknown';
        const total = a._count._all;
        const won = convertedBy.get(source) ?? 0;
        return { source, total, converted: won, conversionRate: total ? Math.round((won / total) * 1000) / 10 : 0 };
      })
      .sort((x, y) => y.total - x.total);
  }
}
