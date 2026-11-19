# Analytics build brief — Stage 2

_For Kirk (Krkyao-IT). Written 18 Nov 2026 from `working` at `af32de2`. This is the full list of analytics to build for launch, in order, with what each one does, where its data comes from, and how to check it._

**Nothing here is approved to code yet.** The owner's rule still applies: plan first, start when the owner says "Go". Each step goes on its own branch made from `working`.

---

## 0. Before you start

1. **Update and check your copy.**
   - Run `git fetch`, then `git checkout working`, then `git pull`. You should be at `af32de2` or later.
   - Before running `npm`, confirm none of the malware files are there: no `init` file, no `.vscode/tasks.json`, and no very long line in `postcss.config.js`. The repo was attacked twice (13 and 17 Nov).
2. **Read these, in this order:**
   - `Agents.md`, especially §3 (migrations), §7 (definition of done) and §10 (rule files)
   - `Security.md` and `Optimization.md`, the owner's rule files
   - the Decisions table in `Changelog.md`
   - `docs/DEV_UPDATE_2026-11-17.md` §4–§6: how lists and totals work now
   - `PROJECT_ROADMAP.md` Stage 2
3. **Agree the migration number with the owner before writing SQL.** The next free number is **033**. Each step below that needs a migration takes the next free number at the time.
4. **Name a branch per step,** for example `analytics-0-groundwork` or `analytics-1-projected-sales`.

---

## 1. What is already decided

| Decision | Source |
|---|---|
| Analytics is the product. Launch focus is **retail shops and restaurants/cafes**; service and agency analytics wait until after launch | `Changelog.md` D-01, roadmap |
| A forecast shows **"Not enough data yet"** instead of a number when history is thin. Projected sales: at least **4 weeks** of history and at least **3** past occurrences of the weekday being projected. Stock run-out: at least **14 days** of sales for that item | D-04 |
| Forecasts appear in two places: **cards on the Overview** and a new **Insights tab** | D-05 |
| A **time-of-sale field** may be added to sales (needed for busiest hours) | D-05, notes §8 answer 7 |
| A new business sees a **blank Overview**; each section appears once the business has data for it. No sample data, no prompt cards | D-08 |
| Anything showing cost, profit or stock value reads costs **only** through the migration 027 functions | Roadmap Stage 2 |
| Money logic, totals and forecasts are worked out **in the database**, not in React | `Agents.md` §2, `Optimization.md` rule 10 |

---

## 2. What to build, in order

| Step | What | For | Needs a migration | Depends on |
|---|---|---|---|---|
| 0 | Groundwork: Insights tab, "Not enough data yet" block, time-of-sale field | Both | Yes (time of sale) | — |
| 1 | **Projected sales** | Both | Yes | 0 |
| 2 | **Days of stock left and run-out dates** (products and ingredients) | Both | Yes | 0 |
| 3 | **Fast and slow movers**, trend per item | Both | Yes | 0 |
| 4 | **Reorder suggestions; slow and dead stock** | Retail | Yes | 2, 3 |
| 5 | **Menu engineering; food cost trend** | Restaurants | Yes | 3 |
| 6 | **Busiest days and hours** | Both | Yes | 0 (time of sale) |
| Later | Projected cash flow; who is likely to pay late | Both | — | Don't start |
| After launch | Services: staff utilisation, busiest slots, cancellations, repeat clients. Agencies: budget against progress, profit trend per client and project | — | — | Don't start |

Steps 1 and 2 are the ones to demo first. One step per branch and per pull request, so each one can be tested and approved on its own.

---

## 3. Rules that apply to every step

### Who can see what

The app already has ten permission switches (`lib/permissions.ts`, enforced in the database by migrations 024 and 027). Analytics must follow them. The owner confirmed these on 19 Nov 2026 (question 1 in §6):

| Part | Shown to | Why |
|---|---|---|
| Insights tab | People with **See reports** (`view_reports`), same as the Reports tab | Analytics is a kind of report |
| Anything built from sales (projected sales, movers, busiest hours) | Also needs **See all sales** (`view_all_sales`) | Without it, row-level security only returns the person's own sales, so the forecast would quietly cover part of the business. Refuse with a plain message instead |
| Stock quantities, days left, run-out dates | Inventory module on | Quantities aren't secret; staff already see stock on hand |
| Anything in ₱ that comes from cost: profit, margins, stock value, reorder cost, food cost | Also needs **See cost prices and profit** (`view_costs`) | Migration 027. If the switch is off, show everything else and leave the cost parts out. Never show an error |
| Overview cards | Only on the full Overview (`Dashboard.tsx`), which already needs `view_all_sales`. The staff "My work" Overview gets none | Matches today's Overview |

Owners and admins always pass every switch. `has_perm()` already handles that.

### Database functions

- **One function per analytic,** with names like `forecast_sales` or `stock_runout`. They're suggestions; any clear name works.
- **Run as the signed-in person** (`SECURITY INVOKER`), like migrations 030–032, so row-level security applies. At the top of each function:
  - refuse if no one is signed in;
  - check membership with `is_business_member(p_business_id)`;
  - check the switches above with `has_perm(p_business_id, '<key>')`.
- **Costs can't be selected directly.** `products.cost_price`, `sale_items.unit_cost` and `stock_movements.unit_cost` are blocked for signed-in users since 027. Use:
  - `visible_item_costs(p_business_id, p_from, p_to)` for each sale line's cost snapshot. It returns nothing when costs are hidden.
  - `cost_data(p_business_id)` for current product costs. It returns `{"hidden": true}` when costs are hidden.
  - `can_view_costs(p_business_id)` to decide whether to include cost fields at all.
- **Check every parameter:**
  - dates not null;
  - `p_to >= p_from`;
  - a maximum range (`dashboard_summary` allows up to 10 years);
  - forecast horizons between 1 and 31 days.

  (`Security.md` rules 15/26, 34.)
- **Return only the fields the screen uses** (rule 18).
- **"Today" is Manila's date:** `(now() at time zone 'Asia/Manila')::date`. Don't use `current_date`, which is UTC on Supabase: between midnight and 8 am Manila it is still yesterday.
- **A sale's value is `sales.amount`,** the total after the sale-level discount. That matches "Sales" on the Overview.
  - For one item's share of a sale, use `line_total * s.amount / nullif(s.subtotal, 0)`, as `dashboard_summary` and `profit_report` do in 027.
  - Lines whose `product_id` is null (custom lines, or a deleted product) can't be tracked per item. Leave them out of per-item analytics and say so on screen when they add up to a lot.
- **Migrations are safe to re-run:** `create or replace`, `if not exists`, guarded backfills. Never edit an applied migration.
- **Grant `execute` to `authenticated`** and revoke it from `public` and `anon`.
- **A new column on `products`, `sale_items` or `stock_movements`** also needs `grant select (column) on <table> to authenticated` (027's column grants).
- **`stock_movements` still uses the slow per-row read rule** (DEV_UPDATE §7). If step 2 is slow on the large test business, give it the once-per-query form that 031 gave appointments (`Changelog.md` D-12), and measure before and after.

### Screens

- **Insights tab:**
  - Add "Insights" to `navFor` in `components/AppShell.tsx` and show it when `can("view_reports")`.
  - Load it on demand like the other screens.
  - One section per analytic. A section only appears when the business has the data it needs (D-08) and the module it belongs to is on (`hasModule`). For example, menu engineering appears only with the Menu module.
- **Data loading:** follow the pattern in `lib/insights.ts`: one `fetch*` helper per function, loaded with `useInsight`. Each needs a **demo twin** that computes the same thing from the sample rows, so demo mode keeps working (DEV_UPDATE §5). Keep the twin and the SQL in step.
- **Charts:** use `recharts`, which is already installed and loaded on demand. **No new packages** without the owner's approval (`Agents.md` §5).
- **"Not enough data yet" block:** one shared component. It says what's missing in plain words, for example "Projected sales start after 4 weeks of sales. About 9 more days." It's not an error and not an empty state.
- **Every section has three states:** loading (skeletons that keep their size), error (plain words) and "not enough data yet".
- **Check at 360 px wide,** and in light and dark mode (`Design_System.md`).
- **Every number says what it is based on,** for example "Based on the last 8 weeks". A forecast never looks more exact than it is: show whole pesos and whole days.
- **Demo data:** the sample data in demo mode may have less than 4 weeks of history. If so, extend it to about 8 weeks so each feature can be shown in demo mode. Also check the QA switch in demo mode (`?data=empty`, `?data=one`, `?data=worst`, `?data=huge`).

---

## 4. The analytics, one by one

### Step 0 — Groundwork

**Insights tab and the "Not enough data yet" block:** as described in §3.

**Time-of-sale field** (owner approved, notes §8 answer 7). Sales only have a date (`sale_date`); busiest hours needs a time, and so will POS imports later.

- **New column:** `sales.sold_at timestamptz`, which may be empty.
- **Filling it for new sales:**
  - When a sale is recorded for today in Manila and no time is given, set it to `now()`.
  - When the sale is back-dated, leave it empty, because the time isn't known.
  - A `before insert` trigger does this without changing `create_sale`.
- **Filling existing sales:** set `sold_at = created_at` only where `sale_date = (created_at at time zone 'Asia/Manila')::date`, meaning the sale was entered on the day it happened. Leave the rest empty.
- **Later:** imported sales (Stage 3) will set it from the other system's time.
- **Index:** add one on `(business_id, sold_at)` only if step 6 measures slow without it.

### Step 1 — Projected sales

**Question it answers:** "How much will I sell this week, and this month?"

**Where:**
- **Overview card:** "Projected sales, next 7 days", plus "This month so far + projected rest of month".
- **Insights:** a chart of the last 8 weeks actual and the next 14 days projected, with a day-by-day list.

**Data:** daily totals of `sales.amount` by `sale_date`.
- Count every day since the business's first sale. A day with no sales counts as ₱0, so a shop closed on Sundays gets a ₱0 Sunday.
- Ignore sales dated after today.

**Method (version 1, simple and explainable):**
1. **Base:** for each future day, take the average of the same weekday over the last 8 weeks, or fewer if fewer exist.
2. **Trend:** multiply by sales in the last 28 days ÷ sales in the 28 days before, limited to between 0.7 and 1.3. If there isn't a full previous 28 days, use 1 (no trend).
3. **Month:** this month's actual so far plus the projected remaining days.
4. **Range (optional):** a "usual range" per day, from the lowest to highest of the same weekday's values over the last 8 weeks.
5. **How accurate it usually is:**
   - Run the same method on each of the last 4 full weeks, as if standing at the start of that week.
   - Compare with what was actually sold, and show "usually within ±X%", the average absolute error across those weeks.
   - Show it only once 4 full weeks have been checked.
   - This is also the best test that the method works.

**Not enough data yet:**
- If the first sale was less than 28 days ago, show the whole card as not enough data, with the number of days to go.
- A weekday with fewer than 3 past occurrences is not projected. Show it as "—".

**Permissions:** `view_reports` + `view_all_sales` (the Overview card already sits behind `view_all_sales`). No costs involved.

**Suggested function:** `forecast_sales(p_business_id uuid, p_days int default 14)`. It returns:
- the history used: days counted and first sale date;
- the trend factor;
- one row per projected day: date, weekday, projected amount, low, high, or null when there's not enough data;
- the month figure;
- the accuracy figure, or null.

**Tests:**
- **Exact values:** a business with exactly 27 vs 28 days of history; a weekday seen only twice; a business closed one weekday; a sudden jump in sales (the trend limit applies).
- **Matches plain SQL:** the projection matches a hand-written SQL calculation on the large test business (`supabase/tests/02_seed_big.sql`).

### Step 2 — Days of stock left and run-out dates

**Question it answers:** "When will I run out, and of what?" For example, "You'll run out of patties on Thursday."

**Where:**
- **Overview card:** "Running out soon", the items that run out within 7 days, soonest first.
- **Insights:** the full list of tracked items: stock on hand, average use per day, days left, run-out date.

**Data:** `stock_movements` for products with `track_stock`.
- **Daily use over the last 28 days:**
  - add up the stock taken out by `sale` and `recipe_use` movements (stored as negative quantities);
  - subtract `sale_return` movements (stock put back);
  - divide by 28, or by the days since the item's first use if that is shorter.
- **Ingredients are already covered:** selling a dish writes `recipe_use` movements for its ingredients (migration 015). So the same calculation gives ingredient run-out dates with no extra work, as long as the dish itself isn't stock-tracked.
- **Not counted as use for now:** `damaged` and `adjustment` movements. Waste tracking is a separate Stage 4 item (owner's answer to question 5 in §6).

**Calculation:**
- Days left = `stock_qty ÷ daily use`.
- Run-out date = today (Manila) + whole days left.

**Special cases:**
- **No use in 28 days:** "Not selling" (no run-out date).
- **Stock at 0 or below:** "Out of stock now". Stock can go negative; migration 012 allows it and warns.
- **Below the reorder level:** keep the existing "low stock" label too. This doesn't replace it.

**Not enough data yet:** fewer than 14 days since the item's first `sale` or `recipe_use` movement.

**Permissions:** quantities only, so no cost switch. Shown in Insights (`view_reports`) and on the Overview card. Leave out stock value here; that belongs to step 4 under `view_costs`.

**Suggested function:** `stock_runout(p_business_id uuid)`. It returns one row per tracked item:
- product id, name and unit;
- stock on hand and use per day;
- days left and run-out date;
- status: not selling, out now, or not enough data.

**Speed:** this reads `stock_movements`, which is on the slow read rule (see §3). Measure it on the large test business.

### Step 3 — Fast and slow movers, trend per item

**Question it answers:** "What sells, what doesn't, and what's changing?"

**Where:** Insights, as two short lists (fastest 10 and slowest 10) plus a searchable full list. A small "Top movers" card on the Overview is optional; the Overview already has "Top sellers".

**Data:** `sale_items` joined to `sales` for the last 28 days and the 28 days before. Per product:
- units sold;
- net sales, using each line's share of the sale (see §3);
- number of sales it appeared in.

**Trend:** the change in units from the previous 28 days to the last 28 days.
- Show it only when the previous period had at least 5 units, so one extra sale doesn't show as "+400%".
- Otherwise label the item "New" or "Too few sales to compare".

**Slow movers:** active products with at least one sale in the last 28 days, ranked from the fewest units.

**Permissions:** `view_reports` + `view_all_sales`. If profit per item is added, it also needs `view_costs`, read via `visible_item_costs`.

**Suggested function:** `item_movers(p_business_id uuid, p_from date, p_to date)`. The previous period is the same number of days immediately before `p_from`.

### Step 4 — Reorder suggestions; slow and dead stock (retail)

**Question it answers:** "What should I buy, how much, and what's just sitting there?"

**Where:** Insights, under "Restock" and "Stock that isn't moving". Inventory module only.

**Reorder suggestion** (uses step 2):
- Suggested quantity = daily use × (supplier lead time + days of cover) − stock on hand, rounded up. Show it only when the result is above 0.
- Defaults: 3 days of lead time and 7 days of cover. Fixed for now; a per-business setting comes later (owner's answer to question 3 in §6).
- With `view_costs`: an estimated cost, using the current product cost from `cost_data`.

**Dead stock:** tracked, active products with stock above 0 and no sale in the last 30 days, where the product is older than 30 days.

**Slow stock:** stock on hand would last more than 60 days at the current rate of use.

**Stock value tied up:** the ₱ value of dead and slow stock, only with `view_costs`.

**Suggested function:** extend `stock_runout`, or add `stock_health(p_business_id uuid)`. Reuse step 2's calculation; don't copy it.

### Step 5 — Menu engineering; food cost trend (restaurants)

**Question it answers:** "Which dishes earn their place on the menu?"

**Where:** Insights, Menu module only.

**Menu engineering** (the usual popularity × profit grid):
- **Period:** the last 30 days by default, with a date range to change it.
- **Dishes counted:** products with `is_dish` sold in the period. Active dishes with 0 sales are listed too, as "No sales in this period" with the Dogs (owner's answer to question 4 in §6).
- **Popularity:** a dish's share of all dish servings sold. It's "popular" when its share is at least 70% of an equal share. With 10 dishes, an equal share is 10%, so popular means 7% or more.
- **Profit:** average profit per serving = (net sales − cost) ÷ servings, using each sale line's own cost snapshot from `visible_item_costs`. It's "high profit" when it's at least the average across all dishes, weighted by servings.
- **The four groups, each with one plain action:**

  | Group | Popular? | High profit? | Suggested action |
  |---|---|---|---|
  | Stars | Yes | Yes | keep and feature |
  | Plowhorses | Yes | No | raise the price or cut the cost |
  | Puzzles | No | Yes | promote or rename |
  | Dogs | No | No | consider removing |

- **Dishes with no cost** go in a separate list ("Cost unknown"). They can't be placed on the grid.

**Food cost trend:**
- Weekly food cost % = cost of dish lines ÷ net sales of dish lines, for the last 12 weeks.
- Show it against the Healthy / Watch / High rating the Menu tab already uses.

**Permissions:** the Menu tab already requires `view_costs`, and this whole section does too, plus `view_reports` and `view_all_sales`.

**Suggested functions:** `menu_engineering(p_business_id uuid, p_from date, p_to date)` and `food_cost_trend(p_business_id uuid, p_weeks int default 12)`.

### Step 6 — Busiest days and hours

**Question it answers:** "When should I have more staff and more prep ready?"

**Where:** Insights.

**Busiest days:**
- Average sales and number of sales per weekday over the last 8 weeks, from `sale_date`.
- This works from day one of step 0 and needs the same 4 weeks as step 1.

**Busiest hours:**
- A weekday × hour grid of average number of sales and average ₱ per slot, from `sold_at` in Manila time.
- Count only sales that have a time.
- Show it only once there are at least 4 weeks of sales with a time.
- Until then, show the days part with "Hours start once 4 weeks of sales have a time recorded."

**Permissions:** `view_reports` + `view_all_sales`.

**Suggested function:** `sales_heatmap(p_business_id uuid, p_from date, p_to date)`.

### Later (don't start)

- **Projected cash flow:** expected money in from unpaid sales by age, plus the cash share of projected sales; minus average expenses and supplier bills due.
- **Who is likely to pay late:** each customer's past days-to-pay.

These depend on payment terms, which don't exist yet ("overdue" counts from the sale date). They need a design first.

---

## 5. Testing and "done"

For every step, the `Agents.md` §7 checklist. In short:

1. **Scratch database first** (PostgreSQL 17 on the owner's PC, scripts in `supabase/tests/`). Add a test file per step, for example `09_test_033_forecast.sql`. Each check raises an error when it fails, like `06_test_032_totals.sql`. Cover:
   - **Every role:** owner, admin, manager, staff with each relevant switch on and off, a member of another business, and signed out. A refused call must say why in plain words.
   - **Isolation:** business A never sees business B's numbers.
   - **Exact values:** numbers match an independent plain-SQL calculation, to the centavo for money.
   - **Thin data:** every "not enough data yet" boundary, one day on each side.
   - **Costs hidden:** with `view_costs` off, no cost, profit, margin or stock value comes back, and nothing errors.
2. **Speed:** measure each new function with `EXPLAIN ANALYZE` on the large test business (60,000 sales), before and after any index. Record both numbers in `Changelog.md` as a Speed entry (`Optimization.md` rule 6). The Insights tab must still meet the page-speed targets (rule 7).
3. **Screens:** run them in demo mode (with the `?data=` QA switch), mobile and desktop, light and dark. Check the loading, error and "not enough data yet" states.
4. **Order of release:**
   1. scratch test;
   2. the owner's OK;
   3. the owner applies the migration on live;
   4. check the Supabase security and performance advisors;
   5. merge the screens.

   Merging screens before their migration is live breaks them for everyone (DEV_UPDATE §6). **Never run anything on the live project yourself.**
5. **Docs:**
   - a `Changelog.md` entry: what changed, why, what was verified, how to undo it;
   - the roadmap Stage 2 row marked ✅ / 🟡 with what was verified;
   - `docs/PROGRESS_REPORT.md`;
   - owner test steps in `docs/TEST_CHECKLIST.md`.
6. **Rules to name in each pull request:**
   - `Security.md` rules 4, 6/24, 7, 14, 15/26, 18, 23 and 28, plus 34 for parameters.
   - `Optimization.md` rules 1, 2, 6, 8, 9, 10, 13 and 23.
   - Rate limits on database functions (rule 12) are a known open gap (`Agents.md` §10). Don't solve it here.

---

## 6. Questions for the owner: answered 19 Nov 2026

The owner accepted all six suggested answers (19 Nov 2026, decision D-13 in `Changelog.md`).

| # | Question | Owner's answer |
|---|---|---|
| 1 | Who sees Insights? | `view_reports` for the tab; sales-based parts also need `view_all_sales`; cost parts need `view_costs` (§3) |
| 2 | Should staff without "See all sales" get any forecast (for example their own sales)? | No, not for launch: refuse with a plain message |
| 3 | Reorder: lead time and days of cover, as settings? Per business or per supplier? | Fixed 3 + 7 days at first; a per-business setting later |
| 4 | Menu engineering: count active dishes with 0 sales in the period? | Yes, listed as "No sales in this period" and placed with the Dogs |
| 5 | Should damaged stock count as "use" for run-out dates? | No, until waste tracking (Stage 4) is decided |
| 6 | Should the Overview's coming show/hide switches (Stage 4) cover the new forecast cards? | Yes, each card is its own section |

---

## 7. Where things are

| What | Where |
|---|---|
| Cost and permission functions | `supabase/migrations/027_view_costs_permission.sql` (`can_view_costs`, `cost_data`, `visible_item_costs`, `dashboard_summary`, `profit_report`); `024_member_permissions.sql` (`has_perm`, the switches) |
| Sales and line tables | `003_sales_line_items.sql` (`sales.amount`, `subtotal`, `sale_date`; `sale_items.line_total`) |
| Stock and recipes | `012_retail_inventory.sql` (`products.track_stock`, `stock_qty`, `reorder_level`, `stock_movements`); `014_menu_recipes.sql` (`is_dish`, `recipe_yield`, `recipe_lines`); `015` (`recipe_use` movements, unit conversions) |
| Database totals pattern to copy | `032_totals_in_database.sql`, `lib/insights.ts` (`useInsight`, `fetch*`) |
| Screens | `components/AppShell.tsx` (`navFor`, `can(...)`), `components/modules/Dashboard.tsx` (Overview), `lib/modules.ts` |
| Tests and test data | `supabase/tests/` (`00_supabase_stubs.sql` is never run on live) |
| Background and the owner's answers | `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §2.2 and §8 |
