# Requests Entered by Staff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can record customers who phone or walk in as requests.

**Architecture:** `POST /leads` beside the other lead routes, a `leads.source` column (`widget` | `staff`), and a dialog on the requests page. No notifications are created because the lead is stored as already dispatched and acknowledged.

**Tech Stack:** as the project (Express, zod, Drizzle, React, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-25-manual-leads-design.md`

## Global Constraints

- Name, and at least one of phone and email. A missing one is stored as `''`, never `null`.
- Status `contacted`, channel type `direct`, channel = `phone` | `showroom` | `referral`.
- No acknowledge link, escalation, notification or webhook. Not part of response times.
- No consent rows: marketing and SMS are "no".
- `leads: edit`, personal data access and the branch.
- UI texts in `de.json` and `en.json`. Change log in `CLAUDE.md` in the same commit as behavior.

## Review Focus

1. Two customers without email (or without phone) must not become duplicates of each other.
2. A missing email or phone shows as "not set", also for roles that see masked data, never `•••`.
3. The worker's sweep must not pick the new lead up and notify or escalate it.
4. A sale dated before the day the walk-in was entered does not match (existing window rule): the dialog is used the same day; do not change matching.
5. A double click must not create two requests.

---

### Task 1: API

**Files:**

- Modify: `packages/shared/src/constants.ts` (`LEAD_SOURCES_STAFF = ['phone','showroom','referral'] as const`), `packages/shared/src/intake.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/widget/intake.ts`, `apps/api/src/modules/leads.ts`, `apps/api/src/leads/service.ts`, `apps/api/src/modules/overview.ts`, `apps/api/src/overview/compute.ts`
- Create: `apps/api/drizzle/0018_*.sql` (`drizzle-kit generate`)
- Test: `apps/api/test/leads.test.ts`, `apps/api/src/overview/compute.test.ts` (or the existing compute test), `packages/shared/src/intake.test.ts`

**Interfaces (Produces):**

- `staffLeadBodySchema` / `type StaffLeadBody = { name: string; email: string; phone: string; locationId: string; source: 'phone'|'showroom'|'referral'; interest: string | null; note: string | null }`. Name, email and interest follow the rules of `leadIntakeBodySchema`, the note those of `leadNoteBodySchema`; `email`/`phone` default `''`; refined so that one of them is set (issue path `phone`).
- `findOriginalLead(tx, tenantId: string, contact: { email: string; phone: string }, since: Date): Promise<string | null>` exported from `widget/intake.ts`; used by the widget too; an empty value matches nothing.
- `leads.source: 'widget' | 'staff'`, not null, default `'widget'`, check constraint.
- `POST /leads` → 201 with `LeadDetail`; 400 `validation_error` (bad phone for the branch's country, unknown branch), 403 (role, pii, branch).
- `OverviewLead.enteredByStaff: boolean`.

- [ ] **Step 1: Failing tests**

```ts
// intake.test.ts
expect(staffLeadBodySchema.safeParse({ ...base, email: '', phone: '' }).success).toBe(false);
expect(staffLeadBodySchema.safeParse({ ...base, phone: '040 123456' }).success).toBe(true);

// leads.test.ts: it('records a request entered by staff without notifying anyone')
// POST as store lead, branch Hamburg, { name: 'Eva Kurz', phone: '040 123456', source: 'phone', note: 'x' }
expect(res.status).toBe(201);
expect(res.body.lead).toMatchObject({
  status: 'contacted',
  channel: 'phone',
  channelType: 'direct',
  phone: '+4940123456',
  email: '',
});
expect(res.body.consents).toEqual([]);
expect(res.body.events.map((e) => e.type).sort()).toEqual(['created', 'note']);
expect(res.body.notifications).toEqual([]);
// the row: source 'staff', dispatchedAt and acknowledgedAt set, escalationDueAt null
// second POST with only email 'a@b.de', third with only another email: neither is a duplicate
// same phone again: duplicateOf.id is the first
// 403: marketing role, store lead for Berlin, manager role with piiAccess false
// as a masked role, GET of the lead keeps email ''

// compute test
// one lead enteredByStaff with acknowledgedAt set counts in requests, median response stays null
```

- [ ] **Step 2: Run** `node_modules/.bin/vitest run intake compute` — FAIL (schema and field missing). `leads.test.ts` needs Postgres: it runs in CI.
- [ ] **Step 3: Implement.** The route inserts the lead with `dispatchedAt` and `acknowledgedAt` = now, `acknowledgedByUserId` = user, `locale: 'de'`; phone through `toE164(phone, location.country)`; events `created` (`data: { source: 'staff' }`, `actorUserId`) and, with a note, `note`; `duplicate_detected` as in intake; audit `lead.created` without personal data; duplicate window `env.DUPLICATE_WINDOW_DAYS`. `maskEmail('')`/`maskPhone('')` return `''`. `count()` gives `response: null` when `enteredByStaff`.
- [ ] **Step 4: Run** tests and `tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `Add an endpoint for requests entered by staff`

### Task 2: Dialog and display

**Files:**

- Create: `apps/web/src/routes/workspace/leads/NewLeadDialog.tsx`, `NewLeadDialog.test.tsx`
- Modify: `Leads.tsx`, `LeadBits.tsx`, `LeadDrawer.tsx`, `apps/web/src/api/hooks.ts`, `apps/web/src/i18n/de.json`, `en.json`, the audit log action list (`settings/AuditLog.tsx` / `AuditDetails.tsx`), `README.md`, `CLAUDE.md`

**Interfaces:** Consumes `StaffLeadBody`, `POST /leads`. Produces `useCreateLead()` (invalidates leads and overview), `<NewLeadDialog locations onClose onCreated(id) />`.

- [ ] **Step 1: Failing tests** (house `Dialog`, `Field` as in `AppointmentDialog.tsx`)

```ts
// button "Neue Anfrage" only with leads edit and pii access
// submit with name only: shows the "phone or email" message, no request sent
// valid submit: body equals { name, phone, email: '', locationId, source: 'phone', interest: null, note: null },
//   dialog closes and the drawer of the new lead opens (?lead=<id>)
// submit button is loading while pending
```

- [ ] **Step 2: Run** `node_modules/.bin/vitest run NewLeadDialog Leads` — FAIL.
- [ ] **Step 3: Implement.** Branch preselected when there is only one; `ChannelLabel` translates the three staff channels (`leadSource.<channel>`, other names unchanged); drawer: timeline "Entered by {{who}}" for `created` with `data.source === 'staff'`, consent section says none was recorded when the list is empty; audit action `lead.created` has a name.
- [ ] **Step 4: Run** the web tests, `eslint .`, `prettier --check .`, typecheck, build — PASS.
- [ ] **Step 5:** Change log (Phase 11, deploy note: `pnpm db:migrate`, `0018`), README line. **Commit** `Let staff enter requests from phone and showroom`, push, check CI, look at the dialog in a browser.
