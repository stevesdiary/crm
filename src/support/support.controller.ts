import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { KbService } from './kb.service';
import { KbArticleDto, UpdateKbArticleDto } from './kb.dto';
import { PortalReplyDto, PortalService, PortalTicketDto } from './portal.service';

@Controller('kb/articles')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class KbController {
  constructor(private readonly kb: KbService) {}
  @Get() @RequirePermissions('kb:read') list(@Request() r: any, @Query('search') s?: string) { return this.kb.list(r.tenantId, s); }
  @Get(':id') @RequirePermissions('kb:read') get(@Request() r: any, @Param('id') id: string) { return this.kb.get(r.tenantId, id); }
  @Post() @RequirePermissions('kb:write') create(@Request() r: any, @Body() d: KbArticleDto) { return this.kb.create(r.tenantId, d); }
  @Patch(':id') @RequirePermissions('kb:write') update(@Request() r: any, @Param('id') id: string, @Body() d: UpdateKbArticleDto) { return this.kb.update(r.tenantId, id, d); }
  @Delete(':id') @RequirePermissions('kb:write') remove(@Request() r: any, @Param('id') id: string) { return this.kb.remove(r.tenantId, id); }
}

/** Public customer portal. No auth; strictly rate limited. */
@Controller('public')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get('portal/tickets/:token') @Throttle({ default: { limit: 30, ttl: 60_000 } })
  view(@Param('token') token: string) { return this.portal.viewTicket(token); }

  @Post('portal/tickets/:token/replies') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reply(@Param('token') token: string, @Body() dto: PortalReplyDto) { return this.portal.reply(token, dto); }

  @Get(':domain/kb') @Throttle({ default: { limit: 60, ttl: 60_000 } })
  articles(@Param('domain') domain: string, @Query('search') search?: string) { return this.portal.listArticles(domain, search); }

  @Get(':domain/kb/:slug') @Throttle({ default: { limit: 60, ttl: 60_000 } })
  article(@Param('domain') domain: string, @Param('slug') slug: string) { return this.portal.article(domain, slug); }

  @Post(':domain/kb/:slug/helpful') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  helpful(@Param('domain') domain: string, @Param('slug') slug: string) { return this.portal.markHelpful(domain, slug); }

  @Post(':domain/tickets') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  submit(@Param('domain') domain: string, @Body() dto: PortalTicketDto) { return this.portal.submitTicket(domain, dto); }
}
