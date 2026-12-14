# End-to-end API suite

Boots the real `AppModule` in-process (same global setup as `main.ts`) and drives it over HTTP with
supertest against a real Postgres and Redis. It covers auth and Argon2 upgrade, RBAC and custom roles,
tenant isolation, pipeline and CPQ maths, scoring and smart lists, engagement, tickets and SLAs, the
public portal, field-service scheduling, marketing tracking, and integration credential protection.

## Run

```bash
docker compose -f docker-compose.e2e.yml up -d          # throwaway Postgres (55432) + Redis (56379)
export E2E_DATABASE_URL='postgresql://postgres:<password-from-compose>@127.0.0.1:55432/crm_e2e_test'
export E2E_REDIS_URL='redis://127.0.0.1:56379'
npm run test:e2e
docker compose -f docker-compose.e2e.yml down
```

The password comes from `docker-compose.e2e.yml` (a dummy, local-only value). Use any local Postgres
instead if you prefer.

## Safety

* The suite **truncates every table** in the target database, so it refuses to run unless the database
  name contains `test` or `e2e`. Connection strings are read from the environment and never printed.
* `OUTBOUND_DRY_RUN` is forced on: no SMTP/SMS is ever attempted.
* JWT and encryption keys are generated per run; test passwords are random per run.
* The database schema is dropped and rebuilt with `prisma migrate deploy` on every run, so the suite also proves the committed migrations work.

## Layout

| File | Covers |
|---|---|
| `auth` | login, bcrypt to Argon2id upgrade, rate limit, SSO guards |
| `roles` | built-in/custom roles, escalation and last-admin protections, disabled users |
| `sales` | products, pipeline board/forecast, quotes, orders |
| `sales-intel` | lead scoring, smart lists, interaction timeline |
| `engagement` | templates, sequences, dialer, meeting scheduler |
| `support-desk` | tickets, SLA, knowledge base, public portal |
| `field-service` | skill matching, scheduling conflicts, auto-assign |
| `marketing` | campaigns, tracking pixel, landing pages, unsubscribe |
| `leads` | CRUD, tenant isolation, input handling, admin-only delete |
| `chat` | REST and WebSocket access control, no password hashes in responses, tenant push rooms |
| `integrations` | catalog, SSRF guard, credentials encrypted at rest |
| `audit` | what is recorded, filters, CSV export safety, secret scrubbing, tenant isolation |
| `security` | change password and token invalidation, two-step enrol/login/lockout/replay, recovery codes |
| `gdpr` | search, export, anonymise, erase, permissions, audit trail |
| `webhooks` | CRUD, SSRF rules, signing, retries, auto-disable, secret shown once |
| `workflows` | triggers, conditions, actions, dry run, run cap, tenant isolation |
| `files` | upload validation, tenant isolation, download and share links, storage not configured |
| `conversion` | lead conversion, CSV import (dry run and commit), one-to-one email |
| `core-records` | accounts, tasks, notifications, activities, analytics: tenant isolation and permissions |

Each file creates its own uniquely named tenants and client IP, so files are independent.

Not covered (needs real accounts): real Google/Microsoft sign-in, real SMTP/SMS, live Slack/Teams and webhook receivers, real Backblaze B2.
