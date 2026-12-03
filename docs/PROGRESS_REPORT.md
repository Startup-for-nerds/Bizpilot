# BizPilot — Progress Report

_As of 11 Nov 2026 (updated after security foundation part 1, Phase 0.5 step 5 (Projects), Build C (evaluations) and Build D1 (PINs, invites, split credit)). Detailed status of every item lives in `PROJECT_ROADMAP.md`._

## Summary
BizPilot is a multi-tenant web app for small businesses in Davao City (Next.js, TypeScript, Tailwind, Supabase with row-level security). Phases 0 to 0.4 are built, and Phase 0.5 (industry modules) has Retail inventory, Supplier purchases, Restaurant menu/recipes with ingredient stock, and Service providers done. **Migrations 001–016 run on your live Supabase project in Singapore and the test checklist passed** (11 Nov 2026).

We are now building the **security and speed foundation** before more features. Part 1 (sessions, security headers, audit log, Edge Function helpers) is on the `security-foundation` branch, ready for you to test.

## Done

### Phase 0 – 0.2: Foundation and core business management
- Sign-up, business creation, roles (owner / admin / manager / staff) and row-level security so each business only sees its own data
- Products and services, customers, categories
- Sales with line items, discounts, payments (paid / partial / unpaid), customer history; sales are written only through database functions
- Expenses with categories, vendor, payment method, search and filters; receipt photo/PDF upload
- Dashboard: period filters, comparison with the previous period, cash received, outstanding, gross and net profit, top sellers, expense categories, clickable tiles and charts, "Today" period
- Search by amount, profit per unit, days overdue shown in the status (e.g. "Unpaid (40 days)")

### Phase 0.3: Analytics and reporting
- Profit & loss, Who owes you (receivables aging), Sales report, Expense report, Cash flow
- Print and CSV export; filters by customer and product

### Phase 0.4: Automated reporting
- Report schedules (daily / weekly / monthly), report history with frozen snapshots, "Generate now", notification preferences
- Real PDF download on every report and on saved reports
- Scheduled **email delivery is built but paused** at your request (setup guide: `docs/EMAIL_SETUP.md`)

### New look (branch `abib`, waiting for your check)
- The whole app follows the new BizPilot design system: light by default, with Dark and "Match this device" in Settings → Appearance
- Larger, darker text everywhere (nothing smaller than 13 px), no uppercase labels, the device's own font
- The Overview and other summaries show one big amount and a single list instead of rows of boxes; every list screen uses two-line rows with the status in words
- Works on a phone down to 320 px wide with nothing running off the screen; test steps in `docs/TEST_CHECKLIST.md` section 22
- Lists show 10 rows a page with Previous and Next, and search runs in the database so it finds every record (migration 024)
- Grey placeholder rows while a screen loads; a small searching animation only in the list while you search
- Every date field opens a BizPilot calendar (quick picks for date filters, a sheet on phones) instead of the browser's date box; test steps in section 23

### Security foundation, part 1 (branch `security-foundation`, migration 019)
- **Sign-in sessions now live in secure cookies**, refreshed on every page load, instead of browser storage
- **Security headers on every page**: only BizPilot's own scripts can run (Content-Security-Policy with a fresh code per request), the app can't be embedded in other sites, and the browser is told to use HTTPS only
- **Production safety**: a production build refuses to start without your Supabase settings, so it can never fall back to demo mode by mistake
- **Audit log (migration 019)**: deleted sales/expenses/purchases/employees, team and role changes, employee status and commission-rate changes, module changes and stock adjustments are recorded automatically with who did it. Only owners and admins can read it; nobody can edit or delete it
- **Edge Function helpers** for the next steps: sign-in check, allowed-sites list, input checks, safe error messages, logs without secrets
- Tested: build, every tab and a PDF download in a real browser with no blocked content, 25 database tests for the audit log, 7 tests for the helpers

### Optimization pass (branch `optimization`, no database changes)
- **Faster first load**: each screen, each report tab and the chart library download only when opened (387 kB → 203 kB before the first screen shows)
- **Less data at sign-in**: tables for switched-off modules are not loaded; report schedules load when Reports is first opened (a retail business: 22 → 10 requests)
- **No re-download after simple saves**: the saved row goes straight into the list. Products still re-downloads because dish costs follow ingredient costs
- **Plain error messages everywhere** (`lib/errors.ts`): no raw database text on screen; our own database messages ("Enter the amount to bill") still show
- **Buttons never get stuck** on "Saving…" or "Working…" after an unexpected failure
- **Bug fixed**: with fractional quantities (e.g. 0.036 kg × ₱136.25) the sale preview and demo mode showed one centavo less than the database saves. Rounding now matches the database
- **Tests**: `npm test` checks sale totals, payment status, equal and 60/40 splits, commission rates and project profit
- Tested: type-check, build, `npm test`, every screen and report tab in demo mode, a forced save failure. Not yet tested on the live project (checklist section 23)

### Phase 0.5: Industry-specific modules (in progress)
Modules are switched on per business in **Settings**, and the menu and Overview adapt to what is on.
- **Step 1, Retail inventory (migration 012):** track stock per product, stock in, damaged/lost and stock-count adjustments, automatic deduction when you sell, low and out-of-stock warnings, stock value, stock history, suppliers
- **Step 2, Supplier purchases (migration 013):** record stock bought from suppliers, pay now or later, "You owe suppliers", average cost updates, supplier payments appear as money out in Cash flow (purchases are not expenses)
- **Step 3a, Restaurants: menu and recipes (migration 014):** dishes built from ingredients, cost per serving that follows ingredient costs, food cost % rating, Overview tiles
- **Step 5, Agencies & professional services (migration 020):** optional Projects module: projects with client, status, dates and budget; bill the client (records a linked sale); project expenses; profit per project and per client; Overview tiles. Calendar cells made clearer
- **Build D2 (migration 024, not yet run on the live project):** per-person permissions. The owner or an admin opens a manager or staff member in Settings → Team & invites and switches on or off: see all sales, record sales and take payments, see all expenses, see reports, purchases and suppliers, manage stock, see others' commissions and pay, manage employees, projects and billing. The database enforces each switch (not just the screens). Without "see all sales" a person sees only sales they recorded or share the credit for, gets a "My work" Overview and a "My commission" tab; live reports only ever total what the person may see. Every change is recorded in the audit log and listed under Settings → Permission changes. Receipt files now follow the same rule as the sale or expense they belong to
- **Build D1 (migration 022):** 6-digit PIN on evaluation links (5 wrong tries lock it); evaluation access log for owner/admin that nobody can alter; Team & invites in Settings (invite links with role, optional employee link and email lock; remove members); revenue and commission split between employees (equal by default, editable); Settings in collapsible sections
- **Build C (migration 021):** several employees per appointment (first is the lead who gets the sale credit and commission); confidential evaluations (short note plus a PDF/Word/photo) that only the author, the employees assigned to that appointment (linked to their own login) and the owner/admins can open; the client or guardian receives a private link that expires and can be switched off
- **Build B (migration 018):** calendar week view for appointments, staff commissions (employee rate with optional per-service rates; earned follows payments received), and a full customer history page
- **Build A (migration 017):** Employees tab for every industry (status Active/On leave/Resigned/Terminated, private details for managers only), unit dropdowns with "Other…", hourly-priced services (rate × duration) with minutes/hours duration, clearer "Date from / Date to" filters
- **Step 4, Service providers (migration 016):** optional Services module with a staff list, appointments/jobs (book, start, mark done to record the sale, cancel), staff chosen on sales, and a Staff performance report. Overview shows appointments today, top staff and next appointments
- **Step 3b, recipe units and ingredient stock (migration 015):** write recipes in cups, tablespoons, grams and so on; BizPilot converts to the stock unit (e.g. kg). A cup of flour needs a one-time conversion that you set. Selling a dish takes its ingredients out of stock, and deleting the sale puts them back

## Database migrations to run, in order
**047 (`047_security_fixes.sql`, branch `fix/security-findings`) applied to the live project on 3 Dec 2026** (by the assistant at the owner's request, through the Supabase connector, verbatim as committed; every function body checked against a scratch build). It closes the seven security findings of the 2 Dec live QA plus three found by attacking it (permissions on stock settings, unit conversions, sale credit, appointments, report schedules and invite links; payment races; stock on delete; date limits). Changes no data. Owner steps: checklist section 50. Live migrations are now 001–047 except 026 and 038.

**043 (`043_reports_read_lines_once.sql`, branch `perf/reports-load`) applied to the live project on 23 Nov 2026** (by the assistant at the owner's request, through the Supabase connector, verbatim as committed): the Profit report and the Overview read each period's sale lines once instead of 3–4 times. Same numbers; entries that tie are listed in name order. Changes no data. Owner steps: checklist section 47. Live migrations are now 001–043 except 026 and 038.

**042 (`042_analytics_review_fixes.sql`, first written as 040) applied to the live project on 23 Nov 2026** (by the assistant at the owner's request, through the Supabase connector, verbatim as committed). Fixes from the reviews of the analytics branch: out-of-stock items always listed, slow sellers measured over 4 weeks, month total includes the rest of today, first-day message, no trend without a last month. Owner steps: checklist sections 43 and 44.

**036 (`036_report_number_fixes.sql`) applied to the live project on 19 Nov 2026** (by the assistant at the owner's request, through the Supabase connector): Top sellers after the discount, and no more "General" on uncategorized expenses. Live migrations are now 001–036 (033–034 are Kirk's analytics). Switch the app to `working` so the screens match, then checklist section 31.

**Live project (23 Nov 2026): migrations 001–043 are applied, except 026 and 038** (026 was run by hand on 12 Nov and is not in the history; 038 is reserved for the role screens and not written yet). 039, 040 and 041 were applied by Kirk on 21 Nov; 042 and 043 by the assistant on 23 Nov. Checked in the migration history. The paragraph below is older and kept for history.

**Live project (21 Nov 2026): migrations 001–037 are applied** (030 on 15 Nov, 031 and 032 on 16 Nov, 033 and 034 on 18 Nov, 035 and 036 on 19 Nov, 037 on 21 Nov, checked in the migration history). The paragraph below is older and kept for history.

**024 (`024_member_permissions.sql`, Build D2) is written and tested on a scratch database but NOT applied to the live project yet.** All migrations 001 to 023 are applied to the live Singapore project (BizpilotFINAL), checked on 12 Nov 2026. 019 (audit log) had not reached the live project before; it was applied on 12 Nov together with 020 (re-run, adds the deleted-project audit trigger) and 023. The Edge Function `open-shared-evaluation` is deployed (sign-in check off; it checks the link and PIN itself). `send-scheduled-reports` is deliberately not deployed while email is paused. All migrations are in `supabase/migrations/`, run in the Supabase SQL Editor, and each is safe to re-run.

## Not done yet
| Item | Status |
|---|---|
| Test Build D2 on the live project with a staff login (checklist section 22) | Migration 024 is on the live project (confirmed 12 Nov). **Waiting for your click-through test** |
| Migration 026 (security advisor clean-up) | On the live project (run by the owner, confirmed 12 Nov) |
| Build E: hide cost prices and profit, change a member's role, booking fix (migrations 027–029) | On GitHub (`kirky-dog`, 13 Nov) and **applied to the live project on 13 Nov** (checked: cost columns no longer readable, new functions present, booking fix in place, security advisor shows no errors). **Waiting for your click-through test: checklist section 24** |
| Recurring appointments (screens) | Database side in migration 029; screens after launch (launch focus: retail and restaurants) |
| Paging for long lists, step 1 (Sales, Expenses, Customers; migration 030) | **Built 13 Nov; tested on the scratch database (60,000 sales) and in demo mode (1,200 sales). Not on GitHub or live yet.** Test: checklist section 25 |
| Branches merged into `working` (16 Nov 2026): `kirky-dog` (024–030) + the new look from `abib` | Sales, Expenses and Customers page in the database (030, on live since 15 Nov). Products, Stock, Suppliers, Purchases, Employees, Projects and Appointments page through rows already loaded until a new migration (031 or later) moves them into the database. `abib`'s 024 not merged (reads hidden cost prices). Verified: type-check, production build, `npm test`, every screen and report tab in demo mode, paging with 1,200 sample sales, 360 px width. **Not yet tested signed in on the live project:** checklist sections 26 and 27 |
| Paging step 2, part 1 (migration 031): the other seven lists page and search in the database | **Done 16 Nov 2026: on `working` and on the live project.** Your signed-in check is still open: checklist section 28 |
| Paging step 2, part 2 (migration 032): totals in the database; sign-in no longer downloads sales, expenses, purchases or sale credits | **Done 16 Nov 2026: on `working` and on the live project.** Your signed-in check is still open: checklist section 29 |
| Stage 2 analytics, part 1 (migrations 033 and 034): projected sales, days of stock left | **Done 18 Nov 2026: on GitHub (branch `analytics-033`) and on the live project.** Database side only — no screen uses them yet, so there is nothing to click. Your check is checklist section 37, which runs two queries in the SQL Editor. 034 followed 033 the same evening after the live data produced a PHP 10M projection from one freak sale (decision D-16) |
| Review fixes for the analytics functions (migration 037) | **Built 19 Nov 2026, applied to the live project 21 Nov 2026.** Answers all six findings in `docs/REVIEW_ANALYTICS_033_034.md`, plus two problems found while testing: the trend factor had the same outlier weakness as the average, and the accuracy check took 1.8 s before being rewritten to 18.6 ms. Your check is checklist section 38 |
| Insights tab and Overview forecast card | **Built 21 Nov 2026, on branch `analytics-033`. No database change.** The first screens for Stage 2: projected sales and days of stock left, plus a card on the Overview. Demo mode gained ten weeks of sample history so the features can be shown without signing in. Your check is checklist section 39 |
| Analytics before 4 weeks of trading (migration 039) | **Built 21 Nov 2026, on branch `analytics-033`. Not yet applied to the live project and not pushed.** A new shop used to see an empty Insights tab until it had 28 days of sales — two months of nothing, for the feature BizPilot is sold on. Now: under 7 days it shows what has actually been taken, 7 to 27 days it shows one plain daily figure clearly labelled as rough, and from 28 days the weekday forecast is unchanged. Days of stock left needs 7 days instead of 14. Decision D-18. Your check is checklist section 40, and the quickest way to see it is the new "3 days old" and "12 days old" chips in demo mode |
| A median of zero is never a figure (migration 040) | **Built 21 Nov 2026, on branch `analytics-033`. Not yet applied to the live project.** Found by checking 039 against your real businesses rather than stopping at "it applied". Two of them showed a wrong answer: "Calibrated" (9 days old, one sale) would have said *"Roughly, per day: ₱0.00"*, and "test business" (15 sales over 50 days) said *"Never sells on this day"* about three weekdays it simply had not traded on — that second one has been live since 037. A shop that trades on under half its days now gets no daily figure and a sentence explaining why, instead of a zero dressed up as a forecast. Decision D-19. Your check is checklist section 41 |
| Actual sales drawn beside the projection (migration 041) | **Built 22 Nov 2026, on branch `analytics-033`. Not yet applied to the live project.** The chart used to show a projection with nothing to compare it against, so there was no way to tell from the screen whether it was plausible. It now draws the last two weeks of real sales (solid) next to the projected days (faded), with a "today" divider. Costs nothing: the daily totals were already being gathered. Your check is checklist section 42 |
| Fast and slow movers (migration 045) | **Built and applied to the live project 23 Nov 2026, on branch `feat/product-movers` (pushed, not merged).** Analytics 3 of the 6 planned for launch. For each product: selling faster, slowing down, stopped, new, steady — or a plain statement that it cannot be said yet. The rule that took two attempts: one large order may not decide an item's verdict, but a shop that genuinely sells in bulk every week must still be judged normally. Decision D-24. Your check is checklist section 48 |
| Security fixes from the 2 Dec live QA (migration 047) | **Built 3 Dec 2026 on branch `fix/security-findings` (committed, not pushed, not merged) and applied to the live project the same day.** 313 scratch checks and 4 race tests pass. Your signed-in check is still open: checklist section 50 |
| QA findings 8–21 (migration 048 and screen fixes) | **Built 3 Dec 2026 on branch `fix/qa-findings-8-21` (not pushed, not merged); migration 048 applied to the live project the same day.** Insights no longer tells you to restock an item you stopped selling, and one catering order no longer reads as a trend. Sale titles group repeats, quantities have clear limits, pickers can be searched, and a double click saves one sale. Finding 11 waits for the new Overview. Your check is checklist section 51 |
| UI overhaul: page headers, dropdowns, Insights tabs, Profit paging | **Built 3 Dec 2026 on branch `feat/ui-overhaul` (not pushed, not merged).** One title row per page with the count and main button, a proper dropdown arrow, Insights grouped into tabs of 10, Profit per product by 10. No database change. Your check is checklist section 52 |
| Rate limiting (Upstash Redis, in Edge Functions); Vercel private preview | After part 2 |
| Restaurant extras: waste/spoilage tracking, menu-engineering report (popularity vs profit), sub-recipes | Not started, needs your go-ahead |
| Reminders and online booking (need email/SMS and a public booking page) | Last in your agreed order |
| Historical data import (Excel/CSV), planned after Phase 0.5 | Documented only (`docs/HISTORICAL_DATA_MIGRATION.md`) |
| Scheduled email delivery set-up (Resend) | Built, paused by you |
| Phases 0.6 to 1.1 | Not started |
| Scalability work (business switcher, load tests) | Deferred by you |

## Fix on 12 Nov 2026: client links failed after the PIN
Entering a correct PIN on a client link showed "This link does not work". Cause: the `open-shared-evaluation` Edge Function forwarded the visitor's browser "user-agent" on its own database call, and Supabase blocks a secret key that arrives with a browser user-agent (the live log shows "Forbidden use of secret API key in browser"). Fixed in the function (visitor details now travel in `x-visitor-ip` / `x-visitor-user-agent`) and in migration 025 (the access log reads those, only from server calls). **Not live until the function is redeployed and 025 is run.** Tested: migration 025 on the scratch database; the function itself is not re-tested live yet.

## Security advisor check on the live project, 12 Nov 2026
Migrations 001 to 025 are on the live project (024 was confirmed there on 12 Nov; 025 and the fixed `open-shared-evaluation` function were applied on 12 Nov and a client link then opened correctly). Supabase's security advisor reports no errors. Warnings: internal trigger functions callable through the API and 12 functions without a pinned search path (both fixed by migration 026, tested on the scratch database, **not yet on live**); app functions callable by signed-in users (by design, each checks the caller's role); leaked-password protection is off (a setting under Supabase → Authentication; `Security.md` §1 asks for it to be on).

## Build E, 13 Nov 2026 (on GitHub and on the live project)
- **See cost prices and profit** (migration 027): the tenth permission switch (managers on, staff off). Nobody reads `products.cost_price`, `sale_items.unit_cost` or `stock_movements.unit_cost` directly any more; costs come only through `cost_data`, `visible_item_costs` and the report functions, which check the switch. Without it: no cost or profit columns, no stock value, no food cost, no Menu tab (recipes are costing), no Profit & loss or Automated reports tab, and saved report history is hidden. A cost can still be typed for a new product or a stock-in; editing a product never changes its cost. Scheduled reports are unchanged. Purchase costs still follow "Purchases and suppliers".
- **Change a member's role** (028): Settings → Team & invites drop-down; only the owner can make or change admins; the owner's role and your own cannot be changed; switches reset to the new role's template; recorded in Permission changes.
- **Booking fix and recurring appointments** (029): an appointment with no employee no longer fails with "division by zero" (bug from 022, very likely on live). Recurring appointments are in the database only; screens after launch.
- Tested: migrations applied twice on the scratch database; role tests for owner, manager, staff, outsider, signed-out and a scheduled job; profit totals matched an independent calculation; type-check, build, `npm test` (8 pass); owner and no-cost views in demo mode with no page errors. Not tested: the role drop-down in the browser (demo mode has no other members).

## Paging step 1, 13 Nov 2026 (migration 030)
- Sales, Expenses and Customers ask the database for 50 rows at a time (keyset paging: "the next 50 after this row", so a sale added while scrolling never appears twice). Search, filters and totals (count, total, still owed) are worked out by the database over every matching record. The functions run with the caller's own rights, so a staff member without "See all sales" still sees and counts only their own sales.
- Search keeps the same rules as before (text, or an amount such as 1,500 / ₱1500). `%` and `_` in a search are taken literally.
- Tested on the scratch database with 60,000 sales, 12,000 expenses and 600 customers: every filter and search walked page by page as owner and as staff matched an independent query exactly (same rows, same order, no duplicates, same totals); outsider and signed-out calls refused. First page in about 60–170 ms, searches about 85–145 ms (including connection time). Demo browser with 1,200 sales: paging, Load more, filters, totals and the customer page work with no page errors.
- Until step 2, the app still also loads the sales list in the background for the screens listed above, so the sign-in load is not yet smaller.

## Known limitations
- **Permissions (D2):** cost prices and profit are not hidden yet for people with limited access: someone who can open Products still sees cost prices, and their own-sales reports show profit on those sales. Someone with "Manage employees" sees each employee's commission % in the private details even without "See others' commissions and pay". Appointments (with prices) stay visible to every member so anyone can book and avoid clashes. Permission changes follow the audit log's 1-year retention rule (the clean-up job is not scheduled yet). If an older migration is re-run, run 024 again afterwards.
- Sales cannot be edited (delete and re-enter). Stock follows the delete and re-enter.
- "Overdue" counts from the sale date because payment terms do not exist yet.
- Lists load up to 5,000 rows and filter in the browser (only for modules that are switched on); only the first business a user belongs to loads.
- Profit is overstated for product sales with no cost price (the dashboard warns).
- Recipe ingredient order may change when a dish is re-opened. Ingredient stock unit cannot be changed while recipes or conversions use it. Kitchen sizes assumed: 1 tsp = 5 ml, 1 tbsp = 15 ml, 1 cup = 240 ml.
- Not verified live: deployed email function and timer (paused); checklist sections 17–21 on the live project (database and function are in place, the screens are not tested live yet).

## Decisions on record
- Net profit = Sales − cost of goods sold − expenses (do not also enter product purchases as expenses).
- Different industries will use different tabs; Overview layouts per industry are not decided yet and will be agreed before each industry module is built.
- Scalability, email delivery and the import feature follow your priorities above.
- Supabase-first backend; new Supabase project in Singapore; security and speed foundation before more features (agreed 10–11 Nov 2026).

## Your next steps
1. In VS Code: `git fetch`, then `git checkout optimization`, then `npm install` and `npm run dev`.
2. Work through `docs/TEST_CHECKLIST.md` section **23** (a few minutes; it repeats the daily actions on your live data), and section **22** (per-person permissions) with a staff login.
3. Tell me the result. If it passes, merge `optimization` into `working`. Then your co-developer can start stage 7 (splitting `lib/workspace.tsx`) on a new branch from the updated `working`, with nobody else editing that file meanwhile.
4. Next in the agreed order: the redesign (your co-developer's design system), Build D2, security foundation part 2 (pagination), then reminders and online booking.
