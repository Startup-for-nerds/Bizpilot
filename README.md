# BizPilot — Business Management & Reporting Prototype

A Next.js + Supabase starter for a multi-industry business management SaaS.

## Included in this prototype

- Professional responsive dashboard
- Supabase email/password authentication
- First-business onboarding with industry selection
- Multi-tenant business and membership foundation
- Products & services catalog (create, edit, delete, categories, search and filters)
- Customer profiles (create, edit, delete, search)
- Sales with multiple line items, line and sale discounts, customer link, paid / partially paid / unpaid status, and later payments
- Customer history, total spent and outstanding balance
- Expenses with real date, category, payment method, vendor, notes, search/filters, edit/delete, and recurrence setting (saved for later)
- Receipt photo/PDF upload for both sales and expenses (private storage, compressed on upload, up to 5 files per record)
- Reports tab: "Automated reports" (schedules, report history, generate now, notification preferences; email sending comes in Phase 0.4 step 2), "Who owes you" (accounts receivable aging: 0–30, 31–60, 61–90, over 90 days, by customer and by sale), Profit & loss (today / this week / this month, profit and loss statement, trend chart, profit per product or service, print and CSV) plus the CSV export of all activity
- Dashboard with period filter (7 days, 30 days, this/last month, this year, custom range), comparison with the previous period, outstanding payments, gross and net profit, top sellers and biggest expense categories. All numbers are calculated by the database, not downloaded and added up in the browser
- CSV export for business activity
- Supabase PostgreSQL schema and starter Row Level Security (RLS) policies
- Demo preview mode when Supabase credentials are not configured

## 1. Install the tools

Install:
- Node.js LTS: https://nodejs.org/
- Visual Studio Code: https://code.visualstudio.com/

Check Node and npm in a terminal:

```bash
node -v
npm -v
```

## 2. Extract and open the project

Extract `bizpilot-prototype.zip`, then open the `bizpilot-prototype` folder in VS Code.

Open the VS Code terminal (`Terminal > New Terminal`) and run:

```bash
npm install
npm run dev
```

Open http://localhost:3000.

If you have not connected Supabase yet, the dashboard runs in **Preview mode** with sample data. You can test the interface and add temporary sales/expense records in your browser session.

## 3. Create your Supabase project

1. Visit https://supabase.com/
2. Sign in and create a new project.
3. Choose a project name, database password, and region.
4. Wait for the database to finish provisioning.
5. Open **Project Settings > API** (or the API keys page).
6. Copy the Project URL and the publishable/anon key.

## 4. Create the database

Run the migrations in order (001, 002, 003, 004, then 005). Each one is a separate query in Supabase **SQL Editor** (paste the whole file, press Run):

1. `supabase/migrations/001_initial_schema.sql` (skip if you already ran the old `schema.sql`; it is identical).
2. `supabase/migrations/002_core_catalog_customers.sql` (adds categories, products, customers, the `create_business` function, and security fixes). Safe to re-run.

3. `supabase/migrations/003_sales_line_items.sql` (sales line items, payments, customer link, `create_sale` and `add_sale_payment` functions). Existing sales are converted automatically and treated as fully paid. Safe to re-run.

4. `supabase/migrations/004_expenses_and_receipts.sql` (expense upgrade, receipts table, private `receipts` storage bucket and its access rules). Existing expenses and their categories are converted automatically. Safe to re-run.

5. `supabase/migrations/005_dashboard_summary.sql` (the `dashboard_summary` function, supporting indexes, and a faster form of the read-access rules). Safe to re-run.
6. `supabase/migrations/006_profit_report.sql` (the `profit_report` function: profit and loss, trend and profit per item). Safe to re-run.
7. `supabase/migrations/007_receivables_aging.sql` (the `receivables_aging` function: who owes you, grouped by age). Safe to re-run.
8. `supabase/migrations/008_sales_expense_reports.sql` (the `sales_report` and `expense_report` functions). Safe to re-run.
9. `supabase/migrations/009_cash_flow.sql` (the `cash_flow` function: money in vs money out). Safe to re-run.
10. `supabase/migrations/010_report_schedules.sql` (report schedules, report history, notification preferences; Phase 0.4 step 1). Safe to re-run.
11. `supabase/migrations/011_report_delivery.sql` (server functions for scheduled emails; Phase 0.4 step 2). Then follow `docs/EMAIL_SETUP.md` to deploy the email function and switch on the timer.
12. `supabase/migrations/012_retail_inventory.sql` (optional modules and Retail inventory: stock tracking, suppliers, stock history; Phase 0.5 step 1). After running it, open Settings to turn the Inventory module on (Retail and Wholesale businesses created afterwards get it on by default).
13. `supabase/migrations/013_purchases.sql` (supplier purchases with payments; supplier payments appear as money out in Cash flow; Phase 0.5 step 2). Needs 012 first.
14. `supabase/migrations/014_menu_recipes.sql` (Menu & recipes: dishes, cost per serving, food cost %; Phase 0.5 step 3a). Then Settings → turn on the Menu module.
15. `supabase/migrations/015_recipe_units_ingredient_stock.sql` (recipe units like cups and tbsp, conversion to the stock unit, ingredients deducted when a dish is sold; Phase 0.5 step 3b). Needs 014.
16. `supabase/migrations/016_services_staff_appointments.sql` (Services module: staff, appointments/jobs, staff on sales, staff performance; Phase 0.5 step 4). Needs 015.
17. `supabase/migrations/017_employees_units_duration.sql` (Employees for every industry with employment status and private details, service usual duration, hourly pricing of appointments). Needs 016.
18. `supabase/migrations/018_commissions.sql` (employee commission %, optional per-service rates, commission report). Needs 017.
19. `supabase/migrations/019_audit_log.sql` (audit log: deletes, team and role changes, employee status and commission-rate changes, module changes and stock adjustments are recorded automatically; owners and admins can read it; security foundation). Needs 018.
20. `supabase/migrations/020_projects.sql` (Projects module: projects, client billing, project expenses, profit per project and client; Phase 0.5 step 5). Needs 018.
21. `supabase/migrations/021_multi_employee_evaluations.sql` (several employees per appointment, employee-to-login link, confidential evaluations with a private storage bucket and expiring share links; Phase 0.5 build C). Needs 020. It replaces the `save_appointment` function, so run it before using this version of the app.
22. `supabase/migrations/022_pins_access_log_invites_split.sql` (Build D1: 6-digit PIN on evaluation links, evaluation access log, member invite links and team list, revenue/commission split between employees). Needs 021. Client links made before this migration are switched off; make new ones.
23. `supabase/migrations/023_evaluation_files_via_edge_function.sql` (client links open evaluation files only through the `open-shared-evaluation` Edge Function; the storage bucket is staff-only). Needs 022. **Deploy the Edge Function first** (see `docs/PROGRESS_REPORT.md`, "Your next steps").
24. `supabase/migrations/024_member_permissions.sql` (Build D2: per-person permission switches enforced by the database, "My work" Overview, permission changes in the audit log). Needs 023. If you ever re-run an older migration, run 024 again afterwards.
25. `supabase/migrations/025_visitor_headers_in_access_log.sql` (the evaluation access log reads the visitor's IP and browser from the headers the `open-shared-evaluation` Edge Function now sends). Needs 022. **Redeploy the `open-shared-evaluation` Edge Function too**: its old version failed every PIN check ("This link does not work").
26. `supabase/migrations/026_function_hardening.sql` (security advisor clean-up: internal trigger functions can no longer be called through the API, and every function pins its search path; no behaviour or data changes). Needs 025. If you ever re-run an older migration, run 026 again afterwards.
27. `supabase/migrations/027_view_costs_permission.sql` (Build E: the tenth permission, "See cost prices and profit"; cost columns can no longer be read directly, costs come only through permission-checked functions). Needs 026. **Run it together with this version of the app**: older copies of the app read the cost columns directly and will show errors on Products and Stock history.
28. `supabase/migrations/028_change_member_role.sql` (Build E: owner or admin changes a member's role; switches reset to the new role's template; audit-logged). Needs 027.
29. `supabase/migrations/029_recurring_appointments.sql` (fixes "division by zero" when booking an appointment with no employee; adds the database side of recurring appointments, whose screens come after launch). Needs 028.
30. `supabase/migrations/030_list_pagination.sql` (paging step 1: Sales, Expenses and Customers load 50 at a time, with search, filters and totals done by the database over every matching record). Needs 029. The app still works without it (it falls back to the old way), so it can be run before or after updating the app.

If you ever ran the stray `004_expenses_upgrade.sql`, also run `004b_repair_expense_recurrence.sql` (see `supabase/_superseded/README.txt`).

Confirm that `categories`, `products`, `customers`, `sale_items`, `sale_payments` and `attachments` appear in Table Editor, and that **Storage** shows a private bucket named `receipts`.

Migration files are the source of truth from now on; `supabase/schema.sql` is kept only for backward compatibility.

The schema enables Row Level Security. Do not disable RLS to make the app work.

## 5. Connect Next.js to Supabase

1. In the project root, duplicate `.env.local.example`.
2. Rename the copy to `.env.local`.
3. Add your actual Supabase project URL and anon/publishable key:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

4. Save the file.
5. Stop the dev server with `Ctrl + C`.
6. Restart it:

```bash
npm run dev
```

Never put the Supabase `service_role` secret in a `NEXT_PUBLIC_` variable or in browser code.

## 6. Test the application

1. Open http://localhost:3000.
2. Create an account using an email and password.
3. If Supabase email confirmation is enabled, confirm your email first.
4. Sign in.
5. Create a business workspace and select an industry.
6. Add a sales transaction.
7. Add an expense.
8. Check the dashboard totals.
9. Open Reports and export the CSV file.
10. Sign out and sign back in to confirm that records persist.

## 7. Demo mode vs connected mode

- Without Supabase credentials the app runs in **Preview mode**: sample data, changes are kept in memory only and vanish on refresh.
- With Supabase configured, signed-in users only ever see their own business data from the database. Sample data is never shown.
- Dashboard totals cover up to the 5,000 most recent sales and 5,000 most recent expenses. Server-side aggregation and date filters arrive in Phase 0.3.
- **Net profit (estimate)** = sales − cost of goods sold − expenses. Do not also enter product purchases as expenses, or their cost is counted twice.
- Sales are written only through database functions, so totals, discounts and payments cannot disagree. Totals are recomputed on the server. Sales cannot be edited; to correct one, an owner/admin/manager deletes it and re-enters it. Selling an item does not change stock yet (inventory is Phase 0.5).
- Dashboard definitions: **Sales (revenue)** = sale totals by sale date in the chosen period. **Cash received** = payments by payment date. **Outstanding** = unpaid balance of all sales as of today. **Expenses** = expenses by expense date. **Cost of goods sold** = quantity × cost price of sold products (copied onto each sale item at sale time; services and custom lines cost 0). **Gross profit** = sales − cost of goods. **Net profit** = gross profit − expenses. If some product sales have no cost price, a warning shows the coverage percentage because profit is then overstated.
- Accounting terms: revenue by sale date; cash received by payment date; outstanding = revenue − cash received; profit as defined above.
- Receipts: files live in the private `receipts` bucket under `<business_id>/...`; only members of that business can open them (via temporary links). Photos are shrunk to about 1600 px before upload; PDFs must be under 5 MB. Deleting a sale or expense also deletes its files. Staff can remove receipts they uploaded; owners/admins/managers can remove any.
- Recurring expenses are only **saved** with a next due date; nothing is created automatically until scheduled jobs exist (Phase 0.4).
- PDF download is on every report tab and in the saved-report viewer (amounts print as "PHP 1,234.50" because PDF fonts lack the peso sign). Scheduled email delivery is built but paused; AI insights are not built yet. See `PROJECT_ROADMAP.md`.

## 8. Project structure

```
app/page.tsx                 Routes between login, business setup, error and the app
components/AppShell.tsx      Sidebar, header, section switching
components/AuthScreens.tsx   Login, sign-up, business setup, full-screen states
components/modules/          Dashboard, Sales, Expenses, Products, Customers, Reports
components/Receipts.tsx      Receipt picker, thumbnails, paperclip badge
lib/receipts.ts              File validation and image compression
components/ui.tsx            Modal, forms, empty/loading/error states
lib/workspace.tsx            Auth + current business + shared data (context)
lib/useBusinessTable.ts      Generic load/create/update/delete for a business table
lib/demo-data.ts             Preview-mode sample data only
supabase/migrations/         Database changes, run in order
```

## 9. Next steps

See `PROJECT_ROADMAP.md`.

## Important production notes

This is a learning/prototype starter, not a production-ready accounting or ERP platform. Before using real customer financial data, review RLS policies, role permissions, validation, audit trails, backups, and privacy requirements. The starter policies grant all business members basic record access; refine permissions before onboarding paying customers.

## Planned (not built yet)
- Historical data migration from Excel/CSV/Google Sheets: see `docs/HISTORICAL_DATA_MIGRATION.md`.

## Testing
Full manual test list: `docs/TEST_CHECKLIST.md`. Phase 0.4 plan: `docs/PHASE_0_4_AUTOMATED_REPORTING.md`.

## Checks and deploying

**CI** (`.github/workflows/ci.yml`) runs on every push and pull request; no secrets are stored in GitHub.
- `app`: tamper check (`node scripts/tamper-check.mjs`, also run it yourself before any pull), type check, `npm test`, build, secret scan (gitleaks), `npm audit` (critical).
- `database`: every migration from scratch on Postgres 17, then the security suites (`bash scripts/ci-db.sh`; locally, point `PGHOST`/`PGPORT`/`PGUSER` at a scratch server, never the live project).

CI shows red or green but cannot block a merge on the free GitHub plan, so only merge when it is green.

**Website:** Vercel's GitHub connection. `main` is the live site; every other branch gets a preview link that only the Vercel team can open. `vercel.json` sets the framework (Next.js) and the region (Singapore). Vercel needs two environment variables: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

**Releasing:**
1. Work on a branch from `working`; CI green.
2. Merge into `working`; CI green; check the preview link.
3. If the release has a new migration, apply it to the live project first (after its scratch tests).
4. Merge `working` into `main`; Vercel publishes it in about two minutes.
5. Check the live site. If something is wrong: Vercel → Deployments → the previous one → **Instant Rollback** (the database is not touched).
6. Changed Edge Functions: `supabase functions deploy <name>`, by hand.
