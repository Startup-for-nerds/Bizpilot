# BizPilot Project Roadmap

Rewritten 13 Nov 2026 around the new plan: **analytics is the product, BizPilot's own sales recording stays the main way data gets in, and outside data is added in stages** (file import first, live connections only when a real client needs one). The earlier roadmap is kept in the Git history.

**Launch focus (owner decision, 13 Nov 2026): retail businesses and restaurants/cafes.** Everything needed for those two comes first. The Services and Projects modules stay in the app as built, but new work for service providers and agencies waits until after launch.

Legend: ✅ done and tested · 🟡 partly done · ⬜ not started · ⏸ paused by the owner

---

## 1. Where the project stands (13 Nov 2026)

| Area | Status |
|---|---|
| Core app (sales, expenses, customers, products, receipts, dashboard, reports, PDF) | ✅ Built. Tested live by the owner on 11 Nov (migrations 001–016). |
| Industry modules (inventory, purchases, menu and recipes, services, employees, projects) | ✅ Built. |
| Evaluations, PIN links, access log, invites, split credit (migrations 021–023, 025) | ✅ Built and on the live project. A client link opened correctly on live on 12 Nov. Full click-through test still open. |
| Per-person permissions (migration 024) and security clean-up (026) | ✅ Built and on the live project. Click-through test with a staff login still open. |
| Security foundation part 1 (cookie sessions, security headers, audit log) and the speed pass | ✅ Built, merged into `kirky-dog`. Not fully tested live. |
| Hide cost prices and profit (027), change a member's role (028), booking fix and recurring appointments (029) | ✅ Built 13 Nov, on GitHub (`kirky-dog`) and applied to the live project. Click-through test (checklist section 24) still open. Recurring appointment screens wait until after launch. |
| Email delivery | ⏸ Built, never set up. |

- **Latest code:** branch `working` (16 Nov 2026): `kirky-dog` (migrations 024–030) plus the new look from `abib`. `abib`'s migration 024 (list search) was not merged because it clashes with 027; see `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §8.1.
- **Live database:** Supabase project in Singapore, migrations 001–043 except 038 (reserved), checked 23 Nov 2026. 033–041 are Kirk's analytics (039–041 applied 21 Nov); 042, the review fixes, applied 23 Nov.
- **Supabase security advisor:** no errors. Remaining warnings are by design, except leaked-password protection, which needs the Pro plan.

---

## 2. Direction

**What BizPilot is for:** tell a small business owner what will happen next and what to do about it, not only what already happened.

**Why:** many apps record sales; few forecast for a small owner. The forecasting engine is the same for every industry, only the questions differ. It builds on data BizPilot already records and has tested to the centavo.

**Who it is for at launch:** retail shops and restaurants/cafes. Service providers and agencies are supported by what is already built and get new features after launch.

**How data gets in (in this order):**

| Way | Good for | Limits | When |
|---|---|---|---|
| Record sales in BizPilot | Instant, clean, matched to products | Client must switch from their old system | ✅ Now |
| File import (CSV/Excel) | Works with any POS, spreadsheet or notebook; gives history from day one | Manual, never real time | Stage 3 |
| Client sends sales to our endpoint | Real time, one format we control, we store no client passwords | Client side needs a developer or vendor; needs rate limiting first | Stage 5 |
| Connector to a POS vendor's API | Automatic, no work for the client | One connector per POS product | Stage 6, when a real client has that POS |
| Sync program on the shop's computer | Reaches offline POS software | A second product to build and support | Stage 6, only if a client needs it |

All of these feed **one shared "import sales" function in the database** (checks the data, skips duplicates, reports bad rows), so the rules are written once.

Decisions already made that do not change: Supabase-first backend (money, stock and permission rules in database functions; secrets in Edge Functions; Next.js is the front end only); front-end hosting on Vercel (not set up yet).

---

## 3. The plan, in order

### Stage 1 — Close what is open ⬜ (do this first)
Nothing new starts until these are done, so new work does not sit on untested work.

1. ✅ **Download PDF: no bug.** The owner confirmed on 19 Nov 2026 that it works; nothing to fix.
2. ✅ **Fix "division by zero" when booking an appointment with no employee** (fixed by migration 029, live 13 Nov). Found 12 Nov on the scratch database; comes from migration 022, so very likely on live. The one-line fix is inside migration 029.
3. ✅ **Build E for launch** (built 13 Nov, on GitHub and live; the owner's click-through test, checklist section 24, is still open):
   - **Hide cost prices and profit** (027): the tenth permission switch. Matters for launch: cashiers and crew should not see cost prices, stock value, dish costs or profit. They can type a cost when adding stock or a product but cannot read it back.
   - **Change a member's role** (028): owner or admin moves someone between staff, manager and admin; switches reset to the new role's template; audit-logged.
   - Migration 029 is still needed for launch because it carries the booking bug fix from item 2. Its **recurring appointments** screens are a services feature and move to "After launch" (section 4).
4. 🟡 **Owner's live click-through tests:** `docs/TEST_CHECKLIST.md`. **19 Nov 2026: the owner checked sections 22, 24 and 26–30 on live and all passed.** Still open: sections 17, 18–21, 23 and 25, and the full retail and restaurant flows. Launch-critical first: section 17 (security foundation), invites and permissions with a cashier login (sections 21 and 22), and daily actions after the speed pass (section 23), plus a full run of the retail and restaurant flows (inventory, purchases, menu, ingredient deduction). Evaluations and PIN links (sections 18 to 20) are services features and can follow.
5. ✅ **Pagination and filtering in the database for long lists** (security foundation part 2). Replaces the 5,000-row loads. The file import in Stage 3 needs this first.
   - ✅ Step 1 (migration 030, built 13 Nov): Sales, Expenses and Customers load 50 at a time, with search, filters and totals in the database.
   - ✅ Step 2, part 1 (migration 031, 16 Nov 2026): Products, Stock on hand, Suppliers, Purchases, Employees, Projects and Appointments page and search in the database. Tested on the scratch database (all roles, totals to the centavo) and applied to the live project; the owner's signed-in check (checklist section 28) passed on 19 Nov.
   - ✅ Step 2, part 2 (migration 032, 16 Nov 2026): project totals, client profit, the project page, staff performance, My work, the Overview's project and staff tiles, the customer history page and the CSV export use database functions; sales, expenses, purchases and sale credits are no longer downloaded at sign-in. Tested on the scratch database and applied to the live project; the owner's signed-in check (checklist section 29) passed on 19 Nov.
   - 🟡 Step 3 (migration 043, 23 Nov 2026, branch `perf/reports-load`, applied to the live project 23 Nov, not yet merged into `working`): the Profit report and the Overview read each period's sale lines once instead of 3–4 times; with 60,000 sales the Profit report for this month went from about 400 to 130 ms on the scratch database, same numbers. Same figures on live, checked before and after; speed not yet timed on a production deploy. Owner check: checklist section 47.
6. 🟡 **Fixes from the 19 Nov site walk-through** (plan `docs/superpowers/plans/2026-11-19-site-review-fixes.md`):
   - 🟡 Top sellers after the discount; uncategorized expenses no longer show "General" (migration 036, merged into `working`). Tested on the scratch database and applied to the live project on 19 Nov 2026; checked there: Top sellers ₱351, the Uncategorized filter finds the expense, Export says Uncategorized. Owner check: checklist section 31.
   - 🟡 Loss margin in words, incomplete invite link message, sign-in wording (merged into `working` 19 Nov 2026, no database change). Checked in a browser on a local dev server; owner check: checklist section 32.
   - 🟡 Lists refresh straight after a save, edit or delete (merged into `working` 19 Nov 2026, no database change). Checked on live with test records deleted after; owner check: checklist section 33.

### Stage 2 — Analytics on the data BizPilot already has 🟡
Build brief with methods, permissions, tests and open questions: `docs/ANALYTICS_BUILD_BRIEF.md` (18 Nov 2026).
Review of the first two functions: `docs/REVIEW_ANALYTICS_033_034.md` (19 Nov 2026). All six findings answered by migration 037, with a test each (`supabase/tests/14_test_037_review_fixes.sql`).
No new infrastructure. Fastest to demonstrate. Every forecast must say **"not enough data yet"** instead of showing a number when history is thin — but since migration 039 (21 Nov, decision D-18) that is a last resort rather than the only answer. A figure is withheld only where arithmetic genuinely cannot support it, and where a weaker figure is honest it is shown with what it rests on said plainly. See "Three steps, not one cliff" below.

**For launch (retail and restaurants/cafes):**

| For | Analytics | Order |
|---|---|---|
| Both | ✅ **Projected sales** — migrations 033, 034 and 037. Weekday medians (not averages, so one freak sale cannot move it), a trend factor, a usual range, the month figure and an "usually within X%" accuracy check measured against the last 4 weeks. Applied to the live project 21 Nov. **Insights tab and Overview card built 21 Nov** | 1st |
| Both | ✅ **Days of stock left and run-out dates** — migrations 033 and 037. Covers dishes through their ingredients, because usage is read from `stock_movements` rather than recomputed from recipes (D-17). Four statuses: has a date, out of stock now, not selling, still gathering. Applied to the live project 21 Nov. **Insights tab built 21 Nov** | 2nd |
| Both | ✅ **Fast and slow movers** — migration 045 (23 Nov 2026, decision D-24). Per product, the last 4 weeks against the 4 before. Reads `sale_items`, so a dish counts as itself rather than through its ingredients. Refuses a trend under 3 selling days in either window, under a 25% move, or when over half a window came from one order. Built and live (23 Nov 2026); owner check: checklist section 48 | 3rd |
| Retail | Reorder suggestions; slow and dead stock | 4th |
| Restaurants | Menu engineering (popularity against profit per dish); food cost trend | 5th |
| Both | Busiest days and hours (staffing and prep) | 6th |
| Both | Projected cash flow; who is likely to pay late | later |

**After launch:** service providers (staff utilisation, busiest time slots, cancellations, repeat-client rate) and agencies (budget used against progress, profit trend per client and project).

Rule for this stage: anything that shows cost, profit or stock value must read costs through the permission-checked functions from migration 027, so it never fails or leaks costs to staff. Neither function built so far reads a cost, a price or a stock value, so neither needs that permission and neither can leak one.

**Built 21 Nov 2026:** the Insights tab (next to Reports, behind "See reports") and the Overview "What is coming" card, both covering analytics 1 and 2. Each projected day shows its `basis` in plain words rather than a blank cell, and a day the shop never opens reads as a meaningful ₱0.00 rather than missing data. Demo mode carries ten weeks of shaped sample history so the features can be shown without a database. Owner check: checklist section 39.

**UI/UX review fixes (22 Nov 2026, same branch):** one Overview Stock card (D-19), honest wording when there is nothing to project, no trend without a last month, "1 year+" / "Today" for stock (D-20), Design_System.md layout and labels, compact chart axes app-wide, a screen-reader list for the chart. Tested in demo mode at 320/700/1280 px.

**Review fixes (migration 042, first written as 040, 21 Nov 2026, branch `fix/analytics-033-review`, not live):** out-of-stock items always listed first, slow sellers measured over the full 4 weeks, the month total counts the rest of today, a first-day message, one shared stock row for both screens. Tested on scratch Postgres and in demo mode.

**Three steps, not one cliff (migration 039, 21 Nov 2026, decision D-18).** The binding constraint on launch was never the code — it was that a new shop had no data, and D-04 refused to answer under 28 days. A cafe signing up on launch day would have seen an empty Insights tab until January: the feature it was sold on doing nothing for its first two months, which is the worst possible stretch to be silent in. So the cliff became three steps:

| Age of the business | What it sees |
|---|---|
| Under 7 days | No forward figure. But the takings so far — total, days traded, middle day, best day — which is arithmetic on the past and cannot be wrong |
| 7 to 27 days | One plain figure a day, labelled **"Roughly, per day"**, with the range around it and a countdown to the real thing. No weekday pattern claimed, and no chart drawn |
| 28 days and over | The weekday forecast, exactly as before. Untouched |

**A median of zero is never a figure (migration 040, 21 Nov 2026, decision D-19).** Applying 039 to the live project and then looking at what it would actually show each real business turned up two faults, one of them introduced by 039 and one shipped in 037. Both came from the same gap: the functions measured how dense each *weekday* was and never whether the business trades often enough for any of it to mean anything. A shop trading on under half its days has a middle day of ₱0, which was being shown as a projection. The rule now is the title of this paragraph, applied in the daily tier, per weekday, and to the word "closed" — which may only be used of a shop with an established pattern. A genuinely closed Sunday keeps its confident ₱0.00; a shop that merely trades rarely is told, accurately, that its sales are too spread out. Owner check: checklist section 41.

Days of stock left dropped from 14 days to 7 at the same time, with less hesitation: it is rate × quantity, not a forecast. Everything protective stayed — the median still ignores a freak sale, a thin weekday still gets no figure (D-16), and the permission rules did not move, because a rough figure is still a whole-business figure. Owner check: checklist section 40. **This does not remove the need for Stage 3 file import**, which is still what lets a shop with existing POS history see the full forecast on day one; it means a shop without that history is no longer shown nothing while it waits.

### Stage 3 — File import (CSV/Excel) ⬜
Already planned after Phase 0.5; requirements and working defaults are in `docs/HISTORICAL_DATA_MIGRATION.md` (one record type at a time, owner/admin/manager only, 10 MB / 20,000 rows, skip-and-report bad rows).

- Build the shared **"import sales" function**: validates each row, uses the sale's ID from the other system so re-importing never duplicates, reports bad rows.
- Imported sales carry the other system's prices, so they do not go through `create_sale`. They get their own function and a "from import" mark.
- **Product matching screen:** link each imported item name to a BizPilot product or dish once. Without it, ingredient deduction and profit are wrong.
- Each imported line needs a cost, or profit is overstated; the import must warn about lines without one.

### Stage 4 — Smaller changes for launch ⬜
| Change | Size | Needs from the owner |
|---|---|---|
| 🟡 **Role screens** (was "Overview show/hide switches"): owners and admins choose which screens and Overview sections managers and staff can use; hidden also means refused by the database | Medium, migration 038 | **Design approved 21 Nov 2026** (`docs/superpowers/specs/2026-11-20-role-screens-design.md`); not built |
| 🟡 **First-time Overview:** a "Get started" card whose steps tick themselves off | Small, no migration | **Built 22 Nov 2026 on `feat/get-started-card`** (owners, admins and managers only, owner's choice). Checked: tests, build, preview mode in light and dark at 1440 and 360 px. Not merged; owner check: checklist section 37 |
| **Restaurant extras worth considering before launch:** waste and spoilage tracking | Medium. Not approved yet. | Whether it is needed for launch |

The other requested changes (project documents, calendar UI, recurring billing) are for service providers and agencies and are listed under "After launch" in section 4.
- 🟡 **Forgot password** (merged into `working` 19 Nov 2026, decision D-15): built and checked on a local dev server; live test after the dashboard steps in checklist section 34. **Switch-on step for customers:** custom SMTP for auth emails (needs a domain).
- 🟡 **Sliding sidebar, phone menu drawer, an address per section** (merged into `working` 19 Nov 2026): built and checked on the live project from a local dev server. On a computer the Overview glides with the panel (version B, chosen by the owner 19 Nov; version A was deleted); owner check: checklist section 35.
- 🟡 **BizPilot favicon and Page not found** (merged into `working` 19 Nov 2026): built and checked on a local dev server; owner check: checklist section 36.

### Stage 5 — Rate limiting, then the "send to us" endpoint ⬜
- Rate limiting in Edge Functions (planned with Upstash Redis). Required before any endpoint is open to the internet.
- One receiving Edge Function, one API key per business, strict format, duplicate-safe, feeding the shared import function.
- Vercel private preview.

### Stage 6 — Live connections, only when a real client asks ⬜
- A connector for one specific POS product that has an API.
- Real-time sync (the POS sends each sale as it happens). A sync every 10 to 15 minutes covers most needs at lower risk.
- A sync program for offline POS software, only if a client needs it.
- Not planned: connecting directly to a client's database (it would mean storing their database password).

---

## 4. After launch, and parked

### After launch: service providers and agencies
These modules are already built and stay switched on for businesses that use them. New work for them waits until retail and restaurants are launched.

| Item | Notes |
|---|---|
| ⬜ Recurring appointments (screens) | Database side is in migration 029 and tested on the scratch database. |
| ⬜ Calendar UI change | Needs detail on what should change. |
| ⬜ Project documents (upload files to a project) | Small. Reuses the receipt upload design. Needs allowed file types and a limit per project. |
| ⬜ Recurring billing (weekly, monthly, quarterly) | The biggest one. Needs a database timer. Decide: recorded automatically, or "due to bill" with one-tap confirmation (suggested). The timer can later also create recurring expenses. |
| ⬜ Analytics for services and agencies | Listed in Stage 2. |
| ⬜ Appointment reminders, online booking | Reminders need email or SMS; online booking needs a public page with its own security design. |
| ⬜ Agency extras: invoice numbers and PDF, milestones, time tracking, client portal | Not approved. |

### Parked (no date)

| Item | Why it waits |
|---|---|
| ⏸ Email delivery (scheduled reports, invite emails) | Paused by the owner. Built, never set up. Worth deciding before launch: owners may expect emailed reports and invites. |
| ⬜ Payroll | Not designed. Will read the per-employee shares and commissions. Scope to agree: pay periods, salary vs hourly vs commission, deductions, payslips. |
| ⬜ Quality checks and alerts (farms, manufacturing) | Not a launch industry. Planning only. Open questions: batches, missed-reading alerts, who is alerted, corrective-action notes, priority. Email alerts need email delivery. |
| ⬜ Business switcher | A person in two businesses only opens the first. |
| ⬜ Leaked-password protection | Needs the Supabase Pro plan. |
| ⬜ Restaurant extra: sub-recipes | Not approved. (Menu engineering is in Stage 2; waste tracking is in Stage 4.) |
| ⬜ shadcn/ui adoption; UI redesign and code clean-up | Waiting for the owner's go. |
| ⬜ Phases 0.6 to 1.1 from the master prompt | Not started. |

---

## 5. Done so far (migration numbers as on `kirky-dog`)

**Foundation**
- ✅ App split into components with a workspace context; atomic business creation; row-level security on every table.
- ✅ Security foundation part 1: cookie sessions and middleware, security headers and content security policy, audit log (019), shared Edge Function helpers.
- ✅ Speed pass: screens and report tabs load on demand; only the tables a business uses are loaded; plain-language errors; money-maths tests (`npm test`).

**Core business (001–011)**
- ✅ Products and services, customers, sales with line items, discounts and part-payments, expenses, receipt uploads.
- ✅ Dashboard and reports: profit and loss, sales, expenses, cash flow, who owes you; filters, print, PDF download, saved report history, schedules.

**Industry modules (012–018, 020)**
- ✅ Retail inventory (012) and supplier purchases (013).
- ✅ Restaurants: menu and recipes with cost per serving (014); unit conversion and automatic ingredient deduction on sale (015).
- ✅ Services: appointments and jobs, staff performance (016); employees for every industry, unit dropdown, hourly pricing (017); calendar, commissions, client history (018).
- ✅ Agencies: projects, client billing, profit per project and client (020).

**Team, confidentiality and permissions (021–026)**
- ✅ Several employees per appointment; confidential evaluations (021).
- ✅ PIN on client links, evaluation access log, member invites, revenue and commission split, collapsible Settings (022).
- ✅ Client links open files only through an Edge Function (023); visitor IP and browser in the access log, and the PIN fix (025).
- ✅ Per-person permission switches enforced by the database, "My work" Overview, permission audit trail (024).
- ✅ Security advisor clean-up (026).

---

## 6. Rules for whoever builds next

- **Migration numbers:** 001–036 are on the live project (033–034 are Kirk's analytics, on `analytics-033`; 035, limits and price lock, and 036, report number fixes, applied 19 Nov 2026). The next free number is **038** (037 is taken by Kirk on `analytics-033`; 038 is planned for role screens). Agree numbers before two people build at the same time.
- **Cost columns:** after migration 027, `products.cost_price`, `sale_items.unit_cost` and `stock_movements.unit_cost` cannot be selected directly. Read costs through `cost_data`, `visible_item_costs` or `can_view_costs`. A new column on `products`, `sale_items` or `stock_movements` must be granted to signed-in users or the app cannot read it.
- **Live project:** nothing is run on the live Supabase project unless the owner asks for that specific action.
- **GitHub:** nothing is merged or pushed until the owner approves (owner's instruction, 12 Nov).
- **Two kinds of "recurring":** recurring appointments (029) create their dates up front and need no timer. Recurring billing (Stage 4) needs a database timer.
- Read `Agents.md` first, then follow `Security.md` and `Optimization.md` on every change (they replaced the old `Security.md` and `Performance.md` on 16 Nov 2026).

---

## 7. Decisions waiting for the owner

1. Which POS products the target restaurants use, if any (decides whether Stage 6 is ever needed).
2. The "needs from the owner" column in Stage 4, and whether waste tracking is needed for launch.
3. Whether email delivery should be switched on before launch.
7. A launch date or target, so the stages can be sized against it.
5. Quality checks and alerts: not a launch industry; confirm it waits until after launch.
