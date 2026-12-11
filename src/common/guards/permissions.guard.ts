import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_ROLES, permissionMatches } from '../permissions';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

/**
 * Must run AFTER JwtAuthGuard (needs request.user). Use at controller level:
 *   @UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) throw new ForbiddenException('Authentication required');

    const granted = await resolvePermissions(this.prisma, user.tenantId, user.role);
    request.permissions = granted;
    const ok = required.every((p) => permissionMatches(granted, p));
    if (!ok) throw new ForbiddenException('You do not have permission to perform this action');
    return true;
  }
}

/** Tenant-defined role overrides the built-in one of the same name. */
export async function resolvePermissions(prisma: PrismaService, tenantId: string, role: string): Promise<string[]> {
  const custom = await prisma.roleDefinition.findUnique({
    where: { tenantId_name: { tenantId, name: role } },
  });
  if (custom) return (custom.permissions as string[]) ?? [];
  return DEFAULT_ROLES[role]?.permissions ?? [];
}
