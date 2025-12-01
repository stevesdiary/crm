import { Injectable } from '@nestjs/common';
import { Opportunity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class OpportunitiesRepository extends PrismaBaseRepository<Opportunity> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Opportunity');
  }

  protected getModel() {
    return this.prisma.opportunity;
  }

  /**
   * Find opportunities by stage
   */
  async findByStage(tenantId: string, stage: string): Promise<Opportunity[]> {
    return this.findAll(tenantId, {
      where: { stage },
    });
  }

  /**
   * Find opportunities by contact
   */
  async findByContact(tenantId: string, contactId: string): Promise<Opportunity[]> {
    return this.findAll(tenantId, {
      where: { contactId },
    });
  }

  /**
   * Find opportunities by assignee
   */
  async findByAssignee(tenantId: string, assignedTo: string): Promise<Opportunity[]> {
    return this.findAll(tenantId, {
      where: { assignedTo },
    });
  }

  /**
   * Get total value of opportunities
   */
  async getTotalValue(tenantId: string): Promise<number> {
    const model = this.getModel();
    const result = await model.aggregate({
      where: { tenantId },
      _sum: {
        amount: true,
      },
    });
    return Number(result._sum.amount) || 0;
  }
}
