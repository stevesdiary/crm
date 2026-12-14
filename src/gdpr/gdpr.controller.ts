import { BadRequestException, Body, Controller, Get, Header, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { Equals, IsEmail } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from '../audit/audit.service';
import { GdprService, SubjectType, SUBJECT_TYPES } from './gdpr.service';

class SearchQuery {
  @IsEmail() email!: string;
}
class ConfirmDto {
  @Equals(true, { message: 'confirm must be true' }) confirm!: boolean;
}

function subjectType(raw: string): SubjectType {
  if (!SUBJECT_TYPES.includes(raw as SubjectType)) throw new BadRequestException('Type must be contacts or leads');
  return raw as SubjectType;
}

@Controller('gdpr')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class GdprController {
  constructor(private readonly gdpr: GdprService, private readonly audit: AuditService) {}

  @Get('search') @RequirePermissions('gdpr:read')
  async search(@Request() r: any, @Query() q: SearchQuery) {
    const result = await this.gdpr.search(r.tenantId, q.email);
    await this.audit.fromRequest(r, 'gdpr.searched', undefined, undefined, { found: result.contacts.length + result.leads.length });
    return result;
  }

  @Get(':type/:id/export') @RequirePermissions('gdpr:read')
  @Header('Cache-Control', 'no-store')
  async export(@Request() r: any, @Param('type') type: string, @Param('id') id: string) {
    const t = subjectType(type);
    const bundle = await this.gdpr.export(r.tenantId, t, id);
    await this.audit.fromRequest(r, 'gdpr.exported', t, id);
    return bundle;
  }

  @Post(':type/:id/anonymize') @RequirePermissions('gdpr:write')
  async anonymize(@Request() r: any, @Param('type') type: string, @Param('id') id: string, @Body() _d: ConfirmDto) {
    const t = subjectType(type);
    const result = await this.gdpr.anonymize(r.tenantId, t, id);
    await this.audit.fromRequest(r, 'gdpr.anonymized', t, id);
    return result;
  }

  @Post(':type/:id/erase') @RequirePermissions('gdpr:write')
  async erase(@Request() r: any, @Param('type') type: string, @Param('id') id: string, @Body() _d: ConfirmDto) {
    const t = subjectType(type);
    const result = await this.gdpr.erase(r.tenantId, t, id);
    await this.audit.fromRequest(r, 'gdpr.erased', t, id);
    return result;
  }
}
