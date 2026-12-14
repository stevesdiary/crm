import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from '../audit/audit.service';
import { EVENT_CATALOG } from '../events/events.service';
import { WebhooksService } from './webhooks.service';

class CreateWebhookDto {
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsUrl({ require_tld: false, protocols: ['https', 'http'] }) @MaxLength(2000) url!: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) events!: string[];
}
class UpdateWebhookDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsUrl({ require_tld: false, protocols: ['https', 'http'] }) @MaxLength(2000) url?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) events?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

@Controller('webhooks')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService, private readonly audit: AuditService) {}

  @Get('events') @RequirePermissions('webhooks:read')
  events() {
    return [{ event: '*', label: 'Everything' }, ...EVENT_CATALOG];
  }

  @Get() @RequirePermissions('webhooks:read')
  list(@Request() r: any) { return this.webhooks.list(r.tenantId); }

  @Post() @RequirePermissions('webhooks:write')
  async create(@Request() r: any, @Body() d: CreateWebhookDto) {
    const created = await this.webhooks.create(r.tenantId, d);
    await this.audit.fromRequest(r, 'webhook.created', 'webhook', created.id, { name: d.name, events: d.events });
    return created;
  }

  @Patch(':id') @RequirePermissions('webhooks:write')
  async update(@Request() r: any, @Param('id') id: string, @Body() d: UpdateWebhookDto) {
    const updated = await this.webhooks.update(r.tenantId, id, d);
    await this.audit.fromRequest(r, 'webhook.updated', 'webhook', id, { changed: Object.keys(d) });
    return updated;
  }

  @Delete(':id') @RequirePermissions('webhooks:write')
  async remove(@Request() r: any, @Param('id') id: string) {
    const result = await this.webhooks.remove(r.tenantId, id);
    await this.audit.fromRequest(r, 'webhook.deleted', 'webhook', id);
    return result;
  }

  @Post(':id/rotate-secret') @RequirePermissions('webhooks:write')
  async rotate(@Request() r: any, @Param('id') id: string) {
    const result = await this.webhooks.rotateSecret(r.tenantId, id);
    await this.audit.fromRequest(r, 'webhook.secret_rotated', 'webhook', id);
    return result;
  }

  @Post(':id/test') @RequirePermissions('webhooks:write')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  test(@Request() r: any, @Param('id') id: string) { return this.webhooks.test(r.tenantId, id); }

  @Get(':id/deliveries') @RequirePermissions('webhooks:read')
  deliveries(@Request() r: any, @Param('id') id: string) { return this.webhooks.deliveries(r.tenantId, id); }
}
