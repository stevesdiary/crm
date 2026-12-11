import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, Request, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PipelineService } from './pipeline.service';
import { MoveStageDto, UpdateStagesDto } from './pipeline.dto';

@Controller('pipeline')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class PipelineController {
  constructor(private readonly pipeline: PipelineService) {}

  @Get('stages') @RequirePermissions('pipeline:read')
  stages(@Request() req: any) { return this.pipeline.getStages(req.tenantId); }

  @Put('stages') @RequirePermissions('pipeline:write')
  replaceStages(@Request() req: any, @Body() dto: UpdateStagesDto) { return this.pipeline.replaceStages(req.tenantId, dto.stages); }

  @Get('board') @RequirePermissions('pipeline:read')
  board(@Request() req: any) { return this.pipeline.board(req.tenantId); }

  @Post('opportunities/:id/move') @RequirePermissions('pipeline:write')
  move(@Request() req: any, @Param('id') id: string, @Body() dto: MoveStageDto) {
    return this.pipeline.moveStage(req.tenantId, req.user.id, id, dto.stage);
  }

  @Get('bottlenecks') @RequirePermissions('pipeline:read')
  bottlenecks(@Request() req: any) { return this.pipeline.bottlenecks(req.tenantId); }

  @Get('forecast') @RequirePermissions('pipeline:read')
  forecast(@Request() req: any, @Query('months', new DefaultValuePipe(6), ParseIntPipe) months: number) {
    return this.pipeline.forecast(req.tenantId, Math.min(Math.max(months, 1), 24));
  }
}
