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

### Phase 0.5: Industry-specific modules (in progress)
Modules are switched on per business in **Settings**, and the menu and Overview adapt to what is on.
- **Step 1, Retail inventory (migration 012):** track stock per product, stock in, damaged/lost and stock-count adjustments, automatic deduction when you sell, low and out-of-stock warnings, stock value, stock history, suppliers
- **Step 2, Supplier purchases (migration 013):** record stock bought from suppliers, pay now or later, "You owe suppliers", average cost updates, supplier payments appear as money out in Cash flow (purchases are not expenses)
- **Step 3a, Restaurants: menu and recipes (migration 014):** dishes built from ingredients, cost per serving that follows ingredient costs, food cost % rating, Overview tiles
- **Step 5, Agencies & professional services (migration 020):** optional Projects module: projects with client, status, dates and budget; bill the client (records a linked sale); project expenses; profit per project and per client; Overview tiles. Calendar cells made clearer
- **Build D1 (migration 022):** 6-digit PIN on evaluation links (5 wrong tries lock it); evaluation access log for owner/admin that nobody can alter; Team & invites in Settings (invite links with role, optional employee link and email lock; remove members); revenue and commission split between employees (equal by default, editable); Settings in collapsible sections
- **Build C (migration 021):** several employees per appointment (first is the lead who gets the sale credit and commission); confidential evaluations (short note plus a PDF/Word/photo) that only the author, the employees assigned to that appointment (linked to their own login) and the owner/admins can open; the client or guardian receives a private link that expires and can be switched off
- **Build B (migration 018):** calendar week view for appointments, staff commissions (employee rate with optional per-service rates; earned follows payments received), and a full customer history page
- **Build A (migration 017):** Employees tab for every industry (status Active/On leave/Resigned/Terminated, private details for managers only), unit dropdowns with "Other…", hourly-priced services (rate × duration) with minutes/hours duration, clearer "Date from / Date to" filters
- **Step 4, Service providers (migration 016):** optional Services module with a staff list, appointments/jobs (book, start, mark done to record the sale, cancel), staff chosen on sales, and a Staff performance report. Overview shows appointments today, top staff and next appointments
- **Step 3b, recipe units and ingredient stock (migration 015):** write recipes in cups, tablespoons, grams and so on; BizPilot converts to the stock unit (e.g. kg). A cup of flour needs a one-time conversion that you set. Selling a dish takes its ingredients out of stock, and deleting the sale puts them back

## Database migrations to run, in order
**Migration 024 (list search) is new on branch `abib` and is not applied yet: run it after 023.** All migrations 001 to 023 are applied to the live Singapore project (BizpilotFINAL), checked on 12 Nov 2026. 019 (audit log) had not reached the live project before; it was applied on 12 Nov together with 020 (re-run, adds the deleted-project audit trigger) and 023. The Edge Function `open-shared-evaluation` is deployed (sign-in check off; it checks the link and PIN itself). `send-scheduled-reports` is deliberately not deployed while email is paused. All migrations are in `supabase/migrations/`, run in the Supabase SQL Editor, and each is safe to re-run.

## Not done yet
| Item | Status |
|---|---|
| Security foundation part 2: pagination for long lists | Lists done on `abib` (migration 024); background loads for Overview, reports and form pick lists still to do |
| Rate limiting (Upstash Redis, in Edge Functions); Vercel private preview | After part 2 |
| Restaurant extras: waste/spoilage tracking, menu-engineering report (popularity vs profit), sub-recipes | Not started, needs your go-ahead |
| Reminders and online booking (need email/SMS and a public booking page) | Last in your agreed order |
| Historical data import (Excel/CSV), planned after Phase 0.5 | Documented only (`docs/HISTORICAL_DATA_MIGRATION.md`) |
| Scheduled email delivery set-up (Resend) | Built, paused by you |
| Phases 0.6 to 1.1 | Not started |
| Scalability work (business switcher, load tests) | Deferred by you |

## Known limitations
- Sales cannot be edited (delete and re-enter). Stock follows the delete and re-enter.
- "Overdue" counts from the sale date because payment terms do not exist yet.
- Lists load up to 5,000 rows and filter in the browser; only the first business a user belongs to loads.
- Profit is overstated for product sales with no cost price (the dashboard warns).
- Recipe ingredient order may change when a dish is re-opened. Ingredient stock unit cannot be changed while recipes or conversions use it. Kitchen sizes assumed: 1 tsp = 5 ml, 1 tbsp = 15 ml, 1 cup = 240 ml.
- Not verified live: deployed email function and timer (paused); checklist sections 17–21 on the live project (database and function are in place, the screens are not tested live yet).

## Decisions on record
- Net profit = Sales − cost of goods sold − expenses (do not also enter product purchases as expenses).
- Different industries will use different tabs; Overview layouts per industry are not decided yet and will be agreed before each industry module is built.
- Scalability, email delivery and the import feature follow your priorities above.
- Supabase-first backend; new Supabase project in Singapore; security and speed foundation before more features (agreed 10–11 Nov 2026).

## Your next steps
1. In GitHub Desktop, switch to the `merge-projects` branch, run `npm install`, then `npm run dev`.
2. Make sure the Edge Function secret `APP_URL` is set to `http://localhost:3000` (Supabase → Edge Functions → Secrets).
3. Work through `docs/TEST_CHECKLIST.md` sections **18–21** and re-check section 17 on the new pages (`/share` and `/join`): no red Content Security Policy errors. Section 17's audit-log checks can now be done too (the audit log is live).
4. Tell me the result. If it passes, merge `merge-projects` into `working`. Next: the UI/UX redesign and code clean-up (planned, waiting for your go), then Build D2 (per-person permission switches, "My work" Overview for staff, permission audit log), security foundation part 2 (pagination), then reminders and online booking. Optional extras still waiting for your go-ahead: waste tracking and the menu-engineering report.
