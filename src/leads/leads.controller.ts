import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { LeadsService } from './leads.service';
import { CreateLeadDto, UpdateLeadDto } from '../common/dto/create-lead.dto';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';

@Controller('leads')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard, RolesGuard)
export class LeadsController {
  constructor(private leadsService: LeadsService) {}

  @Post() @RequirePermissions('leads:write')
  create(@Request() req: any, @Body() createDto: CreateLeadDto) {
    return this.leadsService.create(req.tenantId, createDto);
  }

  @Get() @RequirePermissions('leads:read')
  findAll(@Request() req: any) {
    return this.leadsService.findAll(req.tenantId);
  }

  @Get(':id') @RequirePermissions('leads:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.leadsService.findOne(req.tenantId, id);
  }

  @Patch(':id') @RequirePermissions('leads:write')
  update(@Request() req: any, @Param('id') id: string, @Body() updateDto: UpdateLeadDto) {
    return this.leadsService.update(req.tenantId, id, updateDto);
  }

  @Delete(':id') @RequirePermissions('leads:write')
  @Roles('admin')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.leadsService.remove(req.tenantId, id);
  }
}