# Sales Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Businesses import their sales, and the overview shows revenue per channel and branch.

**Architecture:** The browser parses the CSV and posts mapped rows; the API matches them inside one transaction and forgets the contact data. `apps/api/src/sales/match.ts` holds the rules as pure functions, `import.ts` applies them. CSV and webhook share `import.ts`.

**Tech Stack:** existing stack only; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-25-sales-import-design.md`

## Global Constraints

- Email, phone and name from a sales file are never stored, logged or audited.
- Match only on exactly equal email or phone; the request is at most 12 months older than the sale.
- Amounts are net, EUR, stored in cents. Days are Europe/Berlin.
- New tables have `tenant_id`, RLS and an API-side tenant filter. Permission checks are in the API.
- At most 5,000 rows and 5 MB per file.
- UI copy in `de.json` and `en.json`. Code, comments, commits in English. Fictional data only. Author `renutsu482`.
- Every commit that changes behavior or looks updates the "Change log" in `CLAUDE.md`.

## Assumptions (decisions made for this plan)

- Undo works for the newest import only.
- After a Storno the request returns to its earlier status.
- A repeated request stands for its original one.
- The order number of an erased customer becomes a salted hash; the salt is random per tenant.
- Branch `phase-9-sales-import`; `main` is fast-forwarded after each part once CI is green.

## Review Focus

1. The same order number twice in one file: the last row wins and it counts once (Task 2).
2. Two imports at the same moment: the second waits, nothing is counted twice (Task 2).
3. A request is erased between import and undo: undo does not bring back the order number (Task 3).
4. A German file with a BOM, `;` inside quotes, a line break inside quotes, or Windows-1252 umlauts (Task 4).
5. Another tenant's request has the same email: never matched (Task 2).

---

## Part 1: Data and matching

### Task 1: Rules (`packages/shared/src/sales.ts`, `apps/api/src/sales/match.ts`)

**Produces:** `SALE_MATCH_STATUSES`, `MAX_IMPORT_ROWS = 5000`, `SALE_MATCH_MONTHS = 12`, `saleRowSchema` (`orderNo` 1-100, `amountCents` integer from 0, `soldOn` ISO day, `cancelled`, `email` and `phone` or null), `saleImportBodySchema`; `matchSale(byEmail: Candidate[], byPhone: Candidate[]): SaleMatch`, `matchWindow(soldOn): { from: Date; until: Date }`.

- [ ] Tests: oldest wins; email and phone of different customers give `review` with all candidates; a repeat stands for its original; no hit gives `unmatched`; the window covers the whole day of the sale and starts 12 months earlier, also from 29 February.
- [ ] Run `pnpm --filter @showflow/api test match`, expect failures; implement; expect PASS; commit.

### Task 2: Tables and import (`0016_sales.sql`, `sales/import.ts`, `modules/sales.ts`)

**Produces:** `POST /sales/imports` → 201 `{ import: { id, created, updated, matched, unmatched, review, cancelled } }`; `GET /sales/imports`; `GET /sales?matchStatus=review`; `importSales(tx, scope, rows, source)`.

- [ ] DB tests: a match sets the request to "sale" with an event; the same file again gives 0 created and the same revenue; a changed amount is updated; the last of two equal order numbers wins; another tenant's request is never matched; RLS hides other tenants' sales; marketing and branch leads get 403; no table contains the email or phone of the file.
- [ ] Generate the migration, add same-tenant keys, RLS and grants by hand as in `0015`; implement; commit; CI green.

### Task 3: Review, Storno, undo, erasure

**Produces:** `POST /sales/:id/match` `{ leadId: uuid | null }`; `POST /sales/imports/:id/undo`; `eraseSales(tx, tenantId, leadId)` called from `DELETE /leads/:id`; the lead export contains its sales.

- [ ] DB tests: a decision matches the sale and only accepts its candidates; Storno returns the request to its earlier status, but not when another valid sale exists; undo restores sales and requests and is refused for older imports (409 `not_latest_import`); after erasure the plain order number is in no table, and importing it again updates the amount without a new sale.
- [ ] Implement; full checks; change log; push; CI; `main`.

## Part 2: CSV screen

### Task 4: CSV reader (`packages/shared/src/csv.ts`)

**Produces:** `decodeCsv(bytes: Uint8Array): string`, `parseCsv(text: string): string[][]`, `parseAmount(text): number | null` (cents), `parseDay(text): string | null`.

- [ ] Tests: `;` and `,`; quotes, doubled quotes, line breaks inside quotes; BOM; Windows-1252; `1.234,56`, `1,234.56`, `1234.5`, `-12,00`, `12 €`; `21.12.2026`, `21.12.26`, `2026-12-21`; `31.02.2026` is refused.

### Task 5: Screen "Verkäufe" (`apps/web/src/routes/workspace/sales/`)

- [ ] Steps: choose a file, map columns (remembered in the browser per tenant, guessed from the headings), preview with the rows that have errors, import, result. Then the "Prüfen" list and the history with undo.
- [ ] Tests: headings are guessed; rows with errors are listed and left out; the name column is not sent; undo asks first; marketing does not see the page.
- [ ] Look at it in Chrome (desktop, 375 px); full checks; change log; push; CI; `main`.

## Part 3: Incoming webhook

### Task 6: `POST /hooks/sales` (`sales/key.ts`, `modules/sales-webhook.ts`)

- [ ] The key is shown once and stored as a hash; a new one ends the old one. Header `Authorization: Bearer <key>`. Same body and rules as the import, rate limited, 401 without a valid key.
- [ ] Tests for each of these; settings on the "Verkäufe" page; README; change log; push; CI; `main`.

## Part 4: Revenue

### Task 7: Overview and request drawer

- [ ] `computeOverview` gets `saleCents` and `hasCancelledSaleOnly` per request; revenue for KPI, channels and branches; null without any sale. A request whose sales are all cancelled counts at most as "visited".
- [ ] Label "netto" in both languages; the drawer lists the sales of a request; masked roles see amounts but no order numbers.
- [ ] README; full checks; change log; push; CI.

### Final review

One independent review of the whole phase, findings fixed, then `main`.
