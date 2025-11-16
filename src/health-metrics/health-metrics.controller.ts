import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { HealthMetricsService } from './health-metrics.service';
import { CreateHealthMetricDto } from './dto/create-health-metric.dto';

@Controller('health-metrics')
@UseGuards(JwtAuthGuard, TenantGuard)
export class HealthMetricsController {
  constructor(private healthMetricsService: HealthMetricsService) {}

  @Post()
  create(@Request() req: any, @Body() createDto: CreateHealthMetricDto) {
    return this.healthMetricsService.create(req.tenantId, createDto);
  }

  @Get()
  findAll(@Request() req: any) {
    return this.healthMetricsService.findAll(req.tenantId);
  }

  @Get(':id')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.healthMetricsService.findOne(req.tenantId, id);
  }
}