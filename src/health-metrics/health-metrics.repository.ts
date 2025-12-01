import { Injectable } from '@nestjs/common';
import { HealthMetric, HealthMetricStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class HealthMetricsRepository extends PrismaBaseRepository<HealthMetric> {
  constructor(prisma: PrismaService) {
    super(prisma, 'HealthMetric');
  }

  protected getModel() {
    return this.prisma.healthMetric;
  }

  /**
   * Find health metrics by contact
   */
  async findByContact(tenantId: string, contactId: string): Promise<HealthMetric[]> {
    return this.findAll(tenantId, {
      where: { contactId },
    });
  }

  /**
   * Find health metrics by status
   */
  async findByStatus(
    tenantId: string,
    status: HealthMetricStatus,
  ): Promise<HealthMetric[]> {
    return this.findAll(tenantId, {
      where: { status },
    });
  }

  /**
   * Find at-risk contacts
   */
  async findAtRisk(tenantId: string): Promise<HealthMetric[]> {
    const model = this.getModel();
    return await model.findMany({
      where: {
        tenantId,
        status: {
          in: [HealthMetricStatus.at_risk, HealthMetricStatus.critical],
        },
      },
      orderBy: { score: 'asc' },
    });
  }
}
