import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { SmartListsService } from './smart-lists.service';
import { LeadScoringService } from './lead-scoring.service';
import { CreateSmartListDto, UpdateSmartListDto } from './sales-intel.dto';

@Controller('smart-lists')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class SmartListsController {
  constructor(private readonly lists: SmartListsService) {}

  @Get() @RequirePermissions('smartlists:read')
  list(@Request() req: any, @Query('entityType') entityType?: string) { return this.lists.list(req.tenantId, entityType); }

  @Post() @RequirePermissions('smartlists:write')
  create(@Request() req: any, @Body() dto: CreateSmartListDto) { return this.lists.create(req.tenantId, req.user.id, dto); }

  @Get(':id/results') @RequirePermissions('smartlists:read')
  results(@Request() req: any, @Param('id') id: string, @Query('take', new DefaultValuePipe(200), ParseIntPipe) take: number) {
    return this.lists.results(req.tenantId, id, take);
  }

  @Patch(':id') @RequirePermissions('smartlists:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateSmartListDto) { return this.lists.update(req.tenantId, id, dto); }

  @Delete(':id') @RequirePermissions('smartlists:write')
  remove(@Request() req: any, @Param('id') id: string) { return this.lists.remove(req.tenantId, id); }
}

@Controller('lead-scoring')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class LeadScoringController {
  constructor(private readonly scoring: LeadScoringService) {}

  @Post('recalculate') @RequirePermissions('leads:write')
  recalc(@Request() req: any) { return this.scoring.recalculateAll(req.tenantId); }

  @Post('leads/:id') @RequirePermissions('leads:write')
  scoreOne(@Request() req: any, @Param('id') id: string) { return this.scoring.scoreLead(req.tenantId, id); }
}
