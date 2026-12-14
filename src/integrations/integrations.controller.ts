import { AuditService } from '../audit/audit.service';
import { Body, Controller, Delete, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { IntegrationsService } from './integrations.service';
import { CATALOG } from './catalog';

class ConnectDto {
  @IsIn(CATALOG.map((c) => c.provider)) provider!: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsObject() credentials!: Record<string, string>;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}

@Controller('integrations')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService, private readonly audit: AuditService) {}

  @Get('catalog') @RequirePermissions('integrations:read')
  catalog() { return this.integrations.catalog(); }

  @Get() @RequirePermissions('integrations:read')
  list(@Request() req: any) { return this.integrations.list(req.tenantId); }

  @Post() @RequirePermissions('integrations:write')
  async connect(@Request() req: any, @Body() dto: ConnectDto) {
    const saved = await this.integrations.connect(req.tenantId, dto);
    await this.audit.fromRequest(req, 'integration.connected', 'integration', saved.id, { provider: dto.provider });
    return saved;
  }

  @Post(':id/test') @RequirePermissions('integrations:write')
  test(@Request() req: any, @Param('id') id: string) { return this.integrations.test(req.tenantId, id); }

  @Delete(':id') @RequirePermissions('integrations:write')
  async remove(@Request() req: any, @Param('id') id: string) {
    const result = await this.integrations.remove(req.tenantId, id);
    await this.audit.fromRequest(req, 'integration.removed', 'integration', id);
    return result;
  }
}
