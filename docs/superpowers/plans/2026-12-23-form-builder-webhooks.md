# Form Builder and Webhooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Businesses build their own request form in a full-page editor, and each form can report new requests to webhooks.

**Architecture:** `forms.fields` becomes one ordered list that drives the editor, the widget and the API validation. Answers to own questions are stored on the lead as a snapshot. Webhook deliveries are rows written in the same transaction as the lead and sent by the existing worker.

**Tech Stack:** existing stack only; no new dependency (`@dnd-kit/core` is already installed).

**Spec:** `docs/superpowers/specs/2026-12-23-form-builder-webhooks-design.md`

## Global Constraints

- Every form stays an appointment request: branch, name, email, phone and privacy consent cannot be removed.
- Existing embedded forms look and work the same after the migration.
- Every new table has `tenant_id`, RLS and an API-side tenant filter. Permission checks are in the API.
- Answers are personal data: masked without `piiAccess`, exported, erased on anonymization, never logged.
- The widget bundle contains no zod and no framework; user texts are set as text, never as HTML.
- UI copy in `de.json` and `en.json`. Empty English form texts fall back to German.
- Code, comments and commits in English. Fictional data only. Commit author `renutsu482`.

## Assumptions (decisions made for this plan)

- Limits: 40 fields per form, 30 options per choice, 10 webhooks per form.
- An empty label on a built-in field, or an empty form text, means the widget's standard text.
- Answers store the German label and option text, whatever language the customer used.
- Repeat requests are sent to webhooks too, marked with `duplicateOfLeadId`.
- Webhook port is 443 only. Six attempts over about 8.5 hours. Delivery records are deleted after 30 days.
- The signing secret is derived from a server key, so no secret is stored in the database.
- Work happens on branch `phase-7-form-builder`. CI gets `phase-*` as a push trigger, because the
  database tests cannot run on this machine; `main` is fast-forwarded once CI is green, after each part.

## Review Focus

1. A visitor has the form open while the business adds a required field or removes an option: the visitor is told to reload, nothing fails silently (Task 3).
2. A cached `frame.js` (up to 5 minutes) meets the new config format right after the deploy: the page must load the matching script (Task 3).
3. A webhook host resolves to a private address, or is an IPv4-mapped IPv6 literal: no connection is made (Task 6).
4. The receiver answers slowly, or the worker dies during the call: the delivery is retried later and not lost or sent in parallel (Task 7).
5. A field that has answers is deleted from the form: old requests still show question and answer (Task 2).

---

## Part 1: Editor and answers

### Task 1: Field model and migration

**Files:**

- Create: `packages/shared/src/form-fields.ts`, `packages/shared/src/form-fields.test.ts`, `apps/api/drizzle/0009_form_fields.sql` (drizzle-generated, then extended)
- Modify: `packages/shared/src/{constants,intake,index}.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/widget/forms.ts`, `apps/api/src/modules/forms.ts`, `apps/api/src/cli/seed.ts`, `.github/workflows/ci.yml`
- Test: `apps/api/test/widget.test.ts`, `packages/shared/src/intake.test.ts`

**Interfaces, produced:**

```ts
// constants.ts (no zod; the widget imports these)
export const LOCKED_FIELDS = ['locationId', 'name', 'email', 'phone'] as const;
export const REMOVABLE_FIELDS = ['preferredDate', 'interest'] as const;
export const QUESTION_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'select',
  'multiselect',
  'checkbox',
] as const;
export const CONTENT_TYPES = ['heading', 'paragraph'] as const;
export interface LocalText {
  de: string;
  en: string;
}
export interface FormField {
  id: string; // built-in: same as type; otherwise "f_" + 8 to 20 of [a-z0-9]
  type: FormFieldType; // union of the four lists
  label: LocalText; // content types: the text itself
  help: LocalText;
  required: boolean;
  options: LocalText[]; // select, multiselect, interest; otherwise []
}
export interface FormTexts {
  title: LocalText;
  intro: LocalText;
  button: LocalText;
  thanksTitle: LocalText;
  thanksText: LocalText;
}
export type AnswerValue = string | number | boolean | string[];
export interface LeadAnswer {
  fieldId: string;
  type: FormFieldType;
  label: string;
  value: AnswerValue | null;
}
export const DEFAULT_ACCENT = '#1E5A47';
// form-fields.ts
export const formFieldListSchema: z.ZodType<FormField[]>;
export const formTextsSchema;
export const accentColorSchema;
export function contrastOnWhite(hex: string): number;
export const DEFAULT_FORM_FIELDS: FormField[]; // locationId, preferredDate, interest, name, email, phone
```

`FormBody` loses `interestOptions`; it has `fields: FormField[]`, `texts: FormTexts`, `accentColor: string`.
Database: `forms.fields` new format, `forms.texts jsonb`, `forms.accent_color text`, `forms.interest_options` dropped, `leads.answers jsonb not null default '[]'`.

- [ ] **Step 1: Failing tests** in `form-fields.test.ts`:
  - `accepts the default fields`
  - `rejects a form without a locked field` (each of the four)
  - `rejects duplicate ids, more than 40 fields and an unknown id format`
  - `forces locked fields to be required and content to be optional`: parsed `name` with `required: false` returns `true`; `heading` with `true` returns `false`
  - `needs a German label for own questions but not for built-in fields`
  - `needs 1 to 30 distinct German options for select, multiselect and interest`
  - `rejects accent colors below 4.5:1 on white`: `#FFFF00` fails, `#1E5A47` passes
- [ ] **Step 2:** `pnpm --filter @showflow/shared test`; expect FAIL (module missing).
- [ ] **Step 3: Implement** the shared module. Text lengths: label 200, help 300, paragraph 1000, option 60, title 120, intro 500, button 40.
- [ ] **Step 4:** Run again; expect PASS.
- [ ] **Step 5: Schema and migration.** Generate with `drizzle-kit generate --name form_fields`, then order the SQL by hand: add columns; convert each row (order as in `DEFAULT_FORM_FIELDS`, disabled fields left out, `required` kept, interest options as `{"de": x, "en": ""}`, empty labels); drop `interest_options`; drop and recreate `find_widget_form` with `texts` and `accent_color` instead of `interest_options`, including its REVOKE and GRANT.
- [ ] **Step 6: API.** `/forms` routes use the new body; `assertInterestOptions` goes (the schema covers it). `form.updated` audit metadata becomes `{ name, fields: string[] }` with the changed keys.
- [ ] **Step 7: API tests** in `widget.test.ts`: `stores fields, texts and color`, `rejects a form without the phone field` (400). Update existing fixtures.
- [ ] **Step 8:** In `ci.yml`: `branches: [main, 'phase-*']`.
- [ ] **Step 9:** Commit "Store form fields as one ordered list".

### Task 2: Answers on requests

**Files:**

- Create: `apps/api/src/widget/answers.ts`, `apps/api/src/widget/answers.test.ts`
- Modify: `packages/shared/src/intake.ts`, `apps/api/src/widget/intake.ts`, `apps/api/src/leads/service.ts`, `apps/api/src/modules/leads.ts`, `apps/web/src/api/types.ts`, `apps/web/src/routes/workspace/leads/LeadDrawer.tsx`
- Test: `apps/api/test/widget.test.ts`, `apps/api/test/leads.test.ts`, `leads.test.tsx`

**Interfaces, produced:**

```ts
// Body field: answers: Record<fieldId, string | number | boolean | string[]>, default {}, at most 40 keys
export type AnswerResult =
  { ok: true; answers: LeadAnswer[] } | { ok: false; issues: { path: string; message: string }[] }; // path "answers.<fieldId>"
export function readAnswers(fields: FormField[], raw: Record<string, unknown>): AnswerResult;
```

- [ ] **Step 1: Failing unit tests** for `readAnswers`:
  - `keeps form order and stores the German label`
  - `ignores answers to unknown fields and content`
  - `reports a missing required answer`: path `answers.f_budget001`; an unchecked required checkbox counts as missing
  - `rejects unknown options, impossible dates and non-finite numbers`
  - `leaves out empty optional answers`
  - `limits text to 200 and long text to 2000 characters` (rejected, not cut)
- [ ] **Step 2:** `pnpm --filter @showflow/api test answers`; expect FAIL. **Step 3:** Implement. **Step 4:** expect PASS.
- [ ] **Step 5: Intake** reads `preferredDate` and `interest` rules from the field list and stores `answers`.
- [ ] **Step 6: Reading.** Detail returns `answers`; without `piiAccess` every `value` is `null`. The list does not include them. Export includes them. Anonymization sets `answers` to `[]`.
- [ ] **Step 7: API tests:** `stores answers and keeps them after the field was removed from the form`, `hides answer values from roles without personal data access`, `exports answers and erases them on anonymization`.
- [ ] **Step 8: Drawer.** Section "Angaben aus dem Formular" as label and value; `null` shows "•••", booleans "Ja"/"Nein", dates and numbers in German format. Web test: `shows the answers of a request`.
- [ ] **Step 9:** Commit "Store and show answers to own form questions".

### Task 3: Widget renders the field list

**Files:**

- Modify: `apps/widget/src/frame/{form,types,validate,i18n,index}.ts`, `frame.css`, `apps/api/src/modules/widget.ts`, `apps/api/src/widget/page.ts`
- Test: `form.test.ts`, `apps/api/test/widget.test.ts`

**Interfaces:** the config response has `fields: FormField[]`, `texts: FormTexts`, `accentColor: string`, and no `interestOptions`. `FormDeps` gains `reload: () => void`. New helper `localText(text: LocalText, locale: Locale, fallback: string): string` in `i18n.ts`: own language, then German, then fallback.

- [ ] **Step 1: Failing widget tests:**
  - `renders the default form in the same order as before`: control ids `locationId, preferredDate, interest, name, email, phone`, email and phone in one `.row`
  - `renders every question type with label, help and required marker`
  - `sends answers by field id with their types`: number as number, multiselect as array
  - `falls back to German, then to the standard text`
  - `never parses labels as HTML`: label `<img src=x>` appears as text
  - `asks to reload when the server reports a field the form does not show`
  - `sets the accent color`
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3: Implement.** Email and phone share a row when they are neighbours. Multiselect and checkbox follow the existing `.choices` and `.check` patterns. The color goes through `document.documentElement.style.setProperty` (allowed by the CSP); hover and tint are derived with `color-mix`. Reload message, de: "Das Formular wurde geändert. Bitte laden Sie es neu.", with a button "Neu laden".
- [ ] **Step 4: Asset version.** `framePage` links `frame.js?v=<hash>` and `frame.css?v=<hash>`, the hash being the first 10 hex digits of SHA-256 over both files, computed once at start. API test: `links the assets with a version`.
- [ ] **Step 5:** Run widget tests and build; expect PASS, and note the size of `frame.js` before and after.
- [ ] **Step 6:** Commit "Render the widget from the form's field list".

### Task 4: Editor page

**Files:**

- Create in `apps/web/src/routes/settings/forms/`: `FormEditor.tsx` (page, tabs, save, leave guard), `draft.ts` + `draft.test.ts` (pure state), `FieldPalette.tsx`, `FormCanvas.tsx` (preview, selection, order), `FieldSettings.tsx` (field, or form texts and color when nothing is selected), `EmbedTab.tsx` (embed code, domains, privacy URL, active, delete), `editor.module.css`, `FormEditor.test.tsx`
- Modify: `Forms.tsx` (list; creating asks for name and privacy URL, then opens the editor; the drawer goes), `router.tsx` (`settings/forms/:id`), `hooks.ts`, `de.json`, `en.json`, `forms.test.tsx`

**Interfaces, produced:**

```ts
export function addField(fields: FormField[], type: FormFieldType, index: number): FormField[];
export function removeField(fields: FormField[], id: string): FormField[]; // locked fields: unchanged
export function moveField(fields: FormField[], id: string, to: number): FormField[];
export function patchField(fields: FormField[], id: string, patch: Partial<FormField>): FormField[];
export function draftErrors(draft: FormBody): Map<string, string>; // field id or text key -> i18n key
```

- [ ] **Step 1: Failing tests** for `draft.ts`: `adds a built-in field only once`, `does not remove locked fields`, `moves within bounds`, `reports missing labels and options`.
- [ ] **Step 2:** Run; FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Failing page tests:**
  - `adds a question, edits it and saves the whole list` (asserts the PATCH body)
  - `moves a field with the keyboard`: buttons "Nach oben" and "Nach unten"; focus stays on the field; the new position is announced in a live region
  - `locks the required fields`: no delete button, "Pflichtfeld" disabled
  - `selects the first field with an error on save`
  - `asks before leaving with unsaved changes`
  - `is read-only for roles that may only view forms`
- [ ] **Step 6: Implement.** Three columns from 1100px; below that the settings open in the existing `Drawer` and the palette becomes a `Menu` "Feld hinzufügen". Drag and drop with `@dnd-kit/core` like `LeadsBoard.tsx`. Leave guard: `useBlocker` with `ConfirmDialog`, plus `beforeunload`. Preview language switch de/en. The consent block is shown last, greyed, with the note that its text is fixed.
- [ ] **Step 7:** Run the web tests, lint and typecheck; look at the page with fictional data at desktop and 375px width.
- [ ] **Step 8:** Update README (forms section). Commit "Add the form editor".
- [ ] **Step 9: Release part 1.** Push the branch, wait for green CI, fast-forward and push `main`.

---

## Part 2: Webhooks

### Task 5: Webhook data and API

**Files:**

- Create: `apps/api/drizzle/0010_webhooks.sql`, `apps/api/src/webhooks/sign.ts` + test, `apps/api/src/modules/webhooks.ts`, `apps/api/test/webhooks.test.ts`
- Modify: `schema.ts`, `packages/shared/src/{constants,schemas}.ts`, `env.ts`, `.env.example`, `app.ts`, `apps/api/test/rls.test.ts`

**Interfaces, produced:**

- `webhooks(id, tenant_id, form_id, name, url, active, secret_version int default 1, created_at, updated_at)`
- `webhook_deliveries(id, tenant_id, webhook_id, lead_id null for tests, status 'queued'|'sent'|'failed'|'cancelled', attempts, next_attempt_at, response_status, last_error, created_at, finished_at)`
- Both: RLS and same-tenant composite FKs, `ON DELETE CASCADE` from form, webhook and lead. Grants: `webhooks` all four, `webhook_deliveries` without DELETE.
- Env `WEBHOOK_SIGNING_KEY`, at least 32 characters, required in production, random otherwise.

```ts
export function webhookSecret(key: string, webhookId: string, version: number): string; // "whsec_" + base64url HMAC-SHA256
export function signature(secret: string, timestamp: number, body: string): string; // "t=<ts>,v1=<hex of HMAC over `${ts}.${body}`>"
```

Routes, all requiring `forms: edit` AND `piiAccess` (otherwise 403), because the URL itself may be a secret:
`GET, POST /forms/:id/webhooks`, `PATCH, DELETE /webhooks/:id`, `POST /webhooks/:id/rotate-secret`, `POST /webhooks/:id/test` (10 per 10 minutes and user), `GET /webhooks/:id/deliveries` (latest 50).

- [ ] **Step 1: Failing tests:** `signs timestamp and body` (fixed vector computed in the test with `node:crypto`), `gives another secret after rotation`, `refuses a role without personal data access` (marketing: 403 on every route), `does not show webhooks of another tenant` (404), `limits a form to 10 webhooks` (409 `webhook_limit`), `rejects http, credentials in the URL and other ports` (400), `logs changes without the secret and with the host only`; RLS tests for both tables.
- [ ] **Step 2:** Implement. Audit actions `webhook.created`, `webhook.updated`, `webhook.deleted`, `webhook.secret_rotated` are added to `AUDIT_ACTIONS` and both languages.
- [ ] **Step 3:** Run what runs locally (`sign`, typecheck, lint). Commit "Add webhooks per form".

### Task 6: Safe outgoing requests

**Files:** Create `apps/api/src/webhooks/post.ts`, `post.test.ts`

**Interfaces, produced:**

```ts
export class BlockedAddressError extends Error {}
export function isPublicAddress(ip: string): boolean;
export type WebhookPost = (
  url: string,
  body: string,
  headers: Record<string, string>,
) => Promise<{ status: number }>;
export function createWebhookPost(options?: {
  resolve?: typeof dns.promises.lookup;
  timeoutMs?: number;
}): WebhookPost;
```

- [ ] **Step 1: Failing tests:** `isPublicAddress` is false for `127.0.0.1`, `10.0.0.1`, `172.16.0.1`, `192.168.1.1`, `169.254.169.254`, `100.64.0.1`, `0.0.0.0`, `224.0.0.1`, `::1`, `::`, `fe80::1`, `fc00::1`, `::ffff:127.0.0.1`, `64:ff9b::7f00:1`, and true for `93.184.216.34` and `2606:4700::1111`; `blocks a host that resolves to a private address`; `blocks when only one of several addresses is private`; `blocks an IP literal`, for which Node does not call `lookup`; `gives up after the timeout`.
- [ ] **Step 2:** Implement with `node:https` and `net.BlockList`. Literals are checked before the request, names in the request's own `lookup`, so the checked address is the one connected to. Redirects are not followed (a 3xx is a failure). The response body is discarded. Total timeout 10 seconds.
- [ ] **Step 3:** Run; PASS. Commit "Send webhooks only to public addresses".

### Task 7: Delivery

**Files:**

- Create: `apps/api/src/webhooks/deliver.ts`, `payload.ts`, `payload.test.ts`, `apps/api/drizzle/0011_webhook_sweep.sql`
- Modify: `jobs/queue.ts` (`webhook-send`, job `{ tenantId, deliveryId }`), `jobs/handlers.ts` (sweep, `WorkerDeps.postWebhook`), `worker.ts`, `widget/intake.ts`, `modules/widget.ts`, `modules/leads.ts`, `cli/audit-purge.ts`
- Test: `apps/api/test/webhooks.test.ts`

**Interfaces:** `deliverWebhook(deps: WorkerDeps, job: WebhookJob): Promise<void>`; `RETRY_MINUTES = [1, 5, 30, 120, 360]`; `IntakeResult` gains `deliveryIds: string[]`.
Headers: `Content-Type: application/json`, `User-Agent: Showflow-Webhook/1`, `X-Showflow-Delivery`, `X-Showflow-Signature`.
Body: `{ id, type: 'lead.created' | 'test', createdAt, form: { id, name }, lead: { id, name, email, phone, location: { id, name }, preferredDate, timeWindow, interest, answers: [{ fieldId, label, value }], locale, consents: { privacy, marketing, sms }, attribution: { channel, channelType, utmSource, utmMedium, utmCampaign, utmContent, utmTerm }, duplicateOfLeadId } }`.

- [ ] **Step 1: Failing tests:**
  - `creates one delivery per active webhook together with the lead`, and none when the lead moves to another branch
  - `sends the signed request and records the status`
  - `plans the next attempt after a failure and gives up after six`
  - `does not send twice while an attempt is running`: a claim sets `next_attempt_at` to 2 minutes ahead before the call; a second run exits
  - `sweep picks up a delivery whose worker died`
  - `cancels queued deliveries when the lead is anonymized or the webhook is off`
  - `does not retry a blocked address`
  - `sends fictional data for a test`
  - `never logs the body, the URL path or the secret`
- [ ] **Step 2: Implement.** The handler plans its own retries through `next_attempt_at` and a delayed job; it does not throw for failed calls, so the queue does not retry on top. 2xx is success. `last_error` holds a short code (`timeout`, `http_500`, `blocked_address`, `connection_failed`). `due_lead_jobs` gets a `webhook` branch. Deliveries that finished more than 30 days ago are deleted by `audit:purge`.
- [ ] **Step 3:** Local checks. Commit "Deliver new requests to webhooks".

### Task 8: "Verknüpfungen" tab

**Files:** Create `WebhooksTab.tsx`, `WebhooksTab.test.tsx` in `apps/web/src/routes/settings/forms/`; modify `FormEditor.tsx`, `hooks.ts`, `types.ts`, `AuditLog.tsx` (icon and highlight for `webhook.deleted`), `de.json`, `en.json`, `README.md`

- [ ] **Step 1: Failing tests:** `adds a webhook and shows its secret`, `sends a test and shows the result` (polls deliveries every 2 seconds while one is queued), `explains failed deliveries in words`, `asks before deleting and before renewing the secret`, `explains why a role without personal data access sees no webhooks` (no request is made).
- [ ] **Step 2: Implement.** List with name, host, status and last result; a drawer with the settings, secret (hidden until "Anzeigen", with copy), test button and recent deliveries. Permanent info note, de: "Der Webhook überträgt personenbezogene Daten an den Empfänger. Löschen Sie eine Anfrage hier, bleibt die Kopie dort bestehen. Schließen Sie mit dem Empfänger einen Vertrag zur Auftragsverarbeitung."
- [ ] **Step 3:** README: payload, headers, a signature check example, `WEBHOOK_SIGNING_KEY`.
- [ ] **Step 4:** All suites, lint, format, typecheck, build; look at the tab at desktop and 375px width. Commit "Add the webhooks tab".
- [ ] **Step 5: Release part 2.** Push the branch, wait for green CI, fast-forward and push `main`.

## Deploy note

Migration `0009` drops `forms.interest_options`. Stop API and worker, run `pnpm db:migrate`, then start the new version. The old version cannot run against the new schema. Set `WEBHOOK_SIGNING_KEY` before deploying part 2.
