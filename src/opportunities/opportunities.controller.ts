import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { OpportunitiesService } from './opportunities.service';

@Controller('opportunities')
@UseGuards(JwtAuthGuard, TenantGuard)
export class OpportunitiesController {
  constructor(private opportunitiesService: OpportunitiesService) {}

  @Post()
  create(@Request() req: any, @Body() createDto: any) {
    return this.opportunitiesService.create(req.tenantId, createDto);
  }

  @Get()
  findAll(@Request() req: any) {
    return this.opportunitiesService.findAll(req.tenantId);
  }

  @Get(':id')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.opportunitiesService.findOne(req.tenantId, id);
  }
}