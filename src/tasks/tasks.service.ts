import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TasksRepository } from './tasks.repository';
import { CreateTaskDto, UpdateTaskDto } from './tasks.dto';

@Injectable()
export class TasksService {
  constructor(private readonly tasksRepository: TasksRepository, private readonly prisma: PrismaService) {}

  /** The assignee and the contact must belong to the same tenant as the task. */
  private async assertRefs(tenantId: string, dto: { assignedTo?: string; contactId?: string }) {
    if (dto.assignedTo && !(await this.prisma.user.findFirst({ where: { id: dto.assignedTo, tenantId, status: 'active' }, select: { id: true } }))) {
      throw new BadRequestException('Assignee not found');
    }
    if (dto.contactId && !(await this.prisma.contact.findFirst({ where: { id: dto.contactId, tenantId }, select: { id: true } }))) {
      throw new BadRequestException('Contact not found');
    }
  }

  private data(dto: CreateTaskDto | UpdateTaskDto) {
    const { dueDate, ...rest } = dto;
    return { ...rest, ...(dueDate !== undefined ? { dueDate: new Date(dueDate) } : {}) };
  }

  async create(tenantId: string, dto: CreateTaskDto) {
    await this.assertRefs(tenantId, dto);
    return this.tasksRepository.create(tenantId, this.data(dto) as any);
  }

  list(tenantId: string, q: { status?: string; assignedTo?: string }) {
    return this.tasksRepository.findAll(tenantId, { where: { ...(q.status ? { status: q.status } : {}), ...(q.assignedTo ? { assignedTo: q.assignedTo } : {}) }, take: 500 });
  }

  async get(tenantId: string, id: string) {
    const t = await this.tasksRepository.findOne(tenantId, id);
    if (!t) throw new NotFoundException('Task not found');
    return t;
  }

  async update(tenantId: string, id: string, dto: UpdateTaskDto) {
    await this.get(tenantId, id);
    await this.assertRefs(tenantId, dto);
    return this.tasksRepository.update(tenantId, id, this.data(dto) as any);
  }

  async remove(tenantId: string, id: string) {
    await this.get(tenantId, id);
    await this.tasksRepository.delete(tenantId, id);
    return { deleted: true };
  }

  async findAll(tenantId: string) {
    return this.tasksRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.tasksRepository.findOne(tenantId, id);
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
