import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { TicketsService } from './tickets.service';
import { SlaService } from './sla.service';
import { CommentDto, CreateTicketDto, SlaPolicyDto, UpdateTicketDto } from './tickets.dto';

@Controller('tickets')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService, private readonly sla: SlaService) {}

  @Post() @RequirePermissions('tickets:write')
  create(@Request() req: any, @Body() dto: CreateTicketDto) { return this.ticketsService.create(req.tenantId, dto); }

  @Get() @RequirePermissions('tickets:read')
  findAll(@Request() req: any, @Query('status') status?: string, @Query('priority') priority?: string, @Query('assignedTo') assignedTo?: string, @Query('search') search?: string, @Query('breached') breached?: string) {
    return this.ticketsService.findAll(req.tenantId, { status, priority, assignedTo, search, breached: breached === 'true' });
  }

  // static routes must be declared before ":id"
  @Get('sla/summary') @RequirePermissions('tickets:read')
  summary(@Request() req: any) { return this.ticketsService.slaSummary(req.tenantId); }

  @Get('sla/policies') @RequirePermissions('tickets:read')
  policies(@Request() req: any) { return this.sla.policies(req.tenantId); }

  @Put('sla/policies') @RequirePermissions('tickets:write', 'roles:write')
  upsertPolicy(@Request() req: any, @Body() dto: SlaPolicyDto) { return this.sla.upsert(req.tenantId, dto); }

  @Get(':id') @RequirePermissions('tickets:read')
  findOne(@Request() req: any, @Param('id') id: string) { return this.ticketsService.findOne(req.tenantId, id); }

  @Patch(':id') @RequirePermissions('tickets:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateTicketDto) { return this.ticketsService.update(req.tenantId, id, dto); }

  @Delete(':id') @RequirePermissions('tickets:write', 'roles:write')
  remove(@Request() req: any, @Param('id') id: string) { return this.ticketsService.remove(req.tenantId, id); }

  @Post(':id/comments') @RequirePermissions('tickets:write')
  comment(@Request() req: any, @Param('id') id: string, @Body() dto: CommentDto) { return this.ticketsService.addComment(req.tenantId, id, req.user.id, dto); }
}
