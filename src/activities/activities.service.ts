import { Injectable } from '@nestjs/common';
import { ActivitiesRepository } from './activities.repository';

@Injectable()
export class ActivitiesService {
  constructor(private readonly activitiesRepository: ActivitiesRepository) {}

  async create(tenantId: string, data: any) {
    return this.activitiesRepository.create(tenantId, data);
  }

  async findAll(tenantId: string, entityType?: string, entityId?: string) {
    if (entityType && entityId) {
      return this.activitiesRepository.findByEntity(tenantId, entityType, entityId);
    }
    if (entityType) {
      return this.activitiesRepository.findByType(tenantId, entityType);
    }
    return this.activitiesRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.activitiesRepository.findOne(tenantId, id);
  }

  async findByUser(tenantId: string, userId: string) {
    return this.activitiesRepository.findByUser(tenantId, userId);
  }
}