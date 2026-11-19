# Site Review Fixes (items 1–7, 19 Nov 2026) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the bugs found while walking through the running app on 19 Nov 2026: wrong Top-sellers total, the phantom "General" expense category, a meaningless profit percentage, a stuck invite page, two wrong lines of copy on the sign-in screen, and (new, needs the owner's OK) lists that don't refresh after a save or delete.

**Architecture:** Money totals stay in Postgres (`Agents.md` §2 rule 4), so items 1 and 2 are one new migration, `036_report_number_fixes.sql`, which replaces `dashboard_summary` and `expenses_filtered` and drops a column default. The rest are small front-end fixes. There are three branches from `working`, so each can be reviewed and merged separately.

**Tech Stack:** Next.js App Router + React, Supabase Postgres functions, `node --test` unit tests (`npm test`), scratch PostgreSQL 17 on localhost:5433 for migration tests.

**Spec:** the review findings in this session, summarised per task below (no separate spec file).

## What changed since the review list

| # | Finding | Status |
|---|---|---|
| 1 | Top sellers shows revenue **before** the sale discount (₱363 vs ₱351) | Confirmed in `027_view_costs_permission.sql:192` |
| 2 | Expenses list shows "General" for uncategorized expenses | **Root cause found:** `expenses.category` (old text column) has `default 'General'` (`004_expenses_and_receipts.sql:42`). The app never writes it, so *every* new expense gets "General". Confirmed live with a ₱1 test expense (deleted afterwards). The "Uncategorized" filter returns 0 matches. |
| 3 | "dgrr Custom" vs "Walk-in" | **Not a bug.** "Custom" is the item-type badge (a custom line item), "Walk-in" is the customer. Dropped. |
| 4 | "-34433.3% of sales" | Confirmed, `ProfitReport.tsx:20` |
| 5 | `/join` with no code loads forever | Confirmed, `app/join/page.tsx:21` |
| 6 | Create-account subtitle says "Sign in…" | Confirmed, `AuthScreens.tsx:78` |
| 7 | Sign-in password hint "At least 6 characters" | Confirmed, `AuthScreens.tsx:83` (and the empty-form error on line 65) |
| 8 *(new)* | Expenses list doesn't show a new or deleted expense until the page is reloaded | Confirmed live. `useBusinessTable` create/update/remove never bump `version` on the live path, so paged lists (`useServerList`) don't refresh. Likely also affects Customers, Suppliers, Employees, Projects and Appointments. **Needs the owner's OK** (not in items 1–7). |

## Global Constraints

- Branches from `working`, one per group below. Nothing merges into `main`. No `Co-Authored-By` or "Generated with Claude Code" lines in commits or PRs.
- Check the GitHub activity log before any pull or push (repo compromise, 13 and 17 Nov).
- Migration number **036** is reserved for this work (033/034 are on `analytics-033`, 035 is on `working`). Never edit an applied migration.
- Migrations: idempotent, `create or replace`, `set search_path`, keep existing `security invoker`/grants exactly; tested on scratch Postgres only, **never** run on the live project by us. The owner runs them.
- No change to existing data in migration 036 (`Agents.md` §1: touching existing data needs the owner's OK). The old `category` text stays in old rows; nothing reads it any more.
- Copy: plain English, `Design_System.md` tokens and components only.
- Skills: `ponytail` (smallest change) on every task; `migration` on Task 1; `surgical-patch` on Tasks 2–5; `verification-before-completion` before each branch is called done.
- Security.md rules touched: 4, 7, 14, 18 (Task 1: same RLS and permission checks, no string-built SQL, no extra fields returned); 28 (Task 4: friendly error text). Optimization.md: rule 10 (sums stay in SQL); no new queries are added anywhere.

## Review Focus

1. **A sale with a discount and several items**: each item's Top-sellers revenue is its share of the discount, and the items add up to the sale total (to the cent, within ₱0.01 rounding per line).
2. **A sale with subtotal 0** (free items only): no divide-by-zero; revenue is 0, not null. Use `nullif` + `coalesce`, as in `profit_report`.
3. **An old expense that has a real category in the old text column and a matching `category_id`**: still shows that category (`category_id` wins). Only the old text is ignored.
4. **Profit margin exactly -100% or smaller**: no absurd percentage; -99.9% still shows as a number.
5. **Lists after save or delete with a filter or search active**: the refreshed list keeps the filter and shows the change if it matches.

---

## Branch `fix/report-numbers` (items 1 and 2)

### Task 1: Migration 036 — Top sellers after discount, no more phantom "General"

**Files:**
- Create: `supabase/migrations/036_report_number_fixes.sql`
- Create: `supabase/tests/13_test_036_report_numbers.sql`
- Modify: `docs/PROGRESS_REPORT.md` (migrations-to-run list)

**Interfaces:**
- Produces: `public.dashboard_summary(uuid, date, date)` (same signature and return shape); `public.expenses_filtered(uuid, text, text, text, text, date, date)` (same signature).

- [ ] **Step 1: Write the failing SQL test** `13_test_036_report_numbers.sql`, in the style of `12_test_035_limits_prices.sql` (shop A, `\set ON_ERROR_STOP 1`, raise on failure, `ok:` notices):
  - sale of 3 × ₱121 custom item with ₱12 discount → `dashboard_summary(...)->'top_items'->0->>'revenue' = '351.00'`
  - sale with two items (₱100 + ₱300, discount ₱40) → revenues 90.00 and 270.00
  - sale with subtotal 0 → revenue `0.00`, no error
  - `insert into expenses (... no category, no category_id ...)` → `category is null`
  - expense with `category_id null, category 'General'` → returned by `list_expenses(p_category => 'none')`, and matched by `p_q => 'uncategorized'`, **not** by `p_q => 'general'`
  - expense with a real `category_id` → still excluded from `'none'`
- [ ] **Step 2: Run it on scratch Postgres and see it fail**
  Run: `psql -p 5433 -U postgres -d bizpilot_scratch -f supabase/tests/13_test_036_report_numbers.sql` (after `11_attack_tests.sql`)
  Expected: `FAIL ... revenue` (363.00)
- [ ] **Step 3: Write `036_report_number_fixes.sql`**
  - `alter table public.expenses alter column category drop default;`
  - `create or replace function public.dashboard_summary` copied from `027_view_costs_permission.sql:123-222` with only the `top_items` block changed: revenue = `round(sum(coalesce(i.line_total * s.amount / nullif(s.subtotal, 0), 0)), 2)`, ordered by the same expression (the formula `profit_report` already uses at 027:176).
  - `create or replace function public.expenses_filtered` copied from `030_list_pagination.sql:124-139`: `'none'` becomes `e.category_id is null`; the search text becomes `coalesce(c.name, 'Uncategorized')`.
  - Re-state the existing `revoke`/`grant` lines for both functions.
- [ ] **Step 4: Apply 036 twice on scratch, run tests 11, 12, 13**
  Expected: all `ok:`, no `FAIL`; re-applying 036 succeeds.
- [ ] **Step 5: Compare totals with independent SQL** (Agents.md §3): the sum of `top_items` revenue for a one-item-per-sale dataset = `sum(sales.amount)` to the cent, on `02_seed_big.sql` data.
- [ ] **Step 6: Commit** `fix: top sellers after discount, stop default "General" expense category (migration 036)`

### Task 2: Front end stops reading the old category text

**Files:**
- Modify: `lib/expenses.ts:8-10`, `lib/reports.ts:65`, `components/modules/Expenses.tsx:35`
- Create: `lib/expenses.test.ts`

**Interfaces:**
- Produces: `expenseCategory(e: Expense, cats: Category[]): string` (same signature, no longer falls back to `e.category`).

- [ ] **Step 1: Write the failing test** `expenseCategory({category_id: null, category: "General"}, [])` → `"Uncategorized"`; with `category_id: "c1"` and cats `[{id:"c1", name:"Rent"}]` → `"Rent"`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, got "General".
- [ ] **Step 3: Implement** by dropping the `e.category` fallback in `expenseCategory` and in `reports.ts:65` (use `expenseCategory` there instead of the copy). Demo filter `Expenses.tsx:35`: `'none'` means `!e.category_id`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` (via `node_modules/.bin/tsc`), `npm run build`. Expected: all pass.
- [ ] **Step 5: Check exports** with `grep -rn "\.category\b" lib components` (excluding `category_id`). There should be no reader of the old column left; the CSV and PDF exports use `category_name` or the category join.
- [ ] **Step 6: Commit** `fix: expenses show Uncategorized instead of the old "General" text`

### Task 3: Docs for the branch
- [ ] `Changelog.md` entry (what, why, verified where, how to undo: re-run 027 and 030 function bodies and `set default 'General'`); `docs/TEST_CHECKLIST.md` steps: run 036; Overview Top sellers = ₱351 for "dgrr"; the Offie Sups row says Uncategorized; the Uncategorized filter finds it; `PROJECT_ROADMAP.md` line. Run `graphify update .`. Commit.

---

## Branch `fix/small-ui-bugs` (items 4–7)

### Task 4: Profit percentage, invite page, sign-in copy

**Files:**
- Modify: `lib/profit.ts` (add `marginText`), `components/modules/ProfitReport.tsx:20`, `app/join/page.tsx:13-21`, `components/AuthScreens.tsx:65,78,83`
- Create: `lib/profit.test.ts`

**Interfaces:**
- Produces: `marginText(v: number | null): string` in `lib/profit.ts`

- [ ] **Step 1: Write the failing test** `marginText(null)` → `"—"`; `marginText(12.5)` → `"12.5%"`; `marginText(-99.9)` → `"-99.9%"`; `marginText(-100)` → `"loss equal to sales"`; `marginText(-34433.3)` → `"loss bigger than sales"`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, not defined.
- [ ] **Step 3: Implement** `marginText`; `ProfitReport.tsx` `pct` becomes `marginText` for the summary rows (lines 158, 160) and the item margin column (225). CSV and PDF keep the raw number.
- [ ] **Step 4: Invite page.** In `JoinFlow`, keep a `checked` flag set after reading the hash. If the hash is empty, don't call `savePendingInvite` or `previewInvite`; render the same card style as `app/share/page.tsx:66` with the title "This invite link is incomplete" and the text "Open the full link from your invite message, or ask the business owner to send a new one."
- [ ] **Step 5: Sign-in copy.** Subtitle: login keeps "Sign in to access your business workspace."; signup gets "Set up BizPilot for your business." Password placeholder: signup keeps "At least 6 characters"; login is empty. Empty-form error: login "Enter your email and password."; signup keeps the current text (the 6-character check only runs on signup).
- [ ] **Step 6: Run** `npm test`, tsc, `npm run build`; check in the browser at 360 px and desktop: `/join` (no hash) shows the message within 1 s; `/join#abc` still shows the sign-in notice; sign-in and sign-up copy are right; Reports shows "loss bigger than sales".
- [ ] **Step 7: Commit, then docs** (Changelog, TEST_CHECKLIST, roadmap, `graphify update .`). Commit.

---

## Branch `fix/list-refresh` (item 8, only if the owner approves)

### Task 5: Lists refresh after save and delete

**Files:**
- Modify: `lib/useBusinessTable.ts:104,121,139`

- [ ] **Step 1: Reproduce in the browser** (no unit-test harness for hooks): add a test expense → the list count stays the same until reload. Delete it again afterwards.
- [ ] **Step 2: Implement:** call `bump()` after `place(...)` in `create` and `update`, and after the `setRows` filter in `remove` (the `refetch` path already bumps through `reload`).
- [ ] **Step 3: Verify in the browser**, with a temporary record deleted right after, on Expenses (add, edit, delete), Customers (add, delete) and Suppliers (add, delete): each list updates within ~1 s without a reload, and also with a search filter active. Check that Overview totals still refresh after an expense save (`listVersion`, `workspace.tsx:359`).
- [ ] **Step 4:** tsc + build, Changelog / TEST_CHECKLIST / roadmap, `graphify update .`, commit.

---

## Not in this plan (from the review, for later)
Address-bar routes per tab, current tab scrolled into view on phones, "Forgot password?", favicon, branded 404.
