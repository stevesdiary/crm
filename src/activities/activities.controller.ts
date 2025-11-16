import { Controller, Get, Post, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ActivitiesService } from './activities.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

@Controller('activities')
@UseGuards(JwtAuthGuard, TenantGuard)
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Post()
  create(@Body() createActivityDto: any) {
    return this.activitiesService.create(createActivityDto.tenantId, createActivityDto);
  }

  @Get()
  findAll(@Query('tenantId') tenantId: string, @Query('entityType') entityType?: string, @Query('entityId') entityId?: string) {
    return this.activitiesService.findAll(tenantId, entityType, entityId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Query('tenantId') tenantId: string) {
    return this.activitiesService.findOne(tenantId, id);
  }
}