# Review: analytics migrations 033 and 034 (branch `analytics-033`)

_For Kirk. Reviewed 19 Nov 2026 against `origin/analytics-033` at `041aca8`, on a scratch database built in the same order as live (001–032, 033, 034, 035). No code was changed._

## Summary

The security side is solid: outsiders and signed-out visitors are refused, no cost is read, the D-04 gates work, and your own tests pass. Six things need fixing before the screens are built on these functions. Two of them (1 and 2) change the numbers people see.

## What was checked

| Check | Result |
|---|---|
| Branch safety (malware markers from the 13/17 Nov attacks) | Clean. Only the 8 expected files changed |
| Live matches the branch | Yes. `sales_forecast`, `stock_runout` and `insight_guard` on live are identical to the files once comments are ignored. Live has the comments stripped out, so a plain text compare differs |
| Your tests `09_test_033_analytics.sql` and `10_test_034_forecast_outlier.sql` | Pass (after `02_seed_big.sql`) |
| Attack tests (`supabase/tests/11_attack_tests.sql`) with 033 and 034 added | 259 of 259 checks pass. Outsider and signed-out calls to `sales_forecast`, `stock_runout` and `insight_guard` are refused |
| Migration 035 tests with 033 and 034 added | Pass. No clash |
| `stock_movements` read rule (D-12 form) | Same meaning as before: was `is_business_member(business_id)`, now `business_id in (select my_business_ids())` |
| Costs | Neither function reads or returns a cost, price or stock value |
| D-04: 28 days of history, 3 of the weekday, 14 days per item | Enforced |

## Findings (most important first)

### 1. Staff without "See all sales" get a forecast of only their own sales, without being told
- **Seen:** a shop where every day sold ₱1,100 (₱1,000 by the owner, ₱100 by a staff member). The staff member's forecast says ₱100 a day.
- **Why it matters:** the number looks like the shop's forecast but covers a fraction of it. The brief (§3, "Who can see what") says: anything built from sales also needs `view_all_sales`, and refuses with a plain message otherwise. `view_reports` isn't checked either.
- **Fix:** at the top of `sales_forecast`, refuse unless `has_perm(p_business_id, 'view_all_sales')` and `has_perm(p_business_id, 'view_reports')`, with a plain message. `stock_runout` is fine without it (quantities, not money), but should check the inventory module is on.

### 2. Today is counted as a full day, though it isn't over
- **Seen:** every past day sold ₱1,100, and today had no sales yet (morning). Next Thursday (today's weekday) projects ₱962.50, not ₱1,100. That's 12.5% low, and lower still early in the day. `stock_runout` has the same issue: an item selling 5 a day shows 4.82.
- **Fix:** end both windows at yesterday (`v_today - 1`) and count history days to yesterday. Today's sales can still be shown separately as "today so far".

### 3. One huge sale still skews a weekday when 3 or more of those days sold
- **Seen:** every Thursday sold ₱1,100, plus one ₱60,000,000 order on one Thursday. Next Thursday projects ₱7,500,962.50, with basis `ok`. Migration 034 only catches the case where 1 or 2 of the days sold.
- **Fix:** use the median of that weekday's days (`percentile_cont(0.5)`), or a trimmed average that drops the highest and lowest day. The median of 8 Thursdays here is ₱1,100.

### 4. Oversold stock gives a run-out date in the past
- **Seen:** an item at −5 in stock shows `days_left = -3` and a run-out date 3 days ago.
- **Fix:** stock at 0 or below returns `days_left = 0`, no run-out date, and a flag such as `out_of_stock = true`. The brief (§4, step 2) says to show "Out of stock now".

### 5. An item that stopped selling looks like a new item
- **Seen:** an item that sold every day until 40 days ago, then nothing, comes back with `enough_data = false`. That's the same answer as an item still gathering its first 14 days.
- **Why it matters:** the screen would say "still gathering history" for what is really slow or dead stock, the very thing step 4 (dead stock) needs to point out.
- **Fix:** return a separate reason, such as `no_recent_sales`, when the item has movements before the window but none inside it.

### 6. The fallback "today" is in UTC
- **Seen:** `p_today` defaults to `current_date`, which is UTC on Supabase. Between midnight and 8 am Manila it is still yesterday. The brief (§3) asks for `(now() at time zone 'Asia/Manila')::date`.
- **Fix:** use that as the default. The app should keep passing the shop's date too.

## Also worth knowing

- **`sale_time` is never filled in.** 033 adds the column, but `create_sale` doesn't set it, so busiest-hours history isn't being collected yet. The brief (§4, step 0) says to set it to the current time when a sale is recorded for today. Every day without it is a day of history lost, so worth doing soon.
- **033 and 034 went to live before review or merge.** The project rule (roadmap §6) is that nothing runs on live without the owner's OK for that specific action. They also went on with comments stripped out, so the live database doesn't match the files by plain text. Next time, apply the file as committed.
- **Bring `working` into your branch before continuing.** It now has migration 035 (upper limits and price lock), the CSV fix, the attack tests and a `.claude/settings.json` setting that stops Claude adding itself as co-author. Expect a small conflict in `Changelog.md` and `PROJECT_ROADMAP.md`. The next free migration number is **036**.
- **The fixes above need a new migration** (036 or later). 033 and 034 are already on live, so they shouldn't be edited.

## How to re-check after fixing

On the scratch database: 00 stubs, then migrations 001–035 plus the fix, then `02_seed_big.sql`, your tests 09 and 10, then `11_attack_tests.sql` and `12_test_035_limits_prices.sql`. Add a test for each finding above.
