# Custom Forms Implementation Plan (part 1: form, popup, branch times)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business pastes its own HTML, CSS and JavaScript into the Form Builder, and that code becomes a working Showflow form, in the page or as a popup.

**Architecture:** The existing form page stays the outer frame and keeps token, attribution and the request to the API. It loads an inner page with an opaque origin and sends it the code and the form data by `postMessage`. A small bridge script there defines `window.showflow` and writes the code into the document. Live form and editor preview use the same path. Wished times are a new column on the lead, checked against the branch.

**Tech Stack:** as the project. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-28-custom-forms-design.md`. Its part 2 (files) gets its own plan after this one is on `main`.

## Global Constraints

- No code, names, images or data of a real business in the repository. The example is the fictional "Küchenstudio Weber", written from scratch.
- Inner frame: `sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"`, never `allow-same-origin`. The same tokens are in the CSP header.
- Code at most 1 MB (1,048,576 bytes in UTF-8). `GET /forms` never contains it. Audit entries and logs never contain it.
- Reading and changing code needs `canManageWebhooks(role)`.
- A wished time is never called booked. No calendar file for it.
- Wish times: default days 1 to 6 (ISO, Monday = 1), default times `10:00`, `12:00`, `14:00`, `16:00`; first day tomorrow in the branch's zone, last day `MAX_PREFERRED_DATE_DAYS`.
- Countries: DE, AT, CH, US, CA, GB, ES. 12-hour clock for US and CA, 24-hour elsewhere.
- Existing forms, embed codes and cached loaders keep working.
- UI texts in `de.json` and `en.json`. The change log in `CLAUDE.md` changes in the same commit as behavior. Commits end with the attribution line.
- Slow checks run in parallel; every check still runs.

## Review Focus

1. Two quick clicks on send must store one request. (Task 5)
2. A popup left open past the form's maximum age must still send, without the visitor seeing an error. (Task 5)
3. A branch or time removed while the form is open gives an error on that field, not silence. (Tasks 2, 5)
4. Code that throws, or never loads, must leave a way to close the popup. (Tasks 4, 6)
5. Around midnight "tomorrow" follows the branch, not the server or the visitor. (Task 2)

---

### Task 1: Branch countries, formats and wish times

**Files:**

- Create: `packages/shared/src/branch.ts`, `packages/shared/src/branch.test.ts`, `apps/api/drizzle/0021_*.sql` (`drizzle-kit generate`)
- Modify: `packages/shared/src/index.ts`, `packages/shared/src/schemas.ts`, `apps/api/src/db/schema.ts`, `apps/web/src/api/types.ts`, `apps/web/src/routes/settings/Locations.tsx`, i18n files
- Test: `apps/api/test/organization.test.ts`, the tests of `Locations.tsx`

**Interfaces (Produces):** `branch.ts` imports nothing, so the widget can use it through its own export path.

```ts
export const COUNTRY_ZONES: Record<string, readonly string[]>; // first zone is the default
export const DEFAULT_WISH_DAYS = [1, 2, 3, 4, 5, 6];
export const DEFAULT_WISH_TIMES = ['10:00', '12:00', '14:00', '16:00'];
export const MAX_WISH_TIMES = 24;
export function branchDate(day: string, country: string): string; // numeric, by country only
export function branchTime(time: string, country: string): string; // '15:00' in
export function wishTimes(
  branch: { wishDays: number[]; wishTimes: string[] },
  day: string,
): string[];
```

Zones: DE Berlin; AT Vienna; CH Zurich; US New_York, Chicago, Denver, Phoenix, Los_Angeles, Anchorage, Pacific/Honolulu; CA Toronto, Winnipeg, Edmonton, Vancouver, Halifax, St_Johns; GB London; ES Madrid, Atlantic/Canary.

New columns on `locations`: `phone text ''`, `photo_url text ''`, `wish_days integer[]`, `wish_times text[]`, with the defaults above. Schemas: `phone` as `phoneInputSchema` or `''`; `photoUrl` an `https` URL of at most 2000 characters or `''`; days unique, 1 to 7; times `HH:MM`, unique, sorted, at most 24. Both lists may be empty.

- [ ] **Step 1: Failing tests** in `branch.test.ts` (compare after replacing `\u202f` with a space):

```ts
expect(branchDate('2026-12-28', 'DE')).toBe('28.12.2026');
expect(branchDate('2026-12-28', 'US')).toBe('12/28/2026');
expect(branchDate('2026-12-28', 'GB')).toBe('28/12/2026');
expect(branchTime('15:00', 'DE')).toBe('15:00');
expect(branchTime('15:00', 'US')).toBe('3:00 PM');
expect(branchTime('00:30', 'CA')).toMatch(/^12:30 a\.?m\.?$/i);
expect(branchDate('2026-12-28', 'XX')).toBe('28.12.2026'); // unknown: German
expect(wishTimes({ wishDays: [1], wishTimes: ['10:00'] }, '2026-12-28')).toEqual(['10:00']); // Monday
expect(wishTimes({ wishDays: [1], wishTimes: ['10:00'] }, '2026-12-29')).toEqual([]);
```

API: a branch saves and returns the new values; `http://` photo, day 8 and time `25:00` are refused with 400.

- [ ] **Step 2:** Run them, see them fail.
- [ ] **Step 3:** Implement the functions, columns, schemas and migration.
- [ ] **Step 4:** Branch drawer: countries from `COUNTRY_ZONES`; the zone field offers the zones of the country plus the stored one; choosing a country sets its first zone; phone, photo address, days as checkboxes, times as chips with add and remove. Test: choosing US sets `America/New_York` and offers seven zones.
- [ ] **Step 5:** Run shared, API and web tests; commit "Let branches be in more countries and set wish times".

### Task 2: The wished time on a request

**Files:**

- Modify: `packages/shared/src/intake.ts`, `apps/api/src/db/schema.ts` (`leads.preferred_time`, same type as `follow_ups.due_time`; generate a migration), `apps/api/src/widget/intake.ts`, `apps/api/src/widget/forms.ts`, `apps/api/src/leads/service.ts`, `apps/api/src/modules/leads.ts`, `apps/api/src/modules/overview.ts`, `apps/api/src/webhooks/payload.ts`, `README.md`, `packages/shared/src/overview.ts`, `apps/web/src/api/types.ts`, `apps/web/src/routes/workspace/leads/LeadBits.tsx`, `AppointmentDialog.tsx`
- Test: `apps/api/test/widget.test.ts`, `apps/api/src/webhooks/payload.test.ts`, web tests beside the components

**Interfaces:**

- Consumes: `wishTimes`, `branchTime`.
- Produces: `leadIntakeBodySchema.preferredTime: string | null`; `preferredTime` on every type that has `timeWindow` for a lead; in the webhook payload directly after `timeWindow`. `consentTextIds.marketing` and `.sms` become optional.

Rules in `createLeadFromWidget`: a time needs a day; it is refused with path `preferredTime` unless it is in `wishTimes(location, day)`, and with path `preferredDate` if the day is not after today in the branch's zone. With a time, `timeWindow` is stored as null. A missing consent text id stores no consent row; `granted: true` for a missing id is refused with path `consentTextIds.<kind>`. Exports and payloads treat a missing row as false.

- [ ] **Step 1: Failing API tests**, clock given by `meta.now`:
  - `it('stores a wished time the branch offers')`
  - `it('refuses a time the branch does not offer')`: 400, path `preferredTime`
  - `it('takes tomorrow from the branch')`: now `2026-12-29T03:00:00Z`, branch in New York: `2026-12-29` accepted, `2026-12-28` refused
  - `it('stores nothing for a consent that was not shown')`: only `privacy` sent, one row in `lead_consents`, webhook payload `marketing: false`
  - `it('refuses a consent without its text')`
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement.
- [ ] **Step 4:** App: `LeadBits` shows day and time (`28.12.2026, 15:00`); the appointment dialog starts with the wished hour and minute in the branch's zone. One test each.
- [ ] **Step 5:** Run the tests; commit "Store the exact time a customer wishes for".

### Task 3: Branch formats in emails, app and standard forms

**Files:**

- Modify: `apps/api/src/notify/messages.ts`, `apps/api/src/jobs/handlers.ts`, `apps/web/src/i18n/format.ts`, `apps/web/src/routes/workspace/leads/LeadDrawer.tsx`, `apps/web/src/routes/workspace/overview/Today.tsx`, `apps/api/src/widget/forms.ts`, `apps/widget/src/frame/{form,validate,thanks,types}.ts`, `CLAUDE.md` (locale rule)
- Test: `messages.test.ts`, `notifications.test.ts`, web tests, `apps/widget/src/frame/form.test.ts`

**Interfaces (Produces):**

- `BranchInfo.country: string`; `formatDate(day, country)`, `formatDateTime(date, timeZone, country)` in `messages.ts`, both through `branch.ts`.
- `formatDateTime(value, timeZone = TIME_ZONE)` in the web app.
- Each entry of `config.locations` gets `country`, `timezone` and `dateRange: { min, max }` in its own zone, with today as `min`. The top-level `dateRange` stays for cached scripts.

- [ ] **Step 1: Failing tests:**
  - staff and customer emails of a US branch contain `12/28/2026` and `3:00 PM`; those of a German branch are unchanged
  - a request with `preferredTime` gets a customer email without attachment that says the branch will confirm the time; one with a time window keeps its tentative `.ics`
  - drawer and "Heute zu tun" show an appointment at `2026-12-28T20:00:00Z` in New York as `15:00`, start and end in the same zone
  - standard form: choosing a branch changes `min` and `max` of the date field, a date now out of range shows the date error, and the chosen date is written below the field in the branch's format
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement. `requestedSlot` returns null for a lead with `preferredTime`.
- [ ] **Step 4:** Change the locale rule in `CLAUDE.md`: app, reports and follow-ups German formats and Berlin time; appointments, wishes, forms and emails follow the branch.
- [ ] **Step 5:** Run the tests; commit "Show times in the branch's zone and format".

### Task 4: Storing and serving code

**Files:**

- Create: `packages/shared/src/custom-form.ts` and its test, `apps/api/src/modules/form-code.ts`, `apps/api/test/form-code.test.ts`, migration (`forms.custom_code text`, null for a standard form; `find_widget_form` also returns `custom boolean`)
- Modify: `apps/api/src/app.ts`, `apps/api/src/modules/forms.ts`, `apps/api/src/modules/widget.ts`, `apps/api/src/widget/{forms,page}.ts`, `packages/shared/src/{constants,intake}.ts`

**Interfaces (Produces):**

```ts
export const MAX_CODE_BYTES = 1_048_576;
export type CodeIssue = 'submit' | 'consents';
export function codeIssues(code: string): CodeIssue[]; // showflow.submit( and data-showflow-consents
```

- `POST /forms` accepts `custom: true`: needs `canManageWebhooks`, stores `''` as code, and is always inactive. Forms in every response have `custom: boolean` and no code.
- `GET /forms/:id/code` returns `{ code }`; `PUT /forms/:id/code` takes `{ code }`. Both answer 404 for a standard form. The body is read after the permission check with a limit of 7 MB, because JSON escaping can make 1 MB longer; more than `MAX_CODE_BYTES` is a 400. Audit action `form.updated` with `fields: ['code']`.
- A custom form with issues cannot be active: `PATCH active: true` and `PUT` on an active form answer 409 `code_incomplete`. The row is locked for the check.
- `GET /widget/f/:key/config` of a custom form also has `code`, and its locations have `street`, `postalCode`, `city`, `phone`, `photoUrl`, `wishDays`, `wishTimes`.
- `GET /widget/f/:key/custom` and `GET /widget/preview/custom`: an empty page with `<script src="…/widget/assets/bridge.js?v=…">`. `customCsp(params: { ancestors: string[]; apiOrigin: string; images: string[] }): string` in `page.ts`:
  `sandbox <tokens>; default-src 'none'; script-src 'unsafe-inline' <apiOrigin>; style-src 'unsafe-inline'; img-src data: <images>; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors <apiOrigin> <ancestors>`.
  Images are the origins of the branch photos; the preview allows `https:`, because its form is not saved yet. `bridge.js` is served with `Cross-Origin-Resource-Policy: cross-origin`, since the page has an opaque origin.

- [ ] **Step 1: Failing tests:** the marketing role gets 403 for reading and writing code; `GET /forms` does not contain a marker text from the code; another tenant gets 404; 1,048,577 bytes refused and 1,048,576 accepted; activation with and without issues; copying keeps the code; the audit entry lacks the code; the exact CSP; `X-Frame-Options` absent; an inactive form's `/custom` is 404; a photo address cannot add a CSP directive.
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement.
- [ ] **Step 4:** Run the API tests; commit "Store custom form code and serve it isolated".

### Task 5: The bridge

**Files:**

- Create: `apps/widget/src/bridge/index.ts`, `apps/widget/src/bridge/bridge.test.ts`, `apps/widget/vite.bridge.config.ts`, `apps/widget/src/frame/custom.ts`, `apps/widget/src/frame/custom.test.ts`
- Modify: `apps/widget/package.json` (build), `apps/widget/src/frame/{index,form,types}.ts`, `apps/widget/src/frame/frame.css`, `packages/shared/src/constants.ts` (`CUSTOM_MESSAGE`), `apps/api/src/widget/page.ts` (`assetVersion` includes `bridge.js`)

**Interfaces (Produces):** what pasted code sees; documented in the README.

```ts
interface Branch { id; name; street; postalCode; city; country; phone; photoUrl; timeZone: string }
interface Field { id; type; label: string; required: boolean; options: { value: string; label: string }[] }
interface ShowflowRequest {
  branchId: string; day?: string; time?: string; interest?: string;
  name: string; email: string; phone: string; answers?: Record<string, AnswerValue>;
}
type ShowflowResult = { ok: true } | { ok: false; message: string; fields: Record<string, string> };
window.showflow: {
  ready: Promise<{ language: 'de' | 'en'; company: string; mode: 'page' | 'popup'; branches: Branch[];
                   fields: Field[]; days: Record<string, { min: string; max: string }> }>;
  times(branchId: string, day: string): string[];
  formatDate(branchId: string, day: string, options?: Intl.DateTimeFormatOptions): string;
  formatTime(branchId: string, time: string): string;
  visitorTime(branchId: string, day: string, time: string): string | null; // null in the same zone
  submit(request: ShowflowRequest): Promise<ShowflowResult>;
  close(): void;
  onOpen(callback: () => void): void;
}
```

Keys in `fields` are the names of `ShowflowRequest`, `privacy`, or an answer's field id. `CUSTOM_MESSAGE`: `hello`, `code`, `loaded`, `failed`, `size`, `submit`, `result`, `close`, `opened`.

How it works:

- Bridge sends `hello`; the outer frame answers `code` with code and data. The bridge calls `document.open()`, then sets up `window.showflow` and its listeners (opening removes older ones), then writes the code and closes the document.
- It fills `[data-showflow-consents]`, also when the element is added later, with `<label class="showflow-consent"><input type="checkbox"><span>text</span></label>`, unticked, with the privacy policy link. The attribute's value limits the kinds; privacy is always there. `submit` reads these boxes and sends only the text ids of boxes in the document.
- The outer frame accepts messages only if `event.source` is the inner window. It builds the `LeadRequest` itself (token, attribution, hidden values, `website: ''`) and uses `validate` plus a time check before sending, in the preview too.
- `form_expired`: fetch a new token and send again, once. A second `submit` while one is running gets the result of the first.
- Uncaught errors and unhandled rejections in the code send `failed`, window load sends `loaded`.

- [ ] **Step 1: Failing tests** for `custom.ts`: ignores messages from another window; sends token and attribution that the code cannot set; two submits, one request; expired token retried once; `locationId` errors come back as `branchId`; unknown keys and wrong types are refused. For the bridge: boxes unticked; `data-showflow-consents="privacy marketing"` gives two boxes and two text ids; no box in the document gives a `privacy` error; `visitorTime` for `15:00` in New York on 2026-12-28 with visitor zone Berlin is 21:00.
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement. Move `hiddenValues` out of `form.ts` so that both use it.
- [ ] **Step 4:** Run widget tests and build; commit "Connect pasted code to the request form".

### Task 6: Popup

**Files:**

- Modify: `apps/widget/src/loader/index.ts`, `apps/widget/src/loader/loader.test.ts`, `apps/widget/src/frame/{index,custom,i18n}.ts`, `frame.css`, `packages/shared/src/constants.ts`

**Interfaces (Produces):** `ShowflowWidget.open(key: string): void`, clicks on `[data-showflow-open="<key>"]` anywhere in the page, `WIDGET_MESSAGE.close` and `.opened`, query `mode=popup` on the frame address. A `resize` with `maxWidth: null` removes the width limit (custom form in the page).

The loader puts the frame into its own `<dialog>` and uses `showModal()`: focus, inert page and Escape come with it. The dialog fills the window, transparent, without border or backdrop; the page's scrolling is locked while it is open. The first click creates it, later ones show the same one, so typed input survives closing. The outer frame shows its own close button until `loaded`, after `failed`, and with every error text.

- [ ] **Step 1: Failing tests** (`showModal` and `close` stubbed if jsdom lacks them): nothing is loaded before the first click; two clicks, one frame; `close` from the frame closes, from another origin does not; scrolling is restored; a link with the attribute does not navigate; fallback button visible before `loaded` and after `failed`; a standard form in popup mode is centered on a white panel and can be closed.
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement.
- [ ] **Step 4:** Run tests; commit "Open forms as a popup".

### Task 7: Editor

**Files:**

- Create: `apps/web/src/routes/settings/forms/CodeTab.tsx`, `CodeTab.test.tsx`, `exampleForm.html` (imported with `?raw`)
- Modify: `CreateFormDialog.tsx`, `FormEditor.tsx`, `EmbedTab.tsx`, `FieldSettings.tsx`, `PreviewFrame.tsx`, `draft.ts`, `apps/web/src/api/{hooks,types}.ts`, `apps/web/src/routes/settings/Forms.tsx`, i18n files, `README.md`

**Behavior:**

- The create dialog asks "Standard" or "Custom"; custom only with `canManageWebhooks`.
- Tabs of a custom form: `code`, `edit`, `notifications`, `webhooks`, `embed`. Without the right to code, the code tab explains that instead of showing it.
- `draft.code: string | null`, loaded with the tab and saved with its own request **before** the form, because activating depends on it. Leaving with unsaved code asks.
- Code tab: monospace text area and live preview (updated 500 ms after typing stops), buttons for desktop and phone width, "insert example" (asks if there is code), checklist from `codeIssues` plus "sample request sent". The outer preview frame reports a sample request with `WIDGET_MESSAGE.sample`. A note says that the business is responsible for its code.
- Field settings of a custom form show the field id with a copy button. The embed tab has a snippet for the page and one for a popup.
- The example: three steps (branch, day and time, contact details), German and English, own code, no external resources.

- [ ] **Step 1: Failing tests:** creating a custom form; checklist reacts to typing; code saved before `active`; `code_incomplete` shown at the checkbox; marketing sees no code; the example has no `codeIssues`; both snippets contain the key.
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement.
- [ ] **Step 4:** Run web tests; commit "Add custom forms to the Form Builder".

### Task 8: Real browser, review, merge

- [ ] **Step 1:** Stop `pnpm dev` and build the widget first: its watcher builds only the loader and empties `dist`, so the form page has no script. Then in Chrome with the real API and the demo site: example in the page and as a popup, desktop and 375 px. Check: request arrives with branch, time and consents; `fetch`, cookies, `parent.document` and an external image fail inside the code; the page behind stays visible, does not scroll and gets the focus back; code with `throw` can be closed; phone and map links open.
- [ ] **Step 2:** Lint, typecheck, prettier, all tests and the build, in parallel where independent.
- [ ] **Step 3:** Independent review of the branch and a security review of the isolation; fix the findings with tests.
- [ ] **Step 4:** Update "Where we stopped" and the phase section in `CLAUDE.md`, including the deploy note: back up, stop API and worker, `pnpm db:migrate`, start.
- [ ] **Step 5:** Push as `renutsu482`; when CI is green, fast-forward `main`.

### Task 9: The user's popup (outside the repository)

- [ ] **Step 1:** Copy the user's HTML file to `%LOCALAPPDATA%\showflow-dev\custom-forms\` and connect the copy: branches, photos, phones and times from `showflow`; consent place instead of the newsletter box; font embedded as `data:`; last page says the request was received; file field left out until part 2. The original stays untouched.
- [ ] **Step 2:** In the local app, create a separate tenant with the branches from the file, a custom form with two own questions (meeting type, message), and paste the code.
- [ ] **Step 3:** Compare with the original side by side at 1280 and 375 px, every step; send a request and check it in the app.
- [ ] **Step 4:** `git status` is clean and the business's name is nowhere in the repository.
