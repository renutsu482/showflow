# Showflow

## Product
Multi-tenant SaaS for multi-location showroom businesses in Germany (DACH): kitchen studios, furniture stores and similar. An embeddable widget captures appointment requests on the business's website. Each request goes to the branch the customer chose; the branch lead is notified instantly by email and SMS and must acknowledge it; if nobody acknowledges within N minutes it escalates to a backup contact and the owner. The request is tracked through to a sale, and later sales are reported back to Google Ads and Meta.
There is no "first to respond wins" mechanism.

## How we work
- Talk to the user in Turkish. Code, comments, commit messages and docs in English. UI copy goes through i18n: German (default) and English.
- Work strictly phase by phase (see Roadmap). At the start of each phase, plan first (file tree, packages, decisions, open questions) and wait for the user's approval. Never start the next phase without an explicit go-ahead.
- End of a phase: lint, typecheck, tests and build must pass. Commit on a branch `phase-<n>-<slug>`, push it and open a PR to main. When CI is green, squash-merge the PR yourself; the next phase branches from the updated main. Then summarize: what was built, how to run it, what is left or open.
- Ask only when a decision is hard to reverse, has legal or privacy impact, changes cost, or changes what the customer sees in a way the roadmap doesn't settle. Everything else: pick the sensible default yourself.
- Put every decision you made yourself in an "Assumptions" list at the top of the phase plan and again in the PR description. The user will object if they disagree.
- Ask at most 3 questions per phase, in one message, each with your recommended answer.
- Don't ask about things already answered in CLAUDE.md or earlier phases.
- Every commit that changes behavior or looks also updates the "Change log" below, in the same commit.

## Hard rules
- Never copy code, components, styles or assets from Twenty CRM (twentyhq/twenty, AGPL-3.0). Twenty is a visual reference only; every component is written from scratch.
- No code, data, names or branding from any real customer or employer. Demo and seed data are fictional German businesses, e.g. "Küchenstudio Weber" with branches Hamburg, Berlin, München, Köln.
- Never commit secrets. Use `.env` (gitignored) and keep `.env.example` up to date.
- Every tenant-scoped table has `tenant_id`. Isolation is enforced with PostgreSQL Row Level Security AND in the API layer. Permission checks happen in the API, never only in the UI.
- DSGVO: store consent with each lead (consent text version + timestamp + source). Separate consent for marketing and SMS. Design for data export and deletion from day one.
- Locale: the app, reports and follow-ups use German formats (1.234,56 €, 21.12.2026, 24h time) and Europe/Berlin. Appointments and wishes are shown in the time zone of their branch; forms and emails also write them in the format of the branch's country (`packages/shared/src/branch.ts`).

## Stack
- pnpm workspaces monorepo, TypeScript strict everywhere, current Node LTS.
- `apps/api`: Node.js + Express, zod validation, Drizzle ORM + node-postgres, pg-boss for background jobs, session in an httpOnly secure cookie (no JWT in localStorage), argon2 for passwords, pino + pino-http for structured logging (request id on every request log line; password, cookie, authorization, email and phone redacted).
- `apps/web`: React + Vite, React Router, TanStack Query, TanStack Table, Tabler Icons (@tabler/icons-react), i18next. Styling with CSS Modules + CSS variables from `packages/ui`. No UI kit.
- `apps/widget`: vanilla TypeScript, built as one small script that mounts an iframe.
- `packages/shared`: shared types, zod schemas, channel classification.
- `packages/ui`: design tokens and base components.
- Local dev: docker-compose with Postgres 16 and Mailpit. SMS behind a provider interface; a console provider in dev.
- Tests: Vitest; Supertest for the API.
- Hosting target: EU region (provider decided later). Keep config 12-factor.

## Design language (our own look since phase 14; values in `packages/ui/src/styles/tokens.css`)
- Font Geist (self-hosted), base 14px, line-height 1.4, tabular numbers.
- Colors: app background #F2F4F2, surface #FFFFFF, border #E0E5E1, light border #EDF0ED, hover #F7F9F7, text #14201B, secondary text #55635C, accent #0F6B4F, dark accent #0A523C, accent tint #DCF1E6. Text keeps a contrast of at least 4.5:1.
- Channel type colors: Paid #0F6B4F, Organic #7DB49F, Direct #B4BEB8.
- Status chips (background/text): New #F1F1F1/#333333, Contacted #E3F0FA/#0B4F7C, Appointment #EEE8FB/#4B3399, Visited #FCF1DC/#7A4F08, Sale #DCF1E6/#0F6B4F, Cancelled #FBE6E6/#8F2424. Warning #FDF8EC with border #F2DFB5 and text #7A4F08.
- Radius 8px on controls, 14px on panels, status chips are pills with a dot. 1px borders. Shadow only on what floats above the page (menus, dialogs, drawers, a dragged card). No decorative gradients.
- Motion: 140ms for hover, 240ms for things that appear, 380ms for things that move, always `--easing-out`. It shows where something comes from or goes to; nothing moves without a reason. Users with reduced motion get none.
- Layout: left sidebar (workspace switcher, search with ⌘K, nav sections "Arbeitsbereich" and "Einrichtung", user at the bottom). The user can collapse it to icons. Main content sits in a white panel with a 56px header bar and a 44px view toolbar (filter chips, sort, options).
- Tables: 40px rows, lines between rows only, header cells with a field-type icon. A click on a request opens it beside the list from 1200px up and as a drawer below; other records open as a drawer.
- The booking form on customers' websites has its own base values (`apps/widget/src/frame/tokens.css`); the look of the app must not change it.
- Light theme first; tokens structured so a dark theme can be added later.

## Domain model (MVP 1)
- tenant, user, membership (user ↔ tenant with role), role (per-module view/edit permissions), location (branch: name, address, timezone, lead contact, backup contact, escalation minutes), user_location_scope.
- form (widget config per tenant: fields on/off, texts, allowed domains).
- lead: customer name, email, phone, location, requested appointment time, product interest, consent, utm_source/medium/campaign/content/term, gclid, fbclid, referrer, landing page, channel, channel_type (paid | organic | direct), status, created_at.
- lead_event (status changes, notifications, acknowledgements), appointment, notification (channel, recipient, delivery status), audit_log.
- Later: sale (order_no, amount, currency, sale_date, match_status).
- Lead status: new, contacted, appointment, visited, sale, cancelled.
- Channel rule: paid if gclid or fbclid is present or utm_medium is cpc, ppc, paid or paid_social; organic if no paid signal and the referrer is a search engine or social network, or utm_medium is organic, social, email or referral; otherwise direct. Channel name comes from utm_source or the referrer host. Attribution is first touch.

## Roadmap
- Phase 0 – Scaffold: workspaces, TS configs, ESLint + Prettier, docker-compose (Postgres, Mailpit), env handling, API health endpoint, empty web app, GitHub Actions CI (lint, typecheck, test, build), README.
- Phase 1 – Data model & auth: Drizzle schema and migrations, RLS policies, seed script with fictional data, signup, login, logout, invitations, password reset by email, roles and location scopes, audit log middleware.
- Phase 2 – Design system & app shell: tokens, base components (Button, Input, Select, Chip, Badge, Table, Panel, Sidebar, Header, Toolbar, Drawer), app layout, i18n de/en, route guards by role.
- Phase 3 – Widget & lead intake: embeddable widget (branch, date and time, interest, contact, consent), public intake endpoint with rate limiting, honeypot and time-to-submit check, allowed-domain check, UTM and click-id capture, channel classification, duplicate detection by email/phone.
- Phase 4 – Notifications & escalation: email and SMS to the branch lead on a new lead, signed "acknowledge" link, pg-boss job that escalates to the backup contact and owner after N minutes, customer confirmation email with .ics.
- Phase 5 – Leads workspace: table view with filters and sort, kanban by status, record drawer with timeline, status changes, appointment calendar per branch.
- Phase 6 – Overview dashboard: KPI row, funnel (requests → appointments → visited → sales, split by paid/organic/direct), channels table, branches table with response time, recent leads; filters for date range, branch, channel and type.
- Phase 9 – Sales import: sales from CSV or webhook, matched to requests, revenue in the overview.
- Phase 10 – Going live (approved 2026-12-25): production images, real SMS, backups, monitoring, setup guide.
- Phase 11 – Requests entered by staff (approved 2026-12-25): customers who phone or walk in are recorded as requests.
- Phase 12 – Follow-ups (approved 2026-12-25): reminders to get back to a customer, with a morning email.
- Phase 13 – Appointment reminders (approved 2026-12-25): reminder emails at times set per branch; customers cancel or ask for another time with a link.
- Phase 14 – Modern look (approved 2026-12-25): new colors, font, layout and motion.
- Phase 15 – Reports (approved 2026-12-28): figures over time and by campaign, channel, branch and interest, as CSV and for printing.
- Phase 16 – Custom forms (approved 2026-12-28): own HTML, CSS and JavaScript as a form, popups, exact time wishes. Part 2, file upload, needs its own approved plan.
- Later (do NOT start): simple form builder, Google Ads offline conversions, Meta Conversions API, OAuth ad-account linking, billing.

## Change log
What was changed after phase 6, by area. The commit messages have the full detail.

### Screen reviews (2026-12-23, on `main`, `bc85f2b` to `a130729`)
Every screen was reviewed and its findings fixed. The paths below are under `apps/web/src/routes/` unless they start with `apps/` or `packages/`.

- **Overview** (`workspace/overview/`: `Overview.tsx`, `parts.tsx`, `filters.ts`): old numbers are dimmed while a new period loads and stay when a refresh fails; custom periods are cut to 366 days; open, unacknowledged requests come second in the KPI row; links carry period, channel and the open filter into the leads list; the channels table can be sorted; the trend icon shows direction, its colour shows good or bad. Anonymized requests do not count as open (`apps/api/src/overview/compute.ts`).
- **Leads** (`workspace/leads/`: `Leads.tsx`, `LeadsTable.tsx`, `LeadsBoard.tsx`, `LeadFiltersBar.tsx`, `LeadDrawer.tsx`, `filters.ts`): the board ignores the status filter its toolbar hides; the search box follows the URL; "reset filters"; cancelling an appointment asks first; new filter "not acknowledged" (`ack=open` in `apps/api/src/modules/leads.ts`).
- **Appointments** (`workspace/appointments/Appointments.tsx`, `workspace/leads/AppointmentDialog.tsx`): overlapping appointments sit side by side; the calendar widens before 8 and after 20 o'clock; no-shows have their own look; the edit dialog links to the request.
- **Locations** (`settings/Locations.tsx`, `apps/api/src/modules/locations.ts`): a missing branch lead is marked; the API refuses the same member as lead and backup contact; choosing a country sets the time zone.
- **Users** (`settings/Users.tsx`): marks members without a branch and notified members without a mobile number; removing a member names the branches that lose their contact; open invitations can be sent again.
- **Roles** (`settings/Roles.tsx`): member count per role, the user's own role is marked, link to where roles are assigned.
- **Forms** (`settings/Forms.tsx`, `apps/api/src/modules/forms.ts`, migration `0008_form_delete.sql`): a form without an allowed domain is marked; an enabled "interest" field needs options; a form that never received a request can be deleted, any other can only be switched off.
- **Audit log** (`settings/AuditLog.tsx`, `settings/AuditDetails.tsx`, `apps/api/src/modules/audit-log.ts`, `members.ts`): filters for period, person and action; details in words instead of JSON; names instead of ids. Names of customers are left out on purpose (DSGVO).
- **Shared components** (`packages/ui`, `apps/web/src/components`): `Menu` is no longer clipped by scrolling toolbars, scrolls when long and supports multiple choice; `Table` keeps its first column in view on phones; `InfoTip` opens left at the right edge; `Chip` renders no button without a click handler; `Toolbar` wraps on desktop; `QueryState` keeps data on screen when a refresh fails. Location, member, invitation and form drawers ask before dropping unsaved changes.
- Texts for all of this are in `apps/web/src/i18n/de.json` and `en.json`; tests sit next to the screens and in `apps/api/test/`.

Deploy note: run `pnpm db:migrate`; deleting forms needs migration `0008`.

### Phase 7: form builder and webhooks (done)
Approved by the user on 2026-12-23, so the form builder is no longer a "Later" item. Work happens on the branch `phase-7-form-builder`; each part goes to `main` once CI is green. Design and plan are in `docs/superpowers/specs/` and `docs/superpowers/plans/` (`2026-12-23-form-builder-webhooks*`).

- **Done:**
  - Form fields are one ordered list with own questions, texts (de/en) and an accent color (`packages/shared/src/form-fields.ts`, `constants.ts`, `intake.ts`, migration `0009_form_fields.sql`).
  - Answers are checked by the API and stored on the lead as they were asked (`apps/api/src/widget/answers.ts`, `intake.ts`). They are personal data: masked, exported and erased with the lead. The request drawer shows them.
  - The widget renders the field list (`apps/widget/src/frame/form.ts`, `validate.ts`, `accent.ts`), and its script and styles carry a version (`apps/api/src/widget/page.ts`).
  - Every form has its own editor page (`apps/web/src/routes/settings/forms/`): field palette, live preview with drag and drop, field settings, form texts and color, embed tab. `Forms.tsx` is only the list; creating a form asks for its name and privacy policy.
  - The widget and the editor preview share the standard texts (`STANDARD_TEXTS` in `packages/shared/src/constants.ts`).
  - The editor saves only what was changed in it, so a tab that is open for long does not undo other people's changes (`changedBody`, `rebase` in `forms/draft.ts`).
  - Webhooks per form (at most 10): API in `apps/api/src/modules/webhooks.ts`, tables in migration `0010_webhooks.sql`, rules in `packages/shared/src/webhooks.ts`. Managing them needs forms: edit, leads: view, personal data access and no branch restriction, so the marketing role cannot.
  - Delivery (`apps/api/src/webhooks/`): `payload.ts` (documented in the README, only add fields), `sign.ts`, `post.ts` (public https addresses only), `deliver.ts` (six attempts over about 8.5 hours). Deliveries are created with the lead in `widget/intake.ts`; the sweep (`0011_webhook_sweep.sql`) picks up lost ones; erasing a lead cancels waiting ones; `pnpm audit:purge` removes finished ones after 30 days. The sent content is never stored or logged.
  - Tab "Verknüpfungen" in the form editor (`forms/WebhooksTab.tsx`): settings, signing secret, test, recent deliveries.
  - When a delivery to a webhook finally fails, the owners get one email per outage (`reportFailure` in `deliver.ts`); failed tests send none.
  - A request with a value for a field that was removed meanwhile is refused; the widget then loads the changed form and keeps what was typed, except consent (`typed` in `frame/form.ts`).
  - The lead stores what the form called the interest (`leads.interest_label`, migration `0012`); the request drawer and the emails show it.
  - A form that was open for too long gets a new token that counts as old enough, so sending it again at once is not taken for a bot (`renewFormToken` in `apps/api/src/widget/token.ts`).
  - The widget scrolls to messages that belong to no field, because the send button is far below them on long forms (`frame/form.ts`).
  - The time choices in the widget have a gap to their label (`frame/frame.css`).
- Deploy note: set `WEBHOOK_SIGNING_KEY` (same value for API and worker, keep it) and back up the database. Migration `0009` drops a column: stop API and worker, run `pnpm db:migrate`, then start the new version.

### Phase 8: form builder, second version (done)
Approved by the user on 2026-12-23. Design and plan: `docs/superpowers/specs/` and `docs/superpowers/plans/` (`2026-12-23-form-builder-design-options*`). Branch `phase-8-form-builder-design`; each part goes to `main` once CI is green.

- **Done:**
  - Fields have a width (full, half, third of the row) and a placeholder text; forms have a design (sizes, spacing, font, colors, label and button position), stored in `forms.design` (`packages/shared/src/constants.ts`, `form-fields.ts`, migration `0013_form_design.sql`). A design whose text cannot be read (below 4.5:1) is refused.
  - The widget draws them (`apps/widget/src/frame/design.ts`, `frame.css`) and tells the loader the form's width (`loader/index.ts`). Existing forms look the same.
  - The page `/widget/preview/form` is the real widget without a form: the editor sends it the unsaved one by `postMessage` (`WIDGET_MESSAGE.preview`); only the web app may frame it, and it sends nothing. `GET /forms/preview-data` has the branches and consent texts for it.
  - `POST /forms/:id/copy` copies a form as an inactive one with a new embed key and without webhooks.
  - The page is called "Form Builder". The editor (`apps/web/src/routes/settings/forms/`) has a preview with the real widget (`PreviewDialog.tsx`, `PreviewFrame.tsx`), a design tab with themes (`DesignTab.tsx`, `themes.ts`), undo and redo (`history.ts`), and width and placeholder per field. The list copies forms.
  - The thank-you page has its own tab (`ThanksTab.tsx`): title, text with the placeholders `{name}`, `{company}`, `{branch}` and `{responseTime}`, response time, an optional summary of the request without contact details, and an optional redirect to an `https` address. Stored in `forms.thanks` (`constants.ts`, `form-fields.ts`, migration `0014_form_thanks.sql`), drawn by `apps/widget/src/frame/thanks.ts`; the loader fires `showflow:submitted` first and then redirects.
  - Hidden fields (type `hidden` in the field list, with `param` and `defaultValue`): the frame asks the loader for the values of its parameters (`WIDGET_MESSAGE.params`, `values`; `readParams` in `loader/attribution.ts`). The API adds the default, cleans and cuts the value and stores it with the answers (`readHidden` in `apps/api/src/widget/answers.ts`); it never refuses a request because of one. No migration.
  - Extra recipients per form: up to 10 members get a copy of every request by email, without an acknowledge link (`new_lead_copy`). They need access to requests, personal data and the branch; this is checked when choosing, planning and sending (`apps/api/src/notify/recipients.ts`). `GET /forms/:id/notifications` also shows who is told per branch, `PUT /forms/:id/recipients` saves the list (`modules/form-notifications.ts`). Copying a form copies them.
  - Own subject and text for the customer's email (`forms.mail`, same placeholders as the thank-you page); greeting and details stay. Table and column: migration `0015_form_notifications.sql`.
  - Tab "Benachrichtigungen" (`NotificationsTab.tsx`): who is told per branch and when it escalates (with a link to the branch, `/settings/locations?branch=<id>`), the extra recipients and the customer's email. Recipients are part of the editor's draft, but saved with their own request after the form (`FormEditor.tsx`). The standard texts of the email are in `STANDARD_MAIL` (`constants.ts`).
  - Conditional fields (`showIf` in the field list): a field is shown only after certain answers to an earlier choice, checkbox or the interest. `visibleFields` in `constants.ts` decides it for widget and API; a source that is not shown counts as unanswered. Not shown means never required, and a value for it is dropped (`shownFields` in `apps/api/src/widget/answers.ts`, `intake.ts`). Required built-in and hidden fields cannot have a condition. In the editor, conditions follow renamed options and go away with their source (`draft.ts`); the canvas shows them as a note. No migration.
  - Independent review of the whole phase, all findings fixed:
    - A failed database query is logged and stored with its job without its values, which can be customer data (`withoutValues` in `apps/api/src/lib/safe-error.ts`, used by `logger.ts` and `worker.ts`).
    - Names, texts and answers lose characters that PostgreSQL cannot store (`storable` in `packages/shared/src/intake.ts`); before, such a request failed.
    - The editor reports a condition whose option was emptied (`draft.ts`).
    - When the API asks for a field that the widget does not show, the widget offers to load the changed form (`frame/form.ts`).
    - The chosen time in the widget is readable with every accepted color (`--color-chosen` in `frame/design.ts`), and forms higher than 5000 px are no longer cut off (`loader/index.ts`).
- Deploy note: migrations `0013` and `0014` replace the function `find_widget_form`, `0015` adds a table and a notification kind: back up the database, stop API and worker, run `pnpm db:migrate`, then start the new version.

### Phase 16: custom forms (part 1 done)
Approved by the user on 2026-12-28: own HTML, CSS and JavaScript becomes a Showflow form; a chosen time is a wish that the branch confirms. Design and plan: `docs/superpowers/specs/2026-12-28-custom-forms-design.md` and `docs/superpowers/plans/2026-12-28-custom-forms.md`. Branch `phase-16-custom-forms`.

- **Done:**
  - Branches can also be in the USA, Canada, the UK and Spain, and have a phone number, a photo and the days and times customers can wish for (`packages/shared/src/branch.ts`, `settings/Locations.tsx`, migration `0021_branch_wish_times.sql`).
  - A request can have an exact wished time (`leads.preferred_time`, migration `0022_lead_preferred_time.sql`), checked against the branch in `apps/api/src/widget/intake.ts`. Its confirmation email has no calendar file and says that the branch still has to confirm.
  - Custom forms store their code in `forms.custom_code` (migration `0023_custom_forms.sql`). It has its own route (`apps/api/src/modules/form-code.ts`) with the rights of webhooks; other answers and the audit log only say `custom`. Such a form can only be active when its code sends requests and has a place for the consents (`packages/shared/src/custom-form.ts`). The code runs in the page `/widget/f/:key/custom`, which is sandboxed without an origin and without ordinary network access (`customCsp` in `widget/page.ts`). Code that wants to pass on what visitors type still finds ways (see the README), so the business has to trust it.
  - The code talks to the form page around it by messages (`CUSTOM_MESSAGE`): `apps/widget/src/bridge/` defines `window.showflow` and draws the consent boxes, `apps/widget/src/frame/custom.ts` checks every value, adds token and attribution and sends the request. The interface is documented in the README; only add to it.
  - Every form can also be a popup: any element with `data-showflow-open="<key>"` or `ShowflowWidget.open(key)` opens it in a `<dialog>` of the loader (`apps/widget/src/loader/index.ts`); nothing is loaded before that. The form page shows its own close button until the code has loaded, and after errors.
  - In the Form Builder a custom form has the tab "Code" (`apps/web/src/routes/settings/forms/CodeTab.tsx`): code, live preview, a list of what is missing, and an example (`exampleForm.html`). The code is part of the editor's draft but saved with its own request before the form, or after it when the form is switched off (`onSave` in `FormEditor.tsx`). The tab "Einbetten" has a second snippet for a popup.
  - Appointments are shown in the time zone of their branch everywhere in the app. Emails, the page `/termin` and the forms also use the date and time format of the branch's country. The date field of a form follows the chosen branch.
  - Independent review and security review, findings fixed:
    - A popup whose form page never loads (form switched off, domain not allowed) can be closed: the loader has its own button until the page is ready (`loader/index.ts`).
    - Code that breaks while it starts keeps Showflow's close button; a form that grows with its frame stops growing (`frame/custom.ts`).
    - The form page refuses what the API would refuse (option labels, wrong types, fields that were removed), so the sample request in the editor is a real test.
    - Own code does not run when the form's address is opened directly; otherwise a business could show a false login at Showflow's address (`frame/index.ts`).
    - What is typed in the editor while the code is being saved is kept (`FormEditor.tsx`).
- Known and left as it is: the hosts of branch photos are allowed as image sources of own code, so such code could send data there. Hosting the photos ourselves would close that; it fits part 2.
- Not tested: a real phone, Safari, Firefox.
- Deploy note: migrations `0021` to `0023` add columns, and `0023` replaces the function `find_widget_form`: back up the database, stop API and worker, run `pnpm db:migrate`, then start the new version.
- Next: part 2, file upload in forms (needs its own plan; see the design).

### Where we stopped (2026-12-28)
Phases 0 to 9, 11 to 15 and part 1 of 16 are done. Phase 10 is done in code, but nothing is live. No work is half finished.

- **Last session:** phase 15 (reports) and part 1 of phase 16 (custom forms) were built, reviewed and merged. The user's own popup runs as a custom form in the local app; a test request reached the right branch with the right time.
- **Open question to the user:** file upload (part 2 of phase 16) or going live first? Recommended: going live, because the popup collects real requests only then. Neither has been started; for file upload write the plan first and wait for approval (design: "Part 2: files" in the custom forms design).
- **Later idea:** real booking, where only free times are offered and a chosen one goes straight into the calendar. Its own phase, not approved.
- The page "Werbekonten" is still empty (ad accounts, "Later").
- **Parked by the user:** going live. Needed from the user: domain, server, Brevo and seven.io accounts, and a lawyer for the open points (Impressum, privacy policy, processing agreements, and the points under phases 9 and 11). Then follow `deploy/README.md`.
- **How:** one branch per phase (`phase-<n>-<slug>`), an independent review at the end, then fast-forward `main` when CI is green (the user approved this instead of a PR). Push only as `renutsu482`.
- **Not tested yet:** sending real emails and SMS, a real server, a CSV upload against the real API, a real phone, Safari, Firefox.
- **Known and left as it is:** emails to the branch contact contain the customer's contact data even when that member's role has no personal data access.
- **On another computer:** Node 26 and pnpm (see "Getting started" in the README), `git clone`, `pnpm install`. With Docker the whole app runs locally; without it, any Postgres 16 on port 5432 with the roles from `.env.example` works (npm package `embedded-postgres`) and `MAIL_TRANSPORT=console` replaces Mailpit. The database tests use the same Postgres.
  - `.env` and the local database are not in git: create `.env` from `.env.example`, then `pnpm db:migrate` and `pnpm db:seed`.
  - The watcher of `pnpm dev` builds only the loader of the widget and empties `apps/widget/dist`, so forms stay empty. To see forms, build it with `pnpm --filter @showflow/widget build` and start only API, worker and web: `pnpm --parallel --filter @showflow/api --filter @showflow/web run "/^dev(:worker)?$/"`.
  - The user's popup belongs to a real business, so it is not in the repository. It is in `%LOCALAPPDATA%\showflow-dev\custom-forms` on the office computer; the user has to copy that folder. Its `README.txt` has the steps.

### Phase 9: sales import (done)
Approved by the user on 2026-12-25 with the recommended answers: customer data from the sales file is not kept, a request may be at most 12 months older than the sale, revenue is net. Design and plan: `docs/superpowers/specs/2026-12-25-sales-import-design.md` and `docs/superpowers/plans/2026-12-25-sales-import.md`. Branch `phase-9-sales-import`; each part goes to `main` once CI is green.

- **Done:**
  - Part 1, data and matching (tasks 1 to 3). Rules in `apps/api/src/sales/match.ts`, import, undo, review and erasure in `sales/import.ts`, routes in `modules/sales.ts` (`/sales/imports`, `/sales/imports/:id/undo`, `/sales/review`, `/sales/:id/match`), body in `packages/shared/src/sales.ts`, tables in migration `0016_sales.sql`.
  - A matched request becomes "sale" (timeline entry `sale_import`) and goes back when its last valid sale is cancelled or undone. Exporting a request contains its sales; erasing it turns their order numbers into salted hashes (`modules/leads.ts`).
  - Part 1 is on `main` (`939cc53`).
  - Part 2, CSV screen "Verkäufe" (tasks 4 and 5), on `main` (`8c4cd9e`): reader in `packages/shared/src/csv.ts`, page in `apps/web/src/routes/workspace/sales/` (columns are guessed from the headings and remembered per tenant in the browser, preview, unclear matches, history with undo). Navigation entries can have a condition on the role (`allow` in `navigation.ts`), which also guards the route.
- The page was looked at in a browser with a fake API (desktop and 375 px).
  - Part 3, incoming webhook (task 6): `POST /hooks/sales` (`modules/sales-webhook.ts`) with a key in the `Authorization` header, same body and rules as the import. The key is created on the sales page, shown once and stored as a hash; a new one ends the old one. `sale_imports.source` tells CSV from webhook (migration `0017_sales_webhook.sql`).
  - Part 4, revenue (task 7): net revenue on the KPIs, channels and branches (`overview/compute.ts`), null without any sale. A request whose sales are all cancelled counts at most as "visited". The request drawer lists its sales; roles without personal data see no order numbers (`leads/service.ts`).
  - Independent review of the whole phase, fixed: "Ja", "x" or "1" in a column headed "Storno" cancel a sale; a row without status or contact data keeps what is known; undo keeps a user's later decision; erasing takes the sales lock first; an erased request cannot be chosen in review; NUL characters are dropped; webhook calls without changes leave no history entry.
- A local phone number in a sales file is read as a German one and in every other country the business has a branch in (decided by the user on 2026-12-25).
- Webhook settings, review, revenue and the sales in the request drawer were looked at in a browser with the real API and database on 2026-12-25 (desktop and 375 px). Not tested yet: a CSV upload against the real API, a real phone, Safari, Firefox.
- Deploy note: run `pnpm db:migrate` (`0016` and `0017` only add tables, columns and a function).
- **Open for the user:** a lawyer should check the DSGVO basis for comparing buyers' contact data with requests.

### Phase 10: going live (in progress)
Approved by the user on 2026-12-25: one server in Germany with Docker Compose (Hetzner VM), Brevo for mail, seven.io for SMS. Branch `phase-10-deploy`.

- **Done:** `Dockerfile`, `deploy/` (compose, Caddy, backup, restore, check and update scripts, guide in `deploy/README.md`), seven.io provider (`SMS_PROVIDER=seven`), a CI job that starts the production images and restores a backup.
- **Left for the user:** server, domain and provider accounts; Impressum, privacy policy, processing agreements; the acceptance test on the server.

### Phase 11: requests entered by staff (done)
Approved by the user on 2026-12-25. Design and plan: `docs/superpowers/specs/2026-12-25-manual-leads-design.md` and `docs/superpowers/plans/2026-12-25-manual-leads.md`. Branch `phase-11-manual-leads`.

- **Done:** the dialog "Neue Anfrage" on the requests page (`workspace/leads/NewLeadDialog.tsx`, roles with requests: edit and personal data access), translated staff channel names (`channelName` in `LeadBits.tsx`), "Erfasst von" in the timeline; and `POST /leads` (`apps/api/src/modules/leads.ts`, body in `packages/shared/src/intake.ts`), column `leads.source` (`widget` | `staff`, migration `0018_staff_leads.sql`). Staff requests notify nobody, have no consents or webhooks and are left out of the response-time figures. Erasing a request also clears its interest. This dialog and the appointment dialog ask before they drop typed input.
- The dialog was looked at in a desktop browser with the real API on 2026-12-25. Not tested: a real phone, Safari, Firefox.
- **Open for the user:** a lawyer should say how the privacy information (Art. 13 DSGVO) reaches customers who phone or walk in.
- Deploy note: run `pnpm db:migrate` (`0018` only adds a column).

### Phase 12: follow-ups (done)
Approved by the user on 2026-12-25 with the recommended answers (one morning email, no SMS; only suggested after a visit; managers see all). Design: `docs/superpowers/specs/2026-12-25-follow-ups-design.md`. Branch `phase-12-followups`.

- **Done:**
  - Table `follow_ups` (migration `0019_follow_ups.sql`), at most one open per request. Routes in `apps/api/src/modules/follow-ups.ts` (`/follow-ups`, `/follow-ups/due`, `/follow-ups/assignees`), rules in `leads/follow-ups.ts`, body in `packages/shared/src/follow-ups.ts`. Roles need follow-ups and requests (`canSeeFollowUps`).
  - A sale, a cancelled request or erasure closes the open follow-up; when that is undone (also by undoing an import) it is open again (`reopenFollowUp`). Erasure also clears the note. A person who may no longer see the request counts as nobody, decided when reading (`assigneeActive`); such follow-ups count for everyone who may see them.
  - Morning email with numbers only (`jobs/follow-up-digest.ts`), between 7 and 9 o'clock Berlin time, once per member and day (`memberships.follow_up_digest_on`), found by the sweep.
  - Page "Wiedervorlagen" (`apps/web/src/routes/workspace/followups/`), a section in the request drawer, and the number of due follow-ups in the navigation.
- Deploy note: run `pnpm db:migrate` (`0019` adds a table, a column, a function and a job queue), then restart API and worker.

### Phase 13: appointment reminders and customer links (done)
Approved by the user on 2026-12-25; the reminder times had to be configurable. Design: `docs/superpowers/specs/2026-12-25-appointment-reminders-design.md`. Branch `phase-13-appointment-reminders`.

- **Done:**
  - Up to 3 reminder times per branch (`locations.reminder_hours`, 1 hour to 14 days, default one day; empty: off), set in the branch drawer (`settings/Locations.tsx`). The database function `queue_appointment_reminders` (migration `0020_appointment_reminders.sql`) finds due appointments and stores the message in one statement; it runs with the sweep (`queueReminders` in `jobs/handlers.ts`). `appointments.reminders_from` marks what is still to be sent; moving an appointment resets it.
  - Emails about an appointment have a link to `/termin` (`routes/auth/CustomerAppointment.tsx`, API in `modules/appointment-link.ts`): the customer cancels or asks for another time. The token's hash is in `notifications.ack_token_hash`; `find_ack_notification` and `find_appointment_link` each accept only their own kinds.
  - The branch lead (else backup contact and owners) gets an email about both. A wish for another time is on the appointment (`reschedule_*`), shown in the calendar, dialog and request drawer until the appointment is moved or closed or the wish is marked as handled. The message is masked, exported and erased with the request.
  - Independent review, all findings fixed: request and appointment are always locked in that order, so erasure and the customer's link cannot cross; an appointment the customer cancelled cannot be moved or completed from an open dialog (409); an answer counts only for the time the customer saw; at most 10 wishes per appointment.
- The screens were looked at in a desktop browser and at 375 px with the real API on 2026-12-25. A security review of the phase found nothing of high or medium severity.
- Deploy note: run `pnpm db:migrate` (`0020` adds columns, an index and functions), then restart API and worker.

### Phase 14: modern look (done)
Approved by the user on 2026-12-25 (direction C of three clickable drafts). Design: `docs/superpowers/specs/2026-12-25-modern-ui-design.md`. Branch `phase-14-modern-ui`.

- **Done:**
  - New tokens, Geist instead of Inter, restyled shared components (`packages/ui`). The widget got its own copy of the old values, so forms on customers' websites look the same.
  - Dialogs, drawers and menus animate in and out. `useLeave` (`packages/ui/src/lib`) puts the removed element back for a moment, so callers need no "closing" state.
  - The sidebar can be collapsed, remembered per browser (`layout/AppSidebar.tsx`); its highlight glides to the active entry (CSS anchor positioning, with a plain background elsewhere).
  - From 1200px up a request opens beside the list (`docked` in `Drawer`, `aside` in `Page`), and the list stays usable. Unsent notes are kept per request while the page is open.
  - The status is changed with steps (`leads/StatusSteps.tsx`); cancelling stays separate because it asks for a reason.
  - Board cards glide to their new place (`leads/Glide.tsx`); the board scrolls as a whole, so a dragged card is no longer cut off at its column.
  - Overview: green band for the key figures and "Heute zu tun" (`overview/Today.tsx`): unacknowledged requests, wishes for another time (next 30 days), due follow-ups of the user or of nobody, today's appointments. Existing API routes, no migration.
  - Independent review and accessibility audit (axe, keyboard, contrast), findings fixed: typed input survives a window that crosses 1200px while a request is open; Escape is for the dialog or drag on top, not the request below; a sent note does not come back as a draft; a dragged card stays with the pointer when the board refreshes; the cancel form gets the focus and gives it back; steps show that a change is being saved.
  - Fields have a border of 3:1 (`--color-border-control`), menu entries a focus ring, small buttons at least 24px. "Heute zu tun" lists all wishes and appointments of the day, with what is still to come first.
- axe reports `label-content-name-mismatch` for the user menu: a false alarm, it counts the hidden initials.
- Not tested: a real phone, a screen reader, Safari, Firefox.

### Phase 15: reports (done)
Approved by the user on 2026-12-28 with the recommended answers (for owner and marketing, campaign first; no monthly email; same calculation as the overview). Design: `docs/superpowers/specs/2026-12-28-reports-design.md`. Branch `phase-15-reports`.

- **Done:**
  - `GET /reports` (`apps/api/src/modules/reports.ts`, `overview/report.ts`, types in `packages/shared/src/reports.ts`). Loading requests, the period and its limit moved from `modules/overview.ts` to `overview/load.ts`, which both routes use.
  - Page "Berichte" (`apps/web/src/routes/workspace/reports/`): chart and table per month or week, breakdown by campaign, channel, branch or interest; everything chosen is in the URL. The filter bar is shared with the overview (`overview/FilterChips.tsx`).
  - CSV for a German Excel (`toCsv` in `packages/shared/src/csv.ts`), formulas in campaign names are defused. Printing shows all rows. The print styles of the shell are in `AppLayout.module.css` and `Page.module.css`; other pages print too, but were not designed for it.
  - Interests that are no option of a form are shown as "Sonstiges", because staff can type personal data there. An option that was renamed in the form counts as "Sonstiges" for older requests.
  - Independent review, all 9 findings fixed (mostly printing; long campaign ids in Excel; reports reload after a sales import).
- Looked at in a desktop browser and at 375 px with the real API on 2026-12-28. Not tested: printing on paper, opening the CSV in Excel, a real phone, Safari, Firefox.
- Deploy note: no migration, no new settings.
