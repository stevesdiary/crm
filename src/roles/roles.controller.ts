import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Put, Request, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RolesService } from './roles.service';

class UpsertRoleDto {
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) permissions!: string[];
}
class AssignRoleDto {
  @IsString() @Matches(/^[a-z][a-z0-9_-]{1,39}$/) role!: string;
}
class StatusDto {
  @IsIn(['active', 'disabled']) status!: 'active' | 'disabled';
}

@Controller('roles')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** Any signed-in user: what can I do? Drives which menu items the client shows. */
  @Get('me')
  me(@Request() r: any) { return this.roles.me(r.tenantId, r.user.role); }

  @Get('permissions') @RequirePermissions('roles:read')
  catalog() { return this.roles.catalog(); }

  @Get() @RequirePermissions('roles:read')
  list(@Request() r: any) { return this.roles.list(r.tenantId); }

  @Get('users/all') @RequirePermissions('users:read')
  users(@Request() r: any) { return this.roles.users(r.tenantId); }

  @Put(':name') @RequirePermissions('roles:write')
  upsert(@Request() r: any, @Param('name') name: string, @Body() d: UpsertRoleDto) {
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(name)) throw new BadRequestException('Role names are lowercase letters, digits, - or _');
    return this.roles.upsert(r.tenantId, name, d.description, d.permissions);
  }

  @Delete(':name') @RequirePermissions('roles:write')
  remove(@Request() r: any, @Param('name') name: string) { return this.roles.remove(r.tenantId, name); }

  @Patch('users/:userId/role') @RequirePermissions('users:write')
  assign(@Request() r: any, @Param('userId') userId: string, @Body() d: AssignRoleDto) { return this.roles.assign(r.tenantId, r.user, userId, d.role); }

  @Patch('users/:userId/status') @RequirePermissions('users:write')
  status(@Request() r: any, @Param('userId') userId: string, @Body() d: StatusDto) { return this.roles.setStatus(r.tenantId, r.user.id, userId, d.status); }
}
