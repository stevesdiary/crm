import { Controller, Get, Request, UseGuards } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';

@Controller('analytics')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@RequirePermissions('analytics:read')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('dashboard')
  getDashboardMetrics(@Request() req: any) {
    return this.analyticsService.getDashboardMetrics(req.tenantId);
  }

  @Get('revenue')
  getRevenueMetrics(@Request() req: any) {
    return this.analyticsService.getRevenueMetrics(req.tenantId);
  }

  @Get('lead-conversion')
  getLeadConversionMetrics(@Request() req: any) {
    return this.analyticsService.getLeadConversionMetrics(req.tenantId);
  }
}