import { Injectable } from '@nestjs/common';
import { TasksRepository } from './tasks.repository';

@Injectable()
export class TasksService {
  constructor(private readonly tasksRepository: TasksRepository) {}

  async create(tenantId: string, data: any) {
    return this.tasksRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.tasksRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.tasksRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.tasksRepository.update(tenantId, id, data);
  }

  async findByStatus(tenantId: string, status: string) {
    return this.tasksRepository.findByStatus(tenantId, status);
  }

  async findByAssignee(tenantId: string, assignedTo: string) {
    return this.tasksRepository.findByAssignee(tenantId, assignedTo);
  }

  async findOverdue(tenantId: string) {
    return this.tasksRepository.findOverdue(tenantId);
  }
}