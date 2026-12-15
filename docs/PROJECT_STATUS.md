# Project status and go-live plan

Last updated: 2026-12-15. Written from the code and from checks run in this repository. Where something has
**not** been checked against a real service, it says so.

Two separate git repositories, nothing pushed to any remote yet:

| Repo | Folder | Branch | Stack |
|---|---|---|---|
| API | `crm/` | `dev` | NestJS 10, Prisma 5.22, PostgreSQL, Redis, pnpm |
| Client | `client/` | `development` | React 18, MUI 5, Vite, react-query, Vitest, pnpm |

> Older files such as `CURRENT_STATUS.md`, `NESTJS_MIGRATION_COMPLETE.md` and `MIGRATION_SUMMARY.md` describe an
> earlier Express/Sequelize migration (Oct 2025) and are out of date. This file replaces them as the source of truth.

---

## 1. Summary

The platform is **feature-complete for its planned scope** and well covered by automated tests, but it has **never
been deployed, never run against real third-party services, and never pushed to CI**. The remaining work is mostly
production readiness (configuration, infrastructure, verification against real services), not new features.

| Check | Result |
|---|---|
| API type-check, lint (warnings fail) | clean |
| API unit tests | 118 passing |
| API end-to-end (real Postgres + Redis, 19 files) | 188 passing |
| Client type-check, lint, build | clean |
| Client tests (every screen mounted against a mocked API, plus the two-step login flow) | 35 passing |
| Docker image build | **not run** (no Docker daemon available when it was written) |
| GitHub Actions | **never run** (nothing pushed) |
| Browser / visual check of the client | **not done** |

---

## 2. What is done

### Platform and security foundations
- Multi-tenant by design: the tenant always comes from the signed token; ids sent by clients are re-checked.
- Roles and permissions (`resource:action`), built-in roles plus custom roles, escalation and last-admin protections.
- Argon2id passwords (older bcrypt hashes still verify and upgrade on next login).
- Google and Microsoft sign-in (ID-token verification, account linking, per-workspace allowed domains).
- Two-step sign-in (authenticator app, single-use codes, lockout, recovery codes); password change signs out older sessions.
- Audit log of sensitive actions with secret scrubbing and spreadsheet-safe CSV export.
- Validated DTOs everywhere (unknown fields rejected), Helmet, rate limiting, request-body sanity middleware.
- Integration credentials encrypted with AES-256-GCM; never returned by the API.
- Unauthenticated tenant listing endpoint removed; chat and WebSocket access now authenticated and tenant-scoped.

### Sales
- Contacts and leads with explainable scores, smart lists, CSV import (dry-run preview then commit), lead to contact/deal conversion, lead-source stats.
- Pipeline: configurable stages, board, stage history, stuck-deal detection, weighted forecast.
- Quotes, orders and CPQ with server-side pricing, accept-to-order, printable proposal.
- Sales engagement: templates with merge fields, sequences, power-dialer queue, meeting scheduler.
- Companies, products, tasks, analytics.

### Marketing and service
- Email campaigns with open/click/conversion tracking and unsubscribe; public landing pages that create scored leads.
- One-to-one email from a contact or lead, logged on the timeline.
- Omni-channel interaction log with per-channel stats.
- Tickets with SLA timers, internal notes, knowledge base, public help centre with tracking links.
- Field service: technicians, skills, work orders, matching, auto-assign, weekly schedule.
- Notifications (personal), header bell, internal chat over WebSockets.

### Automation and governance
- Workflows: event triggers, conditions, actions (create task, notify, update field), dry run, run history, hourly cap.
- Outbound webhooks: HMAC-SHA256 signed, retries, delivery history, secret rotation, auto-disable after repeated failures, SSRF protection.
- Privacy (GDPR) tools: search by email, export, anonymise, erase, all audited.
- Files: type and content validation, per-tenant isolation, short-lived download and share links (S3-compatible storage, Backblaze B2).
- Slack and Microsoft Teams alerts (live). Other integrations store credentials securely only (see Pending).

### Client
- Redesigned, permission-aware app (navigation shows only what a role can use), responsive tables that become cards on phones, shared UI kit.
- 30-odd routed screens covering every module above, plus public help centre and landing pages.
- Superseded legacy pages, components and services deleted (62 files).

### Engineering
- Prisma migrations in the repo; the e2e suite rebuilds its database from them on every run.
- ESLint on both repos; CI workflow written (lint, build, unit, e2e, audit, secret scan, image build).
- Seed script (requires `SEED_ADMIN_PASSWORD`, refuses production).
- Dockerfile rewritten for pnpm (multi-stage, Node 20, non-root user, health check).
- Terraform, Prometheus/Grafana/Loki configs and deploy scripts exist in the repo (see "unverified" below).

---

## 3. What is pending (not built)

| Item | Notes |
|---|---|
| SMS delivery | No provider chosen or wired. The UI says so rather than pretending. |
| Social posting and social marketing | Not built. |
| Gmail, Outlook, QuickBooks, Xero, SAP, NetSuite sync | Credentials can be stored encrypted; no sync logic. |
| Native mobile apps | The web app is responsive and has a PWA manifest only. |
| SAML / enterprise SSO | Only Google and Microsoft sign-in. |
| Billing and plans for tenants | Nothing built; needed if this is sold as SaaS. |
| Data retention policies | Erase/anonymise exist on request; no automatic retention schedule. |

---

## 4. Verified vs not verified

**Verified by automated tests** (local Postgres 17 + Redis): authentication, roles, tenant isolation, every module
above, webhook signing and SSRF rules, 2FA, file validation, import, conversion, workflows, GDPR, audit.

**Never verified against the real thing:**
- Google and Microsoft sign-in (needs real OAuth client IDs)
- Real SMTP delivery (all tests run with `OUTBOUND_DRY_RUN`)
- Slack and Teams webhooks, and webhook receivers over the public internet
- Backblaze B2 storage (tests use a fake storage)
- `docker build`, GitHub Actions, Terraform, monitoring stack, `scripts/deploy.sh`
- Any browser rendering of the client (layout, mobile, accessibility, real WebSocket in a browser)

---

## 5. Known issues and risks found while writing this

These are real gaps in the current code, ordered by importance.

1. **No startup validation of required environment variables.** If `JWT_SECRET` is missing the API starts anyway
   and tokens are signed or verified with an undefined secret. It must fail fast with a clear message.
2. **Email verification is not enforced on password sign-in.** Signup sends a code, but `login` never checks
   `emailVerified`. Decide whether unverified users may sign in.
3. **Sessions:** the JWT lasts 7 days with no refresh token, and logging out does not revoke it on the server
   (only a password change invalidates older tokens). The client stores it in `localStorage`, which any
   cross-site-scripting bug could read. An httpOnly cookie with CSRF protection is the stronger design. Undecided.
4. **Swagger docs (`/api/docs`) are exposed in every environment**, including production.
5. **Staging workflow triggers on a `develop` branch**, but the repos use `dev` and `development`. It will not
   run as configured. Check `ci.yml` branch filters too.
6. **CI security steps do not block:** `pnpm audit ... || true`, and the secret scanner is referenced as
   `trufflehog@main` (unpinned). Run `pnpm audit` now and pin the action.
7. **No structured logger with redaction** of tokens, passwords and auth headers (only the audit log scrubs). Add
   one (for example pino with `redact`) before logs go to a shared system.
8. **List endpoints mostly return everything** and the client filters in the browser (the audit log is paginated).
   Fine for small tenants; add server-side pagination before large ones.
9. **No graceful shutdown hooks** (`enableShutdownHooks`), so rolling deploys may cut in-flight requests.
10. **Client bundle is large** (Vite warns about chunks over 500 kB) and unused packages such as Redux Toolkit are
    still in `package.json`.
11. **Real client IP behind a load balancer:** rate limits and the audit log use the request IP. Confirm
    `trust proxy` is set correctly for your proxy chain in production (the tests set it for themselves).
12. **Stale documentation** listed at the top of this file should be deleted or archived.

---

## 6. What we need to do to go live

### A. Must do before any production traffic
- [ ] Add fail-fast validation of all required env vars at startup (`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`,
      `INTEGRATION_ENCRYPTION_KEY`, `FRONTEND_URL`, `PUBLIC_API_URL`, SMTP settings). Keep `.env.example` in step.
- [ ] Decide and implement email-verification policy for password sign-in.
- [ ] Decide the session model (cookie vs token, lifetime, refresh, server-side logout) and implement it.
- [ ] Disable or protect Swagger in production.
- [ ] Push both repos, open PRs, and get CI green on GitHub. Fix the branch names in the workflows.
- [ ] Run `docker build` and start the image against a real database; confirm `/health`.
- [ ] Make `pnpm audit` blocking at high severity, fix findings, pin the secret-scan action.
- [ ] Production configuration: `OUTBOUND_DRY_RUN` unset, `WEBHOOKS_ALLOW_PRIVATE_NETWORKS` unset or `false`,
      strong random `JWT_SECRET` and `INTEGRATION_ENCRYPTION_KEY` generated locally and stored in a secret manager
      (never in the repo, image or CI file), TLS in front of the API, CORS limited to the real client origin.
- [ ] Provision infrastructure: managed Postgres and Redis, object storage bucket, secret manager. Review and
      `terraform plan` the existing `terraform/` code (never applied).
- [ ] Run `prisma migrate deploy` against a fresh production database; set up automated backups and **test a restore**.
- [ ] Verify against real services: SMTP (send and unsubscribe links), Google and Microsoft sign-in (create the
      OAuth apps, set client IDs, allowed domains), Backblaze B2 upload and download, one real webhook receiver,
      Slack or Teams if used.

### B. Should do before real customers
- [ ] Structured logging with redaction; ship logs to a central place; deploy and test the Prometheus/Grafana alerts.
- [ ] Browser QA of every screen on desktop and phone; accessibility pass; keyboard and screen-reader check of dialogs.
- [ ] Add a few browser-level end-to-end tests (sign-in, create contact, convert lead, upload file).
- [ ] Load test the main list and write paths; add server-side pagination where lists can grow.
- [ ] Independent security review or penetration test, focused on tenant isolation, file upload, webhooks and SSO.
- [ ] Decide whether public workspace signup (`/auth/register-tenant`, `/auth/signup`) stays open, and add bot protection if so.
- [ ] Graceful shutdown, readiness vs liveness checks, and a rollback procedure for a bad migration.
- [ ] Privacy policy, terms, data-processing terms, and a data-retention policy (the erase tools are in place).
- [ ] Support and on-call process: who is alerted, how incidents are handled.

### C. Nice to have
- [ ] Pick an SMS provider and build SMS; build the integrations you actually need first (likely Gmail/Outlook).
- [ ] Billing and plan limits if this is a paid product.
- [ ] Code-split the client bundle; remove unused dependencies; delete stale docs.
- [ ] Native mobile or a fuller offline-capable PWA.

---

## 7. Decisions needed from the product owner

1. Session storage and lifetime (see risk 3).
2. Whether unverified emails may sign in (risk 2).
3. Which integrations and which SMS provider matter first.
4. Where this will be hosted (the repo assumes AWS via Terraform; nothing has been applied).
5. Whether tenants sign up themselves or are created by an administrator.
6. Whether billing is in scope.

---

## 8. How to run the checks yourself

```bash
# API (crm/)
pnpm exec tsc --noEmit && pnpm lint && pnpm jest
docker compose -f docker-compose.e2e.yml up -d     # throwaway Postgres + Redis
export E2E_DATABASE_URL='postgresql://postgres:<password-from-compose>@127.0.0.1:55432/crm_e2e_test'
export E2E_REDIS_URL='redis://127.0.0.1:56379'
pnpm test:e2e

# Client (client/)
pnpm exec tsc --noEmit && pnpm lint && pnpm test --run && pnpm build
```

See `README.md` for configuration, the route list, the security design and the permission model, and
`test/e2e/README.md` for what each end-to-end file covers.
