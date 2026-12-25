# Follow-ups (Phase 12, "Wiedervorlagen")

Approved by the user on 2026-12-25, with the recommended answers.

**Why:** the team should open Showflow every day and no customer should be forgotten after a visit or an offer.

## What it does

- A follow-up belongs to a request and has a day, an optional time, a note and a responsible person. A request has at most one open follow-up; finished ones stay listed in the request.
- It is created, changed and finished in the request drawer or on the page "Wiedervorlagen", which groups open follow-ups into overdue, today and upcoming, with filters for branch and person.
- The navigation shows how many are due for the signed-in person, plus those without a person.
- Every morning each person with due follow-ups gets one email with the numbers and a link. No names or notes in the email, no SMS.
- When a request becomes "sale" or "cancelled", its open follow-up is closed; when that is undone, it is open again. After "visited" the drawer suggests to plan one; nothing is created automatically.

## Rules

- Reading needs follow-ups: view and requests: view; writing needs follow-ups: edit and requests: view. Branch restriction and masking are the same as for requests; the note is hidden without personal data access.
- The responsible person must be a member who may see follow-ups and the branch. When that is no longer true (member removed, role, branch or request changed), the follow-up is shown without a person and counts for everyone who may see it. This is decided when reading, so no change can leave one unseen.
- "Today" is the day in Europe/Berlin (all DACH branches share it).
- Erasing a request clears the note and closes the follow-up; the export contains follow-ups.

## Approaches

- Own table (chosen): history, one open row per request enforced by an index, same row level security as appointments.
- Columns on the request: smaller, but no history and no responsible person without more columns.
- The digest is found by the existing minute sweep between 7 and 9 o'clock and remembered per member and day. A daily cron job alone would lose the day when the worker is restarting at that minute.

## Not included

Automatic messages to customers, repeating follow-ups, calendar sync, switching the digest off per person.
