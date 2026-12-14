import { randomBytes } from 'node:crypto';

/**
 * Environment for the e2e suite. Loaded before any application code.
 *
 * The suite TRUNCATES every table in the target database, so it only runs
 * against a database whose name contains "test" or "e2e". Connection strings
 * come from the environment and are never printed.
 *
 *   E2E_DATABASE_URL   postgres connection string for a throwaway database
 *   E2E_REDIS_URL      redis connection string (defaults to a local instance)
 */
export function loadE2eEnv(): void {
  const dbUrl = process.env.E2E_DATABASE_URL;
  if (!dbUrl) {
    throw new Error(
      'E2E_DATABASE_URL is not set. Point it at a throwaway Postgres database ' +
        '(see test/e2e/README.md, e.g. `docker compose -f docker-compose.e2e.yml up -d`).',
    );
  }
  let dbName = '';
  try {
    dbName = new URL(dbUrl).pathname.replace(/^\//, '');
  } catch {
    throw new Error('E2E_DATABASE_URL is not a valid connection URL.');
  }
  if (!/(test|e2e)/i.test(dbName)) {
    throw new Error(
      'Refusing to run: the e2e suite wipes its database, so the database name must contain "test" or "e2e".',
    );
  }

  process.env.DATABASE_URL = dbUrl;
  process.env.REDIS_URL = process.env.E2E_REDIS_URL || 'redis://127.0.0.1:6379';
  process.env.NODE_ENV = 'test';
  // Never contact real SMTP/SMS providers from tests
  process.env.OUTBOUND_DRY_RUN = 'true';
  process.env.SEQUENCE_RUNNER_ENABLED = 'false';
  // Webhook tests deliver to a receiver on 127.0.0.1; the SSRF test turns this off for itself
  process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'true';
  process.env.WEBHOOK_RETRY_DELAYS_MS = '20,20';
  // Throwaway secrets generated per run
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  // Provider client IDs are public identifiers; fake ones enable the SSO config endpoint
  process.env.GOOGLE_CLIENT_ID = 'e2e-client.apps.googleusercontent.com';
  process.env.MICROSOFT_CLIENT_ID = '00000000-0000-0000-0000-000000000001';
  process.env.PUBLIC_API_URL = 'http://localhost:3000';
  process.env.FRONTEND_URL = 'http://localhost:5174';
}

loadE2eEnv();
