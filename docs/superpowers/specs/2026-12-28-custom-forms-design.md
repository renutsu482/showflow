# Custom forms: design

Phase 16. Status: draft, waiting for approval.

## Intent

A business can bring its own form design. Somebody pastes HTML, CSS and JavaScript into the Form Builder and that code _is_ the form. Requests from it are normal Showflow requests: branch, notifications, escalation, channel, consent.

The first use is a three-step appointment popup the user already has as an HTML file: meeting type and branch with search and photo, calendar with times, contact details. It must look and behave exactly like that file, apart from the differences listed below.

## Decided by the user

- Pasted code runs isolated (approach 1 below).
- A chosen time is a **wish**. The branch confirms it. Real bookable slots are a later phase.
- Dates and times follow the **branch**: its time zone and the format of its country (US branch `3:00 PM`, German branch `15:00`). This applies to every form, not only custom ones.
- Form and popup come first, file upload second.

## Goals

1. Paste code, see it live, connect it, publish it.
2. The design survives unchanged.
3. Branch list, times and consent texts come from Showflow, never from the code.
4. Pasted code cannot reach staff sessions, other tenants or the page it is embedded in.

## Non-goals

- Turning code into editable fields, or connecting arbitrary code automatically.
- Real availability, opening hours, holidays, double-booking checks.
- Other currencies, and legal advice for countries outside the EU.

## Failure even if it works

- Showflow storing a consent for a text it did not hand to the form.
- A visitor who believes the appointment is confirmed.
- Code, names or images of a real business in this repository.

## Approaches

1. **Run the code in an isolated frame (chosen).** Exact design, any design. The code needs a few lines to talk to Showflow.
2. **Offer the popup as a built-in theme.** Safest and easiest to maintain, but every new design is development work.
3. **Convert the code into form fields.** Editable afterwards, but steps, calendar and photo panel are lost.

## How it works

### Two frames

The existing form page stays the outer frame. It keeps the form token, honeypot, attribution and the request to the API. For a custom form it shows an inner frame with the pasted code instead of the drawn fields.

The inner frame is sandboxed without `allow-same-origin`, so its origin is opaque: no cookies, no storage, no API. It may run scripts, use form events and open links (phone, maps) in a normal new tab (`allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox`); real form posts are blocked (`form-action 'none'`). Its Content Security Policy allows inline script and style, images from `data:` and from the hosts of the branch photos, fonts from `data:`, and no network requests. The code is its own response, not `srcdoc`, which would inherit the outer policy. Policy and sandbox are response headers, so opening the address directly is isolated too. `frame-ancestors` lists Showflow and the allowed domains of the form. The origin of the inner frame is `null`, so the outer frame accepts messages by their source window and checks every value; the API validates the request as it does today.

This protects Showflow and other tenants. It does not protect visitors from the author of the form's own code. Editing code therefore needs the same rights as webhooks: forms edit, requests view, personal data access, no branch restriction. Changes are in the audit log, without the code itself.

Fonts from Google are blocked: loading them sends the visitor's IP address to Google. Fonts are embedded in the code as `data:`. Code is limited to 1 MB: its route needs a higher body limit than the usual 100 kB, and the list of forms must not load it. Code that uses cookies or `localStorage` has to be changed, because both fail in this frame.

### What the code can use

Showflow puts a small script before the pasted code:

| Call                                         | Meaning                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `showflow.ready`                             | Promise with language, company, fields and branches (id, name, address, country, phone, photo, time zone) |
| `showflow.times(branchId, day)`              | Times that can be wished for on that day, may be empty                                                    |
| `showflow.formatDate`, `showflow.formatTime` | Format of the branch's country in the form's language                                                     |
| `showflow.submit(request)`                   | Sends it; answers with success or with errors per field                                                   |
| `showflow.close()`                           | Closes the popup                                                                                          |
| `showflow.onOpen(callback)`                  | The popup was opened, also again                                                                          |
| `<div data-showflow-consents>`               | Showflow puts its consent texts and boxes here                                                            |

A request has branch, day, time, name, email, phone, interest and `answers` by field id. Own questions (meeting type, message) are still defined in the field list, because the API checks answers against it; the editor shows each id to copy.

### Consent

Showflow draws the boxes in the marked place with plain elements the code can style. They start unticked. Their state is read by Showflow's script, and the text versions sent are those that were drawn. The privacy box is required.

`data-showflow-consents="privacy marketing"` limits the boxes; without a value all three appear. For a consent that was not shown nothing is stored, instead of "declined". The API therefore accepts missing text ids for marketing and SMS.

Limit: the boxes are on the same page as the pasted code, so code written to do so could tick or hide them. Showflow prevents mistakes, not intent. The business is responsible for its own code, and the editor says so.

### Popup

The embed code decides, not a setting, so nothing is loaded before the first click: the Embed tab offers one snippet for the page and one for a popup. For a popup the loader adds nothing visible. Any element with `data-showflow-open="<form key>"` opens it, or `ShowflowWidget.open('<form key>')`. The frame then covers the window with a transparent background, the page behind does not scroll, and focus returns to the opening element on close. Standard forms stay in the page.

The pasted code draws the close button. Until it has reported that it is ready, and whenever loading fails, Showflow shows its own close button. Escape always closes, inside the frame too. So a broken form never blocks the website.

In the page a custom form takes the full width of its place, and its height follows the content.

### Times and countries

- Branches get a phone number, a photo address (`https`), and the times customers may wish for: weekdays plus one list of times. Default Monday to Saturday, 10:00, 12:00, 14:00, 16:00. The first day offered is tomorrow in the branch's time zone, the last is the existing limit.
- Countries added: US, Canada, United Kingdom, Spain. Countries with several time zones offer a choice.
- A lead stores the wished time as local time (`preferred_time`) next to the day. The API checks it against the branch's list. If the visitor is in another time zone, the form can show their own time as well.
- The time appears wherever the wished day appears today: request list and drawer, new-appointment dialog (prefilled), emails, webhook payload (added field), exports.
- Emails to customers and branch staff use the format of the branch's country. The app keeps its own format and shows branch-local time.
- The customer's email for a wished time says that the branch will confirm it. It has no calendar file, because an exact time in the calendar looks like a booking.
- Standard forms keep morning/afternoon choices and still allow today. Their date limits follow the chosen branch and are checked again when it changes. The browser draws the date field in the visitor's own format, so the date is written below it in the branch's format.
- In the app, appointments and wishes are shown in the branch's time everywhere, including "Heute zu tun". The request drawer shows the start in Berlin time and the end in branch time today; that is fixed. Reporting periods, filters and follow-ups stay on Berlin time. CLAUDE.md's locale rule is changed accordingly.

### Editor

"New form" asks: standard or custom. A custom form has the tabs Code, Fields, Notifications, Links and Embed; design and thank-you tabs are left out because the code draws both. Code has a text area on the left and the live preview on the right, with a sample request that is not stored. A checklist shows what is connected: `showflow.submit` is called, the consent place exists. The API refuses to activate a form that lacks either. This is a text check; the sample request is the real test. A ready example (fictional kitchen studio) can be inserted.

### The first form

It is connected outside the repository and pasted into the local app. Differences from the file, all on purpose:

- branches, photos and phone numbers come from Showflow
- the last page says the request was received and the showroom will confirm it, not "booked"
- a privacy box is added; the newsletter box is Showflow's marketing consent and starts empty
- the font is embedded
- the file field appears with part 2

## Part 2: files

- A field type "files": at most 5 files, 10 MB each; PDF, JPG, PNG, WebP, HEIC. The type is checked by content.
- Files are personal data: visible only with personal data access, part of the export, deleted when the request is erased. Files whose request was never sent are deleted after 24 hours.
- Stored on a server volume outside the web root and included in backup and restore. Always sent as a download, never displayed. Emails and webhooks mention the number of files only.
- Works in standard forms too.

## Constraints

- `find_widget_form` is a security definer function; changing it needs a migration with stopped services, as before.
- Existing forms and embed codes keep working unchanged.
- UI in German and English. Row level security for every new table.

## Left to the builder

Message names, how unsaved code reaches the preview frame, database layout, the editor's text area (no new dependency), file names.

## Calls made after the builder check

Consent limit stated openly; SMS consent can be left out; fallback close button; popup chosen by the embed code; no calendar file for wished times; date hint in standard forms; reports stay on Berlin time.
