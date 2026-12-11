import { Body, Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { FieldServiceService } from './field-service.service';
import * as D from './field-service.dto';

@Controller('field-service')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class FieldServiceController {
  constructor(private readonly fs: FieldServiceService) {}

  @Get('technicians') @RequirePermissions('field_service:read')
  techs(@Request() r: any) { return this.fs.listTechnicians(r.tenantId); }
  @Post('technicians') @RequirePermissions('field_service:write')
  createTech(@Request() r: any, @Body() d: D.TechnicianDto) { return this.fs.createTechnician(r.tenantId, d); }
  @Patch('technicians/:id') @RequirePermissions('field_service:write')
  updateTech(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateTechnicianDto) { return this.fs.updateTechnician(r.tenantId, id, d); }

  @Get('scheduler') @RequirePermissions('field_service:read')
  board(@Request() r: any, @Query('from') from: string, @Query('to') to: string) { return this.fs.schedulerBoard(r.tenantId, from, to); }

  @Get('work-orders') @RequirePermissions('field_service:read')
  list(@Request() r: any, @Query('status') status?: string, @Query('technicianId') technicianId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.fs.listWorkOrders(r.tenantId, { status, technicianId, from, to });
  }
  @Post('work-orders') @RequirePermissions('field_service:write')
  create(@Request() r: any, @Body() d: D.WorkOrderDto) { return this.fs.createWorkOrder(r.tenantId, d); }
  @Get('work-orders/:id') @RequirePermissions('field_service:read')
  get(@Request() r: any, @Param('id') id: string) { return this.fs.getWorkOrder(r.tenantId, id); }
  @Patch('work-orders/:id') @RequirePermissions('field_service:write')
  update(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateWorkOrderDto) { return this.fs.updateWorkOrder(r.tenantId, id, d); }
  @Get('work-orders/:id/matches') @RequirePermissions('field_service:read')
  matches(@Request() r: any, @Param('id') id: string, @Query('start') start?: string, @Query('end') end?: string) { return this.fs.matches(r.tenantId, id, start, end); }
  @Post('work-orders/:id/schedule') @RequirePermissions('field_service:write')
  schedule(@Request() r: any, @Param('id') id: string, @Body() d: D.ScheduleDto) { return this.fs.schedule(r.tenantId, id, d); }
  @Post('work-orders/:id/auto-assign') @RequirePermissions('field_service:write')
  auto(@Request() r: any, @Param('id') id: string, @Body() d: D.AutoAssignDto) { return this.fs.autoAssign(r.tenantId, id, d); }
  @Post('work-orders/:id/start') @RequirePermissions('field_service:write')
  start(@Request() r: any, @Param('id') id: string) { return this.fs.start(r.tenantId, id); }
  @Post('work-orders/:id/complete') @RequirePermissions('field_service:write')
  complete(@Request() r: any, @Param('id') id: string, @Body() d: D.CompleteDto) { return this.fs.complete(r.tenantId, id, d.notes); }
  @Post('work-orders/:id/cancel') @RequirePermissions('field_service:write')
  cancel(@Request() r: any, @Param('id') id: string) { return this.fs.cancel(r.tenantId, id); }
}
