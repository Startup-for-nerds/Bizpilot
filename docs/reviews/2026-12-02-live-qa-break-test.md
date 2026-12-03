# Live QA break test — 2 Dec 2026

**Where:** the live project, business **Calibrated** (the owner's account), screens from branch `feat/overview-layout` running locally against the live database.
**How:** five months of café history was recorded through the app's own database functions (`create_sale`, `create_purchase`, `add_sale_payment`, `save_recipe`): 5,246 sales with 8,176 item lines, 69 supplier purchases, 106 expenses, 21,123 stock movements, 12 customers, 3 suppliers, 6 dishes with recipes (grams and millilitres converted to kg and L), July 2 to December 1. It has weekend peaks, a rainy September dip, a drink launched mid-October, a cake dropped on November 8, regulars with open tabs, and one 120-plate catering order. Every record is tagged `[SIM]`. Then worst-case values were pushed through the real forms, and a separate read-only code audit (ponytail-audit) ran over the repository; its serious findings were checked against the live database.

**Before snapshot (for cleanup):** Calibrated had 1 product, 1 sale, 1 sale item, 1 expense, 1 purchase, 1 stock movement, 0 customers, 0 suppliers, 0 categories, 0 recipe lines, 6,021 audit-log entries, 1 member.

## Must fix — money, stock and permissions

| # | Finding | Evidence | Fix |
|---|---|---|---|
| 1 | **A removed admin can make themselves owner again.** The policy "Business creator can add initial membership" lets whoever is in `businesses.created_by` insert an owner row for themselves, and owners/admins can update every column of `businesses`, including `created_by`. Nothing logs it. | Live: policy present; `authenticated` has UPDATE on `created_by`; no guard trigger. Not exploited. | Drop that insert policy (`create_business` already adds the owner). Limit UPDATE to `name, industry, modules`. |
| 2 | **Two payments at the same moment can overpay a sale** (and a purchase): `add_sale_payment` reads the sale without `for update`, so two simultaneous full payments both pass and both commit. Cash flow then counts the money twice. | Live function body read. Race not reproduced. | `select … for update` on the sale (and purchase) first; same in the recompute triggers. |
| 3 | **Deleting a sale or purchase can create or lose stock** for finished products: the delete triggers use the product's *current* `track_stock`, not what actually moved. | Code audit (`015_…:300-313`, `013_…:208-222`). Not tried live. | Reverse from `stock_movements` (as recipe ingredients already do). |
| 4 | **Any member can switch off stock tracking or change a recipe yield** (policy "Members can update products"). A cashier can hide stock theft or make each dish deduct 1,000× its ingredients. | Live policy read. | Guard trigger: `track_stock`, `is_dish`, `recipe_yield`, `unit` need manage-stock or a manager role; audit the change. |
| 5 | **A staff member can take the whole commission on a shared sale**: `set_sale_staff` only checks membership, deletes the split, and works on old sales. | Live function body read. | Need `view_pay` or manager role for existing sales; audit it. |
| 6 | **No date limits on the server**: a direct call can date a sale 1900 or 2099, or back-date into a month already paid out. | Live `create_sale` body: `coalesce(p_sale_date, current_date)`, no check. Same in payments, purchases, stock moves. | One date check (2000-01-01 to Manila today + 1) next to `check_number_limits`. |
| 7 | **Report schedules**: any manager can schedule whole-business emails to any address without the report permissions. Emails are paused today. | Live insert policy checks the role only. | Same permission checks as manual reports, on insert and when sending. |

## Should fix — the app tells the owner something wrong

**Status 3 Dec 2026:** findings 8–10 and 12–21 are fixed on branch `fix/qa-findings-8-21` (migration 048, applied to live 3 Dec, plus screen changes on the branch). Finding 11 is in the new Overview (`feat/overview-layout`) and waits for that branch.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| 8 | **A dropped item is flagged as urgent to restock.** The banana cake has not sold since Nov 8; Insights says "Runs out in 5 days, Running out" and the Overview lists it under "to restock". The 4-week rate does not notice sales stopped 3 weeks ago. | Live Insights and Overview. | When an item has had no sales for, say, 14 days, show "Not selling" instead of a run-out date, and keep it out of the restock count. |
| 9 | **One catering order fakes a trend.** Chicken Adobo Rice reads "Selling faster +64%"; 120 of its 415 plates were one parish order. The "one large order" rule only triggers above half the window (this was 29%). Without that order it is +17%, steady. | Live Insights movers. | Compare windows with the biggest line removed when it is over ~20% of the window, or show "one large order" when the trend disappears without it. |
| 10 | **Banana cake shows "Slowing down −78%"**, not "Stopped selling", because 5 days of the window still had sales. | Live. | Same 14-day rule as #8. |

## UI and wording

| # | Severity | What | Where | Fix |
|---|---|---|---|---|
| 11 | Ugly | "1189 sales" with no thousands separator on the new Overview (a regression of a 23 Nov fix) | `Dashboard.tsx`, Sales card | `toLocaleString("en-PH")` |
| 12 | Ugly | Sale titles repeat items: "Caffe Latte, Caffe Latte", "Chicken Adobo Rice, Chicken Adobo Rice" | `create_sale` summary | Group repeated items: "Caffe Latte ×2" |
| 13 | Ugly | Negative numbers use a hyphen: "-₱120,861.00", "-3 slices", "will leave stock at -3" | `money()`, stock rows | True minus sign (−) per Design_System §3 |
| 14 | Ugly | Inventory says "-3 slice"; the Overview says "-3 slices" | Inventory, Products, Menu | Use `qtyUnit` app-wide (known follow-up) |
| 15 | Ugly | Rates without a unit: "Stock: 7.184 kg, about 6 a week" | `rateLabel` | "about 6 kg a week" |
| 16 | Broken (message) | Quantity 0.0004 is accepted by the form, then refused with "Some information is missing or not allowed. Check the amounts and dates." | Sale form | Limit quantity inputs to 3 decimals; map the check error to "Quantity is too small" |
| 17 | Fragile | Ingredients (Coffee beans, Chicken, Paper cups) are offered as sale items at ₱0 | Sale item picker | Hide ingredients with no selling price, or group them under "Ingredients" |
| 18 | Fragile | Customer and item pickers are plain dropdowns with no search; at 100+ customers they stop being usable | Sale form | Searchable picker |
| 19 | Fragile | Save sale is blocked by React state: two clicks inside one frame record two sales (three same-instant clicks recorded three). At human speed (120 ms) it held. | Sale form | A ref-based in-flight guard, or an idempotency key on `create_sale` |
| 20 | Minor | Over-limit quantity (1,000,001) says "An amount can be at most ₱100,000,000" | `check_number_limits` order | Check quantity first |
| 21 | Minor | 11px text in Settings; a coloured side bar in Services | `Settings.tsx:183`, `Services.tsx:400` | 13px minimum; full border or tint |

## What held up

- `<script>alert(1)</script>` in a customer name renders as plain text everywhere it appears.
- A 107-character customer name and an 84-character email wrap cleanly; "0 sales" plural is right.
- No screen scrolls sideways at 375px (Overview, Sales, Expenses, Products, Menu, Inventory, Customers, Insights, Reports).
- The year-to-date Profit report over 5,250 sales loads in about 0.3 s.
- The server refuses quantities over 1,000,000 and amounts over ₱100,000,000.
- Overselling warns first ("will leave stock at -3"), then allows it, and both screens mark the item Out of stock.
- A realistic double-tap (120 ms apart) records one sale.
- Form fields are correctly linked to their labels (an early "no accessible name" reading was a tool artefact, checked with `input.labels`).
- Lists show "5,250 sales recorded", "Showing 1 to 10 of 5,250".

## Test data left in Calibrated

All tagged `[SIM]`: 16 products, 13 customers (one added through the form), 3 suppliers, 7 expense categories, 5,251 sales (5 added through the form: 3 same-instant clicks, 1 double-tap, 1 oversell), 69 purchases, 106 expenses, their items, payments and stock movements. Removing them is one transaction that deletes only `[SIM]` rows and then compares counts with the snapshot above.
