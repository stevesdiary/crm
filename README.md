# CRM Platform: sales, marketing, service and field teams in one workspace

A multi-tenant CRM built with **NestJS + Prisma + PostgreSQL** (this repository) and a **React + MUI** client (the sibling `client/` folder). Every company gets its own isolated workspace, and every screen adapts to what the signed-in person is allowed to do.

> **Status:** the capabilities below are implemented and tested. Items marked *not built* are deliberately listed so nobody has to guess. See [Known limitations](#known-limitations). For what is done, what is pending and the go-live checklist, see [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).

## What it does

| Area | What you get | Status |
|---|---|---|
| **Contacts & leads** | Profiles, one cross-channel conversation timeline per contact, explainable 0-100 lead scores, smart lists that stay current | Built |
| **Pipeline & deals** | Configurable stages, drag-and-drop board, stage history, stuck-deal detection, weighted forecast by month | Built |
| **Quotes, orders & CPQ** | Quotes from deals or scratch, server-side pricing, accept-to-order (closes the deal), printable proposals | Built |
| **Sales engagement** | Email templates with merge fields, multi-step sequences, power-dialer queue with call logging, meeting scheduler that prevents double-booking | Built |
| **Marketing** | Email campaigns with open, click and conversion tracking, unsubscribe handling, public landing pages that create scored leads | Built (email). SMS and social: *not built* |
| **Omni-channel** | One log for email, calls, chat, social, SMS and meetings, with per-channel statistics | Built (logging) |
| **Support & self-service** | Tickets with SLA timers, internal notes, knowledge base, public help centre where customers track requests | Built |
| **Field service** | Technicians with skills, work orders, skill and availability matching, auto-assign, weekly schedule board | Built |
| **Sign-in & security** | Google and Microsoft sign-in, Argon2id passwords, two-step sign-in (authenticator app + recovery codes), password change that signs out other devices, roles and permissions, tenant isolation, encrypted integration credentials | Built |
| **Audit log** | Who signed in, changed roles, connected integrations, exported or erased data. Filterable, CSV export (spreadsheet-formula safe), secrets scrubbed | Built |
| **Privacy (GDPR)** | Find a person by email, export their data as JSON, anonymise or erase them. Every step is audited | Built |
| **Workflows** | When X happens and conditions match, create a task, send a notification or update a record. Dry-run, run history, hourly run cap | Built |
| **Webhooks** | Signed (HMAC-SHA256) event delivery to your own URLs with retries, delivery history, secret rotation and SSRF protection | Built |
| **Files** | Upload (type and content checked), download and time-limited share links, per-tenant isolation | Built; needs B2 storage configured |
| **Import, convert, email** | CSV contact import with dry-run preview, lead to contact (and deal) conversion, one-to-one email logged on the timeline | Built (email needs SMTP) |
| **Integrations** | Slack and Microsoft Teams alerts (live). Gmail, Outlook, QuickBooks, Xero, SAP, NetSuite store credentials securely | Chat: built. Others: *sync not built* |
| **Mobile** | Responsive layout and installable web app (PWA manifest) | Responsive web. Native apps: *not built* |
| **Also present** | Tasks, activities, notifications, accounts, products, file storage (S3-compatible), internal chat over WebSockets, analytics | Built (older modules) |

## Quick start

### Prerequisites

- Node.js 20+ and [pnpm](https://pnpm.io)
- PostgreSQL 15+
- Redis 7+ (used for email-verification codes)
- Docker (optional, for the bundled stack)

### 1. API

```bash
cd crm
pnpm install

cp .env.example .env          # then fill in the values, see "Configuration"
pnpm prisma generate
pnpm prisma migrate dev

pnpm start:dev                # http://localhost:3000
```

`migrate dev` applies every migration in `prisma/migrations/`, including `20261212000000_crm_suite_expansion` for the CRM-suite tables. Production deploys run `prisma migrate deploy`. When you change `schema.prisma`, run `pnpm prisma migrate dev --name <change>` and commit the new folder.

Create your first workspace from the sign-up page, seed a demo workspace with sample data (you choose the admin password; it refuses to run in production):

```bash
SEED_ADMIN_PASSWORD='<choose a password>' pnpm prisma:seed   # workspace "demo", admin admin@demo.test
```

or register one through the API:

```bash
curl -X POST http://localhost:3000/auth/register-tenant -H 'Content-Type: application/json' \
  -d '{"tenantName":"Acme","domain":"acme","name":"Your Name","email":"you@example.com","password":"choose-a-long-password"}'
```

### 2. Client

```bash
cd client
pnpm install
VITE_API_URL=http://localhost:3000 pnpm dev     # http://localhost:5173 by default
```

Set `FRONTEND_URL` on the API to the exact origin the client runs on, or the browser will block requests (CORS).

### Docker

```bash
docker-compose up -d     # app, postgres, redis, prometheus, grafana, loki
```

### Troubleshooting

- **"Ignored build scripts" from pnpm:** harmless for this project. `pnpm prisma generate` is the only step that matters after install.
- **Blank page in the browser on a port you used for another project:** a leftover service worker can serve that project's files. Use a different port or clear site data for `localhost:<port>`.
- **Google or Microsoft button missing:** the API has no client ID for that provider, so it is hidden on purpose.

## Configuration

Copy `.env.example` and fill in the values. **Never commit `.env`.** The values below are placeholders.

| Variable | Needed for | Notes |
|---|---|---|
| `DATABASE_URL` | Required | `postgresql://USER:PASS@HOST:5432/DB` |
| `REDIS_URL` | Required | `redis://HOST:6379` |
| `JWT_SECRET` | Required | Long random string. Generate with `openssl rand -hex 32` |
| `PORT`, `NODE_ENV` | Optional | Defaults to 3000 |
| `FRONTEND_URL` | Required for browsers | Allowed CORS origin |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME` | Email (verification codes, campaigns, sequences) | Without SMTP, emails are not delivered |
| `OTP_LENGTH`, `OTP_EXPIRY_MINUTES`, `OTP_RESEND_COOLDOWN_SECONDS` | Optional | Email verification tuning |
| `GOOGLE_CLIENT_ID` | Google sign-in | Public client ID, no secret needed |
| `MICROSOFT_CLIENT_ID` | Microsoft sign-in | Public application ID, no secret needed |
| `INTEGRATION_ENCRYPTION_KEY` | Integrations | 32 random bytes, base64. Generate with `openssl rand -base64 32`. Lose it and stored credentials cannot be read |
| `PUBLIC_API_URL` | Email campaigns | Public base URL of the API, used in unsubscribe and tracking links |
| `OUTBOUND_DRY_RUN` | Development and tests | `true` means no email or SMS provider is ever contacted; sends are recorded as delivered |
| `SEQUENCE_RUNNER_ENABLED` | Optional | `true` runs due sequence steps every 5 minutes. Otherwise use the "Run due steps" button |
| `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET_NAME`, `B2_REGION` | File uploads | S3-compatible storage (Backblaze B2). Uploads answer 503 until these are set |
| `WEBHOOKS_ALLOW_PRIVATE_NETWORKS` | Tests and local development only | Leave unset or `false` in production. `true` lets webhooks call private addresses, which disables the SSRF protection |
| `WEBHOOK_RETRY_DELAYS_MS` | Optional | Comma-separated retry delays for webhook delivery (default `1000,5000`, so up to three attempts) |

The API fails fast on missing integration encryption settings when a credential is saved, and never prints or returns secret values.

### Enabling Google and Microsoft sign-in

The client sends the provider's signed ID token to the API, which verifies the signature, issuer, audience, expiry and nonce. No client secret is involved.

- **Google:** Cloud Console > APIs & Services > Credentials > *OAuth client ID* (Web application). Add your client's origin under *Authorized JavaScript origins*, then set `GOOGLE_CLIENT_ID`.
- **Microsoft:** Entra ID > App registrations > New, platform *Single-page application*, redirect URI = your client's origin. Set `MICROSOFT_CLIENT_ID`.
- **Who can sign in:** a person must already have an account (or an admin must have allow-listed their email domain under *Team & access > Sign-in & security*). Accounts are matched on the provider's user ID, never on email alone. Microsoft email addresses only link automatically if the optional `xms_edov` claim is enabled; otherwise people link from *Sign-in & security* after signing in with a password.

## Roles and permissions

Permissions look like `quotes:write`. Built-in roles:

| Role | Can |
|---|---|
| `admin` | Everything |
| `manager` | Sales, marketing and service, plus read access to people and integrations |
| `sales` | Contacts, leads, deals, quotes, outreach |
| `support` | Tickets, knowledge base, conversations |
| `technician` | Work orders and tickets |
| `viewer` | Read-only |

Admins can customise any role except `admin`, or create new ones, under *Team & access*. The client hides what a role can't use, and the API enforces it regardless. The last admin of a workspace can't be demoted or disabled, and only an admin can grant admin.

## API

- Base path **`/api/v1`**. Authentication (`/auth/*`) and `/health` are not prefixed.
- Interactive docs at **`/api/docs`** (Swagger).
- Bearer JWT on everything except the public endpoints below. The tenant always comes from the token, never from the request.

| Area | Routes |
|---|---|
| Auth | `POST /auth/login`, `/auth/register-tenant`, `/auth/signup`, `GET /auth/me`, `POST /auth/oauth/:provider`, `/auth/oauth/:provider/link`, `GET /auth/oauth/config`, `PATCH /auth/sso/settings` |
| Roles | `GET /roles/me`, `/roles`, `PUT /roles/:name`, `PATCH /roles/users/:id/role` |
| Pipeline | `/pipeline/board`, `/pipeline/forecast`, `/pipeline/bottlenecks`, `POST /pipeline/opportunities/:id/move` |
| Leads | `/smart-lists`, `/lead-scoring/recalculate` |
| Quotes & orders | `/quotes`, `POST /quotes/:id/accept`, `GET /quotes/:id/proposal`, `/orders` |
| Engagement | `/engagement/templates`, `/sequences`, `/dialer/queue`, `/calls`, `/meetings` |
| Marketing | `/marketing/campaigns`, `/marketing/landing-pages` |
| Inbox | `/interactions`, `/interactions/timeline/contact/:id` |
| Support | `/tickets`, `/tickets/sla/summary`, `/kb/articles` |
| Field service | `/field-service/technicians`, `/work-orders`, `/work-orders/:id/matches`, `/scheduler` |
| Integrations | `/integrations/catalog`, `/integrations` |
| Security | `GET /auth/security`, `POST /auth/security/change-password`, `/auth/2fa/setup`, `/auth/2fa/enable`, `/auth/2fa/disable`, `/auth/2fa/login` |
| Audit | `GET /audit/logs`, `/audit/actions`, `/audit/export` |
| Privacy | `GET /gdpr/search?email=`, `GET /gdpr/:type/:id/export`, `POST /gdpr/:type/:id/anonymize`, `/erase` (`type` is `contacts` or `leads`; body `{"confirm":true}`) |
| Webhooks | `/webhooks`, `/webhooks/events`, `POST /webhooks/:id/test`, `/rotate-secret`, `GET /webhooks/:id/deliveries` |
| Workflows | `/workflows`, `/workflows/meta`, `POST /workflows/:id/toggle`, `/test`, `GET /workflows/:id/executions` |
| Files | `/files`, `/files/status`, `POST /files/upload`, `GET /files/:id/download`, `POST /files/:id/share`, `DELETE /files/:id` |
| Conversion & import | `POST /leads/:id/convert`, `GET /leads/stats/sources`, `POST /contacts/import?dryRun=`, `POST /interactions/email` |
| Records | `/accounts`, `/tasks`, `/notifications` (personal), `/notifications/unread-count`, `/analytics/*` |

**Public endpoints** (no sign-in, rate limited, whitelisted fields only): `/public/:workspace/kb`, `/public/:workspace/tickets`, `/public/portal/tickets/:token`, `/public/:workspace/landing/:slug`, `/public/m/open/:token`, `/public/m/unsubscribe/:token`.

Client routes: `/dashboard`, `/analytics`, `/tasks`, `/contacts`, `/accounts`, `/leads`, `/pipeline`, `/quotes`, `/products`, `/engagement`, `/marketing`, `/inbox`, `/support`, `/field-service`, `/files`, `/workflows`, `/webhooks`, `/integrations`, `/team`, `/audit`, `/privacy`, `/notifications`, `/account/security`, plus public `/portal/:workspace` and `/p/:workspace/:page`.

## Architecture

```
src/
├── auth/            # login, JWT, email OTP, Google/Microsoft sign-in
├── roles/           # custom roles, permissions, user access
├── common/          # permissions, guards, password hashing, helpers
├── contacts/ leads/ accounts/ products/ tasks/ activities/   # core records
├── opportunities/   # deals
├── pipeline/        # stages, board, forecast, bottlenecks
├── sales-intel/     # lead scoring, smart lists
├── cpq/             # quotes, orders, proposals
├── engagement/      # templates, sequences, dialer, meetings
├── marketing/       # campaigns, landing pages, tracking
├── omnichannel/     # unified interaction log
├── tickets/ support/# tickets, SLA, knowledge base, customer portal
├── field-service/   # technicians, work orders, matching
├── integrations/    # connector catalogue, encrypted credentials
├── analytics/ health-metrics/ notifications/ files/ chat/ websocket/
├── email/ redis/ prisma/ health/
```

```
client/src/
├── pages/           # one file per screen
├── components/ui/   # design system: tables, dialogs, chips, toasts
├── components/      # layout, sign-in buttons
├── services/        # typed API layer (crm.ts)
├── hooks/ lib/      # permissions, formatting, SSO helpers
└── router/          # lazy-loaded routes
```

**Data:** PostgreSQL through Prisma, every business table carries `tenant_id`, and every query filters on it.

## Security design

- **Passwords:** Argon2id. Older bcrypt hashes still verify and are upgraded on the next successful login.
- **Tenant isolation:** the tenant comes from the verified token. Identifiers sent by clients are always re-checked against that tenant.
- **Input:** validated DTOs reject unknown fields, so clients can't set fields like `tenantId` or totals.
- **Secrets:** integration credentials are encrypted with AES-256-GCM before storage and are never returned by the API.
- **Outbound calls:** Slack and Teams webhook URLs must be `https` on official domains, and redirects are refused.
- **Sign-in:** rate limited, with constant-time handling for unknown users. Two-step codes are single-use, locked out after repeated failures, and the password-only step never counts as a session. Changing a password invalidates older tokens.
- **Webhooks:** https only, public addresses only (re-checked when the connection is made, which defeats DNS rebinding), no redirects, responses never read, payloads signed with a per-webhook secret that is shown once.
- **Files:** the tenant comes from the token, never from a client-supplied key; types are checked by extension and file signature; download links expire in minutes.
- **Audit:** secret-looking values are scrubbed before they are stored; the CSV export neutralises spreadsheet formulas.
- **Public pages:** per-endpoint rate limits, unguessable ticket tokens, a honeypot field on forms, and article text is shown as plain text.

## Testing

```bash
# API
pnpm test                                    # jest
pnpm jest tests/platform.unit.test.ts        # a single unit-test file
pnpm exec tsc --noEmit                       # type-check
pnpm lint                                    # eslint, fails on warnings

# API end-to-end (real Postgres + Redis, 188 tests across 19 files; runs in CI)
docker compose -f docker-compose.e2e.yml up -d
export E2E_DATABASE_URL='postgresql://postgres:<password from docker-compose.e2e.yml>@127.0.0.1:55432/crm_e2e_test'
export E2E_REDIS_URL='redis://127.0.0.1:56379'
pnpm test:e2e                                # rebuilds that database from the migrations; refuses names without "test"/"e2e"

# Client
cd client
pnpm test --run                              # vitest, every screen is mounted against a mocked API
pnpm exec tsc --noEmit && pnpm build
```

## Deployment

- `terraform/` AWS infrastructure, `monitoring/` Prometheus, Grafana and Loki configs, `scripts/deploy.sh` runs `prisma migrate deploy` and a health check.
- Before the first deploy: set every required variable above, run `pnpm prisma migrate deploy`, and confirm `GET /health` returns `ok`.
- Production checklist: TLS in front of the API, `PUBLIC_API_URL` set to the public address, `OUTBOUND_DRY_RUN` unset, SMTP configured, backups, and alert rules.

## Known limitations

- **Not built:** SMS delivery (no provider is wired), social posting, Gmail/Outlook/QuickBooks/Xero/SAP/NetSuite sync (credentials can be stored), native mobile apps. About 35 older client pages from before the redesign are still in `client/src/pages` but are not routed; they are superseded by the screens above.
- **Not verified against real services:** Google/Microsoft sign-in, SMTP delivery, Slack/Teams and webhook receivers over the internet, and Backblaze B2. Everything else is covered by the automated suites.
- **Docker image:** the `Dockerfile` was rewritten for pnpm (multi-stage, Node 20, runs as the unprivileged `node` user, `/health` health check). Its steps were verified outside Docker, because no Docker daemon was running here; run `docker build .` once to confirm before relying on the CI `build` job.
- **Session storage:** the client keeps its token in `localStorage`; an httpOnly cookie with CSRF protection would be stronger.

## Contributing

1. Create a branch from `dev`.
2. Keep changes focused, add or update tests, and run the type-check and tests above.
3. Open a pull request describing the change and how you verified it.

## License

MIT
