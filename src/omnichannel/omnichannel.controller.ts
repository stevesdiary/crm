import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Request, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { InteractionsService } from './interactions.service';
import { LogInteractionDto, SendEmailDto } from './omnichannel.dto';
import { Throttle } from '@nestjs/throttler';

@Controller('interactions')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class OmnichannelController {
  constructor(private readonly interactions: InteractionsService) {}

  @Post() @RequirePermissions('interactions:write')
  log(@Request() req: any, @Body() dto: LogInteractionDto) { return this.interactions.log(req.tenantId, req.user.id, dto); }

  @Post('email') @RequirePermissions('interactions:write')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  sendEmail(@Request() req: any, @Body() dto: SendEmailDto) { return this.interactions.sendEmail(req.tenantId, req.user, dto); }

  @Get() @RequirePermissions('interactions:read')
  list(
    @Request() req: any,
    @Query('contactId') contactId?: string, @Query('leadId') leadId?: string,
    @Query('ticketId') ticketId?: string, @Query('channel') channel?: string,
    @Query('take', new DefaultValuePipe(100), ParseIntPipe) take?: number,
  ) { return this.interactions.list(req.tenantId, { contactId, leadId, ticketId, channel, take }); }

  @Get('stats') @RequirePermissions('interactions:read')
  stats(@Request() req: any, @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.interactions.stats(req.tenantId, Math.min(Math.max(days, 1), 365));
  }

  @Get('timeline/contact/:id') @RequirePermissions('interactions:read')
  timeline(@Request() req: any, @Param('id') id: string) { return this.interactions.contactTimeline(req.tenantId, id); }
}
