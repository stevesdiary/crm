import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { loadE2eEnv } from './env';

/**
 * Runs once before the suite: rebuilds the throwaway database from the committed
 * migrations so every run starts from a known state.
 */
export default async function globalSetup(): Promise<void> {
  loadE2eEnv();

  // Build the schema from the committed migrations, exactly like a production
  // deploy, so a missing or broken migration fails the suite. The database is
  // disposable (name-guarded in env.ts), so it is reset first.
  const reset = new PrismaClient();
  try {
    await reset.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
    await reset.$executeRawUnsafe('CREATE SCHEMA public');
  } finally {
    await reset.$disconnect();
  }
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env });
}
