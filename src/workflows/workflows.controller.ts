import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { IsArray, IsBoolean, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from '../audit/audit.service';
import { WorkflowsService } from './workflows.service';

class CreateWorkflowDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsString() trigger!: string;
  @IsOptional() @IsArray() conditions?: unknown[];
  @IsArray() actions!: unknown[];
  @IsOptional() @IsBoolean() active?: boolean;
}
class UpdateWorkflowDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() trigger?: string;
  @IsOptional() @IsArray() conditions?: unknown[];
  @IsOptional() @IsArray() actions?: unknown[];
  @IsOptional() @IsBoolean() active?: boolean;
}
class TestDto {
  @IsObject() sample!: Record<string, unknown>;
}

@Controller('workflows')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService, private readonly audit: AuditService) {}

  @Get('meta') @RequirePermissions('workflows:read')
  meta() { return this.workflows.meta(); }

  @Get() @RequirePermissions('workflows:read')
  list(@Request() r: any) { return this.workflows.list(r.tenantId); }

  @Get(':id') @RequirePermissions('workflows:read')
  get(@Request() r: any, @Param('id') id: string) { return this.workflows.get(r.tenantId, id); }

  @Post() @RequirePermissions('workflows:write')
  async create(@Request() r: any, @Body() d: CreateWorkflowDto) {
    const w = await this.workflows.create(r.tenantId, d);
    await this.audit.fromRequest(r, 'workflow.created', 'workflow', w.id, { name: w.name, trigger: w.trigger });
    return w;
  }

  @Patch(':id') @RequirePermissions('workflows:write')
  async update(@Request() r: any, @Param('id') id: string, @Body() d: UpdateWorkflowDto) {
    const w = await this.workflows.update(r.tenantId, id, d);
    await this.audit.fromRequest(r, 'workflow.updated', 'workflow', id, { changed: Object.keys(d) });
    return w;
  }

  @Post(':id/toggle') @RequirePermissions('workflows:write')
  async toggle(@Request() r: any, @Param('id') id: string) {
    const current = await this.workflows.get(r.tenantId, id);
    const w = await this.workflows.update(r.tenantId, id, { active: !current.active });
    await this.audit.fromRequest(r, w.active ? 'workflow.enabled' : 'workflow.disabled', 'workflow', id);
    return w;
  }

  @Delete(':id') @RequirePermissions('workflows:write')
  async remove(@Request() r: any, @Param('id') id: string) {
    const result = await this.workflows.remove(r.tenantId, id);
    await this.audit.fromRequest(r, 'workflow.deleted', 'workflow', id);
    return result;
  }

  @Post(':id/test') @RequirePermissions('workflows:read')
  test(@Request() r: any, @Param('id') id: string, @Body() d: TestDto) { return this.workflows.test(r.tenantId, id, d.sample); }

  @Get(':id/executions') @RequirePermissions('workflows:read')
  executions(@Request() r: any, @Param('id') id: string) { return this.workflows.executions(r.tenantId, id); }
}
