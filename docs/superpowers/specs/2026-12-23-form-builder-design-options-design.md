# Form Builder, second version: preview, design, thank-you page, notifications

Approved by the user on 2026-12-23. Builds on `2026-12-23-form-builder-webhooks-design.md`.

## Intent

Businesses shape the form to fit their website, see it exactly as visitors will, and know what
happens after it is sent, without asking us. Jotform is the reference for behavior, not for code,
texts or looks.

## Today

- The editor has the tabs "Bearbeiten", "Verknüpfungen" and "Einbetten". Its canvas imitates the form.
- Only the accent color can be changed. Email and phone share a row when they are neighbours.
- The five UTM parameters, `gclid` and `fbclid` are captured without any setup.
- Thank-you title and text can be edited, but only inside the form settings and without a preview.
- The branch decides who is notified: lead contact, then backup contact and owners. The form page
  does not show this.

## What users get

Tabs: **Felder, Design, Benachrichtigungen, Danke-Seite, Verknüpfungen, Einbetten.**

1. **Name.** The menu entry and the page are called "Form Builder" in both languages.
2. **Vorschau.** A button opens the unsaved form, drawn by the real widget code, in desktop or phone
   width and in German or English. Sending runs the real checks and shows the thank-you page, but
   creates no request.
3. **Shrink.** Every field is full, half or a third of the row. Neighbours that fit share a row.
   Below 480 px everything is one column.
4. **Design.** Form width, field height, spacing, corners, font, font size, label position (above or
   beside), colors (page, text, field, border, accent), button position, outer border. Ready-made
   themes fill these settings. "Zurücksetzen" returns to the standard look.
5. **Placeholder text** for text-like fields.
6. **Undo and redo**, by button and by Ctrl+Z / Ctrl+Shift+Z outside of inputs.
7. **Copy a form.** The copy is inactive and has a new embed key. Webhooks are not copied.
8. **Hidden fields.** Label, URL parameter, default value. The value comes from the address of the page
   that embeds the form. It appears in the request drawer, the export and the webhook.
9. **Danke-Seite.** Title, text, response time, optional summary of the request, optional redirect.
   Placeholders: `{name}`, `{company}`, `{branch}`, `{responseTime}`. The standard text says that the
   request was received, not that an appointment is booked: the branch confirms appointments.
10. **Benachrichtigungen.** Per branch: who is told first, by which channel, after how many minutes it
    escalates and to whom. Extra recipients per form. Subject and text of the customer's email.
11. **Conditional fields.** Show a field only when an earlier choice has one of the given values.

## Rules

- **Colors stay readable.** Text on page and on field needs 4.5:1. The accent keeps its rule (4.5:1
  against white button text). Links use the text color where the accent is not readable on the page
  color; error text picks the readable one of two reds.
- **Fonts** are system font stacks. No font is loaded from elsewhere (DSGVO).
- **Inputs** never go below 16 px, or iOS zooms into them.
- **Hidden values** are personal data like all answers: masked, exported, erased. Only the configured
  parameters are read. They are cut to 200 characters. A problem with one never blocks the visitor.
- **Redirects** go to `https` addresses only and carry no data. The website's
  `showflow:submitted` event fires first.
- **Extra recipients** are members who may see requests, personal data and that branch. This is checked
  when sending, not only when choosing. They get a copy by email without an acknowledge link, so they
  do not stop the escalation by accident.
- **Conditions** are evaluated by the same function in widget and API. A field that is not shown is
  never required, and a value for it is dropped.
- Existing forms look and work the same after every migration.

## Approaches

- **Design by settings (chosen)**, custom CSS, or both. Custom CSS can hide the consent block, break
  on every widget change and weaken the page's security policy.
- **Preview with the real widget in an iframe (chosen)**, or improving the canvas. A second rendering
  drifts from the first; the canvas stays the place to edit.
- **Hidden fields as entries of the field list (chosen)**, or an own list. One list keeps order, limits,
  copying and history in one place.

## Non-goals

Multi-page forms, file upload, payment, signatures, custom CSS, uploaded fonts or images, recipients
outside the team, conditions with several rules, form analytics.

## Parts

Each goes to `main` on its own once CI is green: (1) name, preview, shrink, design, placeholder, copy,
undo; (2) thank-you page and hidden fields; (3) notifications; (4) conditional fields.
