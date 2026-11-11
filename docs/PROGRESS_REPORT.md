# BizPilot — Progress Report

_As of 11 Nov 2026 (updated after step 5). Detailed status of every item lives in `PROJECT_ROADMAP.md`._

## Summary
BizPilot is a multi-tenant web app for small businesses in Davao City (Next.js, TypeScript, Tailwind, Supabase with row-level security). Phases 0 to 0.4 are built, and Phase 0.5 (industry modules) is in progress with Retail inventory, Supplier purchases and Restaurant menu/recipes done. Everything was tested in preview mode and on a scratch Postgres database. **Nothing has yet been run against your live Supabase project**, so the test checklist in `docs/TEST_CHECKLIST.md` is the next big step on your side.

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

### Phase 0.5: Industry-specific modules (in progress)
Modules are switched on per business in **Settings**, and the menu and Overview adapt to what is on.
- **Step 1, Retail inventory (migration 012):** track stock per product, stock in, damaged/lost and stock-count adjustments, automatic deduction when you sell, low and out-of-stock warnings, stock value, stock history, suppliers
- **Step 2, Supplier purchases (migration 013):** record stock bought from suppliers, pay now or later, "You owe suppliers", average cost updates, supplier payments appear as money out in Cash flow (purchases are not expenses)
- **Step 3a, Restaurants: menu and recipes (migration 014):** dishes built from ingredients, cost per serving that follows ingredient costs, food cost % rating, Overview tiles
- **Step 5, Agencies & professional services (migration 019):** optional Projects module: projects with client, status, dates and budget; bill the client (records a linked sale); project expenses; profit per project and per client; Overview tiles. Calendar cells made clearer
- **Build D1 (migration 021):** 6-digit PIN on evaluation links (5 wrong tries lock it); evaluation access log for owner/admin that nobody can alter; Team & invites in Settings (invite links with role, optional employee link and email lock; remove members); revenue and commission split between employees (equal by default, editable); Settings in collapsible sections
- **Build C (migration 020):** several employees per appointment (first is the lead who gets the sale credit and commission); confidential evaluations (short note plus a PDF/Word/photo) that only the author, the employees assigned to that appointment (linked to their own login) and the owner/admins can open; the client or guardian receives a private link that expires and can be switched off
- **Build B (migration 018):** calendar week view for appointments, staff commissions (employee rate with optional per-service rates; earned follows payments received), and a full customer history page
- **Build A (migration 017):** Employees tab for every industry (status Active/On leave/Resigned/Terminated, private details for managers only), unit dropdowns with "Other…", hourly-priced services (rate × duration) with minutes/hours duration, clearer "Date from / Date to" filters
- **Step 4, Service providers (migration 016):** optional Services module with a staff list, appointments/jobs (book, start, mark done to record the sale, cancel), staff chosen on sales, and a Staff performance report. Overview shows appointments today, top staff and next appointments
- **Step 3b, recipe units and ingredient stock (migration 015):** write recipes in cups, tablespoons, grams and so on; BizPilot converts to the stock unit (e.g. kg). A cup of flour needs a one-time conversion that you set. Selling a dish takes its ingredients out of stock, and deleting the sale puts them back

## Database migrations to run, in order
001, 002, 003, 004, 004b, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014, 015, 016, 017, 018, 019, 020, 021 (all in `supabase/migrations/`, run in the Supabase SQL Editor; each is safe to re-run).

## Not done yet
| Item | Status |
|---|---|
| Restaurant extras: waste/spoilage tracking, menu-engineering report (popularity vs profit), sub-recipes | Not started, needs your go-ahead |
| Reminders and online booking (need email/SMS and a public booking page) | Last in your agreed order |
| Historical data import (Excel/CSV), planned after Phase 0.5 | Documented only (`docs/HISTORICAL_DATA_MIGRATION.md`) |
| Scheduled email delivery set-up (Resend) | Built, paused by you |
| Phases 0.6 to 1.1 | Not started |
| Scalability work (business switcher, pagination, load tests) | Deferred by you |

## Known limitations
- Sales cannot be edited (delete and re-enter). Stock follows the delete and re-enter.
- "Overdue" counts from the sale date because payment terms do not exist yet.
- Lists load up to 5,000 rows and filter in the browser; only the first business a user belongs to loads.
- Profit is overstated for product sales with no cost price (the dashboard warns).
- Recipe ingredient order may change when a dish is re-opened. Ingredient stock unit cannot be changed while recipes or conversions use it. Kitchen sizes assumed: 1 tsp = 5 ml, 1 tbsp = 15 ml, 1 cup = 240 ml.
- Not verified against a live Supabase project: real file uploads, deployed email function and timer.

## Decisions on record
- Net profit = Sales − cost of goods sold − expenses (do not also enter product purchases as expenses).
- Different industries will use different tabs; Overview layouts per industry are not decided yet and will be agreed before each industry module is built.
- Scalability, email delivery and the import feature follow your priorities above.

## Your next steps
1. Extract the latest zip, keep `.env.local`, run `npm install`.
2. Run any migrations you have not yet applied (012 to 021).
3. Run `npm run dev` and work through `docs/TEST_CHECKLIST.md` (sections 9 to 19 cover the newest features).
4. Tell me what to do next. Next in your agreed order: Build D2 (per-person permission switches, "My work" Overview for staff, permission audit log), then reminders and online booking (they need email/SMS, which is paused, and a public page that needs a security design). Phase 0.5 is otherwise complete, and the next roadmap phase is 0.6 business insights. Optional extras still waiting for your go-ahead: waste tracking and the menu-engineering report.
