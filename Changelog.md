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
| 2026-11-23 | Migration 044 was written saying its safety was "checked rather than assumed", but the check probed `public` tables only. Revoking `can_read_evaluation_file` turned an anonymous read of the evaluations storage bucket from 0 rows into `permission denied` | A policy on `storage.objects` is granted to `anon` on purpose and calls that helper; the probe never looked outside `public` | When the claim is "nothing changes for this role", enumerate everything that role can reach, every schema, rather than the part that came to mind. Prove it by diffing two seeded databases, one with the change and one without | Caught before it reached the live project; 044 now keeps that grant and the probe covers `public` and `storage` (30 tables, identical both ways) |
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
| D-13 | 2026-11-19 | Analytics: Insights needs "See reports", sales-based parts also "See all sales", cost parts "See cost prices"; no forecast for staff without "See all sales" at launch; reorder fixed at 3 + 7 days; 0-sale dishes listed in menu engineering; damaged stock not counted as use; each forecast card gets its own Overview switch | Owner accepted all six suggested answers; `docs/ANALYTICS_BUILD_BRIEF.md` §6 | Yes |
| D-14 | 2026-11-19 | Only owners and admins change prices; discounts and custom items stay open to everyone who records sales | Owner's choice after attack test 7; migration 035 | Yes |
| D-15 | 2026-11-19 | Password reset links last 1 hour (exception to Security.md rule 11); other one-time codes still expire within minutes. Forgot password is built now and works for customers once custom SMTP sends auth emails | Owner's answers to the builder check; `docs/superpowers/specs/2026-11-19-five-improvements-design.md` §7 | Yes |
| D-16 | 2026-11-18 | A weekday that has sold on only 1 or 2 days gets no projection; one that has never sold gets a confident 0.00 | D-04's "3 of that weekday" counted calendar days, so one freak sale became a forecast of PHP 10,000,138.33 on the live project. Refines D-04, does not replace it | Yes |
| D-17 | 2026-11-18 | Days of stock left is read from `stock_movements`, not recomputed from `sale_items` and recipes | The movements are what actually left the shelf, so dish ingredients (`recipe_use`) and returns (`sale_return`) are covered without repeating the recipe arithmetic | Yes |
| D-19 | 2026-11-21 | A median of zero is never presented as a figure. In the daily tier that means no figure at all; per weekday it means the day is `too_few_selling_days`, not `ok`; and `closed` may only be asserted when some weekday is established | Found by running 039 against the live project. A shop that trades on under half its days has a middle day of ₱0, and ₱0.00 shown as a projection reads as a broken screen, not as a refusal. One rule, no threshold to argue about, and it cannot be satisfied by a number that would have displayed as zero anyway. In practice a daily figure is offered only to a business trading on more than half its days — which is the condition under which "per day" describes anything | Yes |
| D-18 | 2026-11-21 | Analytics answers in three steps instead of one cliff: nothing under 7 days (but the takings so far are shown), a plain daily figure from 7 to 27 days, the weekday forecast from 28. Days of stock left needs 7 days, not 14 | D-04's 28-day rule is right for the weekday method and wrong as the only gate: a shop that starts today sees an empty Insights tab until January, which is the feature it was sold on doing nothing for two months. Days of stock left is rate × quantity, not a forecast, so its 14 was borrowed caution. Refines D-04, does not replace it | Yes |
| D-20 | 2026-11-22 | The Overview has ONE Stock card. It lists items that are out, under their reorder level, or run out within 7 days, with the run-out time where it is known; the separate "Running out soon" card is gone | Two cards called the same item "Running out" and "Running low", and one warned about an item the other said was fine (owner, 22 Nov 2026). Turned down: keeping both cards with the same rule | Yes |
| D-21 | 2026-11-22 | A stock run-out time over 365 days reads "1 year+" / "more than a year of stock", with no date; under a day reads "Today". "Running out" (amber) only at 7 days or fewer, otherwise "In stock" | A run-out date centuries away (Jul 2939) and "0 days" for an item still on the shelf both mislead (owner, 22 Nov 2026) | Yes |
| D-22 | 2026-11-22 | The "Get started" card shows only to owners, admins and managers; staff never see it | Option A. Option B (staff see it until the business has a product) was turned down because staff without "See all sales" would keep seeing "Record your first sale" | Yes |
| D-23 | 2026-11-23 | One restock rule for every screen: an item needs restocking when it is out, at or below its reorder level, or (above the reorder level) runs out within 7 days by its sales rate. Each item is in exactly one of those three; the Overview and Inventory both use `restockState` in `lib/inventory.ts` | The Overview said "10 to restock" while Inventory said "6 running low, 1 out" (live audit, 23 Nov). Owner chose option A; turned down: Overview counting reorder level only (option B) | Yes |
| D-24 | 2026-11-23 | Fast and slow movers reads `sale_items`, not `stock_movements` (deliberately unlike D-17); an item needs 3 selling days in BOTH 4-week windows before any trend is claimed; a move must be at least 25%; and if more than half of a window's quantity came from one line, no trend is given at all | Popularity and depletion are different questions. An owner asking "is the sisig selling?" does not want an answer about pork belly, so a dish is counted as itself; stock still counts it through its ingredients. The refusals are D-16's three-example bar applied per item, and a direct guard against the failure that has already bitten this project twice - one freak sale once projected PHP 10,000,138.33 for a Thursday | Yes |
| D-27 | 2026-12-03 | An item with no sale for 14 days is "not selling" (stock) and "stopped" (movers), whatever its 4-week rate says. A claimed trend is re-checked without one order when that order is over 20% of the window that drives the trend AND at least 5 times that window's median line; if the trend then falls under 25%, the verdict is "one large order" | Live QA (2 Dec): a cake dropped 3 weeks earlier read "runs out in 5 days" and "slowing down −78%", and one 120-plate order (29% of the window) read "selling faster +64%". Owner said Go to the 14 days (3 Dec). The median test is what keeps D-24's bulk-seller case right: without it, a shop whose four orders all grew from 3 to 4 sacks was wrongly called "one large order". D-26 is taken on `feat/overview-layout` | Yes |
| D-25 | 2026-11-23 | Passwords are at least 8 characters, with no character-class rule, and an owner whose existing password is shorter is signed in and nudged, never refused | Length is the rule people can actually follow; a forced symbol makes a phone-typed password worse, and the leaked-password check that would catch the common ones is Supabase Pro, which this project does not have (owner, 23 Nov 2026). Turned down: 12 characters (too much friction for an SME owner at a counter) and requiring letters + digits. D-23 and D-24 are taken on unmerged branches | Yes |
| D-26 | 2026-12-02 | The Overview is a grid of cards that fits a 1366×768 laptop without scrolling: one big Sales card with the chart, six figure tiles beside it, then small cards that each show a figure and their two most pressing rows. Every card, tile and row opens what is behind it. Other screens keep lists | Owner, 2 Dec 2026: the Overview took 3.2 screens and the greeting row wasted space. Owner chose "cards on the Overview only", "only Sales and the chart big", "number plus 2 rows", "full amounts" and "one slim title row". Turned down: cards everywhere, short amounts (₱178K) on cards, and keeping lists but tighter | Yes |

## Mistakes and lessons

Things that went wrong, so they are not repeated. Add a line here whenever a Mistake entry is written.

| Date | What went wrong | Cause | What to do differently | Fixed in |
| --- | --- | --- | --- | --- |
| 2026-11-19 | `npm test` reported 18 tests on a branch that has 15 | `.test-build/` keeps compiled tests from other branches, and the runner runs everything in it | Delete `.test-build` before `npm test` after switching branches | Counts corrected in the 19 Nov entries |
| 2026-11-18 | The repo was re-infected on 17 Nov by the same account as on 13 Nov | Sigurd-28's access was kept after the first attack | Remove access from an account that pushed malware until its owner and computer are proven clean; check the activity log before every pull | Branches restored and Sigurd-28 removed from the organization, 18 Nov |
| 2026-11-16 | Planned and merged without first reading `PRD.md`, `Design_System.md` and `Performance.md`, although `Agents.md` says to read them every session | The assistant read only the roadmap and progress files | Read every rule file listed in `Agents.md` §0 before planning or building | Rule files now point at the owner's files; memory note added |
| 2026-11-16 | `npx tsc` downloaded an unrelated, deprecated npm package called `tsc` before dependencies were installed | `node_modules` was missing, so `npx` fetched a package of that name | Run `npm ci` first and call `node_modules/.bin/tsc`; never `npx` a tool the project should already have | Nothing was added to the project; only npm's cache |
| 2026-11-16 | `abib` and `kirky-dog` both created a migration numbered 024 for different changes | Two branches built in parallel without agreeing the next number | Agree the next migration number on `working` before starting a database change | `abib`'s 024 was not merged (D-02) |

## Attack-test results

The latest result of each test in `Security.md`. Update the row each time a test is re-run. Run them on a scratch database or demo/preview copy only, never on the live project.

| # | Test | Result (passed / failed and fixed / does not apply) | Date | Notes |
| --- | --- | --- | --- | --- |
| 1 | Script in username | Passed | 2026-11-19 | Demo copy: `<img onerror>` and `<script>` in a customer name, phone, address and notes show as plain text on Customers, the customer page, Sales, Overview and Reports; nothing ran. Strict script policy (CSP with nonce) on every page. Emails not tested (email is paused) |
| 2 | Change the URL id | Passed | 2026-11-19 | Scratch DB (`supabase/tests/11_attack_tests.sql`): outsider and signed-out visitor called all 81 app functions with shop A's ids; none returned A's data. Control: A's owner gets A's data from 23 of them. Only `get_shared_evaluation` shows the shop name to whoever holds the secret client link (by design) |
| 3 | Typed /admin | Passed | 2026-11-19 | Production build: /admin, /dashboard, /api, /api/admin, /settings, /.env, /.git/config give 404. There are no admin pages; data is guarded by the database (tests 2 and 15) |
| 4 | API key in browser | Passed | 2026-11-19 | Production build with fake secret keys planted in the environment: none reached the browser files; only the public anon key did |
| 5 | Prompt injection | Does not apply | 2026-11-16 | BizPilot has no AI feature yet |
| 6 | Admin at sign-up | Failed and fixed (on live since 3 Dec) | 2026-12-03 | The 9 attempts of 19 Nov are still refused. Live QA (2 Dec) found two more ways in: a removed business creator re-adding themselves as owner, and an old invite link made by a removed admin. Migration 047 closes both; `21_test_047_security.sql` sections 1 and 10 (57 checks) pass |
| 7 | Edited the price | Failed and fixed (scratch; not yet on live) | 2026-11-19 | Was: staff could sell a ₱50 product at ₱0.01 (the old note "`create_sale` sets prices in the database" was wrong). Migration 035: only owners and admins change a listed item's price; re-run refused it. Custom items and discounts stay open by the owner's choice |
| 8 | Faked a payment | Does not apply | 2026-11-16 | No online payments yet |
| 9 | Redeem ×100 | Passed | 2026-11-19 | 20 users accepted one invite at the same moment on scratch: exactly 1 joined |
| 10 | Ordered −1 items | Failed and fixed (scratch; not yet on live) | 2026-11-19 | Was: a quantity of 999,999,999 was accepted. Migration 035 caps quantities at 1,000,000 and amounts at ₱100,000,000 on every table; re-run: 17 of 17 refused. Negative and zero values were already refused. Decimals stay allowed (D-10) |
| 11 | Guessed login code | Passed for the PIN; sign-in not tested | 2026-11-19 | Client-link PIN: signed-out visitors cannot call the check; 5 wrong PINs lock the link; the right PIN after the lock still fails; 5-digit PINs refused. Sign-in codes are Supabase's own and cannot be tested locally |
| 12 | Not-a-photo upload | Passed (by configuration) | 2026-11-19 | Live buckets are private and allow only images and PDF (plus Word for evaluations), 5 MB / 10 MB; HTML and SVG are refused. Files open through short-lived signed links with their image/PDF type, so a renamed script cannot run. No real upload was tried |
| 13 | .env in git | Passed | 2026-11-19 | `.env*` is ignored; only `.env.local.example` was ever committed; a full-history pattern scan found no keys. `gitleaks` is not installed, so it was not run |
| 14 | AI endpoint ×10k | Does not apply | 2026-11-16 | No AI feature yet |
| 15 | Queried the DB | Passed | 2026-11-19 | Scratch DB: as signed-out visitor and as outsider, all 34 tables return 0 rows of shop A and nothing can be deleted; 6 direct writes into shop A refused; shop A's data unchanged afterwards |

---

## Releases

| Version | Date | What a user would notice |
| --- | --- | --- |
| — | — | Not released to real users yet |

---

## Entries

### 2026-12-04 — [Added] CI on every push, and the Vercel setup

- **What changed:** `.github/workflows/ci.yml` with two jobs and no secrets: `app` (tamper check before any npm script, `npm ci --ignore-scripts`, type check, tests, build, gitleaks secret scan over the whole history, `npm audit --audit-level=critical`) and `database` (every migration from scratch on Postgres 17, then the attack, 047 and 048 suites; fails on any failed check or an empty suite). New `scripts/tamper-check.mjs` (+ test) looks for what the November attacks planted; `scripts/ci-db.sh` is the database job, runnable on the scratch server. `vercel.json` pins the framework to Next.js and the region to Singapore. README: checks and release steps. Actions pinned to commit hashes, read-only permissions.
- **Why:** owner's Go on the CI/CD plan (`docs/superpowers/plans/2026-12-04-ci-cd.md`), 4 Dec 2026. The first Vercel deploy of `main` failed with "No Output Directory named public": the project was not set as Next.js; `vercel.json` fixes that.
- **Changed from the plan:** `npm audit` fails on **critical**, not high. Next 15 bundles a PostCSS with a high advisory that only applies to building untrusted CSS (we build our own); its fix is the Next 16 major upgrade, a separate task. Marked `shortcut:` in the workflow.
- **Verified:** tamper check clean on the repo and finds all six planted items in its test; `scripts/ci-db.sh` on the scratch server: 257/257, 313/313, 27/27. **Not checked until the first push:** the workflow itself on GitHub (YAML, the Postgres service, the gitleaks scan of the full history, `npm ci --ignore-scripts`).
- **Follow-up:** owner's Vercel steps (framework is now in `vercel.json`; environment variables; Supabase redirect URLs); Next 16 upgrade, then audit back to high.

### 2026-12-04 — [Changed] A staff home screen built around the job (plan Part A)

- **What changed:** the home screen for people without "See all sales" (`components/modules/MyWork.tsx`) is rebuilt around the job instead of commission:
  - **New sale** in the title row (opens Sales with the form already open), and **Take a payment** when any of their sales are owed;
  - **Today**: money taken today by payment method (Cash, GCash…), for counting the drawer, and today's sales;
  - **To do**, from the person's own switches: their unpaid sales, items to restock (with "Manage stock", same rule as the Overview), their next appointments (Services);
  - **This month**: their sales, commission only when their rate is above 0%, their latest sales with dates like "Dec 3, 2026";
  - greeting by first name ("Good morning, Paolo."), "Your work today."; the three repeated sentences and the yellow box are now one "Why can't I see more?" link.
  New: `lib/my-day.ts` (today's figures from rows the database already limits to the person; no database change) and its test. `NavFilter` gains `new: "sale"`.
- **Why:** owner's review as a cashier, 3 Dec 2026; plan `docs/superpowers/plans/2026-12-04-staff-home-and-presets.md`, Part A. Owner said yes to the plan and its defaults, 4 Dec.
- **Verified:** `tsc` clean, `npm test` 108/108 (2 new). In the owner's Chrome against the live project as `cal.kitchen@test.com`: with its own switches (Manage stock, no sales) it shows To do with 4 items to restock and no sales button; with "Record sales" switched on by the owner for a moment it shows New sale, Today and This month, and New sale opens the form (closed unsaved; the switch was put back and checked in the database).
- **Not checked:** a populated Today card on live (no staff login has sales today; the figures are covered by the unit test), phone width.
- **How to undo:** revert the branch.

### 2026-12-03 — [Changed] Page headers, dropdowns, Insights tabs and Profit report paging

- **What changed:**
  - **One header row on every page.** The title, the page's summary ("62 sales recorded") and its main button ("New sale") now share one row; the separate summary row under the title is gone. Sales, Expenses, Products & Services, Customers and Employees use it; Projects, Services and Reports put their view tabs in the title row, and the tabs move under the title when they do not fit (1024 px with the full menu). Phones stack it as before. Built as two places in AppShell's title row that a page fills (`PageHead`, `ListHeader top`, `HeadSlot` in `components/ui.tsx`), so no page draws its own title.
  - **Dropdowns.** Every `select.field` has its own chevron in the theme colour, 16 px in from the edge, with room so the text never runs under it; the browser's arrow sat on the border and disappeared in dark mode. Tab strips no longer show a scrollbar when they scroll.
  - **Insights.** Fast and slow movers is grouped into tabs (Selling faster, Steady, Slowing down, Stopped, Other), and Days of stock left into Out of stock, Run-out date, Not selling, Gathering history. Each tab shows its count, only groups with items get one, it opens on the first (most urgent) group, and lists page by 10. Both now load up to 200 items (was 50) so the counts are complete.
  - **Profit per product or service** pages by 10 on screen; printing and the CSV still include every item.
- **Why:** owner's request, 3 Dec 2026 ("utilize the empty space at the top of each page", the dropdown touching the edge, Insights categories, Profit per product by 10). Owner said Go.
- **Sidebar slide (asked, not changed):** the code is unchanged. Windows' "Animation effects" is off on the owner's PC, so the browser asks for reduced motion and BizPilot switches the slide off on purpose (`globals.css`, reduced-motion block). Turning that Windows setting on brings it back.
- **Feature / task:** UI overhaul, branch `feat/ui-overhaul`.
- **Verified:** `tsc` clean, `npm test` 106/106, production build passes. Demo mode in the browser at 1366, 1024 and 390 px, light and dark: every page has its title row and none scrolls sideways; the Reports tabs drop under the title at 1024; the chevron shows in dark mode; Insights tabs show the right counts; with the page size briefly set to 2 and 3, the Insights and Profit pagers move to the next page and back (then put back to 10); no console errors.
- **Not checked:** a signed-in live account; keyboard arrow-key movement between the new Insights tabs (they are buttons with Tab focus, like the other tab strips).
- **How to undo:** revert the branch.

### 2026-12-03 — [Changed] New Overview merged into `working`; finding 11 fixed

- **What changed:** `feat/overview-layout` (`fadda75`, the one-screen card grid, D-26) merged into `working`. Three conflicts: the Overview body (the new layout kept; the 048 rate-unit change there no longer applies because the new Stock card shows no rate), and this Changelog and the test checklist (both sides kept, section 49 before 50 and 51). QA finding 11 fixed in the new layout: the sale, unpaid-sale and expense counts use thousands separators ("2,856 sales"). An unused `rateLabel` import was removed.
- **Why:** owner's request, 3 Dec 2026 ("merge the new UI").
- **Feature / task:** Overview layout; live QA finding 11.
- **Verified:** `tsc` clean, `npm test` 106/106, production build passes. Demo mode, 6,000-row data, "This year": the new grid renders, "2,856 sales", no sideways scroll, no console errors.
- **Not checked:** a signed-in live account (checklist section 49).
- **Found, not fixed:** in demo mode's "6,000 rows" data the "Customers owe you" tile reads "₱NaN". It is older than this merge: `round2` in `lib/format.ts` returns NaN for figures of 10^15 or more (that data totals ₱45 trillion). Real shops cannot reach it (each sale is capped at ₱100M), so it was left for a separate fix.
- **How to undo:** revert the merge commit.

### 2026-12-03 — [Changed] Migration 048 applied to the live project

- **What changed:** `048_qa_insights_and_sale_titles.sql` applied to the live project through the Supabase connector, verbatim as committed in `e365c92`. Three functions replaced (`stock_runout`, `product_movers`, `create_sale`); no data changed.
- **Why:** owner's request, 3 Dec 2026 ("Apply 048 to live").
- **Feature / task:** live QA findings 8–21 (see the entry below).
- **Verified:** before: live was at 047 and the three functions matched the repo (comments aside). After: all three have exactly the same body on live as on a fresh scratch build of 001–048, comments included; `authenticated` may run them and `anon` may not. Read-only calls as Calibrated's owner (in a read-only transaction): Chicken Adobo Rice is "one large order" (120 plates); as of 2 Dec, Banana cake is "stopped, last sold Nov 8". As of today it reads "falling" again, because the QA run recorded one real 8-slice oversell sale of it dated 2 Dec, which the rule correctly counts. **Not checked:** the signed-in screens (checklist section 51).
- **How to undo:** re-run `stock_runout` from 042, `product_movers` from 045 and `create_sale` from 015.
- **Follow-up:** the screens that show the new wording are on branch `fix/qa-findings-8-21` (not pushed or merged); until it is merged, the live app shows the new verdicts with the old sentences, and old screens ignore the new fields.

### 2026-12-03 — [Fixed] Live QA findings 8–21: Insights stops misreading dropped items and one-off orders; sale form and wording fixes

- **What changed:**
  - **Migration 048** (`048_qa_insights_and_sale_titles.sql`, scratch only, not live). `stock_runout`: an item with no sale for 14 days is "not selling" and leaves the restock count (8). `product_movers`: the same rule gives "stopped" (10), and a trend that one far-bigger-than-usual order produces reads "one large order" (9), decision D-27. `create_sale`: titles group repeats, "Caffe Latte ×2" (12); quantities over 1,000,000 or with more than 3 decimals get their own message before anything is written (16, 20).
  - **Screens.** The movers sentence says when an item last sold and how big the one order was. True minus sign (−) in money, quantities, margins and movers percentages (13). Inventory, Products and Menu use the shared unit wording: "−3 slices", "12,500 pieces" (14). Rates carry the unit: "about 6 kg a week" (15). Quantity fields take 3 decimals and at most 1,000,000 (16, 20). Ingredients with no selling price are left out of the sale item picker (17). Customer and item pickers get a search box once a list passes 12 entries (18). Every form ignores a second submit while the first is still saving, so a same-instant double click records one sale (19). Settings' 11px note is 13px; Services' appointment blocks and legend use a full outline instead of a coloured side bar (21).
- **Why:** findings 8–21 of the 2 Dec live QA (`docs/reviews/2026-12-02-live-qa-break-test.md`). Owner said Go on 3 Dec, leaving the new Overview for later.
- **Feature / task:** branch `fix/qa-findings-8-21`, made from `working`.
- **Verified:** scratch Postgres 17, fresh build of 001–048: `supabase/tests/22_test_048_qa.sql` 27/27 (café history with the dropped cake, the 120-plate order, the steady and growing rice shops); `21_test_047_security.sql` 313/313; `11_attack_tests.sql` 257/257. Live bodies of the three functions matched the repo before writing 048 (`product_movers` differs only by stripped comments). `npm test` 106/106 (8 new in `lib/qa-findings.test.ts`), `tsc` clean, production build passes. Demo mode in the browser: rates show units, movers show "−60%", the customer search filters 180 customers, quantity 0.0004 and 1,000,001 are refused by the field, no console errors. **Not checked:** the live screens (048 is not applied; signing in needs the owner).
- **How to undo:** re-run `stock_runout` from 042, `product_movers` from 045 and `create_sale` from 015; revert the branch.
- **Follow-up:** finding 11 ("1189 sales" without a comma) is in the new Overview on `feat/overview-layout`, not merged, so it is not fixed here. Applying 048 to live needs the owner's OK. Purchases still check money before quantity (finding 20 only covered sales).

### 2026-12-03 — [Security] Migration 047 applied to the live project

- **What changed:** `047_security_fixes.sql` applied to the live project through the Supabase connector, verbatim as committed in `81d3db8`. Rules and functions only; no data changed.
- **Why:** owner's request, 3 Dec 2026 ("Yes, apply 047").
- **Feature / task:** security fixes from the 2 Dec live QA (see the entry below).
- **Verified:** before: live was at 046, and the live bodies of the five functions 047 replaces and builds on (`save_appointment`, `set_member_role` and the others) matched the repo apart from comments, so nothing hand-made on live was overwritten. After: all 19 functions 047 defines have exactly the same body on live as on a scratch build of 001–047 (checksums compared one by one); the old "creator can add membership" rule is gone; signed-in users may update only name, industry and modules on a business and only the ten app columns on a report schedule; all 12 new or replaced triggers and both indexes exist; the security advisor lists the same items as before 047 and nothing new. **Not checked:** signed-in screens on live (checklist section 50).
- **How to undo:** each section of the migration has its own HOW TO UNDO steps.
- **Follow-up:** your click-through, checklist section 50. Screens that should hide buttons the database now refuses (see the entry below).

### 2026-12-03 — [Security] Migration 047: ten permission, money and stock holes closed (scratch only, not live)

- **What changed:** one new migration, `supabase/migrations/047_security_fixes.sql`, safe to re-run. It fixes the seven "must fix" findings from the 2 Dec live QA (`docs/reviews/2026-12-02-live-qa-break-test.md`), plus three more found by attacking the first version:
  1. A removed admin can no longer make themselves owner again: the "creator can add membership" rule is gone, and `created_by` on a business can no longer be changed from the app (only name, industry and modules).
  2. Two payments sent at the same moment can no longer overpay a sale or purchase (the row is locked while the balance is checked).
  3. Deleting a sale or purchase puts back exactly the stock it moved, read from the stock history, instead of guessing from the item's current settings.
  4. Turning stock tracking off, changing an item's unit, or changing a recipe yield needs "Manage stock", and every such change goes in the activity log.
  5. Changing who gets credit (commission) for a sale needs owner, admin, manager or "See pay". The person who recorded the sale can still name the staff within 10 minutes if none was set. Logged.
  6. Dates are checked on the server: nothing before 2000, nothing after tomorrow (Manila time); expenses may be up to one year ahead.
  7. Scheduled report emails need "See reports", "See all sales" and "See all expenses", when set up and again at send time. Without them a manager can only pause or delete a schedule. Recipient changes are logged.
  8. (found by the attack round) Changing an item's unit conversions, which silently rescales recipes, needs "Manage stock". Logged.
  9. (found by the attack round) Staff can no longer put themselves on a colleague's booked appointment to take the commission when it is completed. Logged.
  10. (found by the attack round) A removed or demoted admin's invite links stop working.
- **Why:** owner's request, 2 Dec 2026 ("Security 1-7 first"), with two choices accepted: expenses may be dated up to a year ahead, and owner/admin/manager or "See pay" may change sale credit.
- **Feature / task:** security fixes from the live QA break test.
- **Files:** `supabase/migrations/047_security_fixes.sql`; tests `supabase/tests/21_test_047_security.sql` and `supabase/tests/21b_race_047.sh`.
- **Verified (scratch Postgres 17, stubs + migrations 001–047, never the live project):** 047 applies and re-runs cleanly. `21_test_047_security.sql`: 313 checks, 0 failures (by section 39, 23, 14, 34, 30, 48, 48, 26, 33, 18); each attack is refused and the app's own paths still work. `21b_race_047.sh`: two real sessions paying the same balance at once, 4 of 4 races pass (only one payment lands); without 047 all 4 overpay. The older attack suite `11_attack_tests.sql` still passes 257 of 257, and suites 01–20 still finish with no error. The attack round ran three rounds of independent attackers: round 1 found 3 holes, round 2 found 2, round 3 found 1; all six were reproduced, fixed and re-tested (items 7's pause rule, 8, 9, 10, and a test-file ordering bug). App: type check passes, `npm test` 98/98, production build compiles. The app's own calls were checked against the new rules (report schedule edits, appointment edits keep the lead first and send the saved shares, `set_sale_staff` only right after `create_sale`). **Not checked:** the live project (047 is not applied), signed-in screens.
- **How to undo:** each section of the migration has its own HOW TO UNDO steps (re-run the earlier function body named there).
- **Follow-up:** apply 047 to the live project (needs the owner's OK). Screens: hide Track stock, unit and conversions for people without "Manage stock", and hide schedule edit buttons for managers missing a report permission (the database refuses them with a plain-English message today). A column added to `businesses` or `report_schedules` later must be added to their update grants. Findings 8–21 of the QA report are still open.

### 2026-12-02 — [Changed] The Overview fits one laptop screen: a grid of cards (D-26)

- **What changed:** the Overview was 2,455 px tall at 1366×768 (3.2 screens). It is now one title row (Overview, the period, the Period picker; the greeting and subtitle are gone), a big Sales card with the chart beside six figure tiles (Cash received, Customers owe you, Expenses, Gross profit, Net profit, Projected next 7 days), and a row of small cards: Stock, Food cost, Appointments, Projects (each only with its module), Top sellers, Expenses by category, Recent activity. Recent sales and recent expenses are now one "Recent activity" card. Every card title (with a chevron), tile and row opens the page or list behind it; the chart still opens the day sheet. Expense categories are a segmented gold share bar with a legend; a ring was built first and dropped because at 200 px its legend had room for one letter.
- **Why:** owner's request, 2 Dec 2026 ("as much as possible I don't want it to be scrollable … utilize the space"), with the choices recorded as D-26.
- **Feature / task:** Overview layout.
- **Files:** `components/modules/Dashboard.tsx` (layout only; the data loading is unchanged), `components/overview/OverviewParts.tsx` (new: `Tile`, `Card`, `Headline`, `MiniRow`, `Rows`, `BarRow`, `CategoryShare`), `components/AppShell.tsx` (no greeting block above the owner's Overview; less bottom padding there), `app/globals.css` (`.ov-*` classes), `Design_System.md` (rule 3 exception, §4.3, §5.1), `docs/TEST_CHECKLIST.md` (section 49).
- **Verified:** `npx tsc --noEmit` clean, `npm test` 98 of 98, `npm run build` clean. In a browser (demo data, with the preview banner and the dev-only data switch removed to match a real account): at 1366×650, the space a 1366×768 laptop leaves inside Chrome, the Backstage PH business (five small cards) measures exactly 650 px tall with no scroll in either direction, light and dark; the full demo, which switches on all four modules (seven cards), wraps into a second card row and scrolls by one row, as planned. No card overflows its box and no title or amount is cut at 1366, 1920×970, 768 and 390; no sideways scroll at any of them. Found and fixed on the way: the top band grew past its height when the chart had first been drawn at tablet width (its grid row is now pinned), the chart's hidden tooltip box pushed a phone 76 px sideways (the chart area now clips), and "2 sales with a balance" wrapped right-aligned in a phone tile. Impeccable's detector reports nothing in the new code (its two findings are the sidebar's existing gold marker, §4.1).
- **Trade-offs to know:** names in the small cards are cut with "…" on one line (the full name is in the tooltip and on the page the row opens), unlike the two-line names in lists from the 23 Nov audit; there is no room for two lines at this size. A recent sale or expense opens its list searched for that description on that day, because the lists cannot open one record by address yet.
- **Not checked:** a signed-in live account, keyboard-only use across the whole grid, and 200% browser zoom.
- **How to undo:** revert the commit on `feat/overview-layout`.
- **Follow-up:** none required. If the owner wants no scroll with six or more cards too, the next lever is collapsing the sidebar to icons by default on screens under 1440 px.

### 2026-12-02 — [Security] Migration 046 applied to the live project; merged screens checked

- **What changed:** `046_close_public_helper_grants.sql` applied to the live project through the Supabase connector. Grants only, no data touched.
- **Why:** owner's request, 2 Dec 2026 ("migrate it and check screens").
- **Feature / task:** gap-closing pass, task 53.
- **Verified:** before: live had 044 and 045 but not 046, and the four helpers carried the PUBLIC grant (`anon` could run them) while `can_read_evaluation_file` held its own `anon` grant, exactly as the file assumes. After: `is_business_member`, `has_business_role`, `can_view_evaluation` and `is_assigned_to_appointment` read `{postgres, authenticated, service_role}`, `anon` cannot run them and `authenticated` still can; `can_read_evaluation_file` unchanged. The Supabase security advisor now lists only the three functions meant for signed-out visitors (`can_read_evaluation_file`, `get_business_invite`, `get_shared_evaluation`). Screens, demo mode on the dev server: Overview and Insights render with no console errors; units read "8 cups", "24 bottles", "12 L"; movers reads "60 cups … against 30 cups"; the Backstage PH variant (`?data=backstage`) shows its own name, movers and Stock card; no horizontal overflow at 375px. **Not checked:** dark mode, signed-in live screens, and a real `/join` or `/share` link after 046 (the scratch test said they do not touch these helpers).
- **How to undo:** `grant execute on function public.is_business_member(uuid) to public;` and the same for the other three.
- **Follow-up:** Supabase Auth → Policies → Minimum password length is still the server default (see the password entry); raising it to 8 is a dashboard setting for the owner.

### 2026-12-02 — [Changed] Seven 23 Nov branches merged into `working`; attack leftovers removed from `main`

- **What changed:** merged into `working`, in this order: `feat/product-movers`, `fix/money-short`, `fix/anon-grants`, `fix/password-rules`, `fix/demo-line-items`, `fix/test-fidelity`, and the BACKSTAGE PH persona from `demo/backstage-ph`. Conflicts: the Changelog (both sides kept; D-23, D-24, D-25 in order); `lib/analytics.ts` imports (both kept); test-fidelity's `qtyUnit` ("3 cups") applied on top of `working`'s `rateLabel`, D-23 restock rule and two-line names in `StockRow`, the Overview Stock card and Insights. The movers sentence now uses `qtyUnit` too, which removes the "60 cup" wart noted in the movers entry. `demo/backstage-ph` was not merged as it stands: it carries an old copy of movers numbered 043, which clashes with the live 043. Only its three persona commits were ported (on `merge/backstage-ph`), with its demo switch option moved into `components/QaDataSwitch.tsx` (where the switch now lives) and its Stock card fed the real demo line items. Separately, `main` lost the Font Awesome files left over from the November attack upload (`209af1d`); nothing referenced them.
- **Why:** owner's request, 2 Dec 2026 ("merge the clean two, and fix the conflicts, and merge into working once done").
- **Feature / task:** integration.
- **Files:** `Changelog.md`, `lib/analytics.ts`, `lib/analytics.test.ts`, `components/StockRow.tsx`, `components/modules/Dashboard.tsx`, `components/modules/Insights.tsx`, `components/QaDataSwitch.tsx`, `lib/demo-data.ts`, `lib/qa-data.ts`.
- **Verified:** before merging, every remote branch scanned for the November malware (no `init`, no `node init` scripts, no long hidden lines, `.env` rules present). After: `npx tsc --noEmit` clean, `npm test` 98 of 98, `npm run build` clean. Scratch Postgres 17: all 46 migrations from empty with no error, 044/045/046 re-run safely, big seed loads, attack suite 257 of 257 passed with no failures listed, 043 suite "72 results the same before and after", 045 suite on its own fresh database matches every MUST_BE (8 items, M12 refusal passes). **Not checked:** the screens in a browser, including the Backstage PH demo switch.
- **How to undo:** reset `working` to `f99a9e7` (before these merges), or revert the individual merge commits.
- **Follow-up:** (1) `046_close_public_helper_grants.sql` is still not applied to live; the owner decides. (2) `fix/password-rules` and `fix/test-fidelity` were never applied anywhere live, which is fine since they are front-end only. (3) `demoMovers` still uses fixed profiles; the demo-line-items entry suggests rewriting it to read the real demo lines now that movers is in. (4) Other screens (Inventory, Products, Menu) still print "8 cup"; test-fidelity changed only the analytics screens.

### 2026-11-23 — [Fixed] Demo sales carry real line items, so five screens stop pretending

- **What changed:** every sample sale now has the items it actually contained (`DEMO_SALE_LINES` in `lib/demo-data.ts`), and a day's takings are the sum of its lines rather than a figure the lines were invented from. The demo twins read those lines the way the database functions read `sale_items`: stock run-out counts what was sold and expands a dish into its recipe (a latte draws down beans and milk, as `recipe_use` does for real), cost of goods and cost coverage are worked out per line, and best sellers, the profit-per-item table and the sales report's `by_item` fill in. The sales report's product filter, which was disabled in preview mode, now works. The three "Item-level data is not available in preview mode" messages are gone, because it is. The product mix moves across the ten weeks on purpose - iced coffee +35%, the latte -45%, bottled water flat - so the analytics have something true to find; the weekday shape, the closed Sundays and the PHP 95,000 catering outlier are unchanged, and the outlier is one custom line, as a real one-off would be. `lib/qa-data.tsx` is split into `lib/qa-data.ts` (the variants) and `components/QaDataSwitch.tsx` (the dev-only switch), because the test build cannot compile JSX and `demo-data.ts` could not be tested at all while it imported one.
- **Why:** the single invented line was the root behind several separate workarounds, found while going through the gaps the owner asked to close, 23 Nov 2026. The most visible symptom was a demo t-shirt reading "62 a day" because stock usage was shared out evenly across the shelf by value; gross profit equalling sales exactly (cost of goods 0) was the quietest.
- **Feature / task:** gap-closing pass, task 50
- **Files:** `lib/demo-data.ts`, `lib/demo-data.test.ts` (new), `lib/analytics.ts`, `lib/dashboard.ts`, `lib/profit.ts`, `lib/reports.ts`, `lib/schedules.ts`, `lib/workspace.tsx`, `lib/qa-data.ts` (was `.tsx`), `components/QaDataSwitch.tsx` (new), `components/modules/Dashboard.tsx`, `Insights.tsx`, `ProfitReport.tsx`, `SalesReport.tsx`, `app/page.tsx`
- **Verified:** `npx tsc --noEmit` clean; `npm run build` clean; `npm test` 79 of 80 pass, the one failure being the known `moneyShort` ICU test that already fails on `working` and is fixed on `fix/money-short`. New tests hold every sale's lines to its amount, hold the four amounts the owner's checklist searches for (12,800 / 6,450 / 9,200 / **3,850**), hold every line to a product that exists at that product's listed price, and prove usage is computed rather than shared out. Checked in a real browser (Playwright, preview mode): a sale opens to its items, cost of goods reads PHP 49,913.10 against PHP 164,315.00 of sales, Top sellers lists four items, the profit-per-item table shows 65% / 76.2% / 100% / 44% margins, the product filter narrows the sales report to the chosen item, and the Reports, Insights and Inventory tabs load with no console errors. Stock now reads: iced coffee out today, water 1 day, fresh milk 5 days, coffee beans 29 days. **Not checked:** the QA variants' own screens beyond confirming they still fall back, and the movers twin, which lives on the unmerged `feat/product-movers` branch.
- **How to undo:** commit `5fa7e53` on `fix/demo-line-items`.
- **Follow-up:** when `feat/product-movers` merges, `demoMovers` should be rewritten to read `DEMO_SALE_LINES` instead of its hand-written list; the data is already shaped for it (+35% / -45% / flat, and the Thursday consultation trips the one-off rule). Not pushed: `fix/demo-line-items` is local, awaiting the owner's approval.

### 2026-11-23 — [Security] Password minimum raised to 8, without locking out existing owners

- **What changed:** the shortest password BizPilot accepts went from 6 characters to 8, on sign-up and on the reset screen alike, both now judging a password by one shared rule (`passwordProblem` / `newPasswordProblem` in `lib/password-reset.ts`). Before that, sign-in learned to handle Supabase's `weakPassword`: an owner whose password predates the new minimum is still signed in and gets a notice asking them to change it, instead of a refusal they cannot act on. No character-class rule was added.
- **Why:** 6 was the Supabase default, never a decision (`Security.md` rule 25 says use the provider, not that its defaults are right). Found while going through the gaps the owner asked to close, 23 Nov 2026. Leaked-password protection, which is what actually catches `password1`, is a Supabase Pro feature and is not available (owner, 23 Nov 2026), so length is the only lever here.
- **Feature / task:** gap-closing pass, task 52
- **Files:** `lib/password-reset.ts`, `lib/password-reset.test.ts`, `components/AuthScreens.tsx`, `lib/workspace.tsx`
- **Verified:** `npx tsc --noEmit` clean. `npm test` 75 of 76 pass; the one failure is the known `moneyShort` ICU test that only fails under Node and is already fixed on `fix/money-short` — it fails on `working` untouched and none of the files above are involved. New tests cover the 8-character rule, that sign-up and reset give the same verdict for the same password, and that the weak-password notice reads as a nudge rather than a failure. **Not checked:** the live sign-in path with a real short-password account, because the Supabase Auth minimum is still 6 so `weakPassword` never fires yet.
- **How to undo:** commit `a7866ab` on `fix/password-rules`.
- **Follow-up:** the owner needs to raise **Supabase Auth → Policies → Minimum password length to 8** in the dashboard; it is the setting that is actually enforced, and the app rule only stops the screen sending something the server would refuse. Until it is raised, new accounts are held to 8 by the app and to 6 by the server, which is safe but inconsistent. Not pushed: `fix/password-rules` is local, awaiting the owner's approval.

### 2026-11-23 — [Fixed] Migration 044 landed as a no-op; 046 actually closes the four helpers

- **What changed:** 044 was applied to the live project and changed nothing, because `anon` never held a grant of its own on the four helpers. They carry the PUBLIC grant Postgres gives every new function, and `anon` inherits it — `{=X/postgres, postgres=X, authenticated=X, service_role=X}`, where the empty left-hand side is PUBLIC. A helper this project closed properly, `has_perm`, has no PUBLIC entry at all. `046_close_public_helper_grants.sql` revokes from PUBLIC and re-grants to `authenticated` and `service_role` explicitly. 044 itself was also corrected before it was applied: it had revoked `can_read_evaluation_file`, which must stay, and now keeps it. `npm test` deletes `.test-build` before running, because the note added on 19 Nov did not stop the same stale-build confusion happening again today.
- **Why:** found by checking the live grants after applying 044 rather than trusting that applying it had done something, 23 Nov 2026.
- **Feature / task:** gap-closing pass, task 53
- **Files:** `supabase/migrations/046_close_public_helper_grants.sql` (new), `supabase/migrations/044_close_anon_helper_grants.sql`, `Changelog.md`, `package.json`
- **Verified:** two seeded databases built from all 46 migrations in the live order, one with 046 and one without, each probed as `anon` and as `authenticated` across every table those roles can select in `public` and `storage`. `authenticated`: identical on all 31 tables. `anon`: identical on 23, and on 8 (`businesses`, `business_members`, `evaluations`, `evaluation_access_log`, `member_permissions`, `notification_preferences`, `recipe_lines`, `unit_conversions`) a read that returns 0 rows today becomes `permission denied for function`. No data is reachable either way. The signed-out pages were read to check none of them touches those tables: `/join` and `/share` use `get_business_invite` and `get_shared_evaluation`, the share file comes from the `open-shared-evaluation` Edge Function on the service role, and the workspace loads nothing until there is a user. **Not applied to live** — it is a behaviour change for signed-out callers and the owner should decide.
- **How to undo:** `grant execute on function public.is_business_member(uuid) to public;` and the same for the other three.
- **Follow-up:** the owner's call on whether to apply 046.

### 2026-11-23 — [Changed] Migrations 044 and 045 applied to the live project

- **What changed:** `044_close_anon_helper_grants.sql` and `045_product_movers.sql` applied to the live project through the Supabase connector, at the owner's request. No data changed; 045 adds one function and 044 only moves grants.
- **Why:** owner's request, 23 Nov 2026 ("apply what you need to apply").
- **Feature / task:** fast and slow movers; anon grants.
- **Verified:** before applying, all 45 migrations were built from empty in the live order on a scratch Postgres 16, the attack suite passed 260 of 260, the movers suite matched every MUST_BE assertion (1 rising, 1 falling, 2 steady, 1 new, 1 stopped, 1 too_few_sales, 1 one_off, 8 items), and Binsoy's own 043 suite reported its 72 results identical with 044 and 045 present. After applying, `product_movers` was called on the live "test business" as its owner: 5 items read `new`, and "dubai chewie" — 90 units in the recent window against 1 in the prior — correctly reads `too_few_sales` with no percentage, where a naive version would have claimed +8,900%. The grant check afterwards is what exposed 044 as a no-op (entry above).
- **How to undo:** `drop function public.product_movers(uuid, int, date);` for 045; 044 changed nothing to undo.

### 2026-11-23 — [Added] Fast and slow movers (migration 045)

> Numbered 045, not 043: Binsoy took 043 for `043_reports_read_lines_once` and applied it to the live project on 23 Nov while this work was still local, and 044 is `044_close_anon_helper_grants` on `fix/anon-grants`. Nothing in the migration changed with the renumber.

- **What this is:** analytics 3 of the six planned for launch. For every product, whether it is selling faster or
  slower than it was four weeks ago — and, just as often, a plain statement that it cannot be said yet.
- **Where the numbers come from:** `sale_items`, **not** `stock_movements`. This is a deliberate departure from
  D-17, which sends days-of-stock-left to the movements table, because the two are asking different questions.
  Stock depletion is about what left the shelf, so a dish must be counted through its ingredients. Popularity is
  about what a customer chose, so a dish must be counted as itself — an owner asking "is the sisig selling?" does
  not want an answer about pork belly.
- **The verdicts:** `rising`, `falling`, `steady`, `new`, `stopped`, `one_off`, `too_few_sales`. The last three
  are refusals, and they are shown rather than hidden: an owner who cannot find an item on this screen will
  assume the screen is broken.
- **When it refuses, which is the part that matters.** Three selling days in **both** windows before any trend
  (D-16's bar, per item). A move of at least 25%, because 20 units to 23 is noise. And no trend at all when more
  than half a window's quantity came from a single line.
- **That last rule took two attempts, and the test is what caught it.** The first draft re-ran the comparison
  with each window's biggest line removed and asked whether the two runs agreed. That passed the catering-order
  trap and **failed the opposite case**: a shop selling three sacks of rice every week, in both windows, came out
  as "one large order" when nothing of the sort had happened — because trimming the earlier window distorted a
  window that had no outlier in it. The rule that holds is simpler and has no such edge: **no single line may be
  more than half a window.** Both cases now have their own test, in SQL and in TypeScript.
- **Ordering is part of the feature.** What moved comes first, loudest change at the top; then what has stopped,
  which is money sitting on a shelf; then new and steady; then the two "we cannot say" groups.
- **Permissions:** the same two the forecast needs. This reads every sale in the business, so a cashier limited
  to their own sales must not be able to read the whole order book one product at a time. Tested on its own.
- **Feature / task:** Stage 2, analytics 3 of 6.
- **Files:** `supabase/migrations/045_product_movers.sql`, `supabase/tests/20_test_045_product_movers.sql`,
  `lib/analytics.ts` (`classifyMover` is shared with the demo twin so the rules are unit-testable),
  `lib/analytics.test.ts`, `components/modules/Insights.tsx`.
- **Demo mode note worth keeping.** Demo sales carry no product line items at all — `workspace.tsx` fabricates a
  single custom line with no product — so unlike the forecast twin this cannot be computed from demo sales.
  Each product gets a fixed profile which is then put through the **same** `classifyMover` the database uses, so
  the rules on screen are real even though the quantities are invented. The profile order is deliberate: "stopped
  selling" sits last, because the stock card on the same screen draws its items from the front of the same list,
  and demo mode was showing one card saying an item had not sold in 4 weeks directly above another saying it runs
  out in 2 days. A demo that argues with itself reads as a broken product.
- **Verified:** 38 migrations from an empty database, 045 re-applied safely, **12 SQL test groups** covering every
  verdict and both halves of the bulk-order trap, all eight earlier suites still pass, **attack suite 261 of 261**
  — it went up by one because the suite discovers analytics functions automatically and confirmed an outsider is
  refused. **8 new TypeScript tests**, typecheck clean, production build, and a browser check at 1280px and 360px
  in light and dark with no console errors and no horizontal overflow.
- **Two things the browser caught** that no test would have: the neutral badges were rendering a `Minus` icon that
  read as a stray dash ("– New"), and the demo contradiction described above.
- **Known wart, not introduced here:** units are shown exactly as the owner typed them, so a countable unit reads
  "60 cup" rather than "60 cups". The rest of the app does the same ("Stock: 8 cup"), so this was left alone
  rather than fixed in one screen only. Worth a single app-wide decision.
- **Verified since:** applied to the live project on 23 Nov 2026 and called on live data; see the "Migrations 044 and 045 applied" entry on `fix/anon-grants`. Owner check: checklist section 48.
- **How to undo:** `drop function public.product_movers(uuid, int, date);`. Nothing else reads it, and the screen
  hides the section when the call fails.
### 2026-11-23 — [Changed] Migration 043 applied to the live project

- **What changed:** `043_reports_read_lines_once.sql` (entry below) applied to the live project through the Supabase
  connector, verbatim as committed in `b968fad`. No data changed.
- **Why:** owner's request, 23 Nov 2026 ("Apply").
- **Feature / task:** Reports and Overview speed (entry below).
- **Files:** `docs/PROGRESS_REPORT.md`, `docs/TEST_CHECKLIST.md` (section 47), `PROJECT_ROADMAP.md` (status only).
- **Verified:** before applying, the live `profit_report` and `dashboard_summary` matched the 027 and 036 bodies
  exactly (whitespace ignored), so 043 replaced only what test 19 compared against. After: the live functions match
  the committed 043 exactly, same grants (`authenticated` only, not `anon`), and 043 is in the migration history.
  For both live businesses with sales (15 and 1 sales), the Profit report with and without detail and the Overview
  were fingerprinted as the owner for 7 periods (today to 10 years) before and after: 42 of 42 identical. Read-only
  queries; the test identity set for them was cleared afterwards. **Not checked:** speed on live (too little data to
  show a difference), and the screens in a signed-in browser.
- **How to undo:** re-run the `profit_report` body from `027_view_costs_permission.sql` and the `dashboard_summary`
  body from `036_report_number_fixes.sql` in the Supabase SQL Editor.
- **Follow-up:** merge `perf/reports-load` into `working` so the repo matches the live database.

### 2026-11-23 — [Speed] Profit report and Overview read each period's sale lines once (migration 043)

- **What changed:** `profit_report` (Reports → Profit & loss) and `dashboard_summary` (the Overview, and the
  automated reports through `build_report_summary`) now read the period's sales, sale lines and expenses once each
  and build every figure from those. Before, every part of the answer (totals, cost of goods, chart, item table)
  read the business's *whole* sale-line history again and matched it to the period afterwards. Same formulas, same
  fields. One deliberate difference: entries that tie (same profit, revenue or category total) are now in name order;
  before, their order was random.
- **Why:** the 23 Nov live UI audit timed Reports at about 2.9 s. Measured first (Optimization.md rule 6):
  - Opening Reports makes 4 `profit_report` calls at once (the chosen period with detail, plus today, this week and
    this month) and 3 small table reads. The screen does not download sales.
  - Inside, each call read all of the business's sale lines 2–4 times (`Seq Scan on sale_items`, 80,000 rows to find
    1,788), so about 10 full reads per open; the Overview's 2 calls about 6.
  - At live size (2,288 sales, 3,141 lines) the 4 calls finished in about 130 ms on scratch, so the database alone did
    not explain 2.9 s. In the browser: production build, demo mode, first open 0.46 s; dev server first open 4.25 s,
    of which 3.7 s is the dev server compiling the screen on first request. The audit did not record which server it
    used, so the 2.9 s was probably mostly dev-server compile time plus network. The database cost grows with history.
  - Tried and dropped: only reordering the join (same results, not faster).
- **Before → after** (scratch PG 17, owner, warm, median of 3; the code in the browser is unchanged):

  | Call | 60,000 sales / 80,000 lines | Live-sized cafe (2,288 / 3,141) |
  | --- | --- | --- |
  | Profit report, this month, with detail | 400 → 128 ms | 154 → 113 ms |
  | Profit report, this month, totals only | 141 → 69 ms | 44 → 54 ms |
  | Profit report, last 90 days | 612 → 182 ms | 166 → 93 ms |
  | Profit report, last 365 days | ~2,000 → 770 ms | 175 → 96 ms |
  | Overview, last 30 days | 305 → 100 ms | 89 → 62 ms |
  | Overview, this year | 1,266 → 459 ms | 138 → 82 ms |

  The totals-only call is 10 ms slower at cafe size; it runs alongside the detail call, so the screen does not wait
  for it.
- **Security.md:** rules 4, 7, 14, 18, 23. Same membership and "See cost prices and profit" checks first, same
  SECURITY INVOKER mode, so row-level security still decides which sales a person sees; costs still come only through
  `visible_item_costs()`; no SQL built from text; same grants.
- **Feature / task:** follow-up from the live UI audit (`docs/reviews/2026-11-23-live-ui-audit.md`, Reports load time).
- **Files:** `supabase/migrations/043_reports_read_lines_once.sql` (new), `supabase/tests/19_test_043_read_lines_once.sql`
  (new), `docs/PROGRESS_REPORT.md`, `docs/TEST_CHECKLIST.md` (section 47), `PROJECT_ROADMAP.md`.
- **Verified:** scratch database: test 19 copies the old functions, applies 043 twice (safe to re-run) and compares
  72 results (owner, staff with costs but not "See all sales", staff without costs; 8 periods from today to 1,000
  days and an empty month; Profit report with and without detail; Overview): all identical apart from tie order.
  Staff without costs are refused the Profit report and see no costs on the Overview; staff with costs but not
  "See all sales" still see only their own sales; outsider and signed-out visitor refused; 90-day sales, cost of goods
  and net profit match the tables to the cent and the chart adds up. Ponytail review: no findings. **Not checked:**
  the live project (043 is not applied there), network time to Supabase, Reports timed on a production deploy.
- **How to undo:** re-run the `profit_report` body from `027_view_costs_permission.sql` and the `dashboard_summary`
  body from `036_report_number_fixes.sql`; or revert the commit before 043 is applied.
- **Follow-up:** apply 043 on the live project (owner's OK), then time Reports on a production build (Vercel
  preview) rather than `npm run dev`.

### 2026-11-23 — [Fixed] Findings from the live UI audit

- **What changed:** the fixes from `docs/reviews/2026-11-23-live-ui-audit.md`, on branch `fix/live-audit-findings`.
  - **One restock rule (D-23).** The Overview and Inventory now count the same items: out, at or below the reorder
    level, or running out within 7 days. Inventory gains a "Runs out within a week" count and filter, and those items
    read "Running out". "Needs attention" includes them. Inventory loads the run-out figures for this (one extra read).
    The "Runs out within a week" and "Needs attention" filters work on the products already loaded, because the
    server's product search does not know run-out days; the other filters stay on the server.
  - **Readable names.** The Overview's small lists (Stock, Top sellers, recent sales and expenses, and the rest) wrap a
    long name to two lines instead of cutting it off, with the full name on hover and for screen readers.
  - **Thousands separators** in the shared pager and filter summary ("Showing 1 to 10 of 2,288", "Page 1 of 229") and
    in the Sales, Expenses and Purchases headers ("2,288 sales recorded").
  - **Rates in plain words:** "about 12 a day", "about 3.3 a day", "about 4 a week", "about 1 a month" (`rateLabel`).
  - **Small fixes:** the chart's "today" marker sits on today's bar; on phones a money figure of 11+ characters
    (₱100,000.00 and up) gets its own line under its label; the cost-price warning no longer tells the owner to fix
    one-off typed items they cannot fix (one shared sentence for the Overview and the Profit report). The database does
    not say which kind the missing lines are, so the sentence covers both rather than guessing.
- **Not done:** Reports taking about 2.9 s with 90 days of data. Optimization.md asks to measure first; that is its own
  investigation.
- **Files:** `lib/inventory.ts`, `lib/analytics.ts`, `lib/dashboard.ts`, `lib/restock.test.ts` (new),
  `components/modules/Inventory.tsx`, `components/modules/Dashboard.tsx`, `components/modules/Insights.tsx`,
  `components/modules/ProfitReport.tsx`, `components/modules/Sales.tsx`, `components/modules/Expenses.tsx`,
  `components/modules/Purchases.tsx`, `components/StockRow.tsx`, `components/ui.tsx`.
- **Verified:** `npm test` 78 of 78 (4 new tests), also with TZ=America/New_York; type check and production build
  pass. Demo mode in the browser: with "Max amounts" Inventory shows 2 running low, 1 out, 1 running out within a week,
  and the Overview "4 to restock" with the same four items; the new filter and "Needs attention" list the right items;
  long names wrap to two lines with the full name as a tooltip; "6,000 sales recorded" and "Showing 1 to 10 of 6,000"
  with "6,000 rows"; rates read "about 3 a day"; the "today" marker sits on Nov 23; at 360 px the money labels use the
  full width; no console errors. **Not checked:** the live project signed in (no database change, so nothing to apply),
  and lint (not configured).
- **How to undo:** revert the merge of `fix/live-audit-findings`.
- **Follow-up:** Reports load time (measure first).

### 2026-11-23 — [Security] Live UI test with simulated data in "Calibrated", then removed

- **What changed:** nothing in code. At the owner's request, 90 days of tagged test trading ("[SIM]") was added to the
  live business "Calibrated", the app was tested in the browser signed in as its owner (the owner signed in; the
  assistant did not handle the password), and every test row was then deleted.
- **Why:** owner's request, 23 Nov 2026: run the tests in the browser with `/impeccable` and `/break-ui` on a real
  business with lots of data, then delete the data.
- **Data added, then removed:** 2,287 sales, 3,141 sale lines, 3,311 stock movements, 58 expenses, 15 products, 30
  customers, 5 staff, 7 categories. Inserted as the database owner (like `supabase/tests/02_seed_big.sql`), after the
  same script ran on the scratch database first. A snapshot of every Calibrated row ID was taken before.
- **Verified after cleanup:** every Calibrated table matches the snapshot (the original sale, expense, product,
  stock movement, purchase, attachment, member and invite, same IDs); the audit log is back to its 6,021 entries
  (IDs 15-6035, the entries created by deleting the test rows were removed too); the original product's stock is 16;
  zero "[SIM]" rows remain anywhere. Deletion ran in one transaction that would have stopped if any row to delete
  was not tagged "[SIM]".
- **Findings:** `docs/reviews/2026-11-23-live-ui-audit.md` (impeccable audit 16/20, plus break-ui results).
- **How to undo:** nothing to undo; the live data is back as it was.
- **Follow-up:** the findings in the review file.

### 2026-11-23 — [Removed] Old branches that were already in `working`

- **What changed:** deleted 11 branches on GitHub and 23 on the owner's PC. Every one was checked to be fully inside
  `working` first, so no work was lost. GitHub now has only `main` and `working`. The two extra work folders
  (`Bizpilot-analytics-fix`, `Bizpilot-getstarted`) were removed; their `node_modules` links were taken out first so
  the real `node_modules` was not touched.
- **Why:** owner's instruction, 23 Nov 2026 ("delete the other branches not in use").
- **Kept:** `main`, `working`, `docs/import-plan` (one commit not in `working` yet), and `fix/text-scaling` and
  `claude/suspicious-matsumoto-075c48` (used by the open text-size session). The local `evidence/*` tags from the
  November incident are untouched and must never be pushed.
- **Deleted on GitHub** (last commit of each):
  - `abib` `46d90cb`
  - `analytics-033` `68f8448`
  - `chore/claude-code-setup` `8ffba8b`
  - `docs/analytics-brief` `0cbda1e`
  - `feat/get-started-card` `fd18f07`
  - `fix/analytics-033-review` `8bc0bf0`
  - `kirk-test` `c003e1f`
  - `kirky-dog` `ef9e3cf`
  - `merge-projects` `b34c409`
  - `optimization` `128b9f1`
  - `security-foundation` `da9af02`
- **Deleted on the PC:** `chore/claude-code-setup` `8ffba8b`, `chore/merge-kirky-abib` `dd213f0`, `docs/analytics-brief` `0cbda1e`, `docs/analytics-import-notes` `183dc30`, `docs/changelog` `419029e`, `docs/dev-update` `18092d5`, `docs/improvements-design` `ce1cd4a`, `docs/incident-2026-11-17` `af32de2`, `docs/owner-answers` `b5f53d6`, `docs/owner-standards` `8de5734`, `docs/review-033-034` `0934180`, `feat/forgot-password` `2578633`, `feat/icon-and-404` `e15be4a`, `feat/paging-step2-lists` `9d7c883`, `feat/paging-step2-part2` `7c09eda`, `feat/sidebar-and-addresses` `c7b19cd`, `fix/analytics-033-review` `8bc0bf0`, `fix/csv-formula-cells` `8f67eab`, `fix/get-started-permissions` `cda73cc`, `fix/list-refresh` `e45a752`, `fix/report-numbers` `ea3288f`, `fix/small-ui-bugs` `008ed80`, `test/attack-tests` `956861d`.
- **Verified:** each GitHub deletion was sent with a lease on the commit above, in one atomic push, so it would have
  failed if anyone had pushed to it since; the activity log showed no pushes but the owner's. Local branches were
  deleted with `git branch -d`, which refuses anything not merged.
- **How to undo:** recreate a branch at its commit, e.g. `git push origin 68f8448:refs/heads/analytics-033`, or locally
  `git branch analytics-033 68f8448`. The commits are all reachable from `working`, so nothing has to be recovered.
- **Follow-up:** Kirk and Sigurd-28 should pull `working` and start new work from it; their old branches are gone.

### 2026-11-23 — [Changed] Migration 042 applied to the live project

- **What changed:** `042_analytics_review_fixes.sql` is on the live project (BizpilotFINAL), applied verbatim as committed
  through the Supabase connector. It replaces `sales_forecast` and `stock_runout`; no table, row, permission or grant
  changed. 039, 040 and 041 were already live (Kirk, 21 Nov), so the live project now runs 001–042 except 038.
- **Why:** owner's instruction, 23 Nov 2026 ("you can migrate yourself").
- **Feature / task:** Stage 2 analytics.
- **Files:** none in code; `docs/PROGRESS_REPORT.md`, `PROJECT_ROADMAP.md` and this entry.
- **Verified:**
  - Before: the live `sales_forecast` and `stock_runout` had the same fingerprint (comments and spacing removed) as
    041 and 039 built on the scratch database, so 042 went on top of exactly what it was tested against.
  - After: both functions have the same fingerprint as 042 on the scratch database; both are still SECURITY INVOKER;
    signed-out visitors cannot run them, signed-in users can. 042 appears in the migration history.
  - A test call as the owner of six live businesses, inside a block that was rolled back: both functions ran without
    error and returned the new shape (`trend` null where there is no earlier month, `history` present, one shop's stock
    list now starting with its out-of-stock item). Only the shape was read, not the amounts.
  - Supabase security advisor: no new findings. The warnings it lists are older (SECURITY DEFINER helpers callable by
    signed-in users, which is how the app calls them; leaked-password protection off) and none is about these two
    functions.
  - **Not checked:** the screens signed in on the live project (checklist sections 43 and 44).
- **How to undo:** on the live project, re-run `041_history_beside_forecast.sql` (forecast) and
  `039_early_insights.sql` (stock), which replace the same two functions with their earlier versions.
- **Follow-up:** owner click-through, checklist sections 43 and 44.

### 2026-11-23 — [Fixed] "Get started" card: steps follow the person's permissions; numbers renumbered

- **What changed:** two steps now follow the same permissions as the screens they open, and the card's decision and
  checklist numbers were moved so they no longer clash with the analytics work.
  - **"Build a dish"** shows only with "See costs". The Menu screen needs it, so before, a manager without it got a
    step that went nowhere.
  - **"Add an expense"** shows only with "See expenses". Without it the database hides every expense, so the step
    could never tick.
  - **Renumbered:** decision D-16 → **D-22** and checklist section 37 → **45**. D-16 to D-21 and sections 37 to 44 are
    already used on the analytics branches (`analytics-033`, `fix/analytics-033-review`), which are not in `working`
    yet, so the numbers here skip ahead on purpose.
- **Why:** owner-requested review of Sigurd-28's `feat/get-started-card` (23 Nov 2026), then "fix first, then merge".
- **Feature / task:** Roadmap Stage 4, "First-time Overview".
- **Files:** `lib/get-started.ts`, `lib/get-started.test.ts`, `components/GetStartedCard.tsx`, `Changelog.md`,
  `docs/TEST_CHECKLIST.md`.
- **Verified:** `npm test` 36 of 36 (2 new, one per fix); type check and production build pass. Demo mode: the card
  shows for an empty business, a step opens its screen, "Hide for now" survives a reload, the card never appears for
  a business with sales, nothing runs off the screen at 360 px in dark mode. **Not checked:** signed in on a real
  business as owner, manager and staff (checklist section 45). Security.md 16 unchanged (fixed wording only);
  Optimization.md 1 and 8 unchanged (no new reads).
- **How to undo:** revert this commit.
- **Follow-up:** none beyond those in the 22 Nov entry.

### 2026-11-22 — [Added] "Get started" card on the Overview

- **What changed:** A new business now sees a "Get started" checklist at the top of the Overview.
  - Steps: add a product, record a sale, add an expense, add stock (Inventory on and "Manage stock"), build a dish (Menu on), invite your team (owners and admins).
  - Each step opens its screen and ticks itself off from the business's own data.
  - The card goes away for good once there is a product and a sale. "Hide for now" hides it on that device only.
  - Only owners, admins and managers see it (owner's choice, option A). Staff never do.
- **Why:** Stage 4 item, design approved 21 Nov 2026 (`docs/superpowers/specs/2026-11-20-get-started-card-design.md`); build plan `docs/superpowers/plans/2026-11-22-get-started-card.md`.
- **Feature / task:** Roadmap Stage 4, "First-time Overview".
- **Files:** `lib/get-started.ts` (+ tests), `components/GetStartedCard.tsx`, `components/modules/Dashboard.tsx`.
- **No database change.** Products, recipes and the team are already loaded. Sales and expenses each need one "is there at least one?" read (`select id limit 1`). The database's own access rules apply, and the reads stop once the card is gone. The card waits for the product list before showing, so an established business never sees it flash up.
- **Verified:**
  - `npm test` (34 pass, 8 new).
  - Type check and production build.
  - Headless Chrome in preview mode with `?data=empty`: the card shows, a step opens its screen (#sales), and "Hide for now" survives a reload. Normal sample data (which has sales) shows no card.
  - Light and dark, 1440 and 360 px; nothing runs off the screen and there are no console errors.
  - **Not checked:** signed in on a real business as owner, manager and staff (checklist section 45).
- **How to undo:** revert the commit on `feat/get-started-card`, or remove `<GetStartedCard />` from `Dashboard.tsx`.
- **Follow-up:** when Role screens (migration 038) lands, also hide steps whose screen is switched off for that person. Add the "Import from a spreadsheet" step once Stage 3 exists.

### 2026-11-22 — [Design] Insights and Overview: UI/UX review fixes (19 findings)

- **What changed:** everything from the owner-requested UI/UX check and the `break-ui` stress test of the Insights tab
  and the Overview cards, on branch `fix/analytics-033-review`.
  - **Nothing untrue on screen.** No more "₱0.00 next 14 days" when no coming day has a real figure: the screen says
    "Not enough to project yet" and lists why. No "Steady against last month" when there is no last month: migration
    042 now sends `trend: null` under 8 weeks of history. The heading says what the figure rests on ("Based on 5 weeks
    to …"), not always "8 weeks".
  - **Stock (decisions D-20, D-21).** One Stock card on the Overview instead of two that disagreed. Over a year reads
    "1 year+", under a day "Today"; amber "Running out" only at 7 days or fewer, otherwise "In stock". Quantities keep
    3 decimals (0.001 kg no longer shows as 0). Units sit after "Stock:", so "bottle (500 ml)" needs no guessed plural.
    Items still gathering history are now listed, not only counted.
  - **Design_System.md.** One headline amount plus a `StatList` instead of a grid of boxes (§1.2, §1.3, §4.3) — this
    also fixed figures overlapping at tablet width from about ₱10M. Sentence-case labels (§1.5, §7). Trend badge has
    its icon (§3). Notes carry an icon (§5.3). "No sales recorded yet" has Go to Sales (§5.3). "View all" like the
    other Overview sections.
  - **Charts.** Axis amounts are compact (`moneyShort`: "₱120M"), which stops "₱120,000,000" being cut to
    "20,000,000". This applies to every chart in the app (Overview, Sales, Expense, Profit, Cash flow reports).
  - **Accessibility (§6).** The day-by-day figures are also a screen-reader list, and the chart is keyboard-reachable
    (Recharts accessibility layer).
  - **Wording.** "Only sold on 1 of 8 Wednesdays"; the no-figure list names each weekday; "Saturday, Sunday or Monday".
  - **Phones.** A long headline amount steps down a size below 640 px instead of wrapping mid-number. `StatList` rows
    with a long amount (12+ characters) put it on its own line below 480 px (`.row-long` in `app/globals.css`), so the
    label is never squeezed to one letter a line. Applies to every `StatList` in the app; wider screens unchanged.
  - **Test data.** A dev-only "Max amounts" option on the demo data switch (`lib/qa-data.tsx`): ₱100,000,000 sales
    (the per-sale limit since migration 035) and stock at the database's edges. Never in production builds.
- **Why:** owner asked for a UI/UX check, then a `break-ui` pass and a Design_System.md check, then "plan for all" and
  "Go" (21–22 Nov 2026).
- **Files:** `components/modules/Insights.tsx`, `components/modules/Dashboard.tsx`, `components/StockRow.tsx`,
  `components/ui.tsx`, `components/AppShell.tsx`, `app/globals.css`, `lib/analytics.ts`, `lib/format.ts`,
  `lib/qa-data.tsx`, `lib/analytics.test.ts`, `supabase/migrations/042_analytics_review_fixes.sql`,
  `supabase/tests/18_test_042_review_fixes.sql`.
- **Security / Speed:** Security.md 4 and 7 re-checked for the 042 change (only the returned `trend` field changed;
  same permission checks, grants and invoker rights). No new queries; the Overview Stock card reuses the run-out data
  it already loaded.
- **Verified:** `npm test` 56 of 56, also with TZ=America/New_York; type-check and `npm run build` pass. Scratch
  Postgres 17: all migrations from empty, 040 re-applied; test 16 12 of 12 PASS (new check r9: no trend at 40 days, a
  trend at 70); tests 09, 10, 14, 15 no errors and all 65 expected values match. Demo mode in the browser: normal,
  worst case, empty and Max amounts, at 320, 700 and 1280 px, light and dark: no sideways scroll, no overlapping
  figures, no squeezed labels on these screens, no new console errors; Go to Sales opens Sales. **Not checked:** lint
  (not configured), a real screen reader, the live project (042 not applied).
- **How to undo:** revert the commit that adds this entry.
- **Follow-up:** the Overview's own money rows (Cash received, Gross profit, Net profit, a `BalanceRow`, not a
  `StatList`) still squeeze their labels at 320 px with amounts in the billions — older code, outside this change.
  Text sizes are in px, so a phone's large-text setting does not enlarge them: planned as its own branch.

### 2026-11-21 — [Fixed] Analytics review fixes on the analytics-033 branch (migration 042)

- **What changed:** nine findings from the owner-requested review of Kirk's `analytics-033` branch, fixed on a new
  branch `fix/analytics-033-review` (made from `analytics-033`, so Kirk's branch is untouched).
  - **Out-of-stock items always show.** `stock_runout` sorted every item with a run-out date ahead of empty ones
    and then cut the list at 50, so a shop with 50+ selling items never saw its empty shelves. Empty items now come
    first, then soonest to run out.
  - **Slow sellers are no longer made to look fast.** An item that sold before the 4-week window was measured from
    its latest sale (one sale 8 days ago = 1 every 8 days). It is now measured over all 28 days. New items are
    unchanged.
  - **The month total includes the rest of today.** It was today's sales so far plus a projection from tomorrow,
    so the rest of today was counted nowhere. Today now adds whatever its usual figure still exceeds what has been
    taken, never below zero (owner's "Go", 21 Nov 2026). Both the rough and the weekday forecast.
  - **A shop on its first day** is told so (`reason: 'first_day'`), not "No sales recorded yet".
  - **Screens:** one shared stock row (`components/StockRow.tsx`) for the Overview and Insights, so quantities show
    at most 2 decimals everywhere ("4.29 a day", not "4.2857"); the closed weekday is named from the weekday number,
    not a re-parsed date; the accuracy line says "Off by about X% on average" instead of "Usually within X%",
    because it is an average miss; demo mode uses Manila's date and UTC-only date arithmetic.
- **Why:** owner asked for a review of the co-dev's pushes and then for the findings to be fixed (21 Nov 2026).
  Written as its own migration, not an edit to Kirk's: 037 is live and 039-041 are Kirk's. First written as 040; renumbered to 042 on 23 Nov when Kirk's own 040 and 041 arrived, and rebuilt on top of his 041 so both sets of fixes apply.
- **Feature / task:** Stage 2 analytics.
- **Files:** `supabase/migrations/042_analytics_review_fixes.sql`, `supabase/tests/18_test_042_review_fixes.sql`,
  `supabase/tests/15_test_039_early_insights.sql` (one expectation), `lib/analytics.ts`, `lib/analytics.test.ts`,
  `components/StockRow.tsx`, `components/modules/Insights.tsx`, `components/modules/Dashboard.tsx`.
- **Security / Speed:** Security.md 4, 7, 18 checked: both functions stay SECURITY INVOKER with the same permission
  checks, grants unchanged, no row-level rule touched; staff refused the forecast, outsider refused stock,
  signed-out refused (scratch tests r8a–r8d). Optimization.md 1, 7, 10: no new table scans (today's takings come
  from the same month query, now skipped under a week). Measured on 60,000 sales, median of 10 calls: forecast
  about 100-120 ms before and after, stock list about 130-170 ms before and after; some runs of both versions spiked
  to 250-400 ms while the PC was busy, so no difference can be claimed either way.
- **Verified:** scratch Postgres 17: all 40 migrations from an empty database, 039 and 040 re-applied; new test file
  11 of 11 PASS; tests 09, 10, 14, 15 run with no errors and all 65 expected values match (test 15's month figure
  moved from 12,650 to 13,800 by design: today now counts). `npm test` 49 of 49, also with TZ=America/New_York;
  type-check and `npm run build` pass. Demo mode in the browser: Insights and Overview, desktop and 375 px, no
  console errors, no sideways scroll; "12 days old" month figure 25,500 = 9 days + today. **Not checked:** lint
  (`next lint` is not configured in this project), dark mode, and the live project — 040 is not applied there.
- **How to undo:** revert the commit that adds this entry. On a database where 040 was run, re-run 041 (forecast) and 039 (stock), which replace
  the same two functions.
- **Follow-up:** Kirk to review and merge into `analytics-033` or `working`; owner to run 039, 040, 041 then 042 on the
  live project when ready (checklist section 43).
### 2026-11-22 — [Added] The chart shows what actually happened beside what is projected (migration 041)

- **What changed:** `sales_forecast` returns one new field, `history` — the last 8 weeks of real daily takings,
  oldest first, as `{date, total}`. The Insights chart now draws the real days and the projected days on one
  timeline, with a dashed "today" divider between them.
- **Why:** the chart showed a projection with nothing to judge it against. An owner looking at "Thursday,
  ₱4,600" had no way to tell from the screen whether that was plausible, and a forecast you cannot check is one
  you either over-trust or ignore — in practice, ignore. This was recorded as a known gap when the Insights tab
  was built on 21 Nov.
- **Three decisions on the screen:**
  - **Solid is real, faded is a guess**, in the same colour. It needs no legend and survives both themes; two
    different colours would need decoding first.
  - **As many past days as projected days** on a wide screen, so "last two weeks, next two weeks" is the obvious
    reading. On a phone that would be 28 bars about 8px wide, so the past window halves — the comparison still
    works and the bars stay thick enough to see.
  - **No history is drawn in the tiers that refuse to project.** The so-far figures carry it there, and a lone
    block of past bars under a refusal would read as though something had been forecast after all.
- **A quiet day comes back as 0, never missing.** A gap in a bar chart reads as "no data" when the truth is "we
  were closed", and that distinction is the whole point of how this screen handles closed days.
- **Cost: nothing worth measuring.** The daily totals were already gathered by the single pass migration 037
  introduced, so 041 reads them out of memory rather than going back to the table. Capped at the same 56 days
  the forecast looks at, which keeps the payload near 2 KB and means the screen can never draw history the
  figures were not based on.
- **Nothing else moved.** Every existing field keeps its name, type and meaning, so a screen that ignores
  `history` behaves exactly as before — which is why all six earlier SQL suites passed against 041 unchanged.
- **Feature / task:** Stage 2, making the forecast checkable rather than something to be taken on faith.
- **Files:** `supabase/migrations/041_history_beside_forecast.sql`, `supabase/tests/17_test_041_history.sql`,
  `lib/analytics.ts`, `lib/analytics.test.ts`, `components/modules/Insights.tsx`.
- **Verified:** 37 migrations from an empty database, 041 re-applied safely, **6 new test groups**, all six
  earlier suites pass unchanged, **attack suite 260 of 260**, **51 of 51 TypeScript tests** (3 new), typecheck
  clean, production build compiles, and a browser check at 1280px and 360px in light and dark.
- **One thing worth writing down about testing.** The first screenshot showed an empty chart and looked like a
  serious bug. It was not: a full-page screenshot resizes the viewport, which makes Recharts re-measure and
  restart its 1.5-second grow animation from zero, so the picture caught every bar at no height. Reading the
  rendered DOM showed 24 bars with real heights and fills. **Check the evidence before believing the
  screenshot** — and when shooting an animated chart, settle the layout first, then wait out the animation, and
  capture the viewport rather than the full page.
- **Not verified:** not applied to the live project, and not pushed. Owner check: checklist section 42.
- **How to undo:** re-run 040. The screen reads `history` defensively (`?? []`), so it falls back to drawing the
  projection alone rather than breaking.

---

### 2026-11-21 — [Fixed] A median of zero is never a figure (migration 040)

- **How this was found:** by applying 039 to the live project and then looking at what it would actually show each
  real business, rather than stopping at "the migration applied successfully". Neither problem below was
  reachable from any test fixture, because every fixture written for 039 traded every single day. That is the
  lesson worth keeping from this entry.
- **Problem 1, mine, introduced by 039.** The live business "Calibrated" has 9 calendar days since its first sale
  and exactly **one** sale in them. 039 put it in the `simple` tier, and the middle of nine days where eight are
  empty is zero — so it would have shown **"Roughly, per day: ₱0.00"**, range ₱0.00 to ₱0.00, to a shop that had
  actually taken ₱351. That reads as a broken screen, and it is discouraging to exactly the new shop 039 was
  written for.
- **Problem 2, older, shipped in 037 and live since 21 Nov.** The live business "test business" has 15 sales
  spread over 50 days. Three weekdays have no sales in the window, so each was labelled **`closed`** and given a
  confident ₱0.00 — the screen saying *"Never sells on this day"* about a shop that simply trades rarely.
  `closed` is an assertion about the shop's habits, and it was being made from an absence of data.
- **The first attempt was wrong and its own test caught it.** I first set a floor of 3 trading days. The test
  showed 3 trading days in 9 still produces ₱0.00, because the middle day is still empty. Counting trading days
  was treating the symptom. The rule that actually holds is **a median of zero is never presented as a figure**
  (decision D-19): one rule, no threshold to argue into existence, and it cannot be satisfied by a number that
  would have displayed as ₱0.00 anyway. In practice it offers a daily figure only to a business trading on more
  than half its days.
- **Applied in three places:** the daily tier refuses outright; a weekday is `ok` only when its median is above
  zero — which also fixes a case predating 039, where a weekday with exactly 3 selling days out of 8 cleared
  D-16's bar, was marked `ok`, and projected ₱0.00; and `closed` is reachable only when some weekday is
  established, with the whole forecast falling back to "no figure" when none is.
- **A genuinely closed Sunday still gets its confident ₱0.00**, because six other weekdays are established. That
  case has its own test in both the SQL and the TypeScript suites, since it is the one this must not break.
- **The two refusals now read differently, and that matters.** *"Too early to project"* tells a three-day-old
  shop to wait. Telling a shop that has been open three weeks and sold twice to wait would be **wrong advice** —
  waiting is not what fixes it. It gets *"Sales are too spread out for a daily figure"* and a plain count of how
  often it sells. The app should not imply it is the thing that is not ready.
- **One thing only the browser caught.** After all of the above, the "what you have taken so far" strip still
  printed **"Middle day ₱0.00"** directly under the refusal — undoing it on the same screen. When the middle day
  is zero that figure is now "Days with sales: 13 of 50" instead, which is the useful number for such a shop.
- **Feature / task:** Stage 2, making analytics honest for shops that barely trade.
- **Files:** `supabase/migrations/040_trading_days_not_calendar_days.sql`,
  `supabase/tests/16_test_040_trading_days.sql`, `lib/analytics.ts`, `lib/analytics.test.ts`,
  `components/modules/Insights.tsx`, `lib/qa-data.tsx` (a third dev-only variant).
- **Demo and QA:** `?data=sparse`, in the chip row as **"Barely sells"** — 13 sales over 50 days, the live shape
  that found this.
- **Verified:** 36 migrations from an empty database, 040 re-applied safely, **6 test groups covering both live
  shapes**, suites 09, 10, 12, 13, 14, 15 all still pass, **attack suite 260 of 260**, **48 of 48 TypeScript
  tests** (5 new), typecheck clean, production build compiles, and a browser check at 1280px and 360px in light
  and dark with no console errors and no horizontal overflow.
- **Not verified:** not applied to the live project yet, so the two businesses above still show the wrong thing
  until it is. Owner check: checklist section 41.
- **How to undo:** 040 replaces one function. Re-running 039 restores the previous behaviour — including both
  bugs above, so this is a revert of last resort rather than a safe rollback.
- **Migration numbers, for whoever reads this next.** The role-screens design merged into `working` on 21 Nov
  says "role screens take migration 038; the spreadsheet import moves to 039 and later". **039 and 040 are now
  taken by analytics**, and 039 is already applied to the live project, so it cannot be renumbered. 038 is still
  free and still Binsoy's. **The spreadsheet import should take 041 or later.** Flagged rather than silently
  worked around, because two people each believing a number is free is exactly how the two 024s happened.

### 2026-11-21 — [Changed] Analytics now says something useful before 4 weeks of trading (migration 039)

- **What changed:** the one "not enough data yet" cliff at 28 days became three steps (decision D-18). Migration
  `039_early_insights.sql`, plus the screens that read it.
  - **Under 7 days — `mode: 'none'`.** Still no forward figure. But the screen now shows what the shop has
    actually taken: total, days traded, the middle day, and the best day with its date. That is arithmetic on the
    past, so it cannot be wrong about the future.
  - **7 to 27 days — `mode: 'simple'`.** One plain figure for every day: the middle day of the history so far,
    with the middle half of the spread as a range. No weekday pattern is claimed, and `weeks_seen` and
    `days_with_sales` come back `null` on purpose so no screen can accidentally imply one.
  - **28 days and over — `mode: 'weekday'`.** Exactly what 033, 034 and 037 already did. Not one line changed.
  - **Days of stock left: 14 days → 7.**
- **Why:** D-04 is right about the weekday method and was wrong as the only gate. A cafe that starts using
  BizPilot today saw an empty Insights tab until January — the feature it was sold on doing nothing for two
  months. That is its own kind of dishonesty, and for a shop deciding whether to keep paying in month one it is
  the worst possible two months to be silent.
- **Why 7 days:** a week covers every weekday once, so the figure is not skewed by happening to start on a
  Monday. Under that there is nothing a median can usefully smooth.
- **Why stock dropped to 7 with less hesitation:** it is not a forecast. Selling 5 a day for a week and holding
  20 means 4 days left, and that arithmetic barely improves between day 7 and day 14. The 14 was caution carried
  over from the sales forecast, where it is earned, rather than reasoned about here.
- **Everything protective stays.** The median still ignores a freak sale (tested: nine ordinary days and one
  ₱50,000 catering order give ₱1,150 a day, not the ₱5,990 an average would claim). A weekday that sold once or
  twice still gets no figure (D-16). A closed day is still a confident ₱0.00. An item with no stock still gets no
  run-out date. **The permission rules are untouched** — a "rough" figure is still a whole-business figure, so
  someone who can only see their own sales is refused at the new tier exactly as at the old one, and that is
  tested on its own because it was the easy thing to get wrong.
- **The safety is in the labelling, so the labelling is not decoration.** Three things carry it, and the screen
  does all three: the heading itself reads "Roughly, per day", not "Projected"; the caveat sits directly under
  the figure rather than at the foot of the card; and **simple mode draws no chart at all**, because fourteen
  identical bars would imply day-by-day detail that does not exist yet. The Overview card does the same in its
  headings ("Roughly, next 7 days", "Month, rough total"), because nobody reads a footnote at a glance.
- **Migration number:** 039, not 038. 038 is claimed for the role screens in
  `docs/role-screens-and-start-card`. No migration file exists there yet, so 038 was technically free — taking it
  anyway is how the 024 collision in the Mistakes table happened.
- **Feature / task:** Stage 2, making analytics useful to a shop that has just opened.
- **Files:** `supabase/migrations/039_early_insights.sql`, `supabase/tests/15_test_039_early_insights.sql`,
  `supabase/tests/09_test_033_analytics.sql` (its "B too new" fixture asserted the 14-day rule this migration
  changes, so it was shortened to 5 days and still tests a genuine refusal), `lib/analytics.ts`,
  `lib/analytics.test.ts`, `components/modules/Insights.tsx`, `components/modules/Dashboard.tsx`,
  `lib/qa-data.tsx` (two new dev-only variants).
- **Demo and QA:** the sample shop has 70 days of history, so neither new tier was reachable without waiting a
  month. `?data=new` (3 days) and `?data=rough` (12 days) are now in the dev QA chip row as "3 days old" and
  "12 days old". Both carry a ₱24,000 catering order on the most recent day, so the median ignoring it is visible.
- **Verified:** on a scratch Postgres 16, all 35 migrations applied from an empty database and 039 re-applied
  safely. **8 test groups, all passing**, with both tier boundaries checked from both sides (6 days vs 7, 27 days
  vs 28) by asking the same rows from different vantage points, so a boundary that moves by a day fails loudly
  instead of passing by luck. Regression: suites 09, 10, 12, 13, 14 all pass, and the **attack suite is 260 of
  260** on a fresh database. Typecheck clean; **43 of 43 TypeScript tests pass**, 7 of them new (17 of the 43 are
  the analytics twins). Production build
  compiles. Looked at in a real browser at **1280px and 360px, light and dark**, on both new tiers and on both
  the Insights tab and the Overview: no console errors, no page errors, no horizontal overflow at 360px. One
  thing the browser caught that the tests could not: in simple mode the "Middle day" figure in the so-far strip
  was the same number as the headline, which reads as a bug rather than as detail, so it is hidden there now.
- **Not verified:** not applied to the live project, and not pushed. No real business has under 4 weeks of data
  on the live project yet, so the new tiers have not been seen against real rows. Owner check: checklist
  section 40.
- **How to undo:** 039 only replaces two functions, so re-running 037 restores the previous behaviour exactly.
  The screens read `mode`, which 037 does not return, and fall through to the weekday branch — so revert the
  commit as well rather than only the migration.

### 2026-11-21 — [Added] The Insights tab and the Overview forecast card

- **What changed:** the first screens for Stage 2. Migrations 033, 034 and 037 could answer two questions and nothing asked them; now something does.
  - **New Insights tab**, next to Reports and behind the same "See reports" permission, loaded only when opened.
  - **Projected sales:** the next 14 days as a bar chart, the next-14-day total, this month so far and the projected month total, the trend as a sentence ("Steady against last month") and, once there is enough history to check honestly, "usually within X%".
  - **Days of stock left:** most urgent first, with the four statuses from 037 shown as four different things — a run-out date, out of stock, not selling, still gathering history. Dead stock is listed separately from new stock, because they are opposite problems.
  - **Two Overview cards:** "What is coming" (decision D-05: forecasts appear in both places) and "Running out
    soon", the items due to run out within 7 days, soonest first. The second one appears only when there is
    something urgent to say, and needs only the inventory module, not "See reports" — quantities are not a report.
    Both link into the tab.
  - **`NotEnoughYet`**, one shared block for every "not enough data yet" case, in `components/ui.tsx`.
- **Why:** Stage 2, and the only thing standing between the database work and anyone seeing it.
- **Two rules run through the screen:** a number never looks more certain than it is, and "no number" is never shown as one thing. A day with no figure is listed with its reason in plain words ("Only sold on 1 of 6"); a day the shop never opens shows **₱0.00** and says so, because that is knowledge rather than missing data. The chart draws a closed day as no bar at all, so a line under it names the day and says the gap is a zero, not missing data.
- **Feature / task:** Stage 2, screens for analytics 1 and 2.
- **Files:** `lib/analytics.ts`, `lib/analytics.test.ts`, `components/modules/Insights.tsx`, `components/ui.tsx` (`NotEnoughYet`), `components/AppShell.tsx` (nav entry, permission gate, route), `components/modules/Dashboard.tsx` (both cards), `lib/demo-data.ts` (ten weeks of history).
- **Demo mode:** the sample data had four sales over four days, so the forecast correctly refused and the feature could not be shown at all. It now carries ten weeks, shaped on purpose rather than at random: **Sundays closed** (so the meaningful zero is visible), Fridays and Saturdays about twice a Monday (so the weekday pattern is visible), and one ₱95,000 catering order on a single Wednesday (so the median ignoring it is visible). Two people opening the demo see the same numbers.
- **Verified:** typecheck clean; **37 of 37 tests pass**, 11 of them new and covering the twins against the same rules as the SQL — the 28-day gate, the window ending yesterday, the median ignoring a ₱60M sale while the usual-range high still shows it, a closed day reading as a meaningful zero, and an out-of-stock item never getting a run-out date in the past. Production build compiles. Looked at in a real browser at **1280px and 360px, light and dark**: no console errors, no page errors, and **no horizontal overflow at 360px**.
- **Not verified:** nobody has used this against a real signed-in business yet; the live data has too little history to show much. Owner check: checklist section 39.
- **How to undo:** revert this commit. Nothing in the database changes, and the earlier screens are untouched.
- **Known gap:** the brief asks the Insights chart to show the last 8 weeks of actual sales beside the projection.
  It currently shows only the projection, because `sales_forecast` works the daily totals out internally but does
  not return them. Adding them is a small change to the function, but the next migration number is spoken for
  (038, role screens), so it waits rather than colliding.
- **Follow-up:** analytics 3 to 6 (fast and slow movers, reorder suggestions, menu engineering, busiest days and hours). Busiest hours needs `sold_at`, which started collecting on 21 Nov, so it has no history yet.
### 2026-11-20 — [Docs] Designs: role screens and the "Get started" card

- **What changed:** two designs for the owner and co-developers to check, nothing built. `docs/superpowers/specs/2026-11-20-role-screens-design.md`: owners and admins choose per role which screens and Overview sections managers and staff can use; hiding a screen also makes the database refuse its data; built on the existing permission switches (new screen switches, editable role starting sets, per-person changes kept). `docs/superpowers/specs/2026-11-20-get-started-card-design.md`: a self-ticking checklist on a new business's Overview.
- **Why:** owner's answers of 20 Nov (per role, hide and protect, owners and admins edit, per-person overrides stay; prompts on an empty Overview). They replace the 18 Nov answers 11 and 12.
- **Feature / task:** Stage 4 (Overview switches, first-time Overview).
- **Files:** the two design files, `Changelog.md`.
- **Verified:** read through; no code changed.
- **How to undo:** revert this commit.
- **Follow-up:** approved by the owner on 21 Nov 2026 and merged into `working`; next, the implementation plans. Role screens take migration 038 (Kirk has 037); the spreadsheet import moves to 039 and later.

### 2026-11-19 — [Docs] Roadmap brought up to date

- **What changed:** `PROJECT_ROADMAP.md`: Download PDF marked as no bug (owner confirmed 19 Nov); the 19 Nov fixes and the five improvements now say "merged into `working`" instead of naming branches that are deleted; the sidebar line says version B (glide) was chosen; migration numbers say 001–036 are live; the rules point to `Optimization.md` instead of the retired `Performance.md`; the owner's open decisions drop Download PDF and Build E (built 13 Nov) and are renumbered.
- **Why:** owner's request; the roadmap still described work as open or on branches that no longer exist.
- **Feature / task:** docs.
- **Files:** `PROJECT_ROADMAP.md`, `Changelog.md`.
- **Verified:** read through; no code changed.
- **How to undo:** revert this commit.

### 2026-11-19 — [Design] Version B (glide): the content glides with the sliding sidebar

- **What changed:** On a computer, when the sidebar shrinks to icons or grows back, the content takes its new width at once and glides 192 px into place over the same 200 ms as the panel, so nothing snaps. Movement only (`transform`, Web Animations), within `Optimization.md` rule 22; the page is laid out once per toggle. Text and charts take their new width at the start of the glide. Below computer width nothing changes.
- **Why:** owner's request: the sidebar slid smoothly but the Overview snapped to its new width. Two versions on separate branches (`feat/smooth-sidebar-stretch`, `feat/smooth-sidebar-glide`) so the owner can try both and pick one. Within the speed rules; no exception needed.
- **Feature / task:** sidebar (follow-up to the five improvements).
- **Files:** `components/AppShell.tsx`, `app/globals.css` (`.app-frame` clips the right edge during the glide).
- **Verified:** `npm test` 26/26, type-check and `npm run build` pass. Measured on the live Overview at 1280 px (dev server, 6 toggles): 12 of 104 frames over 20 ms, exactly 2 per toggle at the start (one layout and chart redraw), worst 102 ms, 6 long tasks; version A (stretch) on the same page: 34 of 52 frames late, 22 long tasks. Reduced motion: instant, as before.
- **How to undo:** do not merge this branch, or revert its commits.
- **Follow-up:** the owner chose B (19 Nov); `feat/smooth-sidebar-stretch` is deleted. The hitch at the start of each toggle was looked into on 19 Nov in a production build (the dev server had exaggerated it): the React re-render takes about 1 ms and layout 4–14 ms; the Overview chart redrawing once at its new width drops one frame (33–50 ms) on about 1 toggle in 3 to 10, and none with the chart hidden. Left as is: the only fix, holding the chart at its old width during the glide, would make it snap at the end.

### 2026-11-19 — [Fixed] The six review findings on the analytics functions (migration 037)

- **What changed:** Everything in `docs/REVIEW_ANALYTICS_033_034.md` is addressed, and both functions now meet `docs/ANALYTICS_BUILD_BRIEF.md` §3 and §4 steps 0-2. 033 and 034 are already on the live project, so they were left alone and this is a new migration (Agents.md §3).
  1. **A part-forecast is refused instead of quietly shown.** `sales_forecast` now needs `view_reports` **and** `view_all_sales`. Because it runs as the signed-in person, row-level security was narrowing the forecast to that person's own sales: a cashier saw "PHP 100 a day" for a PHP 1,100 shop with nothing to say it was their slice. A part-figure presented as the whole is worse than no figure.
  2. **Today is no longer counted as a whole day.** Every window ends yesterday. Counting a part-day dragged every average down — 12.5% in the review's example, and worse the earlier in the day you looked. Today is still reported separately as `month_actual_so_far`.
  3. **The median replaced the average.** 034 caught a freak sale on a weekday that had sold only once or twice; it could not catch the same freak sale on a weekday that sells every week, where eight ordinary Thursdays plus one PHP 60M order still averaged PHP 7.5M. 034's gate stays, because it answers a different question.
  4. **An oversold item no longer gets a run-out date in the past.** Stock at or below zero returns status `out_now`, `days_left` 0 and no date.
  5. **Dead stock is told apart from a new item.** Four statuses — `ok`, `out_now`, `not_selling`, `not_enough_data` — where before both of the last two came back as a bare "not enough data". The screen would have said "still gathering history" about stock that is actually dead, which is the very thing the dead-stock analytic exists to find.
  6. **"Today" falls back to Manila.** New `manila_today()`; `current_date` is UTC on Supabase and reads as yesterday until 8am local.
- **Also added, from the brief:** `sales.sold_at` with a trigger that fills it for a sale recorded today and leaves a back-dated one empty, plus a one-time backfill for sales entered on the day they happened (step 0); and the trend factor, usual range, month figure and accuracy check the forecast was missing (step 1). The unused `sales.sale_time` column from 033 is dropped, guarded so it can only go if it holds no data. It held none.
- **Two problems found while testing, not in the review:**
  - **The trend factor had the same weakness as the average.** It compared period *totals*, so the PHP 60M order pinned it at the 1.3 clamp and lifted every projection by 30% — the median fix was being undone one layer down. It now compares the middle day of each period, which is what "is business picking up" actually means. Verified: the same fixture that projected 1430 now projects 1100.
  - **The accuracy check took 1.8 seconds.** Written the obvious way it re-derived a weekday median from `sales` for each of 4 weeks x 7 days: 28 separate 56-day scans. The daily totals are now gathered once and every later step reads them from memory. **1,780 ms → 18.6 ms** on 60,000 sales, same answers.
- **Two more found on a last read-through, before anything was pushed:**
  - **`stock_runout` was gated too tightly.** It asked for `view_reports`, which neither the brief (§3) nor the review requires: stock quantities are not money and anyone who can open Products already sees stock on hand. The reader this answer serves best is the clerk doing the reordering, who may have "Manage stock" and no reports permission at all, so the gate locked out exactly the right person. Only the inventory module is checked now. The Insights **tab** still needs `view_reports` — that is the screen's job, not the function's.
  - **An item that had run out lost its use-per-day.** The figure was only worked out when stock was above zero, but "you are selling 2 a day and you have none left" is the most useful thing that can be said about an empty shelf, and it is what decides how urgently to reorder. Only `days_left` and the run-out date need stock in hand.

- **Why:** the screens are built on these functions next, and two of the findings change the numbers people would see.
- **Feature / task:** Stage 2 analytics, after review.
- **Files:** `supabase/migrations/037_analytics_review_fixes.sql`, `supabase/tests/14_test_037_review_fixes.sql`
- **Verified:** On a scratch Postgres 16: all 38 migrations from an empty database, 037 re-applied twice (the first draft was not idempotent — the `sale_time` guard failed on the second run once the column was gone, and now defers that check). One test per finding, each with a fixture anchored to a fixed date. Both permission gates checked separately, including the case the finding is really about: someone who has "See reports" but not "See all sales". Regression: suites 09, 10, 12 and 13 pass, and **260 of 260 attack checks pass**. Speed on 60,000 sales / 2,400 tracked products: `sales_forecast` 18.6 ms, `stock_runout` 6-9 ms.
- **Applied to the live project 21 Nov 2026**, this time verbatim as committed, comments and all. Checked after: the unused `sale_time` column was dropped (it held no data, and the guard confirmed that before dropping); `sold_at` created and backfilled for 15 of 16 sales, the one left empty being a back-dated sale whose time is genuinely unknown; row counts unchanged at 16 sales and 13 stock movements; `anon` cannot execute any of the four functions; `search_path` pinned on all four. On the live data the forecast now refuses the Thursday that migration 033 had projected at PHP 10,000,138.33, and the oversold item "mochi" (-7 in stock) comes back as `out_now` with no run-out date instead of a date in the past.
- **Not verified:** no screen uses either function yet.
- **How to undo:** revert this migration; 033 and 034 are untouched and would take effect again. `sales.sold_at` and its trigger can be dropped; the backfill only wrote rows that were null.
- **Follow-up:** the Insights tab and Overview cards (brief step 0 and steps 1-2). The review's note that live was changed before review stands: 033 and 034 were applied at the owner's request, but with their comments stripped, so the live copies do not match the files by plain text. 037 was applied as committed.


### 2026-11-19 — [Changed] Migration 036 applied to the live project

- **What changed:** `036_report_number_fixes.sql` was run on the live project BizpilotFINAL through the Supabase connector, at the owner's explicit request.
- **Why:** so Top sellers, the Uncategorized filter and Export data are right on live (see the 036 entry below).
- **Feature / task:** Stage 1, site review fixes.
- **Files:** none in the repository (database only); this entry, `docs/PROGRESS_REPORT.md`, `PROJECT_ROADMAP.md`.
- **Verified:** before: the three live functions were the versions from 027/030/032 that 036 replaces, and the "General" default was there; their definitions were saved first. After, on live: Top sellers for "dgrr" (last 30 days) is ₱351.00 (was ₱363.00), the Uncategorized filter finds "Offie Sups", Export data writes "Uncategorized", the default is gone, 036 is in the migration history, and signed-out visitors still cannot run the dashboard function. Read-only checks; the ones run as the owner were inside a transaction that was rolled back. No data changed.
- **How to undo:** re-run the `dashboard_summary` body from 027, `expenses_filtered` from 030 and `export_activity` from 032, then `alter table public.expenses alter column category set default 'General'`.
- **Follow-up:** the app at 192.168.254.134:3000 runs from the owner's OneDrive copy; until `working` is pulled there, its Expenses list still shows "General" for uncategorized expenses (the filter already works).

### 2026-11-19 — [Changed] Site-review fixes and the five improvements merged into `working`

- **What changed:** merged into `working`, in this order: `fix/report-numbers`, `fix/small-ui-bugs`, `fix/list-refresh`, `feat/forgot-password`, `feat/sidebar-and-addresses`, `feat/icon-and-404`, and `docs/improvements-design` (design and plan). The only code clash was the import lines in `components/AppShell.tsx` (both kept). Changelog, test checklist and roadmap clashes were resolved by keeping every branch's text word for word.
- **Why:** owner's request after the live walk-through.
- **Feature / task:** Stage 1 site-review fixes; Stage 4 smaller changes.
- **Files:** see the six entries below.
- **Verified:** on `working` after the merges: every Changelog entry and checklist section 31–36 compared word for word with its branch; `npm test` 26/26, type-check and `npm run build` pass; on a local dev server with the live project: `/#reports` opens Reports with the new sidebar and no tab strip, the loss reads "loss bigger than sales", `/icon.svg` answers 200 and a wrong address answers 404. **Not done:** nothing pushed to GitHub; migration 036 not run on live; the Supabase dashboard steps for password reset (checklist section 34).
- **How to undo:** `git reset --hard 18092d5` on `working` before it is pushed (discards all seven merges), or revert each merge commit.
- **Follow-up:** run migration 036 and switch the app to this version together; the dashboard steps in section 34; then checklist sections 31–36.

### 2026-11-19 — [Design] BizPilot favicon and "Page not found"

- **What changed:** the browser tab shows the BizPilot mark (Deep Pine square with the briefcase) instead of a blank icon. A wrong address shows a BizPilot card, "Page not found", with a "Go to BizPilot" button, instead of Next.js's plain black page.
- **Why:** both looked unfinished in the 19 Nov walk-through; owner's request.
- **Feature / task:** five improvements, Task 5 (`docs/superpowers/plans/2026-11-19-five-improvements.md`).
- **Files:** `app/icon.svg`, `app/not-found.tsx`.
- **Verified:** build passes; on a local dev server `/icon.svg` answers 200 and the page head links it; `/does-not-exist` answers 404 with the card, at 360 px with no sideways scroll, in light and dark (button colours checked). `npm test` 12/12. **Not checked:** how the icon looks at 16 px in a real browser tab (only the file and the link were checked).
- **How to undo:** revert the commit on `feat/icon-and-404`.
- **Follow-up:** none.

### 2026-11-19 — [Design] Sliding sidebar, phone menu drawer, and an address per section

- **What changed:**
  - **Computers:** a button next to the BizPilot mark shrinks the sidebar to a 64 px strip of icons (names show on hover and keyboard focus) and back. The panel slides; the Overview, lists and charts get the extra width. The choice is remembered on that device (cookie `bp-sidebar`, read on the server, so the page never jumps on load).
  - **Phones and tablets:** the sideways tab strip is gone. A ☰ button opens the menu as a drawer from the left; it closes on a pick, the backdrop, X or Esc, keeps focus inside while open and locks page scrolling.
  - **Addresses:** each section has its own address (`/#sales`, `/#reports` …). Refresh keeps the section, Back and Forward move between sections, and a section not in this person's menu falls back to Overview, also after their permissions load (Reports, Projects and Menu wait for permissions before opening).
  - `Design_System.md` §4.1 and the motion line describe the new frame.
- **Why:** owner's request after the 19 Nov walk-through: more room on computers, a clearer menu on phones, and addresses that survive Refresh and Back. Owner chose the icon strip over hiding the sidebar fully.
- **Feature / task:** five improvements, Tasks 3–4 (`docs/superpowers/plans/2026-11-19-five-improvements.md`).
- **Files:** `lib/sections.ts` (+ test), `lib/sidebar.ts` (+ test), `lib/workspace.tsx` (`permsLoaded`), `components/AppShell.tsx`, `components/MenuDrawer.tsx`, `components/AuthScreens.tsx` (loading placeholder), `app/layout.tsx`, `app/globals.css`, `Design_System.md`.
- **Verified:** `npm test` 15/15, type-check and build pass. On the live project from a local dev server: Refresh, Back and Forward across sections; `#projects` (not enabled) and a nonsense address fall back to Overview with the address corrected; Overview "View all" goes to `#sales`. Desktop 1280 px: shrink and grow (content widens at once, makes room after the slide), icons centred in the strip, tooltip on hover, the server already sends the icon state so nothing jumps. Phone 375 px: drawer open/close by ☰, Esc, backdrop and a pick; focus starts on the current section, stays inside after 14 Tabs and returns to ☰; scroll lock; light and dark; no sideways scroll. **Not checked:** a staff login without "See reports" (no such login available; the same fall-back path was checked with `#projects`), tooltip on keyboard focus by eye (CSS rule present), a real phone (only the emulated one), and the reduced-motion fade by eye (CSS rule present).
- **How to undo:** revert the commits on `feat/sidebar-and-addresses`.
- **Follow-up:** none.

### 2026-11-19 — [Added] Forgot password

- **What changed:**
  - **Sign-in screen:** "Forgot password?" opens a reset request. It always answers "If an account uses this email, a reset link is on its way…", whatever happened, so it never tells whether an email has an account (Security.md rule 28).
  - **New page `/reset`:** opened from the email link. It asks for a tap on **Continue** before using the one-time link (email scanners can otherwise use it up), then asks for the new password twice. After saving, other devices are signed out (within the hour) and the app opens with "Password changed. Other devices will be signed out within the hour."
  - A broken, used or expired link says so and offers "Send a new link".
- **Why:** `PRD.md` F1 promises password reset by expiring link; there was none, so an owner who forgot their password was locked out. Owner's request after the 19 Nov walk-through.
- **Feature / task:** five improvements, Tasks 1–2 (`docs/superpowers/plans/2026-11-19-five-improvements.md`); decision D-15.
- **Files:** `lib/password-reset.ts` (+ test), `lib/notice.ts`, `lib/workspace.tsx` (`requestPasswordReset`), `components/AuthScreens.tsx`, `components/AppShell.tsx`, `app/reset/page.tsx`, `Agents.md` §10.
- **Verified:** `npm test` (helpers: token from the link, password checks, the one message), type-check and build pass. In a browser on a local dev server: the forgot card, the same message for any email (also when the request fails), Back to sign in; `/reset` with no token, with a made-up token (Continue → "This reset link does not work", token removed from the address), "Send a new link"; 360 px and dark mode. **Not checked:** a real reset email and the new-password form, which need the owner's Supabase dashboard steps (checklist section 34) and an address in the Supabase team.
- **How to undo:** revert the commits on `feat/forgot-password`.
- **Follow-up:** custom SMTP for auth emails, so customers (not only the Supabase team) receive reset emails. Bot protection on the form stays an open gap (Security.md rule 13).

### 2026-11-19 — [Fixed] Loss shown in words, incomplete invite links, sign-in wording

- **What changed:**
  - **Reports → Profit & loss:** when the loss is as big as sales or bigger, the margin reads "loss equal to sales" or "loss bigger than sales" instead of a number such as "-34433.3% of sales". CSV and PDF keep the number.
  - **Invite page:** opening `/join` without the code after `#` shows "This invite link is incomplete", with a "Go to BizPilot" button, instead of loading forever. As before, such a link clears any older invite saved in the browser.
  - **Sign-in screen:** the Create account screen no longer says "Sign in to access…"; the "At least 6 characters" hint and check apply only when creating an account. An empty sign-in now says "Enter your email and password."
- **Why:** found in the owner-requested walk-through of the running app on 19 Nov 2026.
- **Feature / task:** Stage 1, site review fixes (plan `docs/superpowers/plans/2026-11-19-site-review-fixes.md`, items 4–7).
- **Files:** `lib/profit.ts`, `lib/profit.test.ts`, `components/modules/ProfitReport.tsx`, `app/join/page.tsx`, `components/AuthScreens.tsx`.
- **Verified:** `npm test` 16/16 (run with a clean `.test-build`), type-check and `npm run build` pass. In a browser on this branch (local dev server pointed at a fake Supabase address, no real keys): `/join` shows the new message and button, also at 360 px with no sideways scroll, and clears an older saved invite; `/join#abc123` still shows the invite notice and sign-in; the sign-in and create-account wording is right. **Not checked:** the "loss bigger than sales" line on screen (unit-tested only; it needs real data), and lint (`next lint` is not set up in this project).
- **How to undo:** revert the commit on `fix/small-ui-bugs`.
- **Follow-up:** none.

### 2026-11-19 — [Fixed] Lists refresh straight after a save, edit or delete

- **What changed:** after adding, editing or deleting an expense, customer, supplier (and other records saved the same way), the list now shows the change at once. Before, the Expenses list kept showing the old rows (and the old count) until the page was reloaded. The list stays on the page you are on (page 2 stays page 2, with the counts and totals updated); if you delete the last row of a page, it steps back one page.
- **Why:** found in the owner-requested walk-through of the running app on 19 Nov 2026. The shared table code updated its own copy of the rows after a save but did not tell the lists that load from the database to refresh.
- **Feature / task:** Stage 1, site review fixes (plan `docs/superpowers/plans/2026-11-19-site-review-fixes.md`, item 8, approved by the owner).
- **Files:** `lib/useBusinessTable.ts`, `lib/useServerList.ts`.
- **Verified:** on the live project, from a local dev server of this branch (public Supabase URL and key only), signed in by the owner, with every test record deleted straight after: Expenses add, edit and delete (also with a search active), Customers add and delete, Suppliers add and delete, and the Overview's expense total going up and back down. Paging, with 12 test expenses (all deleted afterwards): an edit and a delete on page 2 keep page 2 with the right count; with a search active, deleting the last row of page 2 steps back to page 1 with the right total. `npm test` 12/12, type-check and `npm run build` pass. **Not checked:** Employees, Projects and Appointments lists (same code path, not clicked through); no automated test for this hook (the project has no React test setup).
- **How to undo:** revert the commit on `fix/list-refresh`.
- **Follow-up:** none.

### 2026-11-19 — [Fixed] Top sellers after the discount; uncategorized expenses no longer show "General" (migration 036)

- **What changed:**
  - **Top sellers** on the Overview (and "Best sellers" in automated reports) now count each item's sales after the sale discount, shared across the sale's items by value, the same way the Profit report already did. Before, a 3 × ₱121 sale with a ₱12 discount showed ₱363 under Top sellers and ₱351 everywhere else.
  - **Expenses with no category** show "Uncategorized" everywhere. An old category text column still defaulted to "General" (since migration 004), and the app never filled it in, so every expense saved without a category showed "General" in the Expenses list, was missed by the "Uncategorized" filter, and was exported as "General". The default is gone, and the list, search, filters and Export data read only the chosen category; Export data writes "Uncategorized", like the Expense report. While categories are still loading, an expense with a real category shows no category instead of a wrong "Uncategorized". Old rows keep the leftover text, but nothing reads it.
- **Why:** found in the owner-requested walk-through of the running app on 19 Nov 2026; confirmed live with a ₱1 test expense that was deleted straight after.
- **Feature / task:** Stage 1, site review fixes (plan `docs/superpowers/plans/2026-11-19-site-review-fixes.md`, items 1 and 2).
- **Files:** `supabase/migrations/036_report_number_fixes.sql`, `supabase/tests/13_test_036_report_numbers.sql`, `lib/expenses.ts`, `lib/expenses.test.ts`, `lib/reports.ts`, `lib/paging.ts`, `components/modules/Expenses.tsx`.
- **Verified:** on the scratch database: 036 applied twice; test 13 passes (9 checks, including a discount that does not divide evenly) and fails on the old code; Top sellers matches independent SQL on 300 random discounted sales, and on that data all items add up to the sales total exactly (in general each item is rounded on its own, so the items can differ from the sales total by up to half a centavo each, the same as the Sales report); an outsider and a signed-out visitor are still refused. `npm test` 16/16, type-check and `npm run build` pass. **Not checked:** 036 on the live project (the owner runs it), and the screens after 036 on live (checklist section 31). **Deploy:** run 036 and switch the app to this version together, migration first.
- **How to undo:** revert the two commits on `fix/report-numbers`; on a database that already ran 036, re-run the `dashboard_summary` body from 027, `expenses_filtered` from 030, `export_activity` from 032 and `alter table public.expenses alter column category set default 'General'`.
- **Follow-up:** optionally clear the leftover "General" text from old rows (changes existing data, so only with the owner's OK). Not needed for anything to work.

### 2026-11-19 — [Added] Developer update of 17 Nov shared in the repository

- **What changed:** `docs/DEV_UPDATE_2026-11-17.md` (what changed on `working` from 13 to 16 Nov and how the lists and totals code works now) is committed, with a short note at the top saying what has changed since it was written.
- **Why:** The analytics brief points Kirk to it, but it existed only on the owner's PC. Owner's request.
- **Feature / task:** Team handover.
- **Files:** `docs/DEV_UPDATE_2026-11-17.md`, this entry.
- **Verified:** read in full before sharing; it holds no keys, passwords or personal details.
- **How to undo:** revert the commit.
- **Follow-up:** none.

### 2026-11-19 — [Decision] Owner's answers to the analytics questions; live checks 22, 24 and 26–30 passed

- **What changed:**
  - The owner accepted all six suggested answers in `docs/ANALYTICS_BUILD_BRIEF.md` §6 (decision D-13). The brief now shows them as answers, and its other mentions of "ask the owner" are updated.
  - The brief (`docs/analytics-brief`) is merged into `working`, so Kirk gets it with a normal pull.
  - The owner checked checklist sections 22, 24 and 26–30 on the live project and reported that all pass. The roadmap marks paging (Stage 1, item 5) done and the click-through tests (item 4) partly done.
  - D-14 added to the Decisions table for the price-lock choice already recorded in the 035 entries.
- **Why:** Kirk needs the answers to build the screens; the checks close Stage 1 work that was waiting on the owner.
- **Feature / task:** Stage 1 items 4 and 5; Stage 2.
- **Files:** `docs/ANALYTICS_BUILD_BRIEF.md`, `PROJECT_ROADMAP.md`, this file.
- **Verified:** the owner's own report for the live checks; not re-run by the assistant.
- **How to undo:** revert the commit and the brief merge.
- **Follow-up:** answer 2 means Kirk's `sales_forecast` must refuse staff without "See all sales" (finding 1 in `docs/REVIEW_ANALYTICS_033_034.md`). Still open on the checklist: sections 17, 18–21, 23, 25 and the full retail and restaurant flows.

### 2026-11-19 — [Decision] Review of Kirk's analytics migrations 033 and 034

- **What changed:** Added `docs/REVIEW_ANALYTICS_033_034.md`, the review of `analytics-033` at `041aca8` for Kirk. No code was changed.
- **Why:** 033 and 034 were on live but not reviewed or merged; the owner asked for the review.
- **Feature / task:** Stage 2 analytics.
- **Files:** `docs/REVIEW_ANALYTICS_033_034.md` (new), this entry.
- **Verified:** on a scratch database built like live (001–032, 033, 034, 035): Kirk's tests 09 and 10 pass; attack tests 259 of 259; 035 tests pass. The three functions on live match the branch exactly once comments are ignored (live has them stripped). Each finding was reproduced on scratch with a small test shop (forecasts as owner and staff, a ₱60M outlier, oversold and stopped-selling items).
- **Findings:** (1) staff without "See all sales" get a forecast of only their own sales, unannounced; (2) today's unfinished day counts as a full day (12.5% low on that weekday; usage 4.82 instead of 5); (3) one huge sale still skews a weekday that sold 3+ times (₱7.5M projected); (4) oversold stock gives a past run-out date; (5) an item that stopped selling looks like a new item; (6) fallback "today" is UTC. Also: `sale_time` is never filled in; 033/034 reached live before review.
- **How to undo:** delete the review file and this entry.
- **Follow-up:** Kirk fixes them in migration 036 or later on his branch, after merging `working`; then re-run the scratch tests.

### 2026-11-19 — [Changed] Migration 035 applied to the live project

- **What changed:** With the owner's OK, migration 035 (upper limits and price lock) was applied to the live Supabase project exactly as committed, through the Supabase migration tool, so it is recorded in the migration history.
- **Why:** The owner asked for it after the scratch tests passed.
- **Feature / task:** Security (Stage 1), attack tests 7 and 10.
- **Verified on live:**
  - Before: `complete_appointment` on live matched migration 016 exactly (fingerprint with spacing ignored), so 035's replacement started from the tested version; none of 035's triggers existed.
  - After: all 15 triggers exist (12 limits, 3 price locks); 035 is the latest entry in the migration history.
  - In a transaction that was rolled back, with the real logins of "test business": staff selling mochi (₱150) at ₱1 was refused ("The price of mochi is ₱150.00"); staff at ₱150, staff with a ₱30 discount, and staff with a custom item at ₱1 were saved; the owner at ₱120 was saved; a quantity of 999,999,999 and a ₱200,000,000 expense were refused. Nothing was kept.
  - Supabase security advisor: no errors. The one new warning is `can_change_prices` callable by signed-in users, by design like `can_view_costs`. Remaining warnings unchanged (functions callable by design; leaked-password protection needs the Pro plan).
- **Not verified:** the read-only price fields in the app with a manager or staff login (checklist section 30). The app change is on `test/attack-tests`, not yet merged into `working`; the old app version still works with 035 on live, but a manager or staff member would see the database's message instead of a locked field.
- **How to undo:** drop the triggers `*_number_limits`, `sale_items_price_lock`, `products_price_lock`, `appointments_price_lock`, and re-run `complete_appointment` from migration 016.
- **Follow-up:** merge `test/attack-tests` into `working`; checklist section 30 on live.

### 2026-11-19 — [Security] Upper limits on numbers, and only owners and admins change prices (migration 035)

- **What changed:**
  - **Limits:** every quantity can be at most 1,000,000 and every peso amount at most ₱100,000,000, on sales, sale lines, payments, expenses, purchases, stock movements, products, recipes, appointments and project budgets. It is checked on every way in (app functions and direct writes) with a plain message: "A quantity can be at most 1,000,000. Check for a typing mistake".
  - **Price lock:** managers and staff sell a listed product or service at its saved price; cannot change a saved selling price in Products & Services; book a listed service at its price (rate × length for hourly services); and cannot change an appointment's price or its final price when marking it done. Owners and admins can do all of these.
  - **Kept open (owner's choice):** discounts, and custom items typed into a sale. A new product can still be added with its first price.
  - **Screens:** those price fields are read-only for managers and staff, with "Only the owner or an admin can change prices". The hourly price on the appointment form now rounds exactly like the database (`round2`), so a cashier's price always matches.
- **Why:** Attack tests 10 (no upper limit) and 7 (staff could sell at ₱0.01). Owner's decisions on 19 Nov: only owners and admins change prices; discounts and custom items stay open.
- **Feature / task:** Security (Stage 1). Security.md rules 8, 15, 33, 34.
- **Files:** `supabase/migrations/035_limits_and_price_lock.sql` (new; replaces `complete_appointment` from 016 with the same body plus the price check), `components/modules/{Sales,Products,Services}.tsx`, `lib/unit-options.ts`, `supabase/tests/12_test_035_limits_prices.sql` (new), `supabase/tests/11_attack_tests.sql`, `docs/TEST_CHECKLIST.md` section 30, `PROJECT_ROADMAP.md` (migration numbers).
- **Verified:**
  - 035 applies and re-applies cleanly on a fresh scratch database with 001–032.
  - `12_test_035_limits_prices.sql`: 38 checks pass, as owner, admin, manager, staff and with no signed-in user (limits at and just over each cap, decimals still allowed, price lock at the till, on saved prices, on booking, editing and completing appointments including hourly and special-price ones).
  - Attack tests re-run: 256 of 256 checks pass, including 7 and 10.
  - Type-check, `npm test` (12 pass), production build. Demo mode as owner: the sale line price fills from the product and stays editable; no console errors.
  - Before writing the limits, live was checked read-only: the largest existing amount is ₱60,000,000 and the largest quantity 100, all under the caps.
- **Not verified:** the read-only price fields in a browser as a manager or staff member (demo mode is always the owner); 035 on the live project (not applied); ESLint (not installed). Kirk's 033 and 034 were not in the scratch database.
- **How to undo:** revert the commit. On a database where 035 was applied: drop the triggers `*_number_limits`, `sale_items_price_lock`, `products_price_lock`, `appointments_price_lock`, and re-run `complete_appointment` from migration 016.
- **Follow-up:** the owner's OK to apply 035 on live, then checklist section 30 with a manager or staff login.

### 2026-11-19 — [Security] First run of the 15 attack tests

- **What changed:** All attack tests from `Security.md` that apply were run (results in the Attack-test results table above). Added `supabase/tests/11_attack_tests.sql`, which builds a shop A with marked data and has an outsider, a signed-out visitor, a brand-new user and A's own staff try to read, change or misuse it.
- **Why:** None had been run; `Security.md` requires them before shipping.
- **Results:** 12 passed or passed by configuration, 3 do not apply (no AI, no online payments). Two need action:
  - **Test 10, failed:** there is no upper limit on quantities and amounts. A sale of 999,999,999 items is accepted, so one typo can put billions into the reports (rule 34). Planned fix: a new migration with sensible upper limits in `create_sale`, purchases, stock movements, payments, expenses and product prices. Needs the owner's "Go" and the next migration number (035; Kirk used 033 and 034).
  - **Test 7, owner decision:** any member who can record sales can type any price, including below the product's saved price (₱50 sold at ₱0.01 was accepted). This is how the sale screen is meant to work today, but `Security.md` rules 8 and 33 want the server's price. Options: keep it; keep it but log price changes; or add a permission switch so only some people can change prices.
- **Feature / task:** Security (Stage 1).
- **Files:** `supabase/tests/11_attack_tests.sql` (new), this file.
- **Verified:** the database script ran clean on a fresh scratch database with migrations 001–032 (257 checks; 255 passed, the 2 above failed). A control run as shop A's owner found A's data through the same probes (21 tables, 23 functions), so the probes do detect a leak. An earlier version of the script called functions with no arguments; the control caught it and it was fixed before these results. Browser tests ran on a production build (fake keys) and on demo mode.
- **Not verified:** Supabase sign-in code guessing; a real file upload to Storage; emails; `gitleaks`. Migrations 033 and 034 (Kirk's, already on live) were not in this run; they are not on `working` yet.
- **How to undo:** delete `supabase/tests/11_attack_tests.sql` and this entry's table changes (revert the commit).
- **Follow-up:** owner's "Go" on the test 10 limits; owner's decision on test 7; re-run `11_attack_tests.sql` after Kirk's 033 and 034 are merged.

### 2026-11-19 — [Changed] Test sales removed; CSV fix merged into `working`

- **What changed:** The 6,000 test sales (`LOADTEST 2026-11-19`) were deleted from the live business Calibrated, with the owner's OK after their browser check. `fix/csv-formula-cells` (CSV formula fix, no-attribution setting, 6,000-row demo) was merged into `working`.
- **Why:** The owner tested the live site with the 6,000 sales and found it fine.
- **Feature / task:** Clean-up after the speed check; security follow-up from Stage 1.
- **Files:** none for the data; the merge brings in the files listed in the three entries below.
- **Verified:** live: 0 test sales left, Calibrated back to 1 sale, 14 sales in total as before, no orphan items or payments. Each deleted sale was written to the audit log (`audit_on_delete`), so the audit log now holds 6,000 test deletions. `working` on GitHub matched the local copy (`af32de2`) and the activity log showed only expected pushes before the merge.
- **How to undo:** revert the merge commit on `working`. The test data cannot be brought back (it was test data only).
- **Follow-up:** push `working` to GitHub when the owner says so.

### 2026-11-19 — [Speed] 6,000 test sales added to the live "Calibrated" business

- **What changed:** With the owner's OK, 6,000 test sales were added on the live project to the business **Calibrated** (owner login admin123@test.com). Each has one line item (no product link, so stock is untouched; cost 40% of price), dates spread over the last two years with a time of sale, and payments recorded through `sale_payments` (4,458 paid, 802 part paid, 740 unpaid). Every row has the note `LOADTEST 2026-11-19`. Total ₱4,724,789.63, received ₱3,833,073.85.
- **Why:** The owner wants to check personally that the live site stays quick with over 6,000 entries. The owner confirmed all live businesses hold test data.
- **Feature / task:** Speed check for paging (030–032) and the CSV export.
- **Files:** none (data only).
- **Verified:** 6,000 sales and 6,000 items; amount received matches payment rows on every sale; database 15 MB → 22 MB (free plan limit 500 MB, free plan never bills). Timed as the Calibrated owner inside a transaction that was rolled back: first Sales page 66 ms, search "adobo" 48 ms, unpaid filter 26 ms, one export page of 1,000 sales 58 ms, `sales_forecast` (033) 17 ms. Not checked: the screens in a browser (the owner is testing those).
- **How to undo:** run in the Supabase SQL Editor: `delete from public.sales where notes = 'LOADTEST 2026-11-19';` (items and payments go with their sale; each delete is written to the audit log).
- **Follow-up:** remove the test sales when the owner is done. Note: migrations 033 and 034 (Kirk's analytics) were found already applied on live (18 Nov, 15:31 and 15:49 UTC).

### 2026-11-19 — [Changed] Demo "huge" data raised from 1,200 to 6,000 sales

- **What changed:** The dev-only demo switch `?data=huge` (button "6,000 rows") now loads 6,000 sample sales instead of 1,200.
- **Why:** The owner wants to check personally that the screens and the CSV export stay quick with over 6,000 entries.
- **Feature / task:** Testing aid for the CSV formula fix.
- **Files:** `lib/qa-data.tsx`.
- **Verified:** In demo mode with `?data=huge`: Sales shows "6000 sales recorded"; Export data produced a 6,003-row CSV (6,000 sales and 3 expenses, 830 KB) in about 40 ms; no console errors. Demo mode keeps the rows in the browser, so this does not measure the real database (paging there was measured on 60,000 sales on 16 Nov). Never runs in production builds.
- **How to undo:** revert the commit, or set the length back to 1200.
- **Follow-up:** none.

### 2026-11-19 — [Security] CSV exports can no longer carry spreadsheet formulas

- **What changed:**
  - The six CSV exports (Export data, Profit & loss, Sales, Expenses, Cash flow, Who owes you) now share one helper, `lib/csv.ts`, instead of six copies of `csvCell`.
  - A text cell that starts with `=`, `+`, `-`, `@`, a tab or a line break gets a `'` in front, so Excel shows it as text instead of running it. Plain numbers, including negatives such as `-500`, are left as numbers.
  - `.claude/settings.json` now sets `attribution` to empty, so Claude Code no longer adds "Co-Authored-By: Claude" to commits or "Generated with Claude Code" to pull requests for anyone working on BizPilot.
- **Why:** Security.md rule 16. Found during paging step 2, part 2 (16 Nov entry): a typed description such as `=HYPERLINK(...)` would act as a formula when the export was opened. The attribution setting is the owner's request (18 Nov): Claude should not show as a collaborator on GitHub.
- **Feature / task:** Security follow-up from Stage 1.
- **Files:** `lib/csv.ts` (new), `lib/csv.test.ts` (new), `components/modules/{Reports,ProfitReport,SalesReport,ExpenseReport,CashFlowReport,Receivables}.tsx`, `.claude/settings.json`.
- **Verified:** type-check, production build, `npm test` (12 passed, 4 of them new for CSV cells: formula starts, negatives, quotes, empty values, non-Latin text, BOM and line ends). In demo mode, an expense edited to description `=1+1` and vendor `@SUM(A1)` exported from Export data as `'=1+1` and `'@SUM(A1)`, with every amount unchanged and no console errors. Not checked: opening the file in Excel itself; the other five report exports in the browser (same helper call, covered by the type-check).
- **How to undo:** revert the commit on `fix/csv-formula-cells`.
- **Follow-up:** Claude co-author lines on commits already on GitHub stay; removing them would mean rewriting history on every branch (owner to decide).
### 2026-11-18 — [Scope] Analytics build brief for Stage 2

- **What changed:** Added `docs/ANALYTICS_BUILD_BRIEF.md`, the full work list for Stage 2 analytics (for Kirk). It covers:
  - the order: groundwork, projected sales, stock run-out, movers, reorder/dead stock, menu engineering, busiest hours;
  - the method and "not enough data yet" rule for each;
  - who may see each part under the permission switches, and how costs must be read (migration 027);
  - suggested function names, tests, and open questions for the owner.
- **Why:** Kirk asked which analytics to build. The roadmap only listed them by name.
- **Feature / task:** Roadmap Stage 2.
- **Files:** `docs/ANALYTICS_BUILD_BRIEF.md`, `PROJECT_ROADMAP.md` (one pointer line), this entry.
- **Verified:** Table and column names, the 027 cost functions, the permission keys, `recipe_use` movements, the `sales.amount` / `subtotal` share formula and the Overview gating were checked against the migrations and code on `working` at `af32de2`. No code or migration was written; nothing was tested.
- **How to undo:** Delete the brief and the pointer line in the roadmap, or revert the commit that adds them.
- **Follow-up:** The owner answers the questions in §6 of the brief and says "Go" before any step starts. The migration number (033 next) is agreed first.

### 2026-11-18 — [Changed] The forecast refuses a weekday it has only seen sell once or twice (migration 034)

- **What changed:** `sales_forecast` now separates two cases that migration 033 treated alike. A weekday the shop has **never** sold on projects a confident `0.00` with `basis: 'closed'`; a weekday that sold on only **1 or 2** days returns no number at all, with `basis: 'too_few_selling_days'`. Each day also carries `weeks_seen`, `days_with_sales` and `basis`, so a screen can say *why* a day has no number. `total` and the new `days_counted` cover only the days that carry a number, so a refused day never silently counts as zero.
- **Why:** The first run of 033 on the live project projected **PHP 10,000,138.33** for a Thursday. The arithmetic was correct: one Thursday in six carried a ~PHP 60M sale, and the average of six Thursdays is a sixth of it. D-04's "at least 3 of that weekday" counted calendar days, not selling days, so the gate let it through. An average over six days where one sold anything is not a forecast, and one absurd number would cost the owner trust in every other figure on the page — which is the whole reason D-04 exists. Refines D-04; does not replace it (decision D-16).
- **Feature / task:** Stage 2 analytics. Owner approved the refinement the same evening, after being shown the PHP 10M output.
- **Files:** `supabase/migrations/034_forecast_outlier_rule.sql`, `supabase/tests/10_test_034_forecast_outlier.sql`
- **Verified:** On a scratch Postgres 16, with a shop that sells every Monday and Tuesday, sold on exactly one Wednesday (PHP 60M), and never sells Thursday to Sunday: Wednesday returns no number, Thursday to Sunday return `0.00` as `closed`, Monday and Tuesday are unchanged at `500.00`, and the total is `1000.00` over 6 of 7 days — the PHP 60M never reaches it. Migration re-applied twice (idempotent). The 033 test suite was re-run afterwards and still passes in full. Applied to the live project and re-checked there: the PHP 10M Thursday is gone.
- **How to undo:** revert to the `sales_forecast` body in migration 033. Nothing else in 034 changes; no permission, grant or row-level rule is touched.
- **Follow-up:** the Insights tab should show `basis` in plain words rather than leaving a blank cell. Not built yet.

### 2026-11-18 — [Added] Projected sales and days of stock left (migration 033)

- **What changed:** Two database functions, both `SECURITY INVOKER`, plus the `sales.sale_time` column.
  - `sales_forecast(business, days, today)` projects the coming days from this business's own day-of-week pattern over the last 8 weeks, counting quiet days as zero so a slow Tuesday is not hidden by averaging only the days that sold.
  - `stock_runout(business, limit, today)` gives days of stock left and a run-out date per item. Usage is read from `stock_movements` rather than recomputed from `sale_items` and recipes (decision D-17), so a sold dish's ingredients (`recipe_use`) are counted without repeating the recipe arithmetic and a returned item (`sale_return`) correctly reduces usage. `stock_in`, `adjustment` and `damaged` are deliberately excluded: they are not demand.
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
