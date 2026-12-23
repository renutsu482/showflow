# Form builder and webhooks: design

Status: approved on 2026-12-23. This starts the "simple form builder" item of the roadmap's
"Later" list as its own phase, and adds webhooks per form.

## Intent

Businesses add their own questions to the request form without help from us, and a new request
reaches the other tools they use automatically. (The reason is our reading of the request; the
user approved it as stated.)

## Goals

- A full-page editor in Settings > Forms: field palette, live preview, field settings.
- Own questions, ordering, texts (de/en) and accent color per form.
- Answers stored with the request and shown in the request drawer.
- Webhooks per form: signed, retried, testable, with a list of recent deliveries.

## Non-goals (first version)

Conditional fields, multi-page forms, file upload, payment, ready-made Google Sheets or Slack
connections, surveys or contact forms that are not appointment requests.

## Anti-goals

- A form that can no longer be routed to a branch, or that loses the privacy consent.
- Existing embedded forms change or break when this ships.
- Webhooks as a way around role permissions, or as a way to reach our internal network.

## Approaches

1. **Every form stays an appointment request (chosen).** Name, email, phone, branch and privacy
   consent cannot be removed; everything else is free. Notifications, escalation and the
   dashboard keep working unchanged.
2. **Free forms as well.** Closer to Jotform, but answers without a branch are not requests:
   needs a second kind of record, its own screen and its own notifications.

## Editor

- Own page per form with the tabs "Bearbeiten", "Verknüpfungen" and "Einbetten".
- Field types: short text, long text, number, date, single choice, multiple choice, checkbox,
  heading, description text.
- Built-in fields: branch, name, email and phone are locked (always present and required, but
  they can be moved and relabelled). Preferred date with time of day, and interest, can be removed
  and added back. The consent block always comes last and cannot be edited.
- Fields are ordered by drag and drop and, equally, by keyboard.
- Per field: label, help text, required, options for choices. Texts have German and English;
  an empty English text falls back to German.
- Form texts: title, intro, button, thank-you title and text. Empty means the standard text.
- Accent color per form; a color with too little contrast on white is rejected.
- Unsaved changes are kept from getting lost by a question before leaving.
- Changes go live on save. There is no separate draft version.

## Answers

- Validated by the API against the form's current fields; the widget check is only a convenience.
- Stored on the request as a snapshot of field id, type, label and value, so a later change of
  the form does not alter old requests.
- Shown in the request drawer. They may contain personal data: masked for roles without access
  to personal data, included in the DSGVO export, deleted on anonymization, never logged.

## Webhooks

- Several per form: name, `https` address, on/off. Event: new request.
- Sent by the existing background worker. Failed deliveries are retried with growing pauses.
- Each request is signed (HMAC-SHA256 over timestamp and body) with a secret per webhook, and
  carries a delivery id so that receivers can ignore repeats.
- "Test senden" sends fictional sample data.
- Recent deliveries show time, result, HTTP status and attempts. The sent content is not stored.
- An anonymized request is not sent any more. Deletion does not reach copies already sent; the
  screen says so and reminds of the data processing agreement with the receiver.
- **Permission:** changing webhooks needs edit rights on forms AND access to personal data.
  Otherwise a role that sees masked contact data (Marketing) could send itself the full data.
- **Network safety:** `https` only, no redirects, short timeout, and no private, loopback or
  link-local addresses, checked on the address that is actually connected to.
- Adding, changing and deleting webhooks goes to the audit log, without the secret.

## Constraints

- Tenant isolation by RLS and in the API for every new table.
- Existing forms are migrated to the new field list and look the same afterwards.
- The widget stays small, without zod or a framework; user texts are always set as text, not HTML.
- UI copy in German and English, design language from CLAUDE.md, no new UI kit.

## Order

1. Editor and answers. 2. Webhooks. Each can ship on its own.

## Left to the builder

Column and table layout, limits (number of fields, options, webhooks), retry schedule, how long
delivery records are kept, component structure.
