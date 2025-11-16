import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, UsePipes } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  createAccountSchema,
  updateAccountSchema,
  accountQuerySchema,
  accountParamsSchema,
  CreateAccountDto,
  UpdateAccountDto,
  AccountQueryDto,
  AccountParamsDto
} from './accounts.validation';

@Controller('accounts')
@UseGuards(JwtAuthGuard, TenantGuard)
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post()
  @UsePipes(new ZodValidationPipe(createAccountSchema))
  create(@Body() createAccountDto: CreateAccountDto) {
    return this.accountsService.create(createAccountDto.tenantId, createAccountDto);
  }

  @Get()
  findAll(@Query(new ZodValidationPipe(accountQuerySchema)) query: AccountQueryDto) {
    return this.accountsService.findAll(query.tenantId);
  }

  @Get(':id')
  findOne(
    @Param(new ZodValidationPipe(accountParamsSchema)) params: AccountParamsDto,
    @Query(new ZodValidationPipe(accountQuerySchema)) query: AccountQueryDto
  ) {
    return this.accountsService.findOne(query.tenantId, params.id);
  }

  @Patch(':id')
  update(
    @Param(new ZodValidationPipe(accountParamsSchema)) params: AccountParamsDto,
    @Body(new ZodValidationPipe(updateAccountSchema)) updateAccountDto: UpdateAccountDto
  ) {
    return this.accountsService.update(updateAccountDto.tenantId, params.id, updateAccountDto);
  }

  @Delete(':id')
  remove(
    @Param(new ZodValidationPipe(accountParamsSchema)) params: AccountParamsDto,
    @Query(new ZodValidationPipe(accountQuerySchema)) query: AccountQueryDto
  ) {
    return this.accountsService.remove(query.tenantId, params.id);
  }
}