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

## 11. Supplier purchases (Phase 0.5 step 2) — run migration 013 first (after 012)
- [ ] Inventory → **Purchases** tab. Owner/admin/manager see **New purchase**; a staff user can view the list but cannot add or pay.
- [ ] New purchase: pick a supplier, add two tracked products with quantity and cost per unit, pay part now. Saved total = sum of the lines; status "Partly paid".
- [ ] Inventory → Stock on hand: both products went up by the quantities bought. A product that already had stock now shows an **average** cost (e.g. 10 @ ₱1,000 + 10 @ ₱1,200 → ₱1,100).
- [ ] Stock history shows "Stock in" lines with the cost and supplier.
- [ ] Open the purchase → **Add payment** for more than the balance is refused; paying the full balance turns it "Paid". **You owe suppliers** goes down.
- [ ] Reports → Cash flow: Money out includes the supplier payments (shown as "paid to suppliers"), by payment date. Unpaid purchases are mentioned in a note, not counted.
- [ ] Reports → Profit & loss does NOT change when you record a purchase (cost reaches profit only when you sell).
- [ ] A product without "Track stock" cannot be added to a purchase.
- [ ] Delete the purchase: stock goes back down, its payments disappear, Cash flow money out drops.

## 12. Menu & recipes (Phase 0.5 step 3a) — run migration 014 first (after 012 and 013)
- [ ] Settings → Modules: switch **Menu & recipes** on. A **Menu** item appears in the menu.
- [ ] Products & Services: add two ingredients (type Product) with a unit (kg, L…) and a cost price, e.g. Flour ₱50/kg, Butter ₱400/kg.
- [ ] Menu → **New dish**: name, price ₱120, servings per batch 10, ingredients 1 kg flour + 0.5 kg butter. The preview shows cost per serving ₱25.00 and food cost 20.8%.
- [ ] Save: the dish is listed with Healthy rating; it also appears in Products & Services (its Cost price field is greyed out and says it comes from the recipe).
- [ ] Change the flour cost to ₱60 in Products & Services: the dish's cost per serving becomes ₱26.00 on its own.
- [ ] Record a purchase or stock in of an ingredient at a new cost (Inventory): the dish cost follows the new average cost.
- [ ] Make a dish with an ingredient that has no cost price: the Menu warns that the cost is understated.
- [ ] Try to delete an ingredient used in a recipe: it is refused with a clear message.
- [ ] Sell the dish in Sales: profit uses the recipe cost; Profit & loss shows it in the per-item table. (Ingredients are NOT deducted from stock yet.)
- [ ] Overview shows **Average food cost** and **Dishes to review** only when the Menu module is on and dishes exist.
- [ ] Menu → remove a recipe: the item stays in Products & Services as an ordinary product.

## 13. Recipe units and ingredient stock (Phase 0.5 step 3b) — run migration 015 first (after 014)
- [ ] Products & Services: ingredients with Track stock on, e.g. Flour (unit kg, cost ₱50, stock 10 via Inventory → Stock in), Milk (unit L, ₱90, stock 20).
- [ ] Menu → New dish. Milk: quantity 1, unit **cup** — it shows "1 cup = 0.24 L" with no questions asked (same kind of unit).
- [ ] Flour: quantity 2, unit **cup** — BizPilot asks once "1 cup of Flour = ___ kg". Enter 0.12. The line shows 2 cup = 0.24 kg and the cost per serving updates.
- [ ] Flour: unit **g**, quantity 500 — converts to 0.5 kg with no question.
- [ ] Save, re-open the dish: the quantities and units you typed are still shown.
- [ ] Products & Services → edit Flour → **Unit conversions**: change 1 cup to 0.15 kg and save. The dish's flour amount and cost per serving change by themselves.
- [ ] Try to remove the cup conversion while a recipe uses it: refused with a clear message. Try to change Flour's unit from kg to g: refused while recipes use it.
- [ ] New sale of 2 servings (batch makes 4): the form says "Ingredients will be taken out of stock". After saving, Inventory shows Flour down by 2 × 0.24 ÷ 4 = 0.12 kg and Milk by 0.12 L. Stock history has "Used in a dish" lines.
- [ ] Sell more than the ingredients allow: the form warns "Not enough in stock for …", the sale still saves, stock goes below zero and Inventory flags it.
- [ ] Delete that sale: the ingredients go back and history shows "Sale deleted (ingredients returned)".
- [ ] A dish that is itself Track stock (made in advance) does NOT take ingredients out when sold.

## 14. Services: staff, appointments and staff performance (Phase 0.5 step 4) — run migration 016 first (after 015)
- [ ] Create a NEW business with industry **Professional Services**: the **Services** tab is in the menu already. For an existing business, turn on **Services, jobs & staff** in Settings.
- [ ] **Employees** tab (after migration 017, every business has it) → Add employee: Ana (Stylist), Ben. Set one to On leave; it disappears from the pickers for new work.
- [ ] Products & Services: add a service (type Service, price 300). Customers: add Maria.
- [ ] Services → **Appointments** → New appointment: pick the catalog service (price fills in), Maria, Ana, a time tomorrow. It shows as **Booked**.
- [ ] Book a second one for Ana at an overlapping time: a yellow clash warning appears but you can still save.
- [ ] Press **Start**: status becomes In progress. Edit the price to 350.
- [ ] **Mark done**: enter final price 350 and received 200. The appointment becomes Done; in **Sales** there is a new sale for Maria, "by Ana", Partially paid, balance 150. Marking it done again is refused.
- [ ] Cancel a booked appointment, **Re-open** it, then delete it. A Done appointment has no delete button.
- [ ] Sales → New sale: a **Done by** picker appears (only when Services is on). Record a sale for Ben.
- [ ] Services → **Staff performance** (this month): Ana 1 job ₱350, Ben 1 job ₱300; "Not assigned to anyone" appears if some sales have no staff. Numbers match the Sales report for the same dates.
- [ ] Employees → delete Ana (has a sale): refused with a friendly message; setting her to Resigned or Terminated works.
- [ ] Overview: **Appointments today**, **Top staff this month** and **Next appointments** appear and open the right tab.
- [ ] Staff-role member (not owner/manager): can book and finish appointments and record sales, cannot add/edit/delete employees.

## 15. Employees, unit dropdown, hourly services, date-range labels (Build A) — run migration 017 first (after 016)
- [ ] **Employees** is in the menu for every industry (try a Retail business too). Add an employee with position, phone, email, address, emergency contact and hire date.
- [ ] Set the employee's status to **Terminated** (with last day and reason): they leave "Current employees", appear under "Former employees" with "left <date>", and are no longer offered in "Done by" on a new sale or as Employee on an appointment.
- [ ] Their old sales still show "by <name>" and Staff performance still counts them. Set the status back to Active: they are offered again, and the end date clears.
- [ ] Delete an employee who has sales: refused with a friendly message. Delete one with no history: works.
- [ ] Sign in as a staff-role member: Employees list is visible but there is no Add/Edit/Delete and no personal details.
- [ ] Products & Services → Add item: **Unit** is a dropdown. Product list (pc, pack, box, kg, L...) differs from the Service list (hour, session, visit, day, project...). Choose **Other…**, type "carton", save: it shows "/ carton". Edit it again: still "carton".
- [ ] Switching Product ↔ Service resets the unit to that type's default (pc / session).
- [ ] A service with unit **hour** shows "Priced per hour". Set usual duration 1.5 hours, price 500.
- [ ] New appointment, pick that service: duration fills 90 minutes, price 750. Change duration to 45 minutes: price 375. Type your own price: it stays when you change the duration. A non-hourly service keeps its flat price whatever the duration.
- [ ] Duration can be typed in minutes or hours.
- [ ] Sales, Expenses, Purchases and Staff performance: the two filter dates are labelled **Date from** and **Date to**.
- [ ] After running 017 on a database that had Inactive staff from 016: they now show as On leave.

## 16. Calendar, commissions and customer history (Build B) — run migration 018 first (after 017)
- [ ] Services → **Calendar**: this week shows your appointments as blocks (blue booked, amber in progress, green done). Previous/Next week and "This week" work. The employee filter narrows the blocks.
- [ ] Click an empty time on a day: the New appointment form opens with that day and time filled in. Save it: it appears on the grid.
- [ ] Click a booked appointment on the grid: the edit form opens. Click a done appointment: a message tells you where to review it. Two overlapping appointments sit side by side.
- [ ] Employees → edit an employee → **Commission (% of each sale)**, e.g. 40. Only owner/admin/manager see this field.
- [ ] Record a sale of ₱1,000 for that employee, fully paid: Services → **Commissions** shows rate 40%, Earned ₱400, Pending ₱0.
- [ ] Record a ₱1,000 sale for them with only ₱250 received: Commission ₱400 total, Earned ₱100, Pending ₱300. Add a payment on that sale: Pending drops and Earned rises.
- [ ] A sale with a discount: commission is worked out on the discounted amount.
- [ ] "Service commission rates": give one service its own % (e.g. 60). Sell that service for the employee: the commission uses 60% for that line and the employee's 40% for other lines. Clear the box to go back to the employee rate.
- [ ] A staff-role member does not see the Commissions tab or the commission field.
- [ ] Customers → click a customer name: a full page shows contact details, Sales count, Total spent, Outstanding, Average sale, Last purchase, Appointments (if the Services module is on; upcoming and past) and every sale with the employee who did the work. "Back to customers" returns to the list; "Edit customer" works.

## 17. Security foundation (part 1) — run migration 019 first (after 018)
Sessions, headers and the audit log. Nothing on screen changes; these checks confirm the protection is on.
- [ ] Pull the `security-foundation` branch, run `npm install`, then `npm run dev`. Sign in: it works as before. **Everyone is signed out once** after this update (sessions moved from browser storage to cookies); just sign in again.
- [ ] Refresh the page and close/reopen the tab: you stay signed in. Sign out: you're back on the sign-in screen.
- [ ] Open the browser's developer tools (F12) → **Console**, click through every tab (Overview, Sales, Expenses, Products & Services, Customers and a customer's history page, Employees, Reports, Services incl. Calendar and Commissions, Menu, Inventory, Settings), open a receipt photo and download a PDF. There must be **no red "Content Security Policy" errors**. If there are, copy them to Claude.
- [ ] Developer tools → **Network** → click the first request (the page) → **Response headers**: you see `content-security-policy`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy`, `permissions-policy`. There is **no** `x-powered-by`.
- [ ] Developer tools → **Application** → Local Storage: no `sb-…-auth-token` entry any more. **Cookies** has `sb-…-auth-token`.
- [ ] Run `019_audit_log.sql` in the SQL Editor (run it twice: it must succeed both times).
- [ ] As the owner: delete a test sale, delete a test expense, turn a module off and on in Settings, record a **Damaged** stock adjustment, change an employee's commission % and set an employee to **On leave**. Then in the SQL Editor run:
      `select occurred_at, action, target_table, actor_id from audit_log order by occurred_at desc limit 20;`
      You see `sales_deleted`, `expenses_deleted`, `modules_changed` (twice), `stock_damaged`, `commission_rate_changed` and `employee_status_changed`, with your user id as `actor_id`.
- [ ] Ordinary actions (new sale, stock in, editing a product) do **not** create audit entries.
- [ ] Database → Advisors → **Security Advisor**: still no errors.
