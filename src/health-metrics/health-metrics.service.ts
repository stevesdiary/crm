import { Injectable } from '@nestjs/common';
import { HealthMetricStatus } from '@prisma/client';
import { HealthMetricsRepository } from './health-metrics.repository';

@Injectable()
export class HealthMetricsService {
  constructor(private readonly healthMetricsRepository: HealthMetricsRepository) {}

  async create(tenantId: string, data: {
    score: number;
    factors: any;
    status: HealthMetricStatus;
    churnProbability?: number;
    contactId: string;
  }) {
    return this.healthMetricsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.healthMetricsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.healthMetricsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.healthMetricsRepository.update(tenantId, id, data);
  }

  async findByContact(tenantId: string, contactId: string) {
    return this.healthMetricsRepository.findByContact(tenantId, contactId);
  }

  async findByStatus(tenantId: string, status: HealthMetricStatus) {
    return this.healthMetricsRepository.findByStatus(tenantId, status);
  }

  async findAtRisk(tenantId: string) {
    return this.healthMetricsRepository.findAtRisk(tenantId);
  }
}