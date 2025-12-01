import { Injectable } from '@nestjs/common';
import { Lead } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class LeadsRepository extends PrismaBaseRepository<Lead> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Lead');
  }

  protected getModel() {
    return this.prisma.lead;
  }

  /**
   * Find leads by status
   */
  async findByStatus(tenantId: string, status: string): Promise<Lead[]> {
    return this.findAll(tenantId, {
      where: { status },
    });
  }

  /**
   * Find leads by assignee
   */
  async findByAssignee(tenantId: string, assignedTo: string): Promise<Lead[]> {
    return this.findAll(tenantId, {
      where: { assignedTo },
    });
  }

  /**
   * Find leads by lead source
   */
  async findByLeadSource(tenantId: string, leadSource: string): Promise<Lead[]> {
    return this.findAll(tenantId, {
      where: { leadSource },
    });
  }

  /**
   * Update lead score
   */
  async updateScore(tenantId: string, id: string, score: number): Promise<Lead> {
    return this.update(tenantId, id, { score });
  }
}
