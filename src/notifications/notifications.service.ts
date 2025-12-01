import { Injectable } from '@nestjs/common';
import { NotificationsRepository } from './notifications.repository';

@Injectable()
export class NotificationsService {
  constructor(private readonly notificationsRepository: NotificationsRepository) {}

  async create(tenantId: string, data: any) {
    return this.notificationsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string, userId?: string) {
    if (userId) {
      return this.notificationsRepository.findByUser(tenantId, userId);
    }
    return this.notificationsRepository.findAll(tenantId);
  }

  async markAsRead(tenantId: string, id: string) {
    return this.notificationsRepository.markAsRead(tenantId, id);
  }

  async markAllAsRead(tenantId: string, userId: string) {
    await this.notificationsRepository.markAllAsRead(tenantId, userId);
  }

  async getUnreadCount(tenantId: string, userId: string) {
    return this.notificationsRepository.count(tenantId, { userId, read: false });
  }

  async findUnread(tenantId: string, userId: string) {
    return this.notificationsRepository.findUnread(tenantId, userId);
  }
}