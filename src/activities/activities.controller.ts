import { Controller, Get, Post, Body, Param, Query, Request, UseGuards, NotFoundException } from '@nestjs/common';
import { IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ActivitiesService } from './activities.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';

class CreateActivityDto {
  @IsString() @MinLength(1) @MaxLength(40) type!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsString() @MinLength(1) @MaxLength(40) entityType!: string;
  @IsUUID('all') entityId!: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}
class ListQuery {
  @IsOptional() @IsString() @MaxLength(40) entityType?: string;
  @IsOptional() @IsUUID('all') entityId?: string;
}

@Controller('activities')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  /** Who did it and in which tenant always come from the signed-in user. */
  @Post() @RequirePermissions('contacts:write')
  create(@Request() req: any, @Body() dto: CreateActivityDto) {
    return this.activitiesService.create(req.tenantId, { ...dto, userId: req.user.id });
  }

  @Get() @RequirePermissions('contacts:read')
  findAll(@Request() req: any, @Query() q: ListQuery) {
    return this.activitiesService.findAll(req.tenantId, q.entityType, q.entityId);
  }

  @Get(':id') @RequirePermissions('contacts:read')
  async findOne(@Request() req: any, @Param('id') id: string) {
    const a = await this.activitiesService.findOne(req.tenantId, id);
    if (!a) throw new NotFoundException('Activity not found');
    return a;
  }
}
