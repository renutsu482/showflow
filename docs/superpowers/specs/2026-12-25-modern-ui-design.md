# Modern look (Phase 14)

## Why

The user wants the app to look and move like a current product before it is shown to the first customer. They like Twenty CRM and Odoo. The team works in it all day, so speed and calm come before show.

## Approaches

Shown as clickable drafts:

- **A, close to Twenty:** least work, least difference.
- **B, close to Odoo:** menu on top, a full page per request. Most work, and the list disappears while a request is open.
- **C, picked by the user:** calm layout like A with clear status steps like B; a request opens beside the list.

## What changes

- Tokens: livelier green, Geist, 14px, rounder shapes, shadow only on floating things.
- Layout: collapsible sidebar, request beside the list, status steps, key figures in a band, "to do today" on the overview.
- Motion: pages, dialogs, drawers and menus enter and leave; highlights and board cards glide; funnel bars grow in.

## Limits

- No motion for users who ask for reduced motion. Text contrast at least 4.5:1.
- The booking form on customers' websites and its themes do not change; emails neither.
- No new API routes and no migration.

## Assumptions

- Side by side starts at 1200px; below, the request opens as a drawer.
- Only requests open beside their list. Settings keep drawers, because they are forms that ask before closing.
- "To do today" ignores the period and filters of the overview, and shows only what the role may see.
- Follow-ups there are the user's own and those without a responsible person, like the number in the navigation.
- No toast after a status change: the step fills and the card moves, which already shows it.
- Cards on the board have no "next" button as in the draft: a button inside a draggable button is not accessible. The steps in the open request do the same.
