import { Body, Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CpqService } from './cpq.service';
import { CreateQuoteDto, OrderStatusDto, UpdateQuoteDto } from './cpq.dto';

@Controller('quotes')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class QuotesController {
  constructor(private readonly cpq: CpqService) {}

  @Post() @RequirePermissions('quotes:write')
  create(@Request() req: any, @Body() dto: CreateQuoteDto) { return this.cpq.createQuote(req.tenantId, req.user.id, dto); }

  @Post('from-opportunity/:opportunityId') @RequirePermissions('quotes:write')
  fromOpp(@Request() req: any, @Param('opportunityId') id: string) { return this.cpq.fromOpportunity(req.tenantId, req.user.id, id); }

  @Get() @RequirePermissions('quotes:read')
  list(@Request() req: any, @Query('status') status?: string, @Query('opportunityId') opportunityId?: string) {
    return this.cpq.listQuotes(req.tenantId, status, opportunityId);
  }

  @Get(':id') @RequirePermissions('quotes:read')
  get(@Request() req: any, @Param('id') id: string) { return this.cpq.getQuote(req.tenantId, id); }

  @Get(':id/proposal') @RequirePermissions('quotes:read')
  proposal(@Request() req: any, @Param('id') id: string) { return this.cpq.proposalHtml(req.tenantId, id); }

  @Patch(':id') @RequirePermissions('quotes:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateQuoteDto) { return this.cpq.updateQuote(req.tenantId, id, dto); }

  @Post(':id/send') @RequirePermissions('quotes:write')
  send(@Request() req: any, @Param('id') id: string) { return this.cpq.send(req.tenantId, id); }

  @Post(':id/accept') @RequirePermissions('quotes:write', 'orders:write')
  accept(@Request() req: any, @Param('id') id: string) { return this.cpq.accept(req.tenantId, req.user.id, id); }

  @Post(':id/reject') @RequirePermissions('quotes:write')
  reject(@Request() req: any, @Param('id') id: string) { return this.cpq.reject(req.tenantId, id); }

  @Post(':id/order') @RequirePermissions('orders:write')
  order(@Request() req: any, @Param('id') id: string) { return this.cpq.orderFromQuote(req.tenantId, id); }
}

@Controller('orders')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class OrdersController {
  constructor(private readonly cpq: CpqService) {}

  @Get() @RequirePermissions('orders:read')
  list(@Request() req: any, @Query('status') status?: string) { return this.cpq.listOrders(req.tenantId, status); }

  @Get(':id') @RequirePermissions('orders:read')
  get(@Request() req: any, @Param('id') id: string) { return this.cpq.getOrder(req.tenantId, id); }

  @Patch(':id/status') @RequirePermissions('orders:write')
  status(@Request() req: any, @Param('id') id: string, @Body() dto: OrderStatusDto) { return this.cpq.setOrderStatus(req.tenantId, id, dto.status); }
}
