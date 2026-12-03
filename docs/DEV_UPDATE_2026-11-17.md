# Developer update — 17 Nov 2026

What changed on `working` between 13 and 16 Nov 2026, and what you need to know before your next piece of work. Full details and reasons are in [`Changelog.md`](../Changelog.md).

> **Since this was written (19 Nov 2026):** the CSV formula fix (§7) is done; the owner's checks 26–29 (§7) passed; migrations 033–035 are on live, so the next free number is **036**, not 033 (§6); and Kirk's 033/034 have a review to act on in [`docs/REVIEW_ANALYTICS_033_034.md`](REVIEW_ANALYTICS_033_034.md). The newest `Changelog.md` entries have the details.

---

## 1. Do this first

1. `git fetch` then `git checkout working` and `git pull`. `working` is at `83cc9b2` or later.
2. Run `npm ci`. Nothing new was added to `package.json`, but the merge touched many files.
3. **Do not run any migration on the live project.** 024–032 are already applied there and checked.
4. Make your next branch from the updated `working`. Your old branch (`kirky-dog`, `abib`) is fully merged; don't keep building on it.
5. Read the new rule files: [`Security.md`](../Security.md), [`Optimization.md`](../Optimization.md), and [`Agents.md`](../Agents.md) §10 (section 2 below).

---

## 2. New rule files (owner's decision, 16 Nov)

- **`Security.md` and `Optimization.md` at the root are now the owner's own rule files.** They replace BizPilot's old `Security.md` and `Performance.md`.
- **The old files moved to `docs/archive/`.** They're kept only for BizPilot-specific details: the exact security header, Edge Function checklist, upload limits, speed budgets and the test dataset.
- **Where they disagree, the root files win.** `Agents.md` §10 lists the exceptions. The main one: decimal quantities and centavo amounts are allowed, even though `Security.md` rule 34 says whole numbers.
- **Older docs and code comments** that say "Security.md §12" or "Performance.md §2.4" mean the archived files.
- **When planning a feature,** name the `Security.md` rule numbers it touches and the `Optimization.md` rules it must meet.
- **Run the attack tests** (15, in `Security.md`) on a test copy only, never on live.
- **Speed work** needs a measurement before and after.
- **[`Changelog.md`](../Changelog.md) is new.**
  - **Before you start:** read its Decisions and Mistakes tables and the newest entries.
  - **After every piece of work:** add an entry saying what changed, why, what was verified and how to undo it.
  - **`docs/PROGRESS_REPORT.md`** stays the short status summary for the owner.
- `PRD.md`, `Architecture.md`, `Design_System.md` and `Agents.md` are still BizPilot's own and still apply.

---

## 3. What was merged

### `kirky-dog` (migrations 024–030)
- **Per-person permission switches**, enforced by the database (024). A staff Overview called "My work".
- **"See cost prices and profit" switch (027).** Cost columns can no longer be read directly; costs come only from `cost_data` and `visible_item_costs`.
- **Change a member's role (028).**
- **Booking fix and recurring appointments (029).** The database side only; the screens come after launch.
- **Paging step 1 (030):** `list_sales`, `list_expenses` and `list_customers`.

### `abib` (new look)
- **Design system v2:** the Midnight Emerald palette, list rows instead of cards, 10 rows per page, skeleton loaders, a custom date picker, and dark mode.
- **`abib`'s `024_list_search.sql` was NOT merged.** Its `search_products` reads `products.cost_price`, which 027 hides. Product search would fail for everyone, and staff could guess hidden costs by searching amounts.
- **`abib`'s screens were kept, with `kirky-dog`'s rules put back in:** hidden costs, permission switches, and "(yours only)" labels.

---

## 4. Paging step 2: lists and totals now run in the database

### Migration 031 — the seven remaining lists
- **New database functions:** `list_products`, `list_suppliers`, `list_purchases`, `list_staff`, `list_projects`, `list_appointments`, and the shared check `list_guard`.
- **Screens that now page and search in the database:** Products & Services, Stock on hand, Suppliers, Purchases, Employees, Projects, Appointments.
- **Products never return or search cost prices.** The screens fill costs in from `productCost()` in the workspace, only for people allowed to see costs.
- **Faster read rule on three tables** (appointments, appointment_staff, staff_members): it now checks membership once per query instead of once per row. It means the same thing, and Appointments went from 506 ms to 34 ms per page on 30,000 rows. **If 016 or 021 is ever re-run, run 031 again afterwards,** or the slow rule comes back.

### Migration 032 — totals
- **New database functions:** `staff_performance`, `projects_overview`, `client_profitability`, `project_activity`, `my_sales_summary`, `export_activity`, and the helper `project_totals`.
- **Screens that now use them:**
  - Overview: the project tiles and "Top staff this month";
  - Services → Staff performance;
  - Projects → Profit by client, and each project's page;
  - My work;
  - Reports → Export, which fetches 1,000 rows at a time and shows progress.
- **The customer history page** pages through `list_sales` filtered by customer.

### Sign-in is lighter
- **No longer downloaded for signed-in users:** sales, expenses, purchases and sale credits. On a test business with 60,000 sales that's about 9 MB and 0.7 s saved.
- **Still downloaded,** up to 5,000 rows each: products, customers, employees, suppliers, categories, the receipts list, and with Services on, appointments and appointment staff. These feed pick lists and the calendar.
- **Appointments now download newest first,** so upcoming ones are never cut off.

### All of 030–032
- **They run as the signed-in person** (`SECURITY INVOKER`), so row-level security and every permission switch still apply.
- **Tested** on a local scratch database with every role, and totals match plain SQL to the centavo.
- **Applied to live and checked:** the code matches the tested code, and the Supabase security and performance checks show nothing new.

---

## 5. How the code works now (read before touching lists or totals)

| Need | Use | Don't |
|---|---|---|
| A paged, searchable list | `useServerList` + `searchPage("search_*", params, after)` from `lib/search-api.ts`, which maps each name to its `list_*` function | Filter `xxx.rows` from the workspace for signed-in users |
| A total (performance, project profit, My work, export) | `useInsight` + the `fetch*` helpers in `lib/insights.ts` (new) | Add up `sales.rows` / `expenses.rows`: they are **empty** for signed-in users now |
| A product's cost price | `productCost(id)` from the workspace | Select `cost_price` from `products`: it is not readable since 027 |
| Refresh a list after a save | Call the table's `reload()` as before; it bumps `version` even for tables that are no longer downloaded | Rely on `xxx.rows` changing |
| A record clicked in a list that may be older than the downloaded copy | Pass the clicked row as a fallback (see `PurchaseView`, `SaleDetailModal`, `ProjectPage`) | `xxx.rows.find(id)` with no fallback |
| Received / balance in the sale or purchase window | Add up the payments the window loads. A database trigger keeps `amount_paid` equal to the sum of payment rows | Trust the clicked list row after a payment |

**Demo mode** still keeps sample rows in memory and works offline. Every `useInsight` call has a `demo:` twin that computes from those rows. Keep it in step when you change a calculation.

**A new column on `products`, `sale_items` or `stock_movements`** needs `grant select (new_column) on <table> to authenticated`, or the app can't read it. That's because of 027's column-level grants.

---

## 6. Migrations

- **Next free number: 033.** Agree on it on `working` before you start. `abib` and `kirky-dog` both used 024 for different things.
- **Every migration must be safe to re-run.** `001_initial_schema.sql` is the one exception (a policy already exists); don't edit it.
- **Test on a scratch database before live.** The owner's PC has PostgreSQL 17 set up for this. The scripts are in `supabase/tests/`:
  - `00_supabase_stubs.sql`: stand-ins for Supabase's roles, `auth.uid()` and storage, so migrations run on plain Postgres. **Never run it on live.**
  - `01_smoke.sql`: a sign-in check.
  - `02_seed_big.sql`: a large test business with 60,000 sales, 20,000 purchases and 30,000 appointments, plus a second business for isolation checks.
  - `04_test_031_lists.sql` and `06_test_032_totals.sql`: role, total and isolation tests. Each check raises an error on failure.
  - `03`, `05`, `07`, `08`: speed measurements.
- **Order:**
  1. scratch test;
  2. the owner's OK;
  3. apply on live;
  4. check the Supabase security and performance advisors;
  5. merge the app code.

  Merging app code before its migration is live breaks screens for everyone on `working`.

---

## 7. Known gaps and open items

- **The owner hasn't done the signed-in live checks yet:** checklist sections 26–29 in `docs/TEST_CHECKLIST.md`.
- **Customer names in the Sales list come from the downloaded customer list,** capped at 5,000. A business with more customers will see some sales without a name. The fix is to return `customer_name` from `list_sales`, or to page the pick lists.
- **Security: CSV exports can carry spreadsheet formulas.** `csvCell` in Reports and the report screens doesn't neutralise cells that start with `=`, `+`, `-` or `@` (`Security.md` rule 16). Medium severity; it's a one-line fix, and it's not done yet.
- **Still on the slow per-row read rule:** `stock_movements`, `recipe_lines` and `unit_conversions`.
- **The project page lists the newest 200 sales and expenses** and says so; its totals include everything.
- **`Security.md` rules BizPilot doesn't meet yet** are listed in `Agents.md` §10: bot checks on sign-in forms, server-side protection against double-tapped saves, a full-history secret scan, and rate limits on database functions.
- **Lint isn't set up:** `next lint` asks to be configured. Type-check, build and `npm test` all pass.

---

## 8. Planning documents added

- **`docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md`** §8: the owner's answers on analytics, file import and the Overview.
- **`docs/POS_CONNECTION_SPEC.md`:** a build brief for connecting outside POS systems. Not started.

The roadmap's next steps after the owner's checks: Stage 2, analytics (projected sales, then stock run-out dates). Nothing starts until the owner says "Go".
