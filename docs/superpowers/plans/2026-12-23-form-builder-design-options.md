# Form Builder Design Options Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Businesses style, preview and extend their request form, and control what happens after it is sent.

**Architecture:** The field list gets width, placeholder, hidden fields and conditions; `forms.design` holds the look and is applied as CSS variables. The preview is the built widget in an iframe that receives the unsaved form by `postMessage`. Extra recipients are rows that the existing dispatch job reads.

**Tech Stack:** existing stack only; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-form-builder-design-options-design.md`

## Global Constraints

- Every form stays an appointment request: branch, name, email, phone and privacy consent cannot be removed, hidden or made conditional.
- Existing embedded forms look and work the same after each migration.
- Text on page and on field needs a contrast of 4.5:1; inputs are at least 16 px; no font is loaded from elsewhere.
- Every new table has `tenant_id`, RLS and an API-side tenant filter. Permission checks are in the API.
- Hidden values and answers are personal data: masked, exported, erased, never logged.
- The widget bundle contains no zod and no framework; texts are set as text, never as HTML.
- UI copy in `de.json` and `en.json`. Code, comments, commits in English. Fictional data only. Author `renutsu482`.
- Every commit that changes behavior or looks updates the "Change log" in `CLAUDE.md`.

## Assumptions (decisions made for this plan)

- "Shrink" means Jotform's narrow fields that share a row.
- Copies of a request to extra recipients are email only and have no acknowledge link.
- A copied form starts inactive, without webhooks, with the same extra recipients.
- One condition per field; the source is an earlier select, multiselect, checkbox or interest field.
- Undo covers unsaved changes of this visit, up to 50 steps.
- Branch `phase-8-form-builder-design`; `main` is fast-forwarded after each part once CI is green.

## Review Focus

1. An old `widget.js` (cached for 5 minutes) meets a new `frame.js`: hidden fields fall back to their default, the redirect falls back to the thank-you page (Tasks 5, 6).
2. A dark page color: links, errors, help text and focus rings stay readable (Task 2).
3. A field is hidden by its condition after it was filled, or its source is deleted or moved below it (Task 9).
4. An extra recipient loses access to the branch after being chosen: nothing is sent to them (Task 7).
5. Any other website embeds the preview page or posts messages to it: refused by `frame-ancestors` and the origin check (Task 3).

---

## Part 1: Preview, shrink, design

### Task 1: Field width, placeholder and design model

**Files:** Modify `packages/shared/src/{constants,form-fields,intake}.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/widget/forms.ts`, `apps/api/src/modules/widget.ts`, `apps/api/src/cli/seed.ts`. Create `apps/api/drizzle/0013_form_design.sql`. Test `packages/shared/src/form-fields.test.ts`, `apps/api/test/widget.test.ts`.

**Produces** (`constants.ts`, no zod):

```ts
export const FIELD_WIDTHS = ['full', 'half', 'third'] as const;
// FormField gains: width: FieldWidth; placeholder: LocalText (max 100)
export interface FormDesign {
  width: number; // 400 to 960, standard 640
  fieldSize: 'small' | 'medium' | 'large'; // 36, 40, 48 px
  spacing: 'tight' | 'normal' | 'wide'; // 12, 16, 24 px
  radius: number; // 0 to 24, standard 4
  font: 'sans' | 'serif' | 'rounded';
  fontSize: number; // 13 to 18, standard 14
  labels: 'top' | 'left';
  button: 'left' | 'center' | 'full';
  border: boolean;
  background: string;
  text: string;
  fieldBackground: string;
  fieldBorder: string;
}
export const DEFAULT_DESIGN: FormDesign; // today's look
```

`form-fields.ts`: `contrast(a: string, b: string): number` (replaces the body of `contrastOnWhite`), `formDesignSchema`. `forms.design` is `jsonb not null`.

- [ ] **Step 1: Failing shared tests.** `a field without width and placeholder gets full and empty`; `rejects a design whose text has less than 4.5:1 on page or field` (`#999999` on `#ffffff`); `DEFAULT_DESIGN is valid`; `width 399 and 961 are rejected`.
- [ ] **Step 2:** `pnpm --filter @showflow/shared test`. Expected: the new tests fail.
- [ ] **Step 3: Implement** types and schemas; `design` in both form body schemas.
- [ ] **Step 4: Migration.** Add `design` with the standard look; set `width` and `placeholder` on every stored field. Email and phone become `half` when they are neighbours, otherwise `full`. Recreate `find_widget_form` with `design`, including its revoke and grant.
- [ ] **Step 5: API test.** `the config contains design, widths and placeholders`; `migrated neighbours email and phone are half`.
- [ ] **Step 6:** shared and API tests, typecheck. Expected: pass, database tests skipped locally. Commit.

### Task 2: Widget draws width, placeholder and design

**Files:** Create `apps/widget/src/frame/design.ts`, `design.test.ts`; delete `accent.ts`. Modify `frame/{form,types}.ts`, `frame.css`, `frame/index.ts`, `loader/index.ts`. Test `form.test.ts`.

**Produces:** `applyDesign(design: FormDesign, accent: string): void` sets CSS variables on the root element. The resize message gains `maxWidth`; the loader sets it on the iframe.

- [ ] **Step 1: Failing tests.** `half fields get the class half and share the grid`; `placeholder is shown in the form language and falls back to German`; `on a dark page links use the text color and errors the light red`; `the standard design changes no variable`; `the loader applies maxWidth between 400 and 960 only`.
- [ ] **Step 2:** `pnpm --filter @showflow/widget test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** The form is a 6-column grid (full 6, half 3, third 2), one column below 480 px. Remove the email and phone special case. A date field that is not full stacks its time choices. `labels: 'left'` applies from 480 px and to full fields only.
- [ ] **Step 4:** tests and build. Expected: pass. Commit.

### Task 3: Preview

**Files:** Modify `apps/api/src/modules/{widget,forms}.ts`, `apps/api/src/widget/page.ts`, `apps/widget/src/frame/index.ts`, `packages/shared/src/constants.ts` (`WIDGET_MESSAGE.preview`). Create `apps/web/src/routes/settings/forms/PreviewDialog.tsx`. Test `apps/api/test/widget.test.ts`, `PreviewDialog.test.tsx`, `apps/widget/src/frame/preview.test.ts`.

**Produces:**

- `GET /widget/preview?origin&lang`: the frame page without any data, `frame-ancestors` is the origin of `APP_BASE_URL`.
- `GET /forms/preview-data?lang` (forms: view): `{ company, locations: {id,name,city}[], timeWindows, dateRange, consents }`.
- Message `{ type: 'showflow:preview', config: FormConfig }` from the editor to the frame.

- [ ] **Step 1: Failing tests.** API: `the preview page may only be framed by the web app`; `preview data needs forms: view and contains only own branches`. Widget: `renders the posted form and ignores messages from other origins`; `sending in the preview calls no network and shows the thank-you page`. Web: `the preview gets the unsaved draft`; `phone width is 375 px`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement.** `frame/index.ts` waits for the message when the path ends in `/preview`; everything else is the normal form. A form without branches shows a sample branch.
- [ ] **Step 4:** run them. Expected: pass. Commit.

### Task 4: Editor: name, shrink, design tab, undo, copy

**Files:** Create `forms/DesignTab.tsx`, `forms/themes.ts`, `forms/history.ts` with tests. Modify `forms/{draft,FormEditor,FormCanvas,FieldSettings}`, `editor.module.css`, `settings/Forms.tsx`, `api/hooks.ts`, `api/types.ts`, `apps/api/src/modules/forms.ts`, `de.json`, `en.json`. Test also `apps/api/test/widget.test.ts`.

**Produces:**

- `history.ts`: `push(h, draft, key)`, `undo(h)`, `redo(h)`; edits with the same key within one second are one step.
- `POST /forms/:id/copy` (forms: edit) → `201 { form, embed }`, name `<name> (Kopie)`, then `(Kopie 2)`, cut to 100 characters; audit action `form.created` with `copiedFrom`.

- [ ] **Step 1: Failing tests.** `typing a word is one undo step`; `undo after saving marks the form as unsaved`; `choosing half changes the canvas and the saved body`; `a theme fills the design, reset returns to the standard`; `an unreadable text color shows an error and opens the design tab on save`; API `a copy is inactive, has a new key and no webhooks`; `copying another tenant's form is 404`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement.** Accent color moves from the form settings to the design tab. The canvas uses the same 6-column grid. Five themes, each checked by a test against `formDesignSchema`.
- [ ] **Step 4:** full checks (`lint`, `typecheck`, `test`, `build`, `format:check`), then look at editor and preview in Chrome at desktop and phone width. Commit, push, CI, `main`.

## Part 2: Thank-you page and hidden fields

### Task 5: Thank-you page

**Files:** Modify `packages/shared/src/{constants,form-fields,intake}.ts`, schema, `widget/forms.ts`, `modules/widget.ts`, widget `form.ts`, `index.ts`, `loader/index.ts`. Create `0014_form_thanks.sql`, `forms/ThanksTab.tsx`. Tests next to each.

**Produces:** `forms.thanks: { responseTime: LocalText; showSummary: boolean; redirectUrl: string }`; `fillText(text, values)` for the four placeholders; the submitted message gains `redirectUrl`.

- [ ] **Step 1: Failing tests.** `placeholders are filled as text, an unknown one stays`; `without a response time the standard text has no gap`; `the summary shows branch, date and answers but no hidden values`; `redirectUrl must be https`; loader: `fires showflow:submitted, then goes to the address`, `ignores javascript: and http:`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement.** Thank-you texts move from the form settings to the new tab, which shows them in the preview frame.
- [ ] **Step 4:** run them. Expected: pass. Commit.

### Task 6: Hidden fields

**Files:** Modify `packages/shared/src/{constants,form-fields,intake}.ts`, `widget/{answers,intake}.ts`, widget `form.ts`, `index.ts`, `loader/{index,attribution}.ts`, `forms/{fieldTypes,FieldSettings,FormCanvas}`, README. Create `0015_hidden_fields.sql` if stored fields need the new keys. Tests next to each.

**Produces:** field type `hidden` with `param: string` (`/^[A-Za-z0-9_.-]{1,60}$/`, unique per form) and `defaultValue: string` (max 200); messages `showflow:params` (names, frame to loader) and `showflow:values` (loader to frame); `hidden: Record<string, string>` in the intake body.

- [ ] **Step 1: Failing tests.** `the loader returns only the parameters it was asked for`; `without an answer the default is sent`; API: `hidden values are stored as answers`; `an unknown hidden field is ignored`; `a value over 200 characters is cut`; `hidden values are masked, exported, sent to webhooks and erased`; editor: `utm_source shows the hint that it is captured already`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement**, document hidden fields in the README.
- [ ] **Step 4:** full checks, Chrome run with `?campaign_id=…`. Commit, push, CI, `main`.

## Part 3: Notifications

### Task 7: Extra recipients and own email text

**Files:** Create `0016_form_recipients.sql`, `apps/api/src/modules/form-notifications.ts`, `apps/api/test/form-notifications.test.ts`. Modify schema, `constants.ts` (kind `new_lead_copy`, action `form.recipients_updated`), `jobs/handlers.ts`, `notify/messages.ts`.

**Produces:**

- Table `form_recipients (tenant_id, form_id, membership_id)`, primary key on form and membership, cascading, RLS as in `0010`.
- `forms.mail: { subject: LocalText; text: LocalText }`, never part of the public config.
- `GET /forms/:id/notifications` (forms: view): `{ branches: [{ id, name, first: string[], sms: boolean, escalationMinutes, then: string[] }], recipients: string[], eligible: [{ membershipId, name, allBranches }] }`. Names only, no addresses.
- `PUT /forms/:id/recipients` (forms: edit): `{ membershipIds: uuid[] }`, at most 10.

- [ ] **Step 1: Failing tests.** `an extra recipient gets one email without an acknowledge link`; `someone who is already told is not told twice`; `a recipient without access to the branch or to personal data gets nothing`; `the copy is sent although the lead was acknowledged`; `another tenant's member is refused`; `the customer email uses own subject and text, details stay`; `a line break in the subject is refused`; RLS test for the table.
- [ ] **Step 2:** run them. Locally: skipped; the message tests fail.
- [ ] **Step 3: Implement**; take the access rule from `auth/context.ts` (`loadTenantContext`) and `canUseLocation` in `leads/service.ts` instead of writing it again.
- [ ] **Step 4:** run them. Commit.

### Task 8: Tab "Benachrichtigungen"

**Files:** Create `forms/NotificationsTab.tsx` with test. Modify `api/hooks.ts`, `FormEditor.tsx`, i18n files, lead drawer label for the new kind.

- [ ] **Step 1: Failing tests.** `shows who is told first and after how many minutes it escalates`; `a branch without lead contact shows that backup contact and owners are told at once`; `adding a recipient saves with the form`; `read only without forms: edit`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement**; each branch links to its settings, where the contacts are changed.
- [ ] **Step 4:** full checks, look at it in Chrome. Commit, push, CI, `main`.

## Part 4: Conditional fields

### Task 9: Conditions

**Files:** Modify `packages/shared/src/{constants,form-fields}.ts`, `widget/{answers,intake}.ts`, widget `form.ts`, `validate.ts`, `forms/{draft,FieldSettings,FormCanvas}`. Create `0017_field_conditions.sql`. Tests next to each.

**Produces:** `FormField.showIf: { fieldId: string; values: string[] } | null` (a checkbox uses `'true'`); `visibleFields(fields: FormField[], values: Record<string, AnswerValue | null>): Set<string>` in `constants.ts`, used by widget and API. A source that is not shown counts as unanswered.

- [ ] **Step 1: Failing tests.** `a chain hides the third field when the first changes`; `a field that is not shown is not required and its value is dropped`; `rejects a condition whose source is later or missing, and any condition on a locked field`; widget: `a shown field keeps what was typed when it was hidden meanwhile`; editor: `deleting the source removes the condition`, `renaming an option updates it`, `moving a field above its source is reported on save`.
- [ ] **Step 2:** run them. Expected: fail.
- [ ] **Step 3: Implement.** The canvas shows conditional fields with a note instead of hiding them.
- [ ] **Step 4:** full checks, Chrome run. Commit.

### Final review

- [ ] One independent review of the whole branch against spec and Review Focus; fix important findings; update `CLAUDE.md` with the deploy note (back up, stop API and worker, `pnpm db:migrate`, start). Push, CI, `main`.
