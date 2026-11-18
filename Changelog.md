# Changelog.md — Everything That Changed, and Why

**Read this when:** starting a session (the latest entries), before changing something that was changed before, and whenever the owner asks what was done or wants to revisit a decision or a mistake.

**Write to this after every piece of work,** in the same turn as the work itself. A change that is not logged here is not finished. This is where `Security.md` and `Optimization.md` results go (Security, Speed and attack-test entries).

**Started 16 Nov 2026.** Work before that date is recorded in `docs/PROGRESS_REPORT.md`, `PROJECT_ROADMAP.md` and the git history; it is not copied here. `docs/PROGRESS_REPORT.md` stays the short status summary for the owner; this file is the detailed log.

---

## Rules for writing entries

1. **Newest at the top** of the Entries section.
2. **One entry per piece of work,** not one per file.
3. **Plain words.** The owner should be able to read an entry and know what changed without reading code.
4. **Always say why.** The reason is what makes it possible to revisit a decision later.
5. **Always say how to undo it:** the commit, or the steps.
6. **Never edit or delete an old entry.** If something is reversed or corrected, write a new entry that points back to the old one.
7. **Log failures too.** Things that were tried and did not work belong here, so they are not tried again.
8. **Never write a secret, key or password here.**
9. **Be honest about checks.** "Verified" means it was actually run or looked at. Otherwise write what was not checked.

**Entry types**

| Type | Use for |
| --- | --- |
| Added | A new feature or capability |
| Changed | Existing behaviour now works differently |
| Fixed | A bug repaired |
| Removed | Something taken out |
| Security | Anything from `Security.md`, including attack-test results |
| Speed | Anything from `Optimization.md` |
| Design | Anything from `Design_System.md` |
| Decision | A choice made, with the alternatives that were turned down |
| Scope | A change to `PRD.md` or `PROJECT_ROADMAP.md` |
| Mistake | Something that went wrong, and what was learned |

**Entry template**

```markdown
### YYYY-MM-DD — [Type] Short title

- **What changed:** plain words.
- **Why:** the reason, or the request that led to it.
- **Feature / task:** roadmap stage or step
- **Files:** the main files touched.
- **Verified:** what was run or looked at, and the result. What was not checked.
- **How to undo:** commit `abc1234`, or the steps.
- **Follow-up:** anything left to do, or "none".
```

When the file grows long, move entries older than the last release into `Changelog-archive.md` and leave a line here saying so. Keep the Decisions and Mistakes tables in this file.

---

## Decisions

A short index of every choice worth remembering. The full reasoning is in the matching entry below or in the document named.

| # | Date | Decision | Why | Still stands? |
| --- | --- | --- | --- | --- |
| D-01 | 2026-11-13 | Analytics is the product; launch focus is retail and restaurants/cafes | Owner decision; see `PROJECT_ROADMAP.md` | Yes |
| D-02 | 2026-11-16 | Paging base is `kirky-dog`'s migration 030; `abib`'s migration 024 (list search) is not merged | 024's product search reads cost prices that migration 027 hides; 030 is already on the live project | Yes |
| D-03 | 2026-11-16 | `abib`'s new look (design system v2) goes into `working` | Approved by the owner | Yes |
| D-04 | 2026-11-16 | Forecasts show "not enough data yet" under 4 weeks of history (or under 3 of the weekday); stock run-out needs 14 days of sales | Owner accepted the suggested rule; `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §8 | Yes |
| D-05 | 2026-11-16 | Forecasts live on the Overview and in a new Insights tab; a time-of-sale field may be added | Owner's answers; §8 of the notes | Yes |
| D-06 | 2026-11-16 | File import is CSV only at first; stock deduction chosen per import (off for history, on for regular POS imports) | Owner's answers; §8 of the notes | Yes |
| D-07 | 2026-11-16 | POS connection: fetch and show first, saving to BizPilot is optional; one documented format so any POS can connect | Owner's answer; `docs/POS_CONNECTION_SPEC.md` | Yes |
| D-08 | 2026-11-16 | Overview show/hide switches apply to the whole business; a new business sees a blank Overview whose sections appear once data exists | Owner's answers; §8 of the notes | Yes |
| D-09 | 2026-11-16 | The owner's `Security.md` and `Optimization.md` replace BizPilot's old `Security.md` and `Performance.md` (archived in `docs/archive/`) | Owner wants one rule set across projects; exceptions in `Agents.md` §10 | Yes |
| D-10 | 2026-11-16 | Decimal quantities and centavo amounts stay allowed despite `Security.md` rule 34 | Recipes and weighed stock need them; the rest of rule 34 still applies | Yes |
| D-11 | 2026-11-16 | Results are recorded in this `Changelog.md` | Owner's choice; the owner's rule files expect it | Yes |
| D-12 | 2026-11-16 | The read rule on appointments, appointment staff and employees uses the once-per-query membership form | Same meaning, measured 506 ms → 38 ms per Appointments page on 30,000 appointments | Yes |
| D-13 | 2026-11-18 | A weekday that has sold on only 1 or 2 days gets no projection; one that has never sold gets a confident 0.00 | D-04's "3 of that weekday" counted calendar days, so one freak sale became a forecast of PHP 10,000,138.33 on the live project. Refines D-04, does not replace it | Yes |
| D-14 | 2026-11-18 | Days of stock left is read from `stock_movements`, not recomputed from `sale_items` and recipes | The movements are what actually left the shelf, so dish ingredients (`recipe_use`) and returns (`sale_return`) are covered without repeating the recipe arithmetic | Yes |

## Mistakes and lessons

Things that went wrong, so they are not repeated. Add a line here whenever a Mistake entry is written.

| Date | What went wrong | Cause | What to do differently | Fixed in |
| --- | --- | --- | --- | --- |
| 2026-11-18 | The repo was re-infected on 17 Nov by the same account as on 13 Nov | Sigurd-28's access was kept after the first attack | Remove access from an account that pushed malware until its owner and computer are proven clean; check the activity log before every pull | Branches restored and Sigurd-28 removed from the organization, 18 Nov |
| 2026-11-16 | Planned and merged without first reading `PRD.md`, `Design_System.md` and `Performance.md`, although `Agents.md` says to read them every session | The assistant read only the roadmap and progress files | Read every rule file listed in `Agents.md` §0 before planning or building | Rule files now point at the owner's files; memory note added |
| 2026-11-16 | `npx tsc` downloaded an unrelated, deprecated npm package called `tsc` before dependencies were installed | `node_modules` was missing, so `npx` fetched a package of that name | Run `npm ci` first and call `node_modules/.bin/tsc`; never `npx` a tool the project should already have | Nothing was added to the project; only npm's cache |
| 2026-11-16 | `abib` and `kirky-dog` both created a migration numbered 024 for different changes | Two branches built in parallel without agreeing the next number | Agree the next migration number on `working` before starting a database change | `abib`'s 024 was not merged (D-02) |

## Attack-test results

The latest result of each test in `Security.md`. Update the row each time a test is re-run. Run them on a scratch database or demo/preview copy only, never on the live project.

| # | Test | Result (passed / failed and fixed / does not apply) | Date | Notes |
| --- | --- | --- | --- | --- |
| 1 | Script in username | Not run yet | — | |
| 2 | Change the URL id | Not run yet | — | Cross-business access was tested per migration on scratch databases before 16 Nov (see `docs/PROGRESS_REPORT.md`) but not as this test |
| 3 | Typed /admin | Not run yet | — | |
| 4 | API key in browser | Not run yet | — | |
| 5 | Prompt injection | Does not apply | 2026-11-16 | BizPilot has no AI feature yet |
| 6 | Admin at sign-up | Not run yet | — | |
| 7 | Edited the price | Not run yet | — | `create_sale` sets prices in the database |
| 8 | Faked a payment | Does not apply | 2026-11-16 | No online payments yet |
| 9 | Redeem ×100 | Not run yet | — | Applies to invite links and client PIN links |
| 10 | Ordered −1 items | Not run yet | — | Decimals are allowed by decision D-10 |
| 11 | Guessed login code | Not run yet | — | Applies to sign-in and the 6-digit PIN on client links |
| 12 | Not-a-photo upload | Not run yet | — | Receipts and evaluation files |
| 13 | .env in git | Not run yet | — | No `gitleaks` scan of the full history yet |
| 14 | AI endpoint ×10k | Does not apply | 2026-11-16 | No AI feature yet |
| 15 | Queried the DB | Not run yet | — | |

---

## Releases

| Version | Date | What a user would notice |
| --- | --- | --- |
| — | — | Not released to real users yet |

---

## Entries

### 2026-11-18 — [Changed] The forecast refuses a weekday it has only seen sell once or twice (migration 034)

- **What changed:** `sales_forecast` now separates two cases that migration 033 treated alike. A weekday the shop has **never** sold on projects a confident `0.00` with `basis: 'closed'`; a weekday that sold on only **1 or 2** days returns no number at all, with `basis: 'too_few_selling_days'`. Each day also carries `weeks_seen`, `days_with_sales` and `basis`, so a screen can say *why* a day has no number. `total` and the new `days_counted` cover only the days that carry a number, so a refused day never silently counts as zero.
- **Why:** The first run of 033 on the live project projected **PHP 10,000,138.33** for a Thursday. The arithmetic was correct: one Thursday in six carried a ~PHP 60M sale, and the average of six Thursdays is a sixth of it. D-04's "at least 3 of that weekday" counted calendar days, not selling days, so the gate let it through. An average over six days where one sold anything is not a forecast, and one absurd number would cost the owner trust in every other figure on the page — which is the whole reason D-04 exists. Refines D-04; does not replace it (decision D-13).
- **Feature / task:** Stage 2 analytics. Owner approved the refinement the same evening, after being shown the PHP 10M output.
- **Files:** `supabase/migrations/034_forecast_outlier_rule.sql`, `supabase/tests/10_test_034_forecast_outlier.sql`
- **Verified:** On a scratch Postgres 16, with a shop that sells every Monday and Tuesday, sold on exactly one Wednesday (PHP 60M), and never sells Thursday to Sunday: Wednesday returns no number, Thursday to Sunday return `0.00` as `closed`, Monday and Tuesday are unchanged at `500.00`, and the total is `1000.00` over 6 of 7 days — the PHP 60M never reaches it. Migration re-applied twice (idempotent). The 033 test suite was re-run afterwards and still passes in full. Applied to the live project and re-checked there: the PHP 10M Thursday is gone.
- **How to undo:** revert to the `sales_forecast` body in migration 033. Nothing else in 034 changes; no permission, grant or row-level rule is touched.
- **Follow-up:** the Insights tab should show `basis` in plain words rather than leaving a blank cell. Not built yet.

### 2026-11-18 — [Added] Projected sales and days of stock left (migration 033)

- **What changed:** Two database functions, both `SECURITY INVOKER`, plus the `sales.sale_time` column.
  - `sales_forecast(business, days, today)` projects the coming days from this business's own day-of-week pattern over the last 8 weeks, counting quiet days as zero so a slow Tuesday is not hidden by averaging only the days that sold.
  - `stock_runout(business, limit, today)` gives days of stock left and a run-out date per item. Usage is read from `stock_movements` rather than recomputed from `sale_items` and recipes (decision D-14), so a sold dish's ingredients (`recipe_use`) are counted without repeating the recipe arithmetic and a returned item (`sale_return`) correctly reduces usage. `stock_in`, `adjustment` and `damaged` are deliberately excluded: they are not demand.
  - `sales.sale_time` holds the time of day a sale happened (owner's answer 7, 16 Nov). Nothing fills it in yet; busiest-hours needs history, so it has to start collecting now.
- **Why:** Stage 2 of the roadmap, and the headline of the analytics-first positioning (D-01). D-04's "not enough data yet" rules are enforced in the database, not in the screen, so no screen can accidentally show a number the data does not support.
- **Feature / task:** Stage 2 analytics, part 1.
- **Files:** `supabase/migrations/033_analytics_forecasts.sql`, `supabase/tests/09_test_033_analytics.sql`
- **Also in this migration:** the read rule on `stock_movements` moved to the once-per-query membership form. D-12 made that change and measured it, and migrations 031 and 032 converted `products`, `sales` and `sale_items`, but `stock_movements` was missed. It is the table `stock_runout` reads, and the query plan showed `is_business_member()` being called for every one of 63,000 movement rows. **It is the same rule written differently, not a weaker one**, and the test checks every row for disagreement between the two forms.
- **Verified:** On a scratch Postgres 16, all 34 migrations applied from an empty database and 033 re-applied safely. Weekday averages match independent SQL **to the centavo on all 7 weekdays**. The D-04 gates refuse at 0 and 20 days of history and allow at 40. Stock arithmetic exact on four fixtures, including a dish ingredient and a product with returns (4/day sold − 1/day returned = 3/day). Access: an owner sees only their own rows, a second business's owner sees only theirs, a signed-in outsider sees none, `anon` is refused outright, and **0 rows disagree** between the old and new forms of the read rule. Speed on 60,000 sales / 2,400 tracked products / 67,200 movements: `sales_forecast` 13–15 ms; `stock_runout` **290 ms → 28 ms** after the D-12 conversion, with identical results. Applied to the live project and verified there: 11 stock-movement rows visible before and after, 0 rows disagreeing, `search_path` pinned on all three functions, `anon` cannot execute any of them.
- **Not verified:** no screen uses either function yet, so nothing has been tested in a browser.
- **How to undo:** drop `sales_forecast`, `stock_runout`, `insight_guard` and the `sales.sale_time` column; the previous read rule on `stock_movements` is the one line in migration 012.
- **Follow-up:** the Insights tab and the Overview forecast cards (owner's answer 6, "both"). Migration 034 followed the same evening.

### 2026-11-18 — [Security] Second malware push (17 Nov) found and reverted

- **What happened:** On 17 Nov 2026, 12:29–12:32 UTC, the GitHub account Sigurd-28 (organization owner) force-pushed all six main branches (11 pushes).
  - On `working`, `kirky-dog`, `abib`, `chore/claude-code-setup` and `optimization` it added:
    - the `init` loader;
    - `node init &&` in the `dev`, `build` and `start` scripts;
    - a 31,651-character hidden line in `postcss.config.js`;
    - a `.gitignore` without the `.env` rules.
  - On `main` it restored `.vscode/tasks.json` and the fake font files.
  - The infected `working` commit was forged under the owner's name and email with the real merge message.
  - Same attack as 13 Nov.
- **What was done (18 Nov, owner's OK):**
  - All six branches restored in one atomic push that only applied if nobody had pushed in between: `working` 83cc9b2, `kirky-dog` ef9e3cf, `abib` 022af2b, `chore/claude-code-setup` 8ffba8b, `optimization` 128b9f1, `main` 4dc6f02.
  - All nine branches on GitHub checked afterwards: no `init`, no `node init` script, no `.vscode/tasks.json`, no long hidden line.
  - The infected commits are kept only as local tags `evidence/2026-11-17-*` on the owner's PC. Never push them, check them out or open them in VS Code.
- **Access removed (18 Nov):** the owner removed Sigurd-28 from the organization on github.com. Checked: members are krtsnts and Krkyao-IT only; Sigurd-28's repo permission is none; no pending invites, deploy keys or webhooks; the only pushes after the attack are the restore.
- **Anyone who pulled or ran the app after 17 Nov 12:29 UTC:**
  - treat that computer as compromised;
  - change your GitHub password and revoke your tokens;
  - rotate the keys in your `.env` files.
- **Rule from now on:** before any pull, merge or review, check the repository's activity log for pushes not made by the person you expect, and scan for `init`, `node init` in `package.json`, very long lines in config files, and `.vscode/tasks.json`.
- **How to undo:** not applicable (this undid the attack).

### 2026-11-16 — [Changed] Migration 032 applied to the live project; part 2 merged into `working`

- **What changed:** With the owner's OK, migration 032 was applied to the live Supabase project exactly as committed (the whole file), and `feat/paging-step2-part2` was merged into `working`.
- **Why:** 032 had to be on live before the merge, or the new totals would ask for a database update.
- **Feature / task:** Stage 1, paging step 2, part 2.
- **Verified on live:**
  - The seven functions match the tested code exactly (fingerprints compared with comments and spacing ignored).
  - Only signed-in users can call them; the index exists; 032 is recorded in the migration history.
  - Supabase security check: the same warnings as before, none for the new functions.
  - Performance check: no new warnings; unindexed foreign keys went from 49 to 48 (the sale-credit link is now covered).
  - Before applying: every live sale (11) and purchase (2) has an amount paid equal to its payment rows, which the sale and purchase windows now rely on.
  - A count-only call as a real owner, in a transaction that was undone: staff performance counts all 10 of that business's sales; open projects and clients match direct counts; an export page returns all 10 sales.
- **Not verified:** the screens on live with a real sign-in (checklist section 29).
- **How to undo:** revert the merge on `working`. The database side can stay; the previous app version works with 032 in place.
- **Follow-up:** checklist section 29; the CSV formula fix (see the part 2 entry).

### 2026-11-16 — [Speed] Paging step 2, part 2: totals in the database, sign-in no longer downloads sales, expenses or purchases (migration 032)

- **What changed:**
  - New database functions (migration 032): `staff_performance`, `projects_overview`, `client_profitability`, `project_activity`, `my_sales_summary`, `export_activity` (plus a helper `project_totals` and an index on sale credits). Each follows the rules of the app code it replaces.
  - The Overview's project and staff tiles, Services → Staff performance, Projects → Profit by client, the project page, My work and Reports → Export now use these functions. The customer history page pages through `list_sales` (migration 030) by customer.
  - Sign-in no longer downloads sales, expenses, purchases or sale credits; saving still refreshes the lists.
  - Appointments still download (calendar, clash checks, evaluations) but now the newest 5,000, so upcoming ones are never cut off.
  - The sale and purchase windows work out "Received", "Balance due" and the status from the payments they load, so they are current right after a payment (they used to rely on the downloaded copy). Safe because a database trigger (`recompute_sale_payment` / `recompute_purchase_payment`) always sets the amount paid to the sum of the payment rows, and every way of creating a paid sale (`create_sale`, `complete_appointment`, `bill_project`) goes through payment rows; on live, all 11 sales and 2 purchases match their payments exactly (read-only check, 16 Nov).
  - New totals show a loading state until their first answer arrives (no flash of "Project not found" or zero totals) and show an error with Try again if they fail; the Overview's project and staff tiles and My work no longer show zeros on failure.
  - The project page says "Showing the newest 200 of N" when a project has more sales or expenses than it lists (the totals always include all of them).
  - `PRD.md`, `Architecture.md`, `Design_System.md` and checklist section 27 no longer say lists load 5,000 rows or page in memory.
- **Why:** So a business with years of history signs in quickly and every total covers every record, and so large test data can be tried (owner's request).
- **Feature / task:** Stage 1, paging step 2, part 2. Security.md rules 4, 7, 15, 18, 28; Optimization.md rules 1, 2, 6, 8, 10, 11.
- **Files:** `supabase/migrations/032_totals_in_database.sql`, `lib/insights.ts` (new), `lib/useBusinessTable.ts`, `lib/workspace.tsx`, `components/modules/{Dashboard,Services,MyWork,Projects,Customers,Reports,Sales,Purchases}.tsx`, `supabase/tests/06–08_*.sql`
- **Verified on the scratch database** (test business with 60,000 sales, 10,000 expenses, 3,000 projects, 300 employees, split sale credit):
  - 032 applies and re-applies cleanly.
  - Staff performance matches plain SQL for every employee, including 60/40 split credit and sales with no employee.
  - Overview project figures, profit by client (3,000 clients) and a project page match plain SQL.
  - My work for a staff login matches plain SQL (count, share, owed).
  - Export returns all 60,000 sales exactly once over 60 pages.
  - Staff without the Projects switch get no project figures and cannot open a project page; staff performance only counts sales the person can see.
  - Outsider and signed-out visitor refused; bad input refused; export pages capped at 1,000 rows.
- **Verified in the app:** type-check, production build, `npm test` (8 passed). In demo mode: Overview tiles, Staff performance, Profit by client, a project page, a customer page with paging, Export tab, and a ₱100 payment updating Received / Balance due in the sale window (₱4,000 → ₱4,100, ₱5,200 → ₱5,100); no console errors; 360 px width.
- **Speed (test business, owner):**
  - Sign-in no longer sends about **9 MB** (sales 2.8 MB, expenses 2.5 MB, purchases 2.4 MB, sale credits 1.4 MB) or spends about **0.7 s** of database time on them.
  - New functions: staff performance this month 35 ms (12 months 147 ms), projects overview 38 ms, profit by client for 3,000 clients 120 ms (568 KB, the largest), one project page 12 ms, one export page of 1,000 sales 78 ms.
- **Not verified:**
  - The screens against a real Supabase project: checklist section 29, after 032 is on live. Demo mode runs the screens' sample-data path, not the database calls.
  - My work in the app, because demo mode has no staff login.
- **Still downloaded at sign-in:** products, customers, employees, suppliers, categories, receipts list, and (with Services) appointments and their staff. These are used by pick lists and the calendar. Products and customers are capped at 5,000; a later step can page the pick lists.
- **Found, not fixed (outside this step):** CSV exports (`csvCell` in Reports and the report screens) do not neutralise cells starting with `=`, `+`, `-` or `@`, so a typed description could act as a spreadsheet formula when opened in Excel (Security.md rule 16; the archived Security.md §7 required it).
- **How to undo:** revert the merge of `feat/paging-step2-part2`. 032 only adds functions and an index; the previous app version works with it in place.
- **Follow-up:** owner's OK to run 032 on live, then merge; checklist section 29; the CSV formula fix.

### 2026-11-16 — [Changed] Migration 031 applied to the live project; part 1 merged into `working`

- **What changed:** With the owner's OK (16 Nov 2026), migration 031 was applied to the live Supabase project, including the three faster read rules, and `feat/paging-step2-lists` was merged into `working`.
- **Why:** Next step of paging step 2, part 1. 031 had to be on live before the merge, or six screens would ask for a database update.
- **Feature / task:** Stage 1, paging step 2, part 1.
- **Files:** none changed for this step beyond docs; the migration is `supabase/migrations/031_list_paging_step2.sql`.
- **Verified on live:**
  - The seven functions match the tested code exactly (fingerprints compared with comments and spacing ignored).
  - Only signed-in users can call them.
  - The three read rules now use the once-per-query form, and every index is created.
  - 031 is recorded in the migration history.
  - Supabase security check: no new findings (the remaining warnings were there before).
  - Performance check: the new indexes show as "not used yet", as expected for indexes minutes old on a small database.
  - A count-only call as a real business owner, in a transaction that was undone: products, employees and appointments counts from the new functions match direct counts, and product rows carry no cost prices.
- **Not verified:** the screens on live with a real sign-in (checklist section 28).
- **How to undo:** revert the merge on `working`. The database side can stay; the previous app version works with 031 in place.
- **Follow-up:** checklist section 28; then part 2 (migration 032).

### 2026-11-16 — [Speed] Paging step 2, part 1: seven more lists search and page in the database (migration 031)

- **What changed:** Products & Services, Stock on hand, Suppliers, Purchases, Employees, Projects and Appointments now ask the database for one page at a time, with search, filters and counts over every record. New database functions `list_products`, `list_suppliers`, `list_purchases`, `list_staff`, `list_projects`, `list_appointments` (adapted from `abib`'s search functions, rewritten never to read or search cost prices), paging indexes, and one trigram index on customer names. The read rule on appointments, appointment staff and employees now checks membership once per query instead of once per row (same meaning; **not in the approved plan, needs the owner's OK before live**). The app fills in cost prices on Products and Stock on hand from the existing cost lookup, so opening and saving a product doesn't wipe its cost. A project opened from the list now falls back to the clicked row, so projects older than the downloaded copy still open.
- **Why:** These screens searched a downloaded copy of at most 5,000 rows, so older records could not be found. Appointments downloaded the oldest 5,000, so a busy business would not see its upcoming appointments at all.
- **Feature / task:** Stage 1, paging step 2, part 1. Security.md rules 4, 7, 14, 15, 18, 28; Optimization.md rules 1, 2, 6, 8, 10.
- **Files:** `supabase/migrations/031_list_paging_step2.sql`, `lib/search-api.ts`, `lib/workspace.tsx`, `components/modules/Products.tsx`, `components/modules/Inventory.tsx`, `components/modules/Projects.tsx`, `supabase/tests/00–05_*.sql`
- **Verified on the scratch database** (PostgreSQL 17, test business with 6,000 products, 20,000 purchases, 30,000 appointments, 60,000 sales):
  - 031 applies and re-applies cleanly.
  - Every list returns every row exactly once across all pages.
  - Counts, purchase totals, amount owed and project billed / collected / expenses match plain SQL to the centavo.
  - Cost prices are never returned.
  - Owner, admin, manager without cost access, staff with and without the Purchases and Projects switches, outsider and signed-out visitor each get exactly what they should, including when reading the three changed tables directly.
  - Bad input is refused, page size is capped at 100, and `%` and `_` in searches are taken literally.
  - Query plans (EXPLAIN ANALYZE): first and deep pages walk the paging index and stop after one page. Searches read the business's rows (they check several columns), and page-one totals add up all rows by design.
- **Verified in the app:** type-check, production build, `npm test` (8 passed), every screen and Inventory tab in demo mode with no console errors.
- **Speed (same test business, owner, one 10-row page):** before, the six lists sent about **9.5 MB** and took about **610 ms** of database time at sign-in, with **41,000 rows** never downloaded and unsearchable. After, one page is about **4–7 KB**:
  - first pages take 1–34 ms;
  - searches take 11–49 ms;
  - a page deep into a list (after row 5,000 to 25,000) takes 2–3 ms.
  Appointments took 506 ms per page before the read-rule change.
- **Not verified:**
  - **The screens calling these functions on a real Supabase project.** The scratch database has no Supabase API in front of it, and demo mode pages through sample data in memory. So the cost fill-in on Products and Stock on hand, and the clicked-row fallback on Projects, have **not run yet**; they are type-checked only. That is checklist section 28.
  - Name ordering on the live database's `en_US.UTF-8` collation (the scratch database uses `C`).
  - The sign-in downloads are unchanged until part 2.
- **Order on live:** run 031 on live first (owner's OK), then the Supabase security and performance advisors, then merge this branch into `working`. Merging first would show "needs the latest database update" on six screens for anyone using `working` with the live project.
- **How to undo:** revert the merge of `feat/paging-step2-lists`. On the database, 031 only adds functions and indexes and swaps three read rules for equivalent ones; the old app keeps working with it in place.
- **Follow-up:** checklist section 28, then part 2 (migration 032). Three other tables still use the slow per-row read rule (stock history, recipe lines, unit conversions). Edit forms that read appointment staff shares still use the downloaded copy (part 2).

### 2026-11-16 — [Scope] Changelog.md started

- **What changed:** Added this file, with the decisions and lessons from 16 Nov and the attack-test table. `Agents.md` and `CLAUDE.md` now say to read it at the start of a session and write to it after every piece of work.
- **Why:** The owner chose to record results here, as the owner's `Security.md` and `Optimization.md` expect.
- **Feature / task:** Rule files
- **Files:** `Changelog.md`, `Agents.md`, `CLAUDE.md`
- **Verified:** Read through the file. No code changed.
- **How to undo:** revert the commit that added this file.
- **Follow-up:** Run the attack tests that apply before the Vercel preview.

### 2026-11-16 — [Decision] The owner's Security.md and Optimization.md became the rule files

- **What changed:** The owner's own `Security.md` and `Optimization.md` are now the root rule files. BizPilot's old `Security.md` and `Performance.md` moved to `docs/archive/` as reference for BizPilot-specific details, each with a note that the owner's files win. `CLAUDE.md`, `Agents.md`, `PRD.md`, `Architecture.md` and `Design_System.md` point at the new files and rule numbers. `Agents.md` §10 lists the exceptions.
- **Why:** The owner wants one rule set across projects, used by every developer and AI assistant.
- **Feature / task:** Rule files (decisions D-09, D-10)
- **Files:** `Security.md`, `Optimization.md`, `docs/archive/*`, `CLAUDE.md`, `Agents.md`, `PRD.md`, `Architecture.md`, `Design_System.md`
- **Verified:** Every rule file was searched for leftover links to the old section numbers. No code changed.
- **How to undo:** revert merge `6f1e396` on `working`.
- **Follow-up:** Plan in the rules BizPilot does not meet yet (listed in `Agents.md` §10).

### 2026-11-16 — [Changed] `kirky-dog` and `abib`'s new look merged into `working`

- **What changed:** `kirky-dog` (migrations 024–030: per-person permissions, hidden cost prices, role change, recurring appointments, paging step 1) merged into `working`. `abib`'s new look went on top, keeping `kirky-dog`'s permission and cost rules on every screen. Sales, Expenses and Customers page through the live `list_*` functions (migration 030); the other lists page through rows already loaded until a later migration.
- **Why:** Step 0 of the plan: one branch with everything, before new work starts.
- **Feature / task:** Stage 1, Step 0 (decisions D-02, D-03)
- **Files:** 41 files, mainly `components/modules/*`, `lib/search-api.ts`, `lib/useServerList.ts`, `components/ui.tsx`
- **Verified:** type-check, production build, `npm test` (8 passed), every screen and report tab in demo mode with no console errors, paging with 1,200 sample sales, 360 px width with no sideways scrolling. Migration 030 confirmed on the live project. **Not verified:** signed in on the live project (checklist sections 26 and 27); lint is not set up in the project.
- **How to undo:** reset `working` to `8ffba8b` (needs a force-push; ask the owner first).
- **Follow-up:** Owner's live test; paging step 2 and migration 031.

### 2026-11-16 — [Decision] Owner's answers on analytics, import and the POS connection

- **What changed:** Recorded the owner's answers in `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §8 and wrote `docs/POS_CONNECTION_SPEC.md`, a build brief for the POS connection.
- **Why:** Planning after the professors' feedback; the second professor's voice message was transcribed on this PC.
- **Feature / task:** Stages 2, 3, 5 and 6 (decisions D-04 to D-08)
- **Files:** `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md`, `docs/POS_CONNECTION_SPEC.md`
- **Verified:** The transcript is a rough machine transcription of Bisaya and English; the owner confirmed the key point (saving is optional).
- **How to undo:** revert commit `183dc30`.
- **Follow-up:** none
