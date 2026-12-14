import { Controller, Get, Header, Query, Request, UseGuards } from '@nestjs/common';
import { IsISO8601, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from './audit.service';

class AuditQuery {
  @IsOptional() @IsString() @MaxLength(60) action?: string;
  @IsOptional() @IsString() @MaxLength(120) actor?: string;
  @IsOptional() @IsString() @MaxLength(60) entityType?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

@Controller('audit')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@RequirePermissions('audit:read')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('logs')
  logs(@Request() r: any, @Query() q: AuditQuery) {
    return this.audit.list(r.tenantId, q);
  }

  @Get('actions')
  actions(@Request() r: any) {
    return this.audit.actions(r.tenantId);
  }

  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="audit-log.csv"')
  async export(@Request() r: any, @Query() q: AuditQuery) {
    const csv = await this.audit.exportCsv(r.tenantId, q);
    await this.audit.record({ tenantId: r.tenantId, actorId: r.user.id, actorEmail: r.user.email, action: 'audit.exported', ip: r.ip });
    return csv;
  }
}
