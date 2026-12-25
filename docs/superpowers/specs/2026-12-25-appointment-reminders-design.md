# Appointment reminders and customer links (Phase 13)

Approved by the user on 2026-12-25, with the recommended answers. Reminder times had to be configurable (user's request).

**Why:** fewer appointments nobody comes to. Customers are reminded, and those who cannot come say so with a click, so the branch can use the time.

## What it does

- Every branch has up to 3 reminder times (1 hour to 14 days before the appointment), one day by default; an empty list switches reminders off. A change also applies to appointments that are already booked.
- The reminder is an email with the calendar file and a link. The same link is in the emails about a new or moved appointment.
- The link opens a page without sign-in (`/termin`): company, branch, address and time, never the customer's name or contact data. There the customer cancels or asks for another day (time of day and message are optional).
- Cancelling takes effect at once; the request stays open. Asking for another time changes nothing: the appointment stands until the branch moves it.
- The branch lead gets an email about both (backup contact and owners when there is none). The wish is shown in the calendar, the appointment dialog and the request until the appointment is moved, closed or the wish is marked as handled.

## Rules

- Reminded are scheduled appointments whose customer got an email about them. Not reminded: requests without email, erased or cancelled requests.
- Moving an appointment starts its reminders again, also when the customer was not told about the move: the reminder then carries the right time. A reminder whose time was over when the appointment was booked, moved or the setting changed is skipped; after an outage a reminder is at most an hour late.
- Opening the link does nothing by itself; mail scanners open links. Only the token's hash is stored. The link ends when the appointment starts, and with the erasure of the request.
- Acknowledge links and customer links share the token column, but each only works for its own kinds of messages.
- An answer counts only for the time the customer saw; if the branch moved the appointment meanwhile, the page shows the new time first. An appointment the customer cancelled cannot be moved or completed from an open dialog.
- At most 10 wishes per appointment; one that comes while the branch's email is still waiting sends no second email.
- The message is personal data: masked, exported and erased with the request.

## Approaches

- `appointments.reminders_from` (chosen): reminders due after this moment are still to be sent. One database function claims due appointments and creates the notifications in one statement, so several workers never send twice.
- One queued job per reminder: every move, cancellation and change of the setting would have to find and replace jobs.
- A free choice of time by the customer would need opening hours and free slots, which Showflow does not know.

## Not included

SMS reminders, reminder times per appointment, opening hours, messages to customers who did not come.
