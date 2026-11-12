# BizPilot Project Roadmap

Legend: ✅ done and tested · 🟡 partial · ⬜ not started

## Platform decisions (10–11 Nov 2026)
- **Supabase-first backend:** money/stock/permission logic in database functions; secrets and outside services in Supabase Edge Functions; Next.js is the front end only (see `Architecture.md` §1).
- **New Supabase project in Singapore** (ap-southeast-1). Migrations 001–016 applied and the test checklist passed on it (owner, 11 Nov 2026). The old project is retired.
- Front-end hosting: Vercel (not set up yet; private preview after the security foundation).
- Context files for every session (repo root): `Agents.md`, `Security.md`, `Performance.md`, `PRD.md`, `Architecture.md`, `Design_System.md`.
- Code lives in GitHub `Startup-for-nerds/Bizpilot`; each step is built on its own branch for review.

## Phase 0 — Foundation and stabilization: 🟡
- ✅ Monolithic `page.tsx` split into components, a workspace context and a generic table hook
- ✅ Duplicate workspace load removed (single auth listener); no demo data for signed-in users; load errors shown instead of silently falling back
- ✅ KPIs no longer limited to the last 10 rows; fake percentages, fake chart and dead buttons removed; mobile navigation added
- ✅ Atomic `create_business` function (no orphan businesses)
- ✅ RLS: WITH CHECK on updates, business_id immutable, deletes limited to owner/admin/manager (verified on scratch Postgres)
- 🟡 **Security and speed foundation** (branch `security-foundation`):
  - ✅ Part 1: sessions in cookies with `@supabase/ssr` + `middleware.ts` session refresh; security headers (HSTS, nosniff, frame DENY, referrer, permissions) and a per-request nonce Content-Security-Policy; `X-Powered-By` removed; production build fails without Supabase settings (no accidental demo mode); audit log (migration 020: deletes, team/role changes, module changes, stock adjustments, export events; owners/admins read, append-only); shared Edge Function helpers (`supabase/functions/_shared`: auth, CORS allowlist, validation, safe errors, redacted logs); hardened `.gitignore`. Verified: type-check, production build, headers and nonce on every script, headless-Chrome walk through every tab + PDF download with zero CSP violations (demo mode), SQL tests for the audit log (now 019) on scratch Postgres (all roles, re-run safe, business delete not blocked), 7 Deno tests for the helpers. NOT yet verified live: real sign-in with cookie sessions, CSP against the live Supabase project, 019 on the live project (checklist section 17).
  - 🟡 Optimization pass (branch `optimization`, 12 Nov 2026, no database changes): screens and report tabs load on demand (first load 387 → 203 kB); tables of switched-off modules no longer load (22 → 10 requests at sign-in for a retail business); lists update in place after simple saves; one plain-language error helper (no raw database text on screen); save/delete buttons recover after failures; screen rounding now matches the database. Verified: type-check, build, `npm test`, every screen and report tab in demo mode. Not yet tested on the live project.
  - ⬜ Part 2: server-side pagination and filtering for long lists (replaces the 5,000-row loads)
  - ⬜ Next: rate limiting with Upstash Redis in Edge Functions; Vercel private preview
- ⬜ shadcn/ui adoption (currently hand-written Tailwind classes)
- ⬜ Business switching (only the first business is loaded)
- 🟡 Automated tests: money maths (`npm test`, 7 tests) and Edge Function tests; screens and database still tested by hand

## Phase 0.2 — Core business management: ✅
- ✅ Step 1: schema (categories, products, customers) + migration 002
- ✅ Step 2: Products & services CRUD; Customers CRUD
- ✅ Step 3: Sales with line items, line + sale discounts, payments (paid/partial/unpaid), customer link, customer history/spending (migration 003)
- ✅ Step 4: Expense upgrade (date, method, vendor, shared categories, search/filters, edit/delete, recurrence prep) + receipt photo/PDF upload for sales and expenses (migration 004)
- ✅ Step 5: Dashboard from database-side summary (migration 005): date filters, previous-period comparison, cash received, outstanding, gross profit, net profit (sales − COGS − expenses) with cost-coverage warning, top sellers, top expense categories
- ✅ Step 5c/5d: clickable dashboard icons, 'Today' period, payment method on its own row
- ✅ Step 6a: search by amount (sales, expenses, products) and profit per unit (₱ and %) in products
- ✅ Step 6b: dashboard tiles, chart points, top expense categories and top sellers open the right tab with filters applied; visible search boxes; date range filter in Sales
- ✅ Sales tab shows the age in the status badge, e.g. 'Unpaid (40 days)' (counted from the sale date; no payment terms yet)
- ✅ Net profit defined as sales − COGS − expenses (product purchases must not also be entered as expenses)
- ✅ Step 6: End-to-end workflow test against live Supabase (owner, 11 Nov 2026, Singapore project)

## Phase 0.3 — Analytics and reporting: 🟡
- ✅ Dashboard analytics: period filter, revenue/expense trend, comparison with previous period, top items, expense categories, outstanding
- ✅ Reports: profit & loss (migration 006), accounts receivable aging 'Who owes you' (migration 007; ages from the sale date because payment terms do not exist yet); chart click popup on the dashboard
- ✅ Sales report and expense report (migration 008): database totals match independent SQL; screens, filters and CSV tested live by the owner via the test checklist (11 Nov 2026)
- ✅ Cash flow summary (migration 009): money in by payment date, money out by expense date, running net, by payment method; matches independent SQL
- ✅ Filters by product/service and customer (sales report); printable reports (Print button)
- ✅ Real PDF files (Phase 0.4 step 3, done): Download PDF on every report tab and on saved report history

## Future features (documented only, NOT started, not scheduled until the project owner assigns a phase)
- Historical Data Migration & Spreadsheet Importing (Excel/CSV, possibly Google Sheets): requirements, architecture fit and open decisions in `docs/HISTORICAL_DATA_MIGRATION.md`. Working defaults recorded (one record type at a time, owner/admin/manager only, file never uploaded, 10 MB / 20,000 rows, skip-and-report bad rows). Placement decided by the owner: **after Phase 0.5**. Needs pagination first and the Phase 0.5 inventory module for inventory import.

## Scalability (deferred by decision; measured facts kept for later)
- On 535,000 sales / 100 businesses, the old per-row access rule made a 60,000-sale business ~17x slower to total (278 ms vs 16 ms); migration 005 brings it back to ~19 ms with isolation unchanged.
- Still to do when needed: pagination of long lists (now part 2 of the security and speed foundation), multi-business switching, lazy table loading, isolation test suite, ARCHITECTURE/DATABASE_DESIGN/SCALABILITY documents, load tests.

## Phase 0.4 — Automated reporting: 🟡 (plan: docs/PHASE_0_4_AUTOMATED_REPORTING.md)
- ✅ Step 1: schedules (daily/weekly/monthly/custom time), report history with frozen snapshots, generate now, notification preferences, RLS (migration 010; tested with owner/manager/staff/outsider on a scratch Postgres)
- ⏸ Step 2: scheduled email delivery with Resend: built and tested with mocks and a scratch DB (migration 011, Edge Function, docs/EMAIL_SETUP.md), but **setup PAUSED by the owner** (not deployed, not tested with real email). Resume later; nothing else depends on it
- ✅ Step 3: PDF download for Profit & loss, Sales, Expenses, Cash flow, Who owes you, and saved reports (client-side jsPDF, no migration). Receipt PDF upload was done earlier (004).

## Phase 0.5 — Industry-specific modules: 🟡 (in progress, built as optional modules)
Owner clarification (not final): different industries will use different tabs, and exact Overview layouts are not decided yet. The module switches already control which tabs appear, so each industry can get its own tab set without redesign; defaults are revisited when each industry module is built.
Requirement from the owner: when a business is created, the app (menu and Overview dashboard) should look different and cater to that business type. Foundation built in step 1: per-business module switches (`businesses.modules`, `lib/modules.ts`) that drive the menu and dashboard widgets. Other industries add their own modules and widgets the same way; their exact dashboard layouts are to be agreed with the owner before they are built.
- ✅ Step 1 — Retail inventory (migration 012): modules + Settings page, track-stock per product, stock in / damaged / stock-count adjustments, automatic deduction on sale (negative stock allowed and warned), stock restored when a sale is deleted, average-cost update on stock in, low/out-of-stock status, inventory valuation, stock history, suppliers, Overview tiles (stock value, needs restocking, restock-soon list), stock hint in New sale. Product performance = existing profit report per item.
- ✅ Step 2 — Supplier purchases (migration 013): record stock bought from a supplier (several products per purchase), stock and average cost update automatically, pay now or later with part-payments, 'You owe suppliers' total, search/status/date filters, deleting a purchase takes its stock back; supplier payments count as money out in Cash flow (not as expenses, and not in profit until the goods are sold). Purchases tab inside Inventory; recorded by owner/admin/manager only.
- ✅ Step 3 — Restaurants & food. 3a (migration 014): Menu tab with dishes built from ingredients, servings per batch, cost per serving kept up to date when ingredient costs change, food cost % with Healthy/Watch/High rating, Overview tiles; new Restaurant & Cafe businesses start with Menu + Inventory on. 3b (migration 015, approved by the owner): recipes in any unit (cup, tbsp, tsp, g, oz, ml, L...) converted to the ingredient's stock unit (same-kind automatically; weight↔volume such as a cup of flour → kg through a one-time per-ingredient conversion, editable in Products), and selling a dish takes its ingredients out of stock (restored if the sale is deleted; skipped when the dish itself is stock-tracked). Not built (needs approval): waste/spoilage tracking, menu-engineering report (popularity vs profit), sub-recipes, ingredient shortage warnings beyond the sales-form hint
- ✅ Step 4 — Service providers (migration 016, built with the owner's choices): optional **Services** module (on by default for Professional Services); staff list (no login needed; managers manage it); appointments/jobs with Booked → In progress → Done / Cancelled, where "Mark done" records the sale in one step; staff chosen on sales; Staff performance (jobs, revenue, collected, average per job); Overview tiles (appointments today, top staff this month, next appointments). Service catalog and client management already exist (Products & Services, Customers). Not built: recurring appointments, reminders, online booking, staff commissions/payroll, calendar view, client history page
- ✅ Step 5 — Agencies & professional services (migration 020): optional Projects module (on by default for Professional Services); projects with client, status, dates and budget; Bill client records a sale linked to the project; sales and expenses can be put on a project; profit per project and per client; Overview tiles. Not built: invoice numbers/PDF, retainers, milestones, time tracking, templates, client portal

## Phases 0.6 – 1.1: ⬜ (see master prompt)
- After Phase 0.5: Historical Data Migration (see Future features above)

## Known limitations
- Sales cannot be edited (delete + re-enter); no stock deduction until Phase 0.5.
- Profit is overstated for product sales without a cost price (the dashboard warns). No stock deduction until Phase 0.5.
- Recurring expenses are stored but not auto-created (Phase 0.4).
- Receipts: no OCR/auto-reading, no bulk download yet.
- Verified (step 3): migration 003 incl. legacy-data backfill and re-run; create_sale/add_sale_payment rules, price snapshot, overpayment/discount limits, direct-insert lockout, cross-tenant and staff-delete rules on scratch Postgres; full sale → payment → customer history flow in the demo-mode browser.
- Verified (step 5): dashboard_summary matched independent SQL to the cent across 4 date ranges (incl. monthly buckets), other-business/signed-out/invalid-range calls rejected, JSON shape matches the app type, period selector/compare/empty states in the demo browser.
- Verified (step 4): migration 004 incl. legacy expense/category conversion and re-run; storage and attachment rules (cross-tenant, staff vs manager delete, 5-file and 5 MB limits, cascade) on scratch Postgres with a storage stub; expense CRUD, filters, receipt upload/compress (22 MB photo -> 890 KB)/view/remove for sales and expenses in the demo-mode browser.
- Verified live (owner, 11 Nov 2026, Singapore project): migrations 001–016, full test checklist, receipt upload and opening (Supabase Storage + signed links); Security Advisor shows no issues.
- Verified: type-check, production build, demo-mode browser test, migration SQL and RLS rules on a scratch Postgres.
- Not yet verified live: scheduled email Edge Function and timer (paused by the owner); security foundation part 1 (checklist section 17).

## Owner-requested backlog (added 11 Nov 2026, not started). Confirmed order: 1) Build A (units, date labels, Employees: DONE, migration 017) → 2) calendar grid, client history, staff commissions (DONE, migration 018) → 3) step 5 Agencies → 4) reminders and online booking
- ✅ **Unit dropdown on products/services:** choose from a list of units, or pick "Other…" to type one. Product units (pc, kg, g, L, ml, box, pack, dozen...) and service units (hour, session, visit, day, project, month, head/person, sqm, trip, page, word...). Must stay compatible with recipe unit conversion (an ingredient's stock unit is locked while recipes use it). **Hours link:** a service whose unit is "hour" prices appointments as rate × duration (₱500/hr × 90 min = ₱750); other units are flat prices. Appointment duration is entered as a number plus minutes/hours; services may have a default duration; the final price stays editable on Mark done.
- ✅ **Clearer date-range filters:** label "From" / "To" (or "Date range: from – to") wherever a filter or report uses two dates.
- ✅ **Employees as their own tab for every industry:** one employee database (name, position, phone, email, hire date, employment status Active / On leave / Resigned / Terminated with end date and reason). Replaces the Staff tab inside Services, so the same people are used on sales and appointments. Former employees stay in history and are hidden from pickers; delete only when they have no history. Sensitive details limited to owner/admin (Data Privacy considerations).
- ✅ **Build B (migration 018):** calendar grid, staff commissions (employee % with optional per-service rates; earned follows payments), per-client history page.
- ✅ **Build C (migration 021, owner suggestion, 11 Nov 2026):** several employees on one appointment (first = lead, who gets the sale credit and commission) and confidential evaluations (note + file) visible only to the author, assigned employees with a linked login, and owner/admins; the client gets an expiring private link that can be switched off.
- ⬜ **Build D (approved 11 Nov 2026, PLANNING ONLY, do not code until the owner says so; migration 022):**
  - **PIN on client links:** BizPilot generates a 6-digit PIN when a link is made and shows it once; the client types it on the link page; 5 wrong tries lock the link; the file is released only after the correct PIN.
  - **Evaluation access log:** every open of an evaluation or its file by staff or by a link, wrong PINs, expired/switched-off link attempts and blocked attempts through the app; owner/admin only; cannot be edited.
  - **Member invites:** owner/admin picks a role and gets an invite link to copy and send (expires, can be revoked); the same invite can also be emailed once email delivery is set up (email is still paused). Option to link the invite to an employee record.
  - **Revenue and commission split:** each appointment has a share per assigned employee, equal by default and editable; staff performance and commissions follow each share and each employee's own rate. Replaces "lead only".
- ⬜ **Build D split into D1 and D2 (agreed 11 Nov 2026):**
  - ✅ **D1 (migration 022, built 11 Nov 2026):** PIN on client links, evaluation access log, member invites (link now, email later), revenue/commission split (equal by default, editable), Settings in collapsible sections (modules as compact rows).
  - ✅ **D2 (migration 024, built 12 Nov 2026 on branch `kirky-dog`; scratch database and demo browser tested, NOT yet run on the live project):** per-person switches in Settings → Team (templates: manager all on, staff only "record sales"), enforced by the database for sales, expenses, receipts, purchases, suppliers, stock, projects, employees, pay and saved reports; "My work" Overview and "My commission" for people who do not see all sales; every change in the audit log (Settings → Permission changes). ⬜ **Still open from D2: hiding cost prices and profit** (needs its own step; see progress report). Original plan: per-person permission switches set by owner/admin, starting from role templates (Staff/Manager/Admin), all enforced in the database. Switches: see all sales (else only credited to or recorded by them), record sales & collect payments, see expenses, see reports/cash flow/receivables, see cost prices & profit, see purchases & suppliers, manage stock, see others' commissions & pay, manage employees, see project budgets & billing. Owner/admin always see everything. Evaluations stay outside the switches. Applies to every industry. Staff Overview becomes "My work". **Permission audit log:** every change records who, whom, what, before/after, when. **Approval rule:** only the owner or an admin can change permissions; changes apply at once. The audit log is readable by owner and admins only and cannot be edited or deleted by anyone.
- ⬜ **Payroll (owner plans this; future phase, not designed, not started):** will read the per-employee shares and commissions above. Scope to be agreed (pay periods, salary vs hourly vs commission, deductions, payslips).
- ⬜ **Quality checks and alerts (owner idea 11 Nov 2026, PLANNING ONLY, not approved to build, not designed in detail):** for farms and manufacturing (examples: chicken weight or cooking time, oven temperature for banana powder). The owner defines measurements with a target and an allowed range; staff type readings in; a reading outside the range raises an alert at once inside BizPilot and by email (email delivery is still paused and must be set up first). Readings record who and when and cannot be edited. Automatic readings from equipment are out of scope. Open questions: which industries/module, batches or lots, reading schedule and missed-reading alerts, who gets alerts, corrective-action notes.
- ⬜ **Still to do from the owner's list:** recurring appointments, reminders, online booking. Reminders need email/SMS (email is paused) and online booking needs a public page (needs a security design first).
