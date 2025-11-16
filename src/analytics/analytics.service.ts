import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async getDashboardMetrics(tenantId: string) {
    const [contactsCount, leadsCount, opportunitiesCount, tasksCount, ticketsCount] = await Promise.all([
      this.prisma.contact.count({ where: { tenantId } }),
      this.prisma.lead.count({ where: { tenantId } }),
      this.prisma.opportunity.count({ where: { tenantId } }),
      this.prisma.task.count({ where: { tenantId } }),
      this.prisma.ticket.count({ where: { tenantId } }),
    ]);

    return {
      contacts: contactsCount,
      leads: leadsCount,
      opportunities: opportunitiesCount,
      tasks: tasksCount,
      tickets: ticketsCount,
    };
  }

  async getRevenueMetrics(tenantId: string) {
    const opportunities = await this.prisma.opportunity.findMany({
      where: { tenantId },
      select: { amount: true, stage: true, probability: true },
    });

    const totalRevenue = opportunities.reduce((sum, opp) => sum + (Number(opp.amount) || 0), 0);
    const weightedRevenue = opportunities.reduce((sum, opp) => 
      sum + (Number(opp.amount) || 0) * ((opp.probability || 0) / 100), 0);

    return {
      totalRevenue,
      weightedRevenue,
      opportunityCount: opportunities.length,
    };
  }

  async getLeadConversionMetrics(tenantId: string) {
    const leads = await this.prisma.lead.groupBy({
      by: ['status'],
      where: { tenantId },
      _count: true,
    });

    return leads.reduce((acc, lead) => {
      acc[lead.status] = lead._count;
      return acc;
    }, {} as Record<string, number>);
  }
}