import { Controller, Get, Post, Body, Patch, Param, Delete, Request, UseGuards, NotFoundException } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateAccountDto, UpdateAccountDto } from './accounts.dto';


@Controller('accounts')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post() @RequirePermissions('accounts:write')
  create(@Request() req: any, @Body() dto: CreateAccountDto) {
    return this.accountsService.create(req.tenantId, dto);
  }

  @Get() @RequirePermissions('accounts:read')
  findAll(@Request() req: any) {
    return this.accountsService.findAll(req.tenantId);
  }

  @Get(':id') @RequirePermissions('accounts:read')
  async findOne(@Request() req: any, @Param('id') id: string) {
    const account = await this.accountsService.findOne(req.tenantId, id);
    if (!account) throw new NotFoundException('Account not found');
    return account;
  }

  @Patch(':id') @RequirePermissions('accounts:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateAccountDto) {
    return this.accountsService.update(req.tenantId, id, dto);
  }

  @Delete(':id') @RequirePermissions('accounts:write')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.accountsService.remove(req.tenantId, id);
  }
}
