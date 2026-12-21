# showflow

Lead and appointment platform for multi-location showrooms: capture, route and follow up every request, and connect store sales back to ad channels.

## Repository layout

```
apps/
  api/        Express API (Node.js, TypeScript)
  web/        React + Vite back-office app
  widget/     Embeddable loader script (vanilla TypeScript, single IIFE file)
packages/
  shared/     Shared types and zod schemas
  ui/         Design tokens and base components
```

pnpm workspaces monorepo, TypeScript strict everywhere.

## Requirements

- Node.js 26 (Active LTS, see `.nvmrc`)
- pnpm (version pinned in `package.json` → `packageManager`)
- Docker with Docker Compose (Postgres 16 and Mailpit for local development)

### Windows setup

1. **Node.js 26** – install the LTS build from <https://nodejs.org> or via
   [nvm-windows](https://github.com/coreybutler/nvm-windows):
   ```powershell
   nvm install 26
   nvm use 26
   ```
2. **pnpm**:
   ```powershell
   npm install -g pnpm
   ```
3. **Docker Desktop with WSL2**:
   - Enable WSL2: `wsl --install` in an elevated PowerShell, then reboot.
   - Install Docker Desktop from <https://www.docker.com/products/docker-desktop/> and keep
     "Use the WSL 2 based engine" enabled.
   - Check: `docker compose version`.
4. Git line endings are normalised to LF by `.gitattributes`; no extra Git setting is needed.

## Getting started

```sh
pnpm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
                            # then set SEED_USER_PASSWORD (10+ characters)
pnpm db:up                  # Postgres on :5432, Mailpit on :1025 / UI on :8025
pnpm db:migrate             # apply migrations
pnpm db:seed                # fictional demo tenants and users
pnpm dev                    # API on :3001, web on :5173
```

- API health check: <http://localhost:3001/health>, readiness (database): <http://localhost:3001/ready>
- Web app: <http://localhost:5173> (requests to `/api/*` are proxied to the API)
- Mailpit inbox: <http://localhost:8025> (invitation and password reset emails)

> **Note:** Docker has not been run on the development machine yet, so `docker-compose.yml` and the
> local database setup are unverified locally. CI runs all database tests against Postgres 16.

Seeded demo data (all fictional): **Küchenstudio Weber** with branches Hamburg, Berlin, München and
Köln, and **Möbelhaus Brandt** with Bremen and Hannover. Every seeded user signs in with
`SEED_USER_PASSWORD`, for example `jonas.weber@kuechenstudio-weber.example` (owner).

## Creating a tenant

There is no self-service signup. A platform admin creates a tenant and invites its first owner:

```sh
pnpm tenant:create --name "Küchenstudio Weber" --slug kuechenstudio-weber \
  --owner-email owner@example.com --locale de
```

The command creates the tenant with its system roles, sends the invitation email and prints the
invitation link. Everyone else joins through invitations sent from within the tenant.

## Database and security model

- **Two database roles.** Migrations and admin CLI scripts use `DATABASE_MIGRATION_URL` (the table
  owner). The API uses `DATABASE_URL` with the role `showflow_app`, which is not the owner, not a
  superuser and has no `BYPASSRLS`. In Docker the role is created by
  `docker/postgres/init/01-app-role.sh`; elsewhere create it with a login before starting the API
  (the migrations create it without one and grant it table access).
- **Tenant isolation** is enforced twice: PostgreSQL row level security on every tenant-scoped table
  (context set per transaction via `app.tenant_id` / `app.user_id`), and explicit `tenant_id`
  filters in every API query. Composite foreign keys keep references inside one tenant.
- **Sessions** are opaque random tokens in an `httpOnly`, `Secure`, `SameSite=Lax` cookie; only
  their SHA-256 hash is stored. 7 days idle, 30 days absolute. State-changing requests must carry an
  allowed `Origin`.
- **Passwords** use argon2id. Login, password reset and invitation acceptance are rate limited.
- **Roles.** Each tenant gets the system roles owner, manager, store_lead and marketing; custom roles
  can be added. Modules: overview, leads, appointments, followups, reports, forms, ad_accounts,
  settings, users; each with access none, view or edit. Roles also define whether personal data is
  visible unmasked (`piiAccess`) and whether access is limited to assigned locations.
- **Audit log.** Changes and security events are recorded with actor, request id, user agent and a
  truncated IP (last IPv4 octet, last 80 IPv6 bits zeroed). The API can only append. Entries older
  than `AUDIT_RETENTION_MONTHS` (default 12) are removed by `pnpm audit:purge`.
- **Logging.** pino with a request id on every request log line; passwords, tokens, cookies,
  authorization headers, emails and phone numbers are redacted.

## API overview

| Method and path                              | Access                  |
| -------------------------------------------- | ----------------------- |
| `POST /auth/login`, `POST /auth/logout`      | public / signed in      |
| `GET /auth/me`, `POST /auth/switch-tenant`   | signed in               |
| `POST /auth/password/forgot`, `/reset`       | public                  |
| `GET /invitations/token/:token`, `…/accept`  | public (token)          |
| `GET, POST /invitations`, `DELETE /:id`      | users: view / edit      |
| `GET /members`, `PATCH, DELETE /members/:id` | users: view / edit      |
| `GET /members/options` (id and name only)    | users or settings: view |
| `GET /roles`                                 | settings or users: view |
| `POST /roles`, `PATCH, DELETE /roles/:id`    | settings: edit          |
| `GET /locations`, `GET /locations/:id`       | signed in (own scope)   |
| `POST /locations`, `PATCH, DELETE …/:id`     | settings: edit          |
| `GET /audit-log`                             | settings: view          |

Errors have the shape `{ "error": { "code", "message", "details"? } }`.

## Web app

Routes: `/login`, `/forgot-password`, `/reset-password?token=`, `/invite?token=` (public) and,
behind sign-in, the workspace modules (`/overview`, `/leads`, `/appointments`, `/followups`,
`/reports`, empty states for now) and setup pages under `/settings`: locations, users and
invitations, roles (read-only permission matrix), forms and ad accounts (empty states) and the
audit log. Navigation and routes are filtered by the role's permissions; the API enforces the same
rules on every request.

- **Design system.** `packages/ui` holds the tokens (`src/styles/tokens.css`) and the base
  components. It ships TypeScript and CSS Modules sources; the web app compiles them.
- **Component gallery.** <http://localhost:5173/dev/ui> in development only; production builds
  leave it out.
- **Responsive.** Full sidebar from 1024px, icon sidebar from 768px, and below that a menu button
  opens the navigation as a drawer. Tables scroll horizontally, forms use one column, and record
  drawers fill the screen on phones.
- **Languages.** German (default) and English with i18next, in `apps/web/src/i18n`. A language
  picked in the user menu is kept in the browser; otherwise the user's locale applies. Dates,
  numbers and currency always use German formats in Europe/Berlin time.
- **Product name.** Set once in `apps/web/src/config/product.ts` (`PRODUCT_NAME`); the page title
  and all copy read it from there.
- **API access.** The app calls `/api/*` on its own origin with the session cookie. Vite proxies
  these calls to the API in development; production needs the same reverse proxy, so the API's
  origin check (`ALLOWED_ORIGINS`) sees the app's origin.

## Scripts (root)

| Script               | Description                                           |
| -------------------- | ----------------------------------------------------- |
| `pnpm dev`           | Run API (tsx watch) and web (Vite) together           |
| `pnpm build`         | Build all workspaces                                  |
| `pnpm typecheck`     | Type-check all workspaces                             |
| `pnpm test`          | Run Vitest in all workspaces                          |
| `pnpm lint`          | ESLint over the repository                            |
| `pnpm format`        | Format with Prettier                                  |
| `pnpm format:check`  | Check formatting                                      |
| `pnpm db:up`         | Start Postgres and Mailpit                            |
| `pnpm db:down`       | Stop them                                             |
| `pnpm db:generate`   | Generate a migration from the Drizzle schema          |
| `pnpm db:migrate`    | Apply migrations                                      |
| `pnpm db:seed`       | Insert fictional demo data (not in production)        |
| `pnpm db:reset`      | Drop everything and migrate again (not in production) |
| `pnpm tenant:create` | Create a tenant and invite its first owner            |
| `pnpm audit:purge`   | Delete audit entries past the retention period        |

## Tests

`pnpm test` runs unit tests everywhere. The API's row level security and integration tests need
Postgres: they create a fresh `showflow_test` database (admin connection from
`TEST_DATABASE_ADMIN_URL`, default `postgres://showflow:showflow@localhost:5432/postgres`).
Without a reachable database these tests are reported as **skipped** with a warning, never as
passed. CI sets `REQUIRE_DB=1`, which turns a missing database into a failure.

## Configuration

All configuration comes from environment variables (12-factor). `.env.example` lists every
variable; copy it to `.env` (gitignored). The API validates its environment with zod on startup
and refuses to start on invalid values.

## Notes

- TypeScript is pinned to 6.0.x because `typescript-eslint` does not support TypeScript 7 yet.
- Workspace packages expose their TypeScript sources under the `@showflow/source` export
  condition, used by type-checking, tests and `tsx`; production builds use `dist`.
- CI (GitHub Actions) runs format check, lint, typecheck, tests (with Postgres), build and a
  migration run on every push to `main` and on pull requests.
