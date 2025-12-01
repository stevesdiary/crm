import { Injectable } from '@nestjs/common';
import { Task } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class TasksRepository extends PrismaBaseRepository<Task> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Task');
  }

  protected getModel() {
    return this.prisma.task;
  }

  /**
   * Find tasks by status
   */
  async findByStatus(tenantId: string, status: string): Promise<Task[]> {
    return this.findAll(tenantId, {
      where: { status },
    });
  }

  /**
   * Find tasks by assignee
   */
  async findByAssignee(tenantId: string, assignedTo: string): Promise<Task[]> {
    return this.findAll(tenantId, {
      where: { assignedTo },
    });
  }

  /**
   * Find tasks by contact
   */
  async findByContact(tenantId: string, contactId: string): Promise<Task[]> {
    return this.findAll(tenantId, {
      where: { contactId },
    });
  }

  /**
   * Find overdue tasks
   */
  async findOverdue(tenantId: string): Promise<Task[]> {
    const model = this.getModel();
    return await model.findMany({
      where: {
        tenantId,
        dueDate: {
          lt: new Date(),
        },
        status: {
          not: 'completed',
        },
      },
      orderBy: { dueDate: 'asc' },
    });
  }
}
