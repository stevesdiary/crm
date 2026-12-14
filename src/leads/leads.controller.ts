import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { LeadsService } from './leads.service';
import { AuditService } from '../audit/audit.service';
import { CreateLeadDto, UpdateLeadDto } from '../common/dto/create-lead.dto';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';

class ConvertLeadDto {
  @IsOptional() @IsBoolean() createDeal?: boolean;
  @IsOptional() @IsString() @MaxLength(200) dealName?: string;
  @IsOptional() @IsNumber() @Min(0) dealAmount?: number;
}

@Controller('leads')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard, RolesGuard)
export class LeadsController {
  constructor(private leadsService: LeadsService, private audit: AuditService) {}

  @Post() @RequirePermissions('leads:write')
  create(@Request() req: any, @Body() createDto: CreateLeadDto) {
    return this.leadsService.create(req.tenantId, createDto);
  }

  @Get() @RequirePermissions('leads:read')
  findAll(@Request() req: any) {
    return this.leadsService.findAll(req.tenantId);
  }

  @Get('stats/sources') @RequirePermissions('leads:read')
  sources(@Request() req: any) {
    return this.leadsService.sourceSummary(req.tenantId);
  }

  @Post(':id/convert') @RequirePermissions('leads:write', 'contacts:write')
  async convert(@Request() req: any, @Param('id') id: string, @Body() dto: ConvertLeadDto) {
    const result = await this.leadsService.convert(req.tenantId, req.user.id, id, dto);
    await this.audit.fromRequest(req, 'lead.converted', 'lead', id, { contactId: result.contact.id, dealCreated: !!result.opportunity });
    return result;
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