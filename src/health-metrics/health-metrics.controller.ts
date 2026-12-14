import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { HealthMetricsService } from './health-metrics.service';
import { CreateHealthMetricDto } from './dto/create-health-metric.dto';

@Controller('health-metrics')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class HealthMetricsController {
  constructor(private healthMetricsService: HealthMetricsService) {}

  @Post() @RequirePermissions('contacts:write')
  create(@Request() req: any, @Body() createDto: CreateHealthMetricDto) {
    return this.healthMetricsService.create(req.tenantId, createDto);
  }

  @Get() @RequirePermissions('contacts:read')
  findAll(@Request() req: any) {
    return this.healthMetricsService.findAll(req.tenantId);
  }

  @Get(':id') @RequirePermissions('contacts:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.healthMetricsService.findOne(req.tenantId, id);
  }
}