import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ALL_PERMISSIONS, DEFAULT_ROLES } from '../common/permissions';
import { resolvePermissions } from '../common/guards/permissions.guard';

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  catalog() { return { permissions: ALL_PERMISSIONS }; }

  async list(tenantId: string) {
    const custom = await this.prisma.roleDefinition.findMany({ where: { tenantId } });
    const customByName = new Map(custom.map((c) => [c.name, c]));
    const builtIn = Object.entries(DEFAULT_ROLES).map(([name, def]) => {
      const o = customByName.get(name);
      return { name, description: o?.description ?? def.description, permissions: (o?.permissions as string[]) ?? def.permissions, builtIn: true, customized: !!o };
    });
    const extra = custom.filter((c) => !(c.name in DEFAULT_ROLES)).map((c) => ({ name: c.name, description: c.description, permissions: c.permissions as string[], builtIn: false, customized: true }));
    return [...builtIn, ...extra];
  }

  async me(tenantId: string, role: string) {
    return { role, permissions: await resolvePermissions(this.prisma, tenantId, role) };
  }

  async upsert(tenantId: string, name: string, description: string | undefined, permissions: string[]) {
    if (name === 'admin') throw new ForbiddenException('The admin role cannot be modified');
    const bad = permissions.filter((p) => !ALL_PERMISSIONS.includes(p));
    if (bad.length) throw new BadRequestException(`Unknown permissions: ${bad.join(', ')}`);
    const clean = [...new Set(permissions)];
    return this.prisma.roleDefinition.upsert({
      where: { tenantId_name: { tenantId, name } },
      create: { tenantId, name, description, permissions: clean },
      update: { description, permissions: clean },
    });
  }

  async remove(tenantId: string, name: string) {
    const inUse = await this.prisma.user.count({ where: { tenantId, role: name } });
    if (inUse && !(name in DEFAULT_ROLES)) throw new ConflictException(`${inUse} user(s) still have this role`);
    const r = await this.prisma.roleDefinition.deleteMany({ where: { tenantId, name } });
    if (!r.count) throw new NotFoundException('No custom role with that name');
    return { deleted: true, revertedToDefault: name in DEFAULT_ROLES };
  }

  users(tenantId: string) {
    return this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true, email: true, role: true, status: true, emailVerified: true }, orderBy: { name: 'asc' }, take: 500 });
  }

  async assign(tenantId: string, actor: { id: string; role: string }, userId: string, role: string) {
    const roles = await this.list(tenantId);
    if (!roles.some((r) => r.name === role)) throw new BadRequestException('Unknown role');
    // Only a real admin may hand out or take away admin; prevents escalation via a custom role with roles:write
    if (role === 'admin' && actor.role !== 'admin') throw new ForbiddenException('Only an admin can grant the admin role');
    const target = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.role === 'admin' && actor.role !== 'admin') throw new ForbiddenException('Only an admin can change an admin');
    if (target.role === 'admin' && role !== 'admin') {
      const admins = await this.prisma.user.count({ where: { tenantId, role: 'admin', status: 'active' } });
      if (admins <= 1) throw new ConflictException('A workspace needs at least one admin');
    }
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { role } });
    return { id: updated.id, role: updated.role };
  }

  async setStatus(tenantId: string, actorId: string, userId: string, status: 'active' | 'disabled') {
    if (userId === actorId) throw new BadRequestException('You cannot change your own status');
    const target = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.role === 'admin' && status === 'disabled') {
      const admins = await this.prisma.user.count({ where: { tenantId, role: 'admin', status: 'active' } });
      if (admins <= 1) throw new ConflictException('A workspace needs at least one active admin');
    }
    await this.prisma.user.update({ where: { id: userId }, data: { status } });
    return { id: userId, status };
  }
}
