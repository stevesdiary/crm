/**
 * Development seed: one workspace, one admin and a little sample data.
 *
 *   SEED_ADMIN_PASSWORD='<choose one, 10+ chars>' pnpm prisma:seed
 *
 * Optional: SEED_TENANT_DOMAIN (default "demo"), SEED_TENANT_NAME, SEED_ADMIN_EMAIL.
 * There is no default password: you choose it, so no shared credential ever exists.
 * Safe to re-run; sample data is only added when the workspace is first created.
 * Refuses to run in production.
 */
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/common/password';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database.');
  }
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 10) {
    throw new Error('Set SEED_ADMIN_PASSWORD to a password of at least 10 characters.');
  }
  const domain = (process.env.SEED_TENANT_DOMAIN || 'demo').toLowerCase();
  const name = process.env.SEED_TENANT_NAME || 'Demo Workspace';
  const email = (process.env.SEED_ADMIN_EMAIL || `admin@${domain}.test`).toLowerCase();

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.tenant.findUnique({ where: { domain } });
    const tenant = existing ?? (await prisma.tenant.create({ data: { name, domain } }));

    await prisma.user.upsert({
      where: { email_tenantId: { email, tenantId: tenant.id } },
      update: {},
      create: {
        email,
        name: 'Admin',
        role: 'admin',
        tenantId: tenant.id,
        emailVerified: true,
        password: await hashPassword(password),
      },
    });

    if (!existing) {
      const t = tenant.id;
      await prisma.contact.createMany({
        data: [
          { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', company: 'Analytical Engines', tenantId: t },
          { firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.com', company: 'Compiler Co', tenantId: t },
          { firstName: 'Alan', lastName: 'Turing', email: 'alan@example.com', company: 'Bletchley Ltd', tenantId: t },
        ],
      });
      await prisma.lead.createMany({
        data: [
          { firstName: 'Linus', lastName: 'Torvalds', email: 'linus@example.com', company: 'Kernel Works', jobTitle: 'Chief Architect', leadSource: 'referral', tenantId: t },
          { firstName: 'Margaret', lastName: 'Hamilton', email: 'margaret@example.com', company: 'Apollo Systems', leadSource: 'website', tenantId: t },
        ],
      });
      await prisma.product.createMany({
        data: [
          { name: 'Starter plan', description: 'Up to 5 users', price: 49, category: 'Subscription', tenantId: t },
          { name: 'Onboarding session', description: 'Two-hour guided setup', price: 250, category: 'Service', tenantId: t },
        ],
      });
    }

    console.log(`${existing ? 'Workspace already existed' : 'Created workspace'} "${domain}"; admin: ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
