import { Injectable } from '@nestjs/common';
import { Activity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class ActivitiesRepository extends PrismaBaseRepository<Activity> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Activity');
  }

  protected getModel() {
    return this.prisma.activity;
  }

  /**
   * Find activities by entity
   */
  async findByEntity(
    tenantId: string,
    entityType: string,
    entityId: string,
  ): Promise<Activity[]> {
    return this.findAll(tenantId, {
      where: { entityType, entityId },
    });
  }

  /**
   * Find activities by user
   */
  async findByUser(tenantId: string, userId: string): Promise<Activity[]> {
    return this.findAll(tenantId, {
      where: { userId },
    });
  }

  /**
   * Find activities by type
   */
  async findByType(tenantId: string, type: string): Promise<Activity[]> {
    return this.findAll(tenantId, {
      where: { type },
    });
  }
}
