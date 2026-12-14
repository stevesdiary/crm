import { Injectable } from '@nestjs/common';
import { Notification } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class NotificationsRepository extends PrismaBaseRepository<Notification> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Notification');
  }

  protected getModel() {
    return this.prisma.notification;
  }

  /**
   * Find notifications by user
   */
  async findByUser(tenantId: string, userId: string): Promise<Notification[]> {
    return this.findAll(tenantId, {
      where: { userId },
    });
  }

  /**
   * Find unread notifications for a user
   */
  async findUnread(tenantId: string, userId: string): Promise<Notification[]> {
    return this.findAll(tenantId, {
      where: { userId, read: false },
    });
  }

  /**
   * Mark a notification as read
   */
  async markAsRead(tenantId: string, id: string): Promise<Notification> {
    return this.update(tenantId, id, { read: true });
  }

  /** Marks a notification read only if it belongs to this user in this tenant. */
  async updateOwn(tenantId: string, userId: string, id: string): Promise<Notification | null> {
    const res = await this.getModel().updateMany({ where: { id, tenantId, userId }, data: { read: true } });
    return res.count ? this.getModel().findFirst({ where: { id, tenantId, userId } }) : null;
  }

  /**
   * Mark all notifications as read for a user
   */
  async markAllAsRead(tenantId: string, userId: string): Promise<number> {
    const model = this.getModel();
    const result = await model.updateMany({
      where: { tenantId, userId, read: false },
      data: { read: true },
    });
    return result.count;
  }
}
