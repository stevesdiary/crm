import { AuditService } from '../audit/audit.service';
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
  constructor(private readonly roles: RolesService, private readonly audit: AuditService) {}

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
  async upsert(@Request() r: any, @Param('name') name: string, @Body() d: UpsertRoleDto) {
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(name)) throw new BadRequestException('Role names are lowercase letters, digits, - or _');
    const saved = await this.roles.upsert(r.tenantId, name, d.description, d.permissions);
    await this.audit.fromRequest(r, 'role.saved', 'role', name, { permissions: d.permissions });
    return saved;
  }

  @Delete(':name') @RequirePermissions('roles:write')
  async remove(@Request() r: any, @Param('name') name: string) {
    const result = await this.roles.remove(r.tenantId, name);
    await this.audit.fromRequest(r, 'role.deleted', 'role', name);
    return result;
  }

  @Patch('users/:userId/role') @RequirePermissions('users:write')
  async assign(@Request() r: any, @Param('userId') userId: string, @Body() d: AssignRoleDto) {
    const result = await this.roles.assign(r.tenantId, r.user, userId, d.role);
    await this.audit.fromRequest(r, 'user.role_changed', 'user', userId, { role: d.role });
    return result;
  }

  @Patch('users/:userId/status') @RequirePermissions('users:write')
  async status(@Request() r: any, @Param('userId') userId: string, @Body() d: StatusDto) {
    const result = await this.roles.setStatus(r.tenantId, r.user.id, userId, d.status);
    await this.audit.fromRequest(r, 'user.status_changed', 'user', userId, { status: d.status });
    return result;
  }
}
