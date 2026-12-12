import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { Api } from './http';

export interface Session {
  token: string;
  user: { id: string; email: string; role: string };
}

export interface World {
  password: string;
  acme: { domain: string; id: string };
  other: { domain: string; id: string };
  /** admin of tenant "acme" */
  admin: Session;
  /** read-only user of tenant "acme" */
  viewer: Session;
  /** admin of a different tenant, for isolation checks */
  outsider: Session;
  login: (email: string, domain: string) => Promise<Session>;
}

/**
 * Creates two isolated tenants with unique domains (so test files never
 * collide) and signs users in. Users are seeded with a LEGACY bcrypt hash on
 * purpose: the first login exercises the transparent upgrade to Argon2id.
 */
export async function createWorld(prisma: PrismaService, api: Api): Promise<World> {
  const suffix = randomBytes(4).toString('hex');
  const password = `Pw-${randomBytes(9).toString('base64url')}-1aA`; // random per run, never reused
  const hash = await bcrypt.hash(password, 4);

  const acme = await prisma.tenant.create({ data: { name: 'Acme', domain: `acme-${suffix}` } });
  const other = await prisma.tenant.create({ data: { name: 'Other', domain: `other-${suffix}` } });
  const mk = (email: string, name: string, role: string, tenantId: string) =>
    prisma.user.create({ data: { email, name, role, password: hash, tenantId, emailVerified: true } });
  await mk('admin@acme.test', 'Admin', 'admin', acme.id);
  await mk('viewer@acme.test', 'Viewer', 'viewer', acme.id);
  await mk('admin@other.test', 'Other Admin', 'admin', other.id);

  const login = async (email: string, domain: string): Promise<Session> => {
    const r = await api.post('/auth/login', null, { email, password, tenantId: domain });
    if (r.status !== 201 || !r.body.access_token) throw new Error(`login failed for ${email}: ${r.status}`);
    return { token: r.body.access_token, user: r.body.user };
  };

  return {
    password,
    acme: { domain: acme.domain, id: acme.id },
    other: { domain: other.domain, id: other.id },
    admin: await login('admin@acme.test', acme.domain),
    viewer: await login('viewer@acme.test', acme.domain),
    outsider: await login('admin@other.test', other.domain),
    login,
  };
}

/** Random client IP per test file (own rate-limit bucket; jest isolates module state per file). */
export const nextIp = () => {
  const b = randomBytes(3);
  return `10.${b[0]}.${b[1]}.${b[2]}`;
};
