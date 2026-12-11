import { BadRequestException, Controller, Get, Post, Body, Param, UseGuards, Request, Patch, Delete } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { PipelineService } from '../pipeline/pipeline.service';
import { OpportunitiesService } from './opportunities.service';
import { CreateOpportunityDto, UpdateOpportunityDto } from './opportunities.dto';

@Controller('opportunities')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class OpportunitiesController {
  constructor(
    private opportunitiesService: OpportunitiesService,
    private pipeline: PipelineService,
    private prisma: PrismaService,
  ) {}

  @Post() @RequirePermissions('opportunities:write')
  async create(@Request() req: any, @Body() dto: CreateOpportunityDto) {
    const stages = await this.pipeline.getStages(req.tenantId);
    const stage = stages.find((s) => s.name.toLowerCase() === (dto.stage ?? stages[0].name).toLowerCase());
    if (!stage) throw new BadRequestException(`Unknown stage "${dto.stage}"`);
    const { stage: _s, expectedClose, ...rest } = dto;
    const opp = await this.opportunitiesService.create(req.tenantId, {
      ...rest, stage: stage.name, probability: dto.probability ?? stage.probability,
      expectedClose: expectedClose ? new Date(expectedClose) : undefined,
    });
    await this.prisma.stageHistory.create({ data: { tenantId: req.tenantId, opportunityId: (opp as any).id, fromStage: null, toStage: stage.name, changedBy: req.user.id } });
    return opp;
  }

  @Get() @RequirePermissions('opportunities:read')
  findAll(@Request() req: any) {
    return this.opportunitiesService.findAll(req.tenantId);
  }

  @Get(':id') @RequirePermissions('opportunities:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.opportunitiesService.findOne(req.tenantId, id);
  }

  @Patch(':id') @RequirePermissions('opportunities:write')
  async update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateOpportunityDto) {
    const { stage, expectedClose, ...rest } = dto;
    if (stage) await this.pipeline.moveStage(req.tenantId, req.user.id, id, stage);
    if (Object.keys(rest).length || expectedClose) {
      return this.opportunitiesService.update(req.tenantId, id, { ...rest, ...(expectedClose ? { expectedClose: new Date(expectedClose) } : {}) });
    }
    return this.opportunitiesService.findOne(req.tenantId, id);
  }

  @Delete(':id') @RequirePermissions('opportunities:write')
  async remove(@Request() req: any, @Param('id') id: string) {
    await this.opportunitiesService.update(req.tenantId, id, {}); // 404s if not in this tenant
    await this.prisma.opportunity.delete({ where: { id } });
    return { deleted: true };
  }
}
