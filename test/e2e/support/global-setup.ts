import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { loadE2eEnv } from './env';

/**
 * Runs once before the suite: syncs the schema to the throwaway database and
 * clears all rows so every run starts from a known state.
 */
export default async function globalSetup(): Promise<void> {
  loadE2eEnv();

  if (process.env.E2E_SKIP_SCHEMA_SYNC !== '1') {
    // The database is disposable (name-guarded above), so data loss is acceptable.
    execSync('npx prisma db push --skip-generate --accept-data-loss', {
      stdio: 'pipe',
      env: process.env,
    });
  }

  const prisma = new PrismaClient();
  try {
    const rows = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (rows.length) {
      const list = rows.map((r) => `"${r.tablename}"`).join(', ');
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    }
  } finally {
    await prisma.$disconnect();
  }
}
