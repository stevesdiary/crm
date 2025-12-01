import { Injectable } from '@nestjs/common';
import { Ticket } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class TicketsRepository extends PrismaBaseRepository<Ticket> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Ticket');
  }

  protected getModel() {
    return this.prisma.ticket;
  }

  /**
   * Find tickets by status
   */
  async findByStatus(tenantId: string, status: string): Promise<Ticket[]> {
    return this.findAll(tenantId, {
      where: { status },
    });
  }

  /**
   * Find tickets by priority
   */
  async findByPriority(tenantId: string, priority: string): Promise<Ticket[]> {
    return this.findAll(tenantId, {
      where: { priority },
    });
  }

  /**
   * Find tickets by assignee
   */
  async findByAssignee(tenantId: string, assignedTo: string): Promise<Ticket[]> {
    return this.findAll(tenantId, {
      where: { assignedTo },
    });
  }
}
