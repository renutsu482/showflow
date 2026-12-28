# Reports (Phase 15, "Berichte")

Approved by the user on 2026-12-28, with the recommended answers.

**Why:** the overview says where the business stands now. The reports say which campaign, channel, branch and product brings sales, and how that changes over time. The owner and marketing open them about once a month to decide on the advertising budget, and pass them on.

## What it does

- One page with the filters of the overview (period, branch, channel type) and the period "last 12 months", which is the default. Everything chosen is in the URL.
- **Over time:** requests, appointments, visits, sales and net revenue per month or week, as columns for one figure and as a table for all.
- **Breakdown:** the same figures and the close rate by campaign (first), channel, branch or interest. Can be sorted.
- Both tables can be downloaded as CSV for a German Excel; the page has a print layout.

## Rules

- Reading needs reports: view. Branch restriction as everywhere.
- The numbers follow the rules of the overview (`overview/compute.ts`): repeats do not count, anonymized requests do, a cancelled request keeps the furthest stage it reached.
- Everything is counted by the day the request was received (Europe/Berlin), sales and revenue too. Recent months therefore still grow; the page says so.
- A campaign is `utm_campaign` together with its channel, because the same name can run on Google and Facebook. Requests without one share a row.
- No personal data. Staff can type an interest freely, so only options of the business's forms are named; everything else is "other". An erased or missing interest is "unknown".
- CSV: text that a spreadsheet would run as a formula gets an apostrophe in front, because campaign names come from outside.
- A period may cover at most 366 days, as on the overview.

## Approaches

- Extend the calculation of the overview (chosen): one set of rules, so both screens show the same numbers. It loads all requests of the period, which is fine for the sizes we expect.
- Separate SQL: faster with very many requests, but the rules would exist twice.
- A nightly summary table: fastest, but wrong after late sales, corrections and erasure.

## Not included

Advertising costs and cost per request (needs ad accounts), saved reports, reports by email, figures per employee, reasons for cancelling (free text).
