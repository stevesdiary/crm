import { Body, Controller, Delete, Get, Param, Post, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from '../audit/audit.service';
import { ENTITY_TYPES, EntityType, FilesService, MAX_FILE_BYTES } from './files.service';

class ListQuery {
  @IsOptional() @IsIn(ENTITY_TYPES as unknown as string[]) entityType?: EntityType;
  @IsOptional() @IsString() @MaxLength(60) entityId?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
class UploadQuery {
  @IsIn(ENTITY_TYPES as unknown as string[]) entityType!: EntityType;
  @ValidateIf((o) => o.entityType !== 'general') @IsUUID('all') @IsOptional() entityId?: string;
}
class ShareDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(5) @Max(7 * 24 * 60) expiresInMinutes?: number;
}

@Controller('files')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class FilesController {
  constructor(private readonly files: FilesService, private readonly audit: AuditService) {}

  @Get('status') @RequirePermissions('files:read')
  status() { return this.files.status(); }

  @Get() @RequirePermissions('files:read')
  list(@Request() r: any, @Query() q: ListQuery) { return this.files.list(r.tenantId, q); }

  /** The tenant always comes from the signed-in user, never from the request. */
  @Post('upload') @RequirePermissions('files:write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1 } }))
  async upload(@Request() r: any, @UploadedFile() file: any, @Query() q: UploadQuery) {
    const saved = await this.files.upload(r.tenantId, file, q.entityType, q.entityId ?? 'general');
    await this.audit.fromRequest(r, 'file.uploaded', 'file', saved.id, { filename: saved.filename, entityType: q.entityType });
    return saved;
  }

  /** Short-lived download link (5 minutes). */
  @Get(':id/download') @RequirePermissions('files:read')
  async download(@Request() r: any, @Param('id') id: string) {
    const res = await this.files.link(r.tenantId, id, 300);
    await this.audit.fromRequest(r, 'file.downloaded', 'file', id, { filename: res.file.filename });
    return { url: res.url, expiresAt: res.expiresAt };
  }

  /** Longer-lived link to send to someone outside the CRM. It cannot be revoked early. */
  @Post(':id/share') @RequirePermissions('files:write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async share(@Request() r: any, @Param('id') id: string, @Body() d: ShareDto) {
    const minutes = d.expiresInMinutes ?? 60;
    const res = await this.files.link(r.tenantId, id, minutes * 60);
    await this.audit.fromRequest(r, 'file.shared', 'file', id, { filename: res.file.filename, expiresInMinutes: minutes });
    return { url: res.url, expiresAt: res.expiresAt };
  }

  @Delete(':id') @RequirePermissions('files:write')
  async remove(@Request() r: any, @Param('id') id: string) {
    const res = await this.files.remove(r.tenantId, id);
    await this.audit.fromRequest(r, 'file.deleted', 'file', id, { filename: res.filename });
    return { deleted: true };
  }
}
