import { Injectable } from '@nestjs/common';
import { LeadsRepository } from './leads.repository';
import { EventsService } from '../events/events.service';

@Injectable()
export class LeadsService {
  constructor(private readonly leadsRepository: LeadsRepository, private readonly events: EventsService) {}

  async create(tenantId: string, data: any) {
    const lead = await this.leadsRepository.create(tenantId, data);
    this.events.emit(tenantId, 'lead.created', { id: lead.id, firstName: lead.firstName, lastName: lead.lastName, email: lead.email, company: lead.company, leadSource: lead.leadSource, status: lead.status });
    return lead;
  }

  async findAll(tenantId: string) {
    return this.leadsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.leadsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.leadsRepository.update(tenantId, id, data);
  }

  async remove(tenantId: string, id: string) {
    return this.leadsRepository.delete(tenantId, id);
  }

  async findByStatus(tenantId: string, status: string) {
    return this.leadsRepository.findByStatus(tenantId, status);
  }

  async findByAssignee(tenantId: string, assignedTo: string) {
    return this.leadsRepository.findByAssignee(tenantId, assignedTo);
  }

  async updateScore(tenantId: string, id: string, score: number) {
    return this.leadsRepository.updateScore(tenantId, id, score);
  }
}