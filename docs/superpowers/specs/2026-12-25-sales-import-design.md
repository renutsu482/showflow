# Sales import: design

Approved by the user on 2026-12-25 with the recommended answers: no customer data is kept, 12 months, net revenue.

## Why

The overview counts requests that were set to "sale" by hand, but shows no money. Businesses should see which channel and which branch brings revenue. Later phases report the same sales back to Google Ads and Meta.

## Goals

- Import sales from a CSV file or by webhook, match them to requests, show net revenue per channel and branch.
- Importing the same data again changes nothing.
- A wrong import can be taken back.

**Not in this phase:** `.xlsx`, currencies other than EUR, sales without a request in the channel report, reporting to ad platforms, matching by name.

## Approaches considered

1. **Match while importing, then forget the contact data (chosen).** Little personal data, but an unmatched sale cannot be matched later. Importing the file again does it.
2. **Keep contact data and match again at any time.** More matches, but a second store of customer data that needs its own export and erasure.
3. **Users link sales by hand.** No matching rules, but too much work for a store with many orders.

## Data (migration `0016_sales.sql`)

- `sales`: `order_ref` (unique per tenant), `amount_cents` (net), `sold_on` (date), `cancelled`, `lead_id` or null, `match_status` (`matched`, `unmatched`, `review`), `candidate_lead_ids`, `matched_by` (`email`, `phone`, `both`, `user` or null), `erased`, `import_id` or null.
- `sale_imports`: who, when, source, file name, counts, `changes` (what each sale and request looked like before), `undone_at`. One user can import at a time per tenant (row lock on `sales_keys`).
- `sales_keys`: one row per tenant with the random salt for erased order numbers and, from part 3, the hash of the webhook key.
- All three have `tenant_id`, RLS and an API-side tenant filter. Email, phone and name from a file are never stored, logged or put in the audit log.

## Matching

1. Email is lower-cased, phone parsed to E.164 (a local number is read in DE and in every other country of the branches). Both must be exactly equal; a row with neither is unmatched.
2. A request counts if it was received on or before the day of the sale and at most 12 months earlier (Europe/Berlin), and is not anonymized.
3. A repeated request stands for its original one, because the overview counts only originals.
4. If email and phone each find requests and have none in common, the sale goes to "Prüfen". Otherwise the oldest request wins (first touch).
5. A matched request becomes "sale", even if it was cancelled. The timeline says that it came from an import.
6. A request can have several sales; their amounts are added up.

## Importing again, Storno, undo, erasure

- **Known order number:** amount, date and Storno are updated. A sale that has a request keeps it; an unmatched one is matched again.
- **Storno:** no revenue and no sale. If the request has no other valid sale, it goes back to the status it had before, provided it is still "sale".
- **Undo:** only the newest import that is not undone. New sales are removed, changed ones get their old values. What was changed since then by someone else stays.
- **Erasure of a customer:** the amount stays for statistics. The order number is replaced by a SHA-256 of tenant salt and order number, and the import's stored changes lose the plain number. A later import recognizes the order and updates its amount.

## Revenue in the overview

- Counted on the day the request was received, for the branch and channel of the request. Net, labelled "netto".
- A request set to "sale" by hand is a sale without revenue.
- `revenue` stays null as long as the tenant has no sale, so nothing changes for businesses that do not import.
- Branch-restricted users see the revenue of their branches only.

## Permissions

Importing, undoing and reviewing need leads: edit, personal data access and no branch restriction (owner, manager). Everyone with the overview sees totals.

## Limits

5,000 rows and 5 MB per file. The browser reads the file and sends only the mapped columns; columns such as the name never leave the computer. The API checks every row again.

## Open point for the user

A lawyer should check the DSGVO basis for comparing the contact data of buyers with requests.
