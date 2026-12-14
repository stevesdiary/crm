import { Injectable } from '@nestjs/common';
import { NotificationsRepository } from './notifications.repository';

@Injectable()
export class NotificationsService {
  constructor(private readonly notificationsRepository: NotificationsRepository) {}

  async create(tenantId: string, data: any) {
    return this.notificationsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string, userId: string) {
    return this.notificationsRepository.findByUser(tenantId, userId);
  }

  async markAsRead(tenantId: string, id: string) {
    return this.notificationsRepository.markAsRead(tenantId, id);
  }

  /** Marks one of the user's own notifications; null if it is not theirs. */
  async markOwnAsRead(tenantId: string, userId: string, id: string) {
    const res = await this.notificationsRepository.updateOwn(tenantId, userId, id);
    return res;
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