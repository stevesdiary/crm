import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { MarketingService } from './marketing.service';
import * as D from './marketing.dto';

@Controller('marketing')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class MarketingController {
  constructor(private readonly svc: MarketingService) {}

  @Get('overview') @RequirePermissions('campaigns:read')
  overview(@Request() r: any) { return this.svc.overview(r.tenantId); }

  @Get('campaigns') @RequirePermissions('campaigns:read')
  list(@Request() r: any) { return this.svc.list(r.tenantId); }
  @Post('campaigns') @RequirePermissions('campaigns:write')
  create(@Request() r: any, @Body() d: D.CampaignDto) { return this.svc.create(r.tenantId, r.user.id, d); }
  @Get('campaigns/:id') @RequirePermissions('campaigns:read')
  get(@Request() r: any, @Param('id') id: string) { return this.svc.get(r.tenantId, id); }
  @Patch('campaigns/:id') @RequirePermissions('campaigns:write')
  update(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateCampaignDto) { return this.svc.update(r.tenantId, id, d); }
  @Delete('campaigns/:id') @RequirePermissions('campaigns:write')
  remove(@Request() r: any, @Param('id') id: string) { return this.svc.remove(r.tenantId, id); }
  @Get('campaigns/:id/audience') @RequirePermissions('campaigns:read')
  audience(@Request() r: any, @Param('id') id: string) { return this.svc.audiencePreview(r.tenantId, id); }
  @Get('campaigns/:id/stats') @RequirePermissions('campaigns:read')
  stats(@Request() r: any, @Param('id') id: string) { return this.svc.stats(r.tenantId, id); }
  @Post('campaigns/:id/send') @RequirePermissions('campaigns:write')
  send(@Request() r: any, @Param('id') id: string) { return this.svc.send(r.tenantId, id); }

  @Get('landing-pages') @RequirePermissions('campaigns:read')
  pages(@Request() r: any) { return this.svc.listPages(r.tenantId); }
  @Post('landing-pages') @RequirePermissions('campaigns:write')
  createPage(@Request() r: any, @Body() d: D.LandingPageDto) { return this.svc.createPage(r.tenantId, d); }
  @Patch('landing-pages/:id') @RequirePermissions('campaigns:write')
  updatePage(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateLandingPageDto) { return this.svc.updatePage(r.tenantId, id, d); }
  @Delete('landing-pages/:id') @RequirePermissions('campaigns:write')
  removePage(@Request() r: any, @Param('id') id: string) { return this.svc.removePage(r.tenantId, id); }
}

/** Public endpoints: landing pages, lead capture, open tracking, unsubscribe. */
@Controller('public')
export class PublicMarketingController {
  constructor(private readonly svc: MarketingService) {}

  @Get(':domain/landing/:slug') @Throttle({ default: { limit: 60, ttl: 60_000 } })
  page(@Param('domain') domain: string, @Param('slug') slug: string, @Query('r') r?: string) { return this.svc.publicPage(domain, slug, r); }

  @Post(':domain/landing/:slug/submit') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Param('domain') domain: string, @Param('slug') slug: string, @Body() d: D.LandingSubmitDto) { return this.svc.submit(domain, slug, d); }

  @Get('m/open/:token') @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Header('Content-Type', 'image/gif') @Header('Cache-Control', 'no-store')
  // helmet defaults to same-origin, which would stop mail clients from loading the pixel
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  async open(@Param('token') token: string) {
    await this.svc.trackOpen(token);
    return Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  }

  @Get('m/unsubscribe/:token') @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header('Content-Type', 'text/html; charset=utf-8')
  unsubscribe(@Param('token') token: string) { return this.svc.unsubscribe(token); }
}
