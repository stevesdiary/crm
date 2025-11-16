import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

@Controller('analytics')
@UseGuards(JwtAuthGuard, TenantGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('dashboard')
  getDashboardMetrics(@Query('tenantId') tenantId: string) {
    return this.analyticsService.getDashboardMetrics(tenantId);
  }

  @Get('revenue')
  getRevenueMetrics(@Query('tenantId') tenantId: string) {
    return this.analyticsService.getRevenueMetrics(tenantId);
  }

  @Get('lead-conversion')
  getLeadConversionMetrics(@Query('tenantId') tenantId: string) {
    return this.analyticsService.getLeadConversionMetrics(tenantId);
  }
}