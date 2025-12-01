import { Injectable } from '@nestjs/common';
import { OpportunitiesRepository } from './opportunities.repository';

@Injectable()
export class OpportunitiesService {
  constructor(private readonly opportunitiesRepository: OpportunitiesRepository) {}

  async create(tenantId: string, data: any) {
    return this.opportunitiesRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.opportunitiesRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.opportunitiesRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.opportunitiesRepository.update(tenantId, id, data);
  }

  async findByStage(tenantId: string, stage: string) {
    return this.opportunitiesRepository.findByStage(tenantId, stage);
  }

  async findByContact(tenantId: string, contactId: string) {
    return this.opportunitiesRepository.findByContact(tenantId, contactId);
  }

  async getTotalValue(tenantId: string) {
    return this.opportunitiesRepository.getTotalValue(tenantId);
  }
}