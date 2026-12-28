# showflow

Lead and appointment platform for multi-location showrooms: capture, route and follow up every request, and connect store sales back to ad channels.

## Repository layout

```
apps/
  api/        Express API (Node.js, TypeScript)
  web/        React + Vite back-office app
  widget/     Embeddable widget: loader script and the form page shown in an iframe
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
pnpm dev                    # API on :3001, worker, web on :5173, widget rebuilt on change
pnpm widget:demo            # fictional customer website with the widget on :5174
```

- API health check: <http://localhost:3001/health>, readiness (database): <http://localhost:3001/ready>
- Web app: <http://localhost:5173> (requests to `/api/*` are proxied to the API)
- Mailpit inbox: <http://localhost:8025> (invitation and password reset emails)
- Widget demo: <http://localhost:5174> (seeded form `demo-kuechenstudio-weber`; add
  `?utm_source=google&utm_medium=cpc&gclid=demo` to test attribution)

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

| Method and path                                     | Access                      |
| --------------------------------------------------- | --------------------------- |
| `POST /auth/login`, `POST /auth/logout`             | public / signed in          |
| `GET /auth/me`, `POST /auth/switch-tenant`          | signed in                   |
| `POST /auth/password/forgot`, `/reset`              | public                      |
| `GET /invitations/token/:token`, `…/accept`         | public (token)              |
| `GET, POST /invitations`, `DELETE /:id`             | users: view / edit          |
| `GET /members`, `PATCH, DELETE /members/:id`        | users: view / edit          |
| `GET /members/options` (id and name only)           | users or settings: view     |
| `GET /roles`                                        | settings or users: view     |
| `POST /roles`, `PATCH, DELETE /roles/:id`           | settings: edit              |
| `GET /locations`, `GET /locations/:id`              | signed in (own scope)       |
| `POST /locations`, `PATCH, DELETE …/:id`            | settings: edit              |
| `GET /audit-log`                                    | settings: view              |
| `PATCH /auth/me` (own name and mobile number)       | signed in                   |
| `POST /ack/lookup`, `POST /ack`                     | public (link token)         |
| `GET /forms`                                        | forms: view                 |
| `POST /forms`, `PATCH, DELETE /forms/:id`           | forms: edit                 |
| `GET, POST /forms/:id/webhooks`                     | webhooks (see below)        |
| `PATCH, DELETE /webhooks/:id`                       | webhooks                    |
| `POST /webhooks/:id/test`, `…/rotate-secret`        | webhooks                    |
| `GET /webhooks/:id/deliveries`                      | webhooks                    |
| `GET /widget.js`, `GET /widget/f/:key`              | public (widget)             |
| `GET /widget/f/:key/config`                         | public (allowed origin)     |
| `POST /widget/f/:key/leads`                         | public (signed token)       |
| `GET /leads`, `GET /leads/board`, `GET /leads/:id`  | leads: view (own branches)  |
| `PATCH /leads/:id`, `POST …/notes`, `…/acknowledge` | leads: edit (own branches)  |
| `GET /leads/:id/export`, `DELETE /leads/:id`        | owner only                  |
| `GET /appointments`                                 | appointments or leads: view |
| `POST /appointments`, `PATCH /appointments/:id`     | appointments: edit          |
| `GET, POST /sales/imports`, `POST …/:id/undo`       | sales (see below)           |
| `GET /sales/review`, `POST /sales/:id/match`        | sales                       |
| `GET /sales/webhook`, `POST …/key`                  | sales                       |
| `POST /hooks/sales`                                 | public (webhook key)        |
| `GET /overview`                                     | overview: view              |
| `GET /reports`                                      | reports: view               |

Errors have the shape `{ "error": { "code", "message", "details"? } }`.

## Website widget

A business embeds the request form with one line on its website. The embed code is shown in
**Einrichtung → Formulare**:

```html
<script src="https://<api host>/widget.js" data-form="<form key>" async></script>
```

Optional attributes: `data-target="#element-id"` (where to place the form; default: right after
the script tag) and `data-lang="en"` or `"de"` (default: the language of the page). `ShowflowWidget.mount({ form, target, lang })`
mounts it from code.

Every form can also open as a popup. The script then needs no `data-form`, and nothing is loaded
before the first click:

```html
<script src="https://<api host>/widget.js" async></script>
<button type="button" data-showflow-open="<form key>">Termin anfragen</button>
```

`ShowflowWidget.open("<form key>")` does the same from code.

- **Form editor.** Every form has its own page (`/settings/forms/:id`): add fields by click or drag,
  order them with the mouse or the buttons on the selected field, and set labels, help texts,
  options, form texts (German and English) and the accent color. Branch, name, email, phone and the
  consents are always part of the form. Changes go live on save. Answers to own questions are stored
  with the request as they were asked and count as personal data.
- **How it works.** `widget.js` (about 1.4 KB gzip) inserts an iframe that loads the form page from
  the API. The page receives the campaign data of the host page (`utm_*`, `gclid`, `fbclid`,
  referrer, landing page without query string) through `postMessage`; both sides check the origin.
- **Hidden fields.** A form can read own URL parameters of the host page, e.g. `?campaign_id=42`
  (names are case-sensitive). Visitors do not see these fields. The loader passes on only the
  parameters the form asks for, cut to 200 characters; without a value the field's default is
  used. The values are stored with the answers and appear in the request, the export and in
  `answers` of webhooks. They count as personal data, anyone can change them in the address, and a
  problem with one never blocks a request. `utm_*`, `gclid` and `fbclid` need no hidden field.
- **Allowed domains.** Every form lists the websites allowed to embed it. The form page sends a
  `Content-Security-Policy: frame-ancestors` header with exactly these origins, and the config and
  submit endpoints reject other origins.
- **Storage in the visitor's browser.** By default the widget stores **nothing** (no cookies, no
  localStorage) and uses only the source of the current page view. Storing it would need consent
  under TTDSG §25. When the website's consent banner (CMP) gets consent, it calls
  `ShowflowWidget.grantConsent()`; the widget then keeps the first visit's source for 30 days in
  `localStorage` (key `showflow_first_touch`), so a request made later is attributed to the first
  visit. `ShowflowWidget.revokeConsent()` deletes the entry. The same text is shown next to the
  embed code in the app.
- **Spam protection.** Per-IP and per-form rate limits, a hidden honeypot field, a signed load token
  with a minimum fill time (`INTAKE_MIN_SUBMIT_SECONDS`) and a maximum form age
  (`INTAKE_MAX_FORM_AGE_HOURS`). Suspected bots get a normal success response and nothing is stored.
- **Consent.** Privacy consent is required; marketing and SMS consent are optional and separate.
  For every lead the API stores each decision with the exact text shown, its version, the privacy
  policy URL, source, time, truncated IP and user agent. The consent texts are versioned templates
  in `consent_texts`. **The current German and English texts are drafts and must be reviewed by a
  lawyer ("rechtlich prüfen")**; approved wording goes in as a new version through a migration.
- **Channel.** Each lead gets a channel name and type (paid, organic, direct) by the rule in
  `packages/shared/src/channel.ts`.
- **Duplicates.** A request with the same email or phone as an earlier one of the same tenant within
  `DUPLICATE_WINDOW_DAYS` (default 90) is stored as its own lead, linked to the first one
  (`duplicate_of_lead_id`). Overview and report counts will leave these out.

### Custom forms

A form can be drawn by the business's own HTML, CSS and JavaScript (at most 1 MB) instead of the
field list. Reading and changing the code needs the same rights as webhooks. The code runs in a
sandboxed frame without an origin: no cookies, no `localStorage`, no `fetch`. Scripts and styles
have to be inline, fonts `data:` addresses, and images `data:` addresses or from the hosts of the
branch photos. This protects Showflow, other businesses and the website around the form. It does
**not** reliably stop code that is written to pass on what visitors type (through a new tab, an
image address on a photo host, or WebRTC): only paste code you trust. A form with own code is not
shown when its address is opened directly. Give the page a height by its content, not
`min-height: 100vh`, and show names and labels with `textContent`. `window.showflow` connects it:

| Member                                                                   | Meaning                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `ready`                                                                  | Promise of `{ language, company, mode, branches, fields, days }`; `days[branchId]` has the first and last day to wish for |
| `times(branchId, day)`                                                   | Times of the branch on that day, such as `['10:00', '15:00']`, or `[]`                                                    |
| `formatDate(branchId, day, options?)`                                    | The day in the format of the branch's country                                                                             |
| `formatTime(branchId, time)`                                             | The time in the format of the branch's country                                                                            |
| `visitorTime(branchId, day, time)`                                       | The visitor's own time then, or `null` when it is the same                                                                |
| `submit({ branchId, day, time, interest, name, email, phone, answers })` | Sends the request. `{ ok: true }` or `{ ok: false, message, fields }`                                                     |
| `close()`, `onOpen(callback)`                                            | For popups. Code that never calls `showflow.close()` gets a close button from Showflow                                    |

- Days are `YYYY-MM-DD` and times `HH:MM`, both local to the branch. A chosen time is a wish; do not
  call it a booking.
- `answers` has the answers to own questions by field id. For choices send the option's `value`.
- The keys of `fields` are the names used in the request, `privacy`, or the id of an own question.
- `<div data-showflow-consents></div>` is where Showflow puts the consent boxes
  (`label.showflow-consent`). `data-showflow-consents="privacy marketing"` limits them; the privacy
  box is always there.
- In the app: **Form Builder → create → Custom form**. The code tab has an example to start from, a
  live preview and a list of what is still missing. The form can only be active when its code calls
  `showflow.submit(…)` and has a place for the consents.
- The types are in `apps/widget/src/bridge/types.ts`.

## Webhooks

A form can send every new request to other systems (Zapier, Make, a CRM). Webhooks are managed on
the form's page under **Verknüpfungen**. They pass on full contact data, so managing them needs
forms: edit, leads: view, access to personal data and no branch restriction. The marketing role
therefore cannot see them.

- **When.** Once per new request and active webhook, also for duplicates (`duplicateOfLeadId` is
  set). Later changes are not sent.
- **Request.** `POST` with `Content-Type: application/json`, `X-Showflow-Delivery` (the same id on
  every attempt, use it to ignore repeats) and `X-Showflow-Signature`.
- **Answer.** Any 2xx status within the time limit counts as delivered. Otherwise the worker tries
  again after 1, 5, 30, 120 and 360 minutes, then gives up and emails the owners, once per
  outage. Redirects are not followed.
- **Addresses.** `https` on the standard port only. Private and local addresses are refused when
  sending, after the name has been resolved.
- **Privacy.** The sent content is neither stored nor logged. Erasing a request cancels waiting
  deliveries, but copies at the receiver stay there. Finished deliveries are removed after 30 days
  by `pnpm audit:purge`.

```json
{
  "id": "delivery id",
  "type": "lead.created",
  "createdAt": "2026-12-23T10:15:00.000Z",
  "form": { "id": "…", "name": "Website" },
  "lead": {
    "id": "…",
    "name": "Anna Schmidt",
    "email": "anna.schmidt@example.com",
    "phone": "+493023125000",
    "location": { "id": "…", "name": "Hamburg" },
    "preferredDate": "2027-01-15",
    "timeWindow": "afternoon",
    "preferredTime": null,
    "interest": "Einbauküche",
    "answers": [{ "fieldId": "f_…", "label": "Budget in Euro", "value": 12000 }],
    "locale": "de",
    "consents": { "privacy": true, "marketing": false, "sms": false },
    "attribution": {
      "channel": "google",
      "channelType": "paid",
      "utmSource": "google",
      "utmMedium": "cpc",
      "utmCampaign": null,
      "utmContent": null,
      "utmTerm": null
    },
    "duplicateOfLeadId": null
  }
}
```

`preferredTime` is an exact time of the branch, such as `"15:00"`; then `timeWindow` is `null`. It is a
wish, not a booking.

"Test senden" sends the same shape with fictional data and `"type": "test"`.

The signature header is `t=<unix seconds>,v1=<hex>`: HMAC-SHA256 over `<t>.<raw body>` with the
webhook's secret. Check it against the raw body, before parsing:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function isValid(header, rawBody, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((part) => part.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // older than 5 minutes
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const actual = Buffer.from(v1, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
```

All secrets derive from `WEBHOOK_SIGNING_KEY`: set the same value for API and worker, and keep it.
Changing it changes every webhook's secret.

## Sales import

The page **Verkäufe** imports the store's sales from a CSV file and matches them to requests.
Importing, undoing and reviewing need leads: edit, access to personal data and no branch
restriction (owner, manager).

An ERP system or an automation can send sales instead. Create the key on the same page; it is
shown once, and a new one ends the old one.

```bash
curl -X POST "$API_URL/hooks/sales" \
  -H "Authorization: Bearer $SALES_KEY" -H "Content-Type: application/json" \
  -d '{"rows":[{"orderNo":"A-1001","amountCents":849900,"soldOn":"2026-12-21",
       "email":"anna.schmidt@example.com","phone":null,"cancelled":false}]}'
```

`amountCents` is the net amount in euro cents. `email`, `phone` and `cancelled` are optional.
Email and phone are only compared with the requests and not stored. A known `orderNo` updates the
sale; what a row leaves out (`cancelled`, contact data) stays as it was. A call that changes
nothing answers with `"id": null`. At most 5,000 rows and 3 MB per call, 300 calls per 15 minutes. The answer is `201` with the
counts, `401` without a valid key, `400` when a row is wrong (then nothing is imported).

## Notifications and escalation

New leads are handled by a separate **worker process** (`apps/api/src/worker.ts`; `pnpm dev`
starts it, production runs `pnpm worker` next to the API). Jobs live in PostgreSQL via
[pg-boss](https://github.com/timgit/pg-boss) in the schema `pgboss`, installed by `pnpm db:migrate`.

1. **New lead.** The branch's lead contact gets an email and, if a mobile number is set in their
   profile, a text message. The customer gets a confirmation email; when they picked a date it
   carries a provisional calendar entry (`.ics`, status tentative) for the chosen time window.
2. **Acknowledge.** Every staff message has a personal link (`/ack?token=…`, valid
   `ACK_TOKEN_TTL_HOURS`). The page shows branch and time only and acknowledges on an explicit
   click, so mail scanners that open links do not acknowledge anything.
3. **Escalation.** If nobody acknowledged after the branch's escalation time, the backup contact
   and all owners get an email and SMS. Without a lead contact they are told at once.
4. **Quiet hours.** Email is sent at once. SMS and the escalation timer only run between
   `NOTIFY_ACTIVE_FROM_HOUR` and `NOTIFY_ACTIVE_TO_HOUR` (default 08:00–20:00) in the branch's
   time zone: a request at 23:10 sends its SMS at 08:00 and escalates at 08:15.
5. **Privacy.** Text messages contain no customer data, only the branch and the link. Emails to
   staff contain the request details.

Each message is a row in `notifications` (status queued, sent, failed or cancelled) and is retried
three times with backoff. A sweep job every minute re-queues anything overdue, so a lead is never
lost when the queue was briefly unreachable. **SMS:** only a console provider exists so far (messages
appear in the worker log); a real EU provider is chosen together with the hosting.

## Leads workspace

- **Requests entered by staff.** "Neue Anfrage" on `/leads` records a customer who phoned or walked in (needs edit permission on requests and access to personal data). Nobody is notified, and no consent is recorded.
- **Table and board.** `/leads` lists requests with filters for status, branch, channel type, period and a search over name, email and phone. Filters live in the URL, so a link opens the same view. The board groups requests by status; dragging a card (or Space + arrow keys) changes the status. Lists refresh every 30 seconds.
- **Branch scope.** Roles marked as location-scoped (store lead) only see requests and appointments of their branches. The API filters by scope, and a restrictive RLS policy (`location_scope`, function `app_allowed_location_ids()`) enforces the same rule in the database.
- **Masking.** Roles without access to personal data get initials and masked email and phone numbers from the server; note texts are hidden.
- **Record drawer.** Details, source (UTM, click ids), consents with their stored text, appointments and a timeline of events, notes and messages with delivery state. "Anfrage bestätigen" stops the escalation like the link in the email. Moving an unacknowledged request to another branch cancels the queued messages and notifies the new branch.
- **Appointments.** Booking an appointment sets the request to "Termin"; marking it completed sets "Besucht". The status never moves backwards. If "Kunden benachrichtigen" is ticked, the customer gets an email with a calendar file (`METHOD:PUBLISH`, or `METHOD:CANCEL` when cancelled; `SEQUENCE` grows with each change). `/appointments` shows a week per branch in the branch's time zone (a list on phones).
- **Data protection.** Owners can export a request as JSON (contact data, consents with IP, events, appointments, messages to the customer) and delete its personal data. Deletion clears name, email, phone, notes, click ids, referrer, consent IP and user agent for good; channel, status and dates stay for reports. Both actions are written to the audit log without personal data. A branch that still has appointments cannot be deleted.

## Overview dashboard

`/overview` (API: `GET /overview`) shows a KPI row, the funnel, a channels table, a branches table and the latest requests. Filters: period (presets or custom days), branch, channel type and channel (click a channel name in the channels table: it sets the channel and its type; a branch name in the branches table sets the branch). Filters live in the URL; the page refreshes every 60 seconds. A custom period is cut to the 366 days the API accepts. The count of open, unacknowledged requests and "Alle anzeigen" link to the leads list with the same branch and type filters; the period carries over only for the presets both pages have, the channel not at all.

How the numbers are counted:

- **By the day a request was received** (German time). A request from December that is sold in January is a December sale. Recent days therefore show a low close rate that still rises; an info hint next to the close rate and the funnel says so.
- **Repeat requests are left out** of every number. Requests whose personal data was deleted stay in.
- **Furthest stage reached.** The funnel (requests → appointments → visited → sales) counts the furthest stage a request ever reached, from its status history and its appointments. A request that had an appointment and was cancelled later still counts as an appointment.
- **Response time** is the median time until the acknowledgement, counted only inside the active hours the escalation timer uses (`NOTIFY_ACTIVE_FROM_HOUR`–`NOTIFY_ACTIVE_TO_HOUR`, in the branch's time zone; one shared function). "Acknowledged in time" compares it with the branch's escalation minutes.
- **Change** next to a KPI compares with the period of the same length right before.
- **Revenue** is the net amount of the valid sales of the requests received in the period, per channel and branch of the request. It is `null`, and not shown, as long as the business has no sales. A request whose sales are all cancelled counts at most as "visited". A request set to "sale" by hand is a sale without revenue.

Roles without access to personal data (marketing) get masked names in the latest requests.

## Reports

`GET /reports` takes the filters of the overview and `interval` (`month` or `week`), and returns the
same figures over time and by campaign (`utm_campaign` with its channel), channel, branch and
interest. Both share one calculation (`apps/api/src/overview/`), so the numbers agree. Sales and
revenue count for the day the request was received. Interests are named only if they are an option
of one of the forms, because staff can type them freely. The page `/reports` saves its tables as CSV
for a German Excel (text that would run as a formula is defused) and has a print layout.

## Web app

Routes: `/login`, `/forgot-password`, `/reset-password?token=`, `/invite?token=` (public) and,
behind sign-in, the workspace modules (`/overview`, `/leads`, `/appointments`, `/followups`,
`/reports`) and setup pages under `/settings`: locations, users and
invitations, roles (read-only permission matrix), widget forms (editor, domains, embed code), ad
accounts (empty state) and the audit log. Navigation and routes are filtered by the role's permissions; the API enforces the same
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

| Script               | Description                                            |
| -------------------- | ------------------------------------------------------ |
| `pnpm dev`           | Run API (tsx watch), web (Vite) and widget build watch |
| `pnpm worker`        | Run the job worker (built code)                        |
| `pnpm widget:demo`   | Serve the fictional widget demo page on :5174          |
| `pnpm build`         | Build all workspaces                                   |
| `pnpm typecheck`     | Type-check all workspaces                              |
| `pnpm test`          | Run Vitest in all workspaces                           |
| `pnpm lint`          | ESLint over the repository                             |
| `pnpm format`        | Format with Prettier                                   |
| `pnpm format:check`  | Check formatting                                       |
| `pnpm db:up`         | Start Postgres and Mailpit                             |
| `pnpm db:down`       | Stop them                                              |
| `pnpm db:generate`   | Generate a migration from the Drizzle schema           |
| `pnpm db:migrate`    | Apply migrations                                       |
| `pnpm db:seed`       | Insert fictional demo data (not in production)         |
| `pnpm db:reset`      | Drop everything and migrate again (not in production)  |
| `pnpm tenant:create` | Create a tenant and invite its first owner             |
| `pnpm audit:purge`   | Delete old audit entries and webhook deliveries        |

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

## Production

Docker Compose on one server, with HTTPS, encrypted backups and monitoring: see
[deploy/README.md](deploy/README.md).

## Notes

- TypeScript is pinned to 6.0.x because `typescript-eslint` does not support TypeScript 7 yet.
- Workspace packages expose their TypeScript sources under the `@showflow/source` export
  condition, used by type-checking, tests and `tsx`; production builds use `dist`.
- CI (GitHub Actions) runs format check, lint, typecheck, tests (with Postgres), build and a
  migration run on every push to `main` and on pull requests.
