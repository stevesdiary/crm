import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { LeadsService } from './leads.service';
import { CreateLeadDto } from '../common/dto/create-lead.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';

@Controller('leads')
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class LeadsController {
  constructor(private leadsService: LeadsService) {}

  @Post()
  create(@Request() req: any, @Body() createDto: CreateLeadDto) {
    return this.leadsService.create(req.tenantId, createDto);
  }

  @Get()
  findAll(@Request() req: any) {
    return this.leadsService.findAll(req.tenantId);
  }

  @Get(':id')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.leadsService.findOne(req.tenantId, id);
  }

  @Patch(':id')
  update(@Request() req: any, @Param('id') id: string, @Body() updateDto: Partial<CreateLeadDto>) {
    return this.leadsService.update(req.tenantId, id, updateDto);
  }

  @Delete(':id')
  @Roles('admin')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.leadsService.remove(req.tenantId, id);
  }
}