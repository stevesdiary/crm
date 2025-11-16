import { Controller, Get, Post, Put, Body, Param, Query, UseGuards } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

@Controller('notifications')
@UseGuards(JwtAuthGuard, TenantGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  create(@Body() createNotificationDto: any) {
    return this.notificationsService.create(createNotificationDto.tenantId, createNotificationDto);
  }

  @Get()
  findAll(@Query('tenantId') tenantId: string, @Query('userId') userId?: string) {
    return this.notificationsService.findAll(tenantId, userId);
  }

  @Put(':id/read')
  markAsRead(@Param('id') id: string, @Query('tenantId') tenantId: string) {
    return this.notificationsService.markAsRead(tenantId, id);
  }

  @Put('mark-all-read')
  markAllAsRead(@Query('tenantId') tenantId: string, @Query('userId') userId: string) {
    return this.notificationsService.markAllAsRead(tenantId, userId);
  }

  @Get('unread-count')
  getUnreadCount(@Query('tenantId') tenantId: string, @Query('userId') userId: string) {
    return this.notificationsService.getUnreadCount(tenantId, userId);
  }
}