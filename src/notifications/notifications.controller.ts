import { Controller, Get, NotFoundException, Param, Put, Query, Request, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional } from 'class-validator';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

class ListQuery {
  @IsOptional() @IsIn(['true', 'false']) unread?: string;
}

/**
 * Notifications are personal: every route works on the signed-in user's own.
 * Nothing here accepts a tenant or user id, and there is deliberately no route
 * for creating notifications for other people (the server does that itself).
 */
@Controller('notifications')
@UseGuards(JwtAuthGuard, TenantGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  findAll(@Request() req: any, @Query() q: ListQuery) {
    return q.unread === 'true'
      ? this.notificationsService.findUnread(req.tenantId, req.user.id)
      : this.notificationsService.findAll(req.tenantId, req.user.id);
  }

  @Get('unread-count')
  async getUnreadCount(@Request() req: any) {
    return { count: await this.notificationsService.getUnreadCount(req.tenantId, req.user.id) };
  }

  @Put('mark-all-read')
  async markAllAsRead(@Request() req: any) {
    await this.notificationsService.markAllAsRead(req.tenantId, req.user.id);
    return { ok: true };
  }

  @Put(':id/read')
  async markAsRead(@Request() req: any, @Param('id') id: string) {
    const updated = await this.notificationsService.markOwnAsRead(req.tenantId, req.user.id, id);
    if (!updated) throw new NotFoundException('Notification not found');
    return updated;
  }
}
