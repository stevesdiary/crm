# CRM Platform Expansion Plan

Goal: grow the CRM from a thin contacts/leads/tickets core into a Salesforce-style suite covering
Sales, Service, Marketing, Field Service and Platform (security, mobile, integrations).

## 1. Where we started (audit)

| Area | Backend (NestJS + Prisma) | Client (React + MUI/Tailwind) |
|---|---|---|
| Auth / tenants | `auth` (JWT, OTP email), tenant guard | Login, Signup, TenantRegistration |
| Contacts, Accounts | CRUD | Contacts list only is routed |
| Leads | CRUD (score field only, no scoring logic) | `LeadManagement` page (not routed) |
| Opportunities | CRUD, no stages/forecast | `OpportunityManagement` (not routed) |
| Tasks / Activities / Notifications | CRUD | pages exist, not routed |
| Tickets | create + list + get only | `TicketManagement` (not routed) |
| Products | CRUD | list page |
| Files | S3 upload | `FilesPage` |
| Chat / WebSocket | internal user chat | none |
| Analytics, Health metrics | basic aggregates | `Analytics`, `Reports` |
| Workflows, Webhooks, GDPR, Audit, Integrations | **docs and client pages only, no backend** | pages exist, call non-existent APIs |

Defects found while auditing (fixed in this change):

1. `RolesGuard` was registered globally, so it ran before `JwtAuthGuard` and read `user.roles`
   (the model has `role`). Every `@Roles()` route failed. Now a route-level guard that reads `user.role`.
2. Client `ProtectedRoute` had auth commented out ("temporarily bypass"). Restored.
3. Client calls `/api/v1/*` (and `/auth/*`); backend had no prefix. Added the `api/v1` prefix, keeping `/auth/*` and `/health` unprefixed so both client styles work.
3b. Client calls `GET /auth/me`, which did not exist, and `login` returned no `user`. Both added. OTP codes used `Math.random`; now `crypto.randomInt`. The JWT strategy returned the password hash on `req.user`; now stripped.
4. Tickets had no update/delete route; no SLA data.
5. Only 2 client routes were registered. All feature pages are now routed.

## 2. Target architecture

```mermaid
flowchart LR
  subgraph Client[React client - PWA, responsive]
    NAV[Grouped nav + permission-aware]
    P1[Pipeline board] --- P2[Quotes/Orders] --- P3[Engagement] --- P4[Marketing]
    P5[Inbox] --- P6[Support + KB] --- P7[Field Service] --- P8[Integrations / Roles]
  end
  subgraph API[NestJS API /api/v1]
    G[JwtAuthGuard > TenantGuard > PermissionsGuard]
    SALES[pipeline / cpq / engagement / smart-lists / lead-scoring]
    MKT[marketing / landing pages]
    SVC[omnichannel / support / SLA / KB / portal]
    FS[field-service]
    PLAT[roles / integrations]
  end
  DB[(PostgreSQL via Prisma)]
  Client --> G --> SALES & MKT & SVC & FS & PLAT --> DB
  PLAT -->|AES-256-GCM encrypted credentials| EXT[Slack / Teams / Email / Accounting / ERP]
  PUB[Public: landing pages, customer portal, KB] --> MKT & SVC
```

## 2b. Sign in with Google and Microsoft

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client (GIS / MSAL popup)
  participant IdP as Google / Microsoft
  participant A as API /auth/oauth/:provider
  U->>C: Click "Continue with Google/Microsoft" (+ workspace domain)
  C->>IdP: OIDC popup, nonce
  IdP-->>C: ID token (JWT)
  C->>A: { idToken, tenantDomain, nonce }
  A->>IdP: Fetch JWKS (cached), verify signature, iss, aud, exp, nonce
  A->>A: Resolve tenant, find identity by (provider, subject, tenant)
  alt known identity
    A-->>C: CRM JWT + user
  else verified email matches an existing user
    A->>A: Link identity, then CRM JWT
  else tenant allows this email domain (JIT)
    A->>A: Create user (role "user"), link, then CRM JWT
  else
    A-->>C: 403 (ask an admin to invite you)
  end
```

Security decisions:
- Identity is keyed on the provider `sub` (Microsoft: `tid` + `oid`), never on email.
- Email-based linking only when the provider proves ownership: Google `email_verified`, Microsoft `xms_edov` claim. Otherwise the user signs in with their password and links from Settings (`POST /auth/oauth/:provider/link`).
- No open sign-up: just-in-time accounts only for domains an admin put on the tenant allow-list.
- Only the ID-token flow is used (no client secret is needed or stored). Client IDs are public config.

## 3. Feature map (requested capability -> delivery)

| # | Capability | Backend module | Key behaviour |
|---|---|---|---|
| 1 | Contact & lead management | `smart-lists`, `lead-scoring`, `omnichannel` | Rule-based score with factor breakdown; saved filters (smart lists) with live evaluation; unified interaction history per contact |
| 2 | Pipeline & deals | `pipeline` | Stage config, kanban board, stage history, bottleneck detection (avg days in stage vs. stalled deals), weighted forecast by month |
| 3 | Quotes, orders, CPQ | `cpq` | Quote with line items, discount and tax maths server-side, quote from opportunity, accept -> order, printable proposal HTML |
| 4 | Sales engagement | `engagement` | Email templates with merge fields, multi-step sequences + enrolments, power-dialer queue, call logging, meeting types + booking with conflict check |
| 5 | Marketing automation | `marketing` | Email/SMS/social/landing campaigns, recipients, engagement funnel (sent/open/click/convert), public landing pages that create leads |
| 6 | Omni-channel | `omnichannel` | One interaction log for email/call/chat/social/sms/whatsapp with direction, per-contact timeline, channel stats |
| 7 | Ticketing & self-service | `support` | SLA policies applied on create, breach detection, comments (internal/public), KB articles, customer portal via unguessable token |
| 8 | Field service | `field-service` | Technicians with skills, work orders, skill + availability matching, auto-assign, overlap protection |
| 9 | Mobile, security, integrations | `roles`, `integrations` | Permission matrix (default + tenant-defined roles), encrypted credential storage, Slack/Teams working connector, provider catalog for email/accounting/ERP, responsive layout + PWA |

## 4. Build order

```mermaid
gantt
  dateFormat X
  axisFormat %s
  section Foundation
  Fix guards, prefix, schema     :a1, 0, 1
  Roles / permissions            :a2, 1, 1
  section Sales
  Pipeline + scoring + smart lists :b1, 2, 1
  CPQ                            :b2, 3, 1
  Engagement                     :b3, 4, 1
  section Service
  Omni-channel                   :c1, 5, 1
  Support + KB + portal          :c2, 6, 1
  Field service                  :c3, 7, 1
  section Growth and platform
  Marketing                      :d1, 8, 1
  Integrations                   :d2, 9, 1
  section Client
  Pages, nav, routing, mobile    :e1, 10, 2
```

## 5. Engineering rules applied to every new module

- Every query is scoped by `tenantId` from the JWT user; ids from the client are always re-checked against the tenant.
- DTOs use `class-validator` (the global pipe has `whitelist` + `forbidNonWhitelisted`), no `any` request bodies, so no mass assignment.
- Money is computed server-side from line items, never trusted from the client.
- Secrets (integration credentials, webhook URLs) are encrypted with AES-256-GCM using `INTEGRATION_ENCRYPTION_KEY`, never returned by the API, never logged.
- Outbound URLs are https-only and private/loopback hosts are rejected (SSRF guard).
- Public endpoints (landing pages, portal) are rate limited and expose only whitelisted fields.

## 6. Honest limits / follow-ups

- Real third-party delivery (SMS gateway, social posting, QuickBooks/SAP API calls, OAuth for mail) needs provider accounts. The provider catalog, credential storage, connection test and sync log are in place; only Slack/Teams webhooks actually call out today.
- Email campaign sending uses the existing SMTP `EmailService`; no open/click tracking pixel host is deployed, so open/click are recorded through the tracking endpoints.
- Native iOS/Android apps are out of scope; the client is an installable PWA with a responsive shell.
- The new tables are in `prisma/schema.prisma` but no migration has been generated yet. Run `pnpm prisma migrate dev --name crm_suite_expansion` and commit the result; production deploys use `prisma migrate deploy`, which only applies committed migrations.

## 7. Status and how to run (updated after implementation)

All nine capability areas plus Google/Microsoft sign-in are implemented on the API and have a client screen.

| Area | API prefix | Client route |
|---|---|---|
| Smart lists, lead scoring | `/api/v1/smart-lists`, `/lead-scoring` | `/leads` |
| Pipeline, forecast, bottlenecks | `/api/v1/pipeline` | `/pipeline` |
| Quotes, orders, proposals | `/api/v1/quotes`, `/orders` | `/quotes` |
| Sales engagement | `/api/v1/engagement` | `/engagement` |
| Marketing, landing pages | `/api/v1/marketing`, public `/api/v1/public/...` | `/marketing`, `/p/:workspace/:slug` |
| Omni-channel | `/api/v1/interactions` | `/inbox`, `/contacts/:id` |
| Support, SLA, KB, portal | `/api/v1/tickets`, `/kb/articles`, public `/api/v1/public/...` | `/support`, `/portal/:workspace` |
| Field service | `/api/v1/field-service` | `/field-service` |
| Roles, integrations | `/api/v1/roles`, `/integrations` | `/team`, `/integrations` |
| Google / Microsoft sign-in | `/auth/oauth/*` | `/login`, `/team` (Sign-in & security) |

Also changed: passwords now use Argon2id (legacy bcrypt hashes verify via `bcryptjs` and are upgraded on next login); products no longer trust a client-supplied `tenantId`; opportunities gained update/delete; register-tenant validates the workspace name and needs 10+ character passwords.

### Run it

```bash
# API
cd crm && pnpm install
pnpm prisma generate && pnpm prisma migrate dev --name crm_suite_expansion
# set in your own .env (see .env.example): DATABASE_URL, REDIS_URL, JWT_SECRET,
#   INTEGRATION_ENCRYPTION_KEY (openssl rand -base64 32), GOOGLE_CLIENT_ID, MICROSOFT_CLIENT_ID, PUBLIC_API_URL
pnpm start:dev

# Client
cd client && pnpm install && pnpm dev               # VITE_API_URL points at the API
```

### Enabling Google and Microsoft sign-in

- **Google:** Cloud Console > APIs & Services > Credentials > OAuth client ID (Web). Add your client origin (for example `http://localhost:5174`) under Authorized JavaScript origins. Put the client ID in `GOOGLE_CLIENT_ID` on the API.
- **Microsoft:** Entra ID > App registrations > New (Single-page application). Add your client origin as a SPA redirect URI. Put the Application (client) ID in `MICROSOFT_CLIENT_ID`. Optional claim `xms_edov` (ID token) lets verified Microsoft emails link to existing users; without it users link from Security settings.
- The client reads the IDs from `/auth/oauth/config`, so no client-side env var is needed. Providers without an ID are hidden.

### Verification performed

- 133 end-to-end API checks against a throwaway Postgres + Redis (tenant isolation, RBAC, SSRF rejection, encryption at rest, SLA, matching, funnel, Argon2 upgrade).
- 13 backend unit tests, 21 client render tests, client `tsc` clean, production build passes.
- Not exercised: a real Google/Microsoft sign-in (needs your client IDs), real SMTP delivery, and a visual browser pass (the browser tool disconnected).

### Known follow-ups

- Four older backend test suites (`tests/controllers`, `tests/services`, `security.middleware`) import files from the removed Express/Sequelize layout and cannot compile; port or delete them.
- The client keeps its session token in `localStorage` (existing behaviour). An httpOnly cookie plus CSRF protection would be stronger.
- Workflows, webhooks, GDPR and audit-log screens from earlier client pages have no backend yet.
