import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { HealthMetricStatus } from '@prisma/client';

@Injectable()
export class HealthMetricsService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, data: {
    score: number;
    factors: any;
    status: HealthMetricStatus;
    churnProbability?: number;
    contactId: string;
  }) {
    return this.prisma.healthMetric.create({
      data: { ...data, tenantId },
      include: { contact: true },
    });
  }

  async findAll(tenantId: string) {
    return this.prisma.healthMetric.findMany({
      where: { tenantId },
      include: { contact: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    return this.prisma.healthMetric.findFirst({
      where: { id, tenantId },
      include: { contact: true },
    });
  }

  async update(tenantId: string, id: string, data: any) {
    return this.prisma.healthMetric.updateMany({
      where: { id, tenantId },
      data,
    });
  }
}