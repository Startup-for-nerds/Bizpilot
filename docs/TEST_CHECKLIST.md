# BizPilot test checklist (run against your live Supabase project)

Do the parts in order. Tick each box; write down anything that differs from "Expected" and send it to me with a screenshot.
Use a **test business** with throwaway data first.

## 0. Setup
- [ ] Supabase, SQL Editor: run these files in order, each one once (they are safe to re-run): `001_initial_schema` → `002_core_catalog_customers` → `003_sales_line_items` → `004_expenses_and_receipts` → `005_dashboard_summary` → `006_profit_report` → `007_receivables_aging` → `008_sales_expense_reports` → `009_cash_flow` → `010_report_schedules` → `011_report_delivery`. Do **not** run anything in `supabase/_superseded`.
- [ ] Table Editor shows: `categories, products, customers, sales, sale_items, sale_payments, expenses, attachments, report_schedules, report_runs, notification_preferences`. Storage shows a private bucket `receipts`.
- [ ] `npm install`, `npm run dev`, open the app, sign in (or sign up and create a business).

## 1. Products and customers
- [ ] Add a product: selling price 150, cost price 100 → the form shows "Profit per unit ₱50.00 (33% margin)".
- [ ] Add a product with no cost price, and a service (e.g. Haircut 200).
- [ ] Add a customer. Search a product by its price (e.g. type 150) → it is found.
- [ ] Try to add the same SKU twice → a clear message, not a crash.

## 2. Sales
- [ ] New sale: 3 × costed product, 2 × no-cost product, 1 service, sale discount ₱10, paid in full → total is correct, the sale appears.
- [ ] New sale, **Unpaid**, with a customer, dated 40 days ago → status reads "Unpaid (40 days)".
- [ ] New sale, **Partially paid** (received amount less than total) → "Partially paid (n days)" appears only if not today.
- [ ] Open the partly paid sale → record a payment for the rest → it becomes Paid and the day count disappears.
- [ ] Attach a receipt photo to a sale → it appears in the sale's details, opens, and can be removed by a manager.
- [ ] Search the sales list by an exact total (e.g. `1500`, `1,500.50`, `₱1500`) → the right sale shows; the date filters and "Clear filters" work.

## 3. Expenses
- [ ] Add an expense with category, vendor, payment method and a receipt photo; edit it; filter by category, method and dates; search by amount.
- [ ] Add a monthly recurring expense → it saves (it is not created automatically yet; that is by design for now).
- [ ] Delete an expense → asks for confirmation.

## 4. Dashboard
- [ ] Choose Today, This month and a custom range → numbers change; the percentage compares with the previous period.
- [ ] Check by hand: Sales − cost of goods = Gross profit; Gross profit − Expenses = Net profit.
- [ ] Amber warning appears when a product without a cost price was sold; adding the cost price (for new sales) improves the coverage.
- [ ] Click each tile: Sales/Cash received → Sales for those dates; Expenses → Expenses for those dates; Outstanding → "Who owes you"; profit tiles → Profit & loss.
- [ ] Click a chart point → popup with that day's sales and expenses; both buttons open the right tab with that date.

## 5. Reports (Reports page)
- [ ] **Profit & loss**: Today / This week / This month cards; the statement matches the dashboard; profit per product lists items with margin; Print and Export CSV work.
- [ ] **Sales** and **Expenses** reports: filters (customer, product, status, category, method) change the totals; the CSV contains every matching row.
- [ ] **Cash flow**: money in equals the payments you recorded in the period; money out equals the expenses; by-method table adds up.
- [ ] **Who owes you**: total equals the dashboard's Outstanding; the 40-day sale is in "31–60 days"; clicking a customer opens Sales with their unpaid sales.

## 6. Automated reports (step 1 only)
- [ ] Create a weekly schedule (Monday 9:00, two recipients) → it shows "Every Monday at 9:00 AM" and a next report date that is a Monday.
- [ ] Enter a bad email → a clear error. Pause and turn it on again → next report date disappears and returns.
- [ ] Generate "Yesterday" and "Last month" → each appears in the history; open one → numbers match the dashboard for that period; Print works.
- [ ] Tick/untick both notification preferences → "Preference saved"; reload the page → they are remembered.
- [ ] Click **Send now** in preview mode → a message says sending needs a connected project (no crash).

## 6b. Email delivery (after following `docs/EMAIL_SETUP.md`)
- [ ] The curl test in EMAIL_SETUP.md step 8 returns JSON with counts (not "Unauthorized").
- [ ] A schedule whose only recipient is your Resend sign-up email: **Send now** → within ~5 minutes the history shows **Emailed** and the email arrives; its numbers match the report in the history.
- [ ] Untick "Email me scheduled reports" for yourself, **Send now** again → the history shows **Skipped** (nobody to email).
- [ ] Put a wrong-but-valid address that Resend's test mode refuses (any address other than your own) → **Retrying (1/3)** with the reason, later **Failed**.
- [ ] Pause a schedule → it is not sent even after its time.

## 7. Security (needs a second account)
Create a second account (another email). It must **not** see the first business's data. Then, in the SQL Editor, add it to the first business to test roles (replace the two ids; user ids are in Authentication → Users, business id in the `businesses` table):

```sql
insert into business_members (business_id, user_id, role) values ('<business id>', '<second user id>', 'staff');
```
- [ ] As **staff**: can read sales, expenses and reports; can add sales/expenses; cannot delete sales/expenses; cannot create schedules or generate reports (clear message).
- [ ] Change that row's role to `manager` → can delete, create schedules and generate reports; cannot delete report history.
- [ ] Remove the row → the second account sees nothing of the business.

## 8. Edge cases
- [ ] An empty business (new): every page shows a friendly empty state, no errors.
- [ ] A very long description, a ₱0 item, a discount larger than the subtotal → clear validation messages.
- [ ] Phone width (narrow the browser window): menus, tables and popups remain usable.
- [ ] Sign out and back in: data is still there; the browser console shows no red errors on any page.

## 9. PDF download (Phase 0.4 step 3)
- [ ] Reports → each of Profit & loss, Sales, Expenses, Cash flow, Who owes you: click **Download PDF**; a file opens with the right title, business name, period, summary boxes and tables.
- [ ] Totals in the PDF match the screen. Amounts show as "PHP 1,234.50".
- [ ] Sales/Expenses: apply a filter, then Download PDF — it contains only the filtered rows (all of them, not just the first page of the list).
- [ ] Automated reports → Generate → open a report in History → **Download PDF** works; the PDF shows frozen numbers.
- [ ] Long tables continue on page 2 with page numbers at the bottom.

## 10. Retail inventory (Phase 0.5 step 1) — run migration 012 first
- [ ] Settings → Modules: switch **Inventory & suppliers** on. A new **Inventory** item appears in the menu. Switch it off: the menu item and the stock tiles on Overview disappear, and your data stays.
- [ ] Products & Services → edit a product → turn on **Track stock**, set a reorder level. The Stock column appears in the list. A service has no such option.
- [ ] Inventory → **Stock in** 20 units with a cost per unit. On hand shows 20; the product's cost becomes the average cost if it already had stock.
- [ ] New sale with that product: the form shows "N in stock"; asking for more than you have shows a red warning but still lets you save.
- [ ] After the sale, on hand drops by the quantity sold. Stock history shows a "Sold" line.
- [ ] Delete that sale: stock goes back up and history shows "Sale deleted (returned)".
- [ ] Adjust → **Stock count** (type the real quantity) and **Damaged or lost** both change stock and appear in history.
- [ ] Set a reorder level above the stock: the product shows **Low stock**, Overview shows "Needs restocking" and lists it. Clicking the tile opens Inventory filtered to those products.
- [ ] Suppliers: add, edit, delete one; pick it in Stock in; it shows in the history details.
- [ ] A staff user can record Stock in but does not see Adjust; only owner/admin can change modules.
- [ ] Stock value on Inventory = on hand × cost, summed over tracked products.
