# Get started card (Stage 4) — build plan

_22 Nov 2026. Branch `feat/get-started-card` from `working`. Design: `docs/superpowers/specs/2026-11-20-get-started-card-design.md` (approved 21 Nov). **Waiting for "Go" before any code.**_

**Goal:** a new business sees a short checklist at the top of the Overview instead of an empty page. Each step links to the right screen and ticks itself off from the business's own data. The card goes away for good once the business has a product and a sale.

**No database change.** Uses what the Overview already has, plus one small read.

## How each step knows it is done

| # | Step | Shown when | Done when (source) |
|---|---|---|---|
| 1 | Add your first product or service | The person can add products | `products.rows` has one (already loaded at sign-in) |
| 2 | Record your first sale | `can("record_sales")` | One tiny read: `sales` → `select id limit 1` (the database's access rules decide what this person sees) |
| 3 | Add an expense | The person can add expenses | One tiny read: `expenses` → `select id limit 1` (same) |
| 4 | Add stock | Inventory is on and `can("manage_stock")` | A tracked product has stock (`products.rows`, no read) |
| 5 | Build a dish | Menu is on and the person can edit the menu | `recipeLines.rows` has one (already loaded when Menu is on) |
| 6 | Invite your team | Owner or admin | More than one member, or an invite sent (team list) |
| 7 | Import from a spreadsheet | Only once the import exists (Stage 3) | Left out for now |

Reads 2 and 3 run together, once, only while the card could show. They stop for good when the card goes away (Optimization.md 1 and 8).

## Files
- **New `lib/get-started.ts`:** which steps a person sees and which are done, as a plain function with no React or database calls, so it can be unit-tested.
- **New `lib/get-started.test.ts`:** tests for owner, manager and staff; modules on and off; the "gone for good" rule.
- **New `components/GetStartedCard.tsx`:** the card. It follows `Design_System.md`: `.card` with a `.list` of rows, a check icon and "Done" in words for finished steps, a "1 of 5 done" line, and "Hide for now". It holds its size while loading (skeleton rows) and works at 360 px.
- **`components/modules/Dashboard.tsx`:** places the card above everything else.
- **"Hide for now":** stored in the browser per business (`bp-get-started-hidden:<business id>`), wrapped in try/catch. If the browser has no storage, the card simply shows again.
- **Docs:** `Changelog.md` entry, `docs/TEST_CHECKLIST.md` new section, `PROJECT_ROADMAP.md` and `docs/PROGRESS_REPORT.md` status lines.

## Checks before handing over
1. `npm test`, the type check and the production build pass.
2. Browser, demo mode with `?data=empty`: the card shows with every step open. Add a product and a sale and the card goes away. "Hide for now" survives a refresh. Light and dark, 1440 and 360 px, nothing runs off the screen.
3. Signed in on a test business, if you want: owner, manager and staff each see only their steps.
4. `graphify update .` if graphify is installed.

## Rules followed
Security.md 16: all text is fixed wording; no record text is shown. No new data is exposed, because every tick uses only what that person can already see. Optimization.md 1, 8 and 23: no query per step, the reads stop once done, and the card does not jump while loading.

## Question for the owner before "Go"
**Staff and the "first sale" step.** Staff without "See all sales" only see their own sales. So in a business that already has sales, a new staff member would still see "Record your first sale" until they make one themselves.
- **A (suggested):** show the card only to owners, admins and managers. Staff never see it. This is simplest, and setting up a business is their job.
- **B:** staff see it too. The card hides for them once the business has a product, because every member can see the product list.
