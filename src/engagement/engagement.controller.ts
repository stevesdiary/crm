import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { EngagementService } from './engagement.service';
import * as D from './engagement.dto';

@Controller('engagement')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class EngagementController {
  constructor(private readonly svc: EngagementService) {}

  // templates
  @Get('templates') @RequirePermissions('engagement:read')
  templates(@Request() r: any) { return this.svc.listTemplates(r.tenantId); }
  @Post('templates') @RequirePermissions('engagement:write')
  createTemplate(@Request() r: any, @Body() d: D.TemplateDto) { return this.svc.createTemplate(r.tenantId, d); }
  @Patch('templates/:id') @RequirePermissions('engagement:write')
  updateTemplate(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateTemplateDto) { return this.svc.updateTemplate(r.tenantId, id, d); }
  @Delete('templates/:id') @RequirePermissions('engagement:write')
  deleteTemplate(@Request() r: any, @Param('id') id: string) { return this.svc.deleteTemplate(r.tenantId, id); }
  @Post('templates/:id/render') @RequirePermissions('engagement:read')
  render(@Request() r: any, @Param('id') id: string, @Body() d: D.RenderTemplateDto) { return this.svc.render(r.tenantId, r.user.id, id, d); }

  // sequences
  @Get('sequences') @RequirePermissions('engagement:read')
  sequences(@Request() r: any) { return this.svc.listSequences(r.tenantId); }
  @Post('sequences') @RequirePermissions('engagement:write')
  createSequence(@Request() r: any, @Body() d: D.SequenceDto) { return this.svc.createSequence(r.tenantId, d); }
  @Patch('sequences/:id') @RequirePermissions('engagement:write')
  updateSequence(@Request() r: any, @Param('id') id: string, @Body() d: D.UpdateSequenceDto) { return this.svc.updateSequence(r.tenantId, id, d); }
  @Delete('sequences/:id') @RequirePermissions('engagement:write')
  deleteSequence(@Request() r: any, @Param('id') id: string) { return this.svc.deleteSequence(r.tenantId, id); }
  @Post('sequences/:id/enroll') @RequirePermissions('engagement:write')
  enroll(@Request() r: any, @Param('id') id: string, @Body() d: D.EnrollDto) { return this.svc.enroll(r.tenantId, id, d); }
  @Post('sequences/run-due') @RequirePermissions('engagement:write')
  runDue(@Request() r: any) { return this.svc.runDue(r.tenantId); }

  // dialer + calls
  @Get('dialer/queue') @RequirePermissions('engagement:read')
  queue(@Request() r: any, @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number) { return this.svc.dialerQueue(r.tenantId, limit); }
  @Post('calls') @RequirePermissions('engagement:write', 'interactions:write')
  logCall(@Request() r: any, @Body() d: D.LogCallDto) { return this.svc.logCall(r.tenantId, r.user.id, d); }

  // meetings
  @Get('meeting-types') @RequirePermissions('engagement:read')
  types(@Request() r: any) { return this.svc.listMeetingTypes(r.tenantId); }
  @Post('meeting-types') @RequirePermissions('engagement:write')
  createType(@Request() r: any, @Body() d: D.MeetingTypeDto) { return this.svc.createMeetingType(r.tenantId, r.user.id, d); }
  @Get('meeting-types/:id/slots') @RequirePermissions('engagement:read')
  slots(@Request() r: any, @Param('id') id: string, @Query('date') date: string) { return this.svc.slots(r.tenantId, id, date); }
  @Get('meetings') @RequirePermissions('engagement:read')
  meetings(@Request() r: any, @Query('from') from?: string, @Query('to') to?: string) { return this.svc.listMeetings(r.tenantId, from, to); }
  @Post('meetings') @RequirePermissions('engagement:write')
  book(@Request() r: any, @Body() d: D.MeetingDto) { return this.svc.book(r.tenantId, r.user.id, d); }
  @Patch('meetings/:id/status') @RequirePermissions('engagement:write')
  meetingStatus(@Request() r: any, @Param('id') id: string, @Body() d: D.MeetingStatusDto) { return this.svc.setMeetingStatus(r.tenantId, id, d.status); }
}
