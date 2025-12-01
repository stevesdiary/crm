import { Injectable } from '@nestjs/common';
import { TicketsRepository } from './tickets.repository';

@Injectable()
export class TicketsService {
  constructor(private readonly ticketsRepository: TicketsRepository) {}

  async create(tenantId: string, data: any) {
    return this.ticketsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.ticketsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.ticketsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.ticketsRepository.update(tenantId, id, data);
  }

  async findByStatus(tenantId: string, status: string) {
    return this.ticketsRepository.findByStatus(tenantId, status);
  }

  async findByPriority(tenantId: string, priority: string) {
    return this.ticketsRepository.findByPriority(tenantId, priority);
  }

  async findByAssignee(tenantId: string, assignedTo: string) {
    return this.ticketsRepository.findByAssignee(tenantId, assignedTo);
  }
}