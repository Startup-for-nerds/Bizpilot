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

## 18. Projects, client billing and project profit (Phase 0.5 step 5) — run migration 020 first (after 019)
- [ ] Create a NEW business with industry **Professional Services**: **Projects** and **Services** are in the menu. For an existing business, turn on **Projects & client billing** in Settings.
- [ ] Customers: add a client. Projects → New project: name, client, budget 50,000, dates. It opens the project page.
- [ ] **Bill client**: description "50% deposit", amount 25,000, received 10,000. A sale appears in Sales for that client ("50% deposit (project name)"), partially paid, and on the project page. Billed 25,000, Collected 10,000, Still owed 15,000, "50% of the budget".
- [ ] **Add expense** on the project (8,000): it also appears in Expenses. Profit = billed − expenses = 17,000.
- [ ] Sales → New sale: **Project (optional)** picker; Expenses → Add expense: **Project (optional)** picker. A completed or cancelled project is not offered for new sales.
- [ ] On a project page, **Link an existing sale** to the project; **Unlink** removes it. Profit updates.
- [ ] Change the status (Planned, Active, On hold, Completed, Cancelled). Billing a cancelled project is refused.
- [ ] Projects → **Profit by client**: totals per client across their projects (billed, collected, still owed, expenses, profit).
- [ ] Delete a project: its sales and expenses remain, just not on a project. Deleting a client keeps their projects ("No client").
- [ ] After deleting a project, run in the SQL Editor: `select action, target_table from audit_log order by occurred_at desc limit 5;` — you see `projects_deleted`.
- [ ] Overview: **Open projects**, **Owed on projects** and **Open projects by profit**.
- [ ] Customer history page and the Receivables report include the project billings like any other sale.
- [ ] Services → Calendar (Build B follow-up): clearer grid with hour and half-hour lines, a legend, weekend shading and a hover "+ time" highlight on free slots.

## 19. Several employees per appointment and confidential evaluations (Build C) — run migration 021 first (after 020)
Set up: you need the owner login plus two more logins that are **members** of the business (since migration 022 you can invite them from Settings → Team & invites; or add them with `insert into business_members` as before): call them Therapist 1 and Therapist 2, and an optional Manager login. A client "Kid A" and three employees in Employees.
- [ ] Employees → edit an employee → **BizPilot login (owner and admins only)**: enter Therapist 1's email and save; the same for Therapist 2 (another employee). An email that is not a member of this business shows a clear message. The same login cannot be linked to two employees. A manager does not see this field.
- [ ] Services → New appointment: tick **two or three employees**. The first ticked is labelled **Lead**. The appointment list and the Calendar show all names. The Calendar employee filter finds the appointment under any of them.
- [ ] Book another appointment for one of the same employees at an overlapping time: the amber clash warning appears (it is a warning, not a block).
- [ ] Mark the multi-employee appointment done: one sale is recorded, credited to the **lead** (Staff performance and Commissions use the lead only).
- [ ] Log in as **Therapist 1**: Services → **Evaluations** → New evaluation for Kid A, choose the appointment Therapist 1 is assigned to, add a title, a short note and a PDF. It saves and the file opens.
- [ ] As Therapist 1, an appointment they are NOT assigned to cannot be used for a new evaluation (a clear message appears if you try).
- [ ] Log in as **Therapist 2** (also assigned to that appointment): the evaluation is listed ("Written by a colleague") and the file opens. Therapist 2 can add their own for the same appointment.
- [ ] Remove Therapist 2 from the appointment (Edit appointment): the evaluation disappears from Therapist 2's list.
- [ ] Log in as a **staff or manager** who is neither the author nor assigned: the Evaluations tab shows nothing from that appointment.
- [ ] Log in as the **owner**: all evaluations are listed.
- [ ] Evaluation → **Share with client**: type a label ("Mother of Kid A"), choose how long it works, **Create link**. Copy the link, open it in a private/incognito window (not signed in): the title, date, note and a button for the file appear, and the file opens.
- [ ] The link list shows opened count and last opened. **Switch off** the link: reloading the incognito page shows "This link does not work". A link older than its expiry also stops working.
- [ ] A made-up or shortened link shows the same "This link does not work" message.
- [ ] Delete an evaluation: any link sent for it stops working, and its file is gone.
- [ ] A client who has evaluations cannot be deleted (a clear message appears); delete the evaluations first.
- [ ] Deleting the appointment keeps the evaluation, but only its author and the owner/admins can then see it.
- [ ] In Supabase → Storage the bucket **evaluations** exists and is **private** (not public).

## 20. PIN on links, access log, invites and split credit (Build D1) — run migration 022 first (after 021)
**Invites (Settings → Team & invites, owner or admin)**
- [ ] Sections in Settings open and close (Business, Modules, Team & invites, Evaluation access log). Modules show one line each; the arrow shows the description.
- [ ] Create an invite: role Staff, pick an employee record, type the person's email. Copy the link. Open it in a private/incognito window: it says "You are invited to join … as a staff member". Create an account with THAT email (confirm the email if Supabase asks), and you land on "Join …". Join: you are in the business as Staff and the employee is linked to the login (Employees → edit shows the login email).
- [ ] The same link a second time says "This invite does not work". An invite with an email cannot be used by a different email. A switched-off or expired invite does not work.
- [ ] An admin cannot invite an admin (only the owner sees that role). A manager or staff member does not see the team list.
- [ ] Remove a member: they lose access at once (reload as them: they are asked to create a workspace), and their employee is unlinked. The owner cannot be removed; an admin cannot remove another admin.

**PIN and access log**
- [ ] Evaluations → Share with client → Create link: the link AND a 6-digit PIN appear once. Open the link in incognito: it asks only for the PIN (no title shown yet). The right PIN shows the evaluation and the file button.
- [ ] Wrong PINs show the tries left; after 5 wrong PINs the link says "This link is locked" even with the right PIN. The link list shows "Locked".
- [ ] Links made before migration 022 no longer open (they had no PIN).
- [ ] Settings → Evaluation access log (owner/admin only): shows Created, Opened (staff opening the file), Link created, Opened by link, Wrong PIN, Link locked, Blocked link used, Link switched off, Deleted, with who and when. "Only warnings" filters the problems.
- [ ] As a manager who is not assigned, nothing is visible. (Blocked attempts appear in the log when someone uses a direct evaluation reference through the app.)
- [ ] The log cannot be edited or deleted: in the Supabase SQL Editor `update evaluation_access_log set detail = 'x'` fails.

**Split credit**
- [ ] New appointment with two employees: a "Share of the sale and commission" box appears with 50 / 50 and "Split equally". Change to 60 / 40. A total other than 100% is refused with a clear message.
- [ ] The list shows "Ana 60%, Ben 40%". Mark it done for ₱1,000 with ₱500 received. Services → Commissions: Ana's revenue +₱600 and Ben's +₱400; each commission uses their own rate and half is earned (₱500 of ₱1,000 paid).
- [ ] Staff performance and the Overview "Top staff" use the shares too. Older sales still count 100% for their one employee.
- [ ] In Sales, picking one employee on a split sale gives that person 100% again.

## 21. Evaluation files through the Edge Function — deploy `open-shared-evaluation`, then run migration 023 (after 022)
- [ ] Make a new client link for an evaluation that has a file. Open it in a private/incognito window, enter the PIN: the evaluation shows and **Open <file>** downloads the file.
- [ ] Wait 3 minutes and click the file button again: it no longer works (the address lasts 2 minutes). Reload, enter the PIN again: it works again.
- [ ] Wrong PINs still count down and lock after 5, and the access log still shows "Opened by link", "Wrong PIN" and "Link locked".
- [ ] Right after the client has opened the link, sign in as a staff member who is not assigned to that evaluation: it is still not listed for them and they cannot open its file.
- [ ] In the SQL Editor: `select has_function_privilege('anon', 'public.unlock_shared_evaluation(text,text)', 'execute');` returns **false**.
- [ ] Supabase → Edge Functions → **open-shared-evaluation** → Logs: no errors after opening a link.

## 22. Per-person permissions (Build D2) — run migration 024 first (after 023)
Set up: the owner login, plus a **staff** member and a **manager** member invited from Settings → Team & invites. Link the staff member to an employee record (pick the employee when inviting, or Employees → edit → BizPilot login). Record a few sales as the owner: one with that employee chosen, one with nobody, and one appointment shared 60/40 between that employee and another.
**As the owner**
- [ ] Settings → Team & invites: each manager/staff member has a **Permissions** button. The owner and admins show "always have full access". A manager starts with everything On; a staff member starts with only "Record sales and take payments" On.
- [ ] Switch "See all expenses" On for the staff member: a message confirms it, the row shows **Customized** and "changed from template". Settings → **Permission changes** lists who changed it, for whom, and Off → On.
- [ ] You cannot change your own permissions, and a manager or staff member does not see the Permissions buttons.
**As the staff member (default switches)**
- [ ] Overview says "your own work": My sales this month, My share of sales, Commission earned / pending, Still owed on my sales, My recent sales, My next appointments. No business totals.
- [ ] The menu has no **Reports** and no **Projects**. Inventory shows only Stock on hand and Stock history, with no Stock in / Adjust buttons.
- [ ] Sales shows "(yours only)": the sale credited to them, the shared appointment sale and any sale they record themselves, but not the owner's other sale. Opening one shows its lines and payments; they can add a payment to their own sale.
- [ ] Expenses: they can add an expense and see it, but not the owner's expenses or their receipts.
- [ ] Services → **My commission** shows only their own figures (their share of the 60/40 sale at their own rate). There is no Staff performance tab.
- [ ] Employees: the list is visible but there are no Add / Edit buttons.
- [ ] Customers → a customer page shows only the sales this person may see.
**Switches, one at a time (owner flips, staff member reloads)**
- [ ] "Record sales and take payments" Off: no New sale button; marking an appointment done is refused with a clear message.
- [ ] "See all sales" On: the Overview becomes the normal business Overview and Sales lists everything.
- [ ] "See reports" On: the Reports tab appears. With "See all sales" Off, the reports total only that person's own sales (they never show hidden figures).
- [ ] "Purchases and suppliers", "Manage stock", "Projects and billing", "Manage employees", "See others' commissions and pay": each one brings back its tab or buttons when On.
- [ ] For the manager, switch "See all expenses" Off: they now see only expenses they entered themselves.
**Database check (Supabase SQL Editor is not needed; this is what was tested on the scratch database)**
- [ ] Nothing to run. If something a person should not see does appear, tell me which screen: the database rule is wrong, not just the screen.

## 23. Optimization pass (branch `optimization`) — no migrations
Speed
- [ ] Open the app, sign in: Overview appears. Click every tab once: each opens after a short "Loading…" the first time, instantly after that.
- [ ] Browser developer tools (F12) → Network → reload on Overview: far fewer requests to `/rest/v1/` than before; tables of modules you switched off (for example `appointments` for a retail shop) are not requested.
- [ ] Reports → Automated reports: your schedules are listed (they load when Reports is first opened).
Lists update after saving (no reload needed)
- [ ] Add, edit and delete a customer, an expense, a category and an employee: each list updates at once and stays correct after a page reload.
- [ ] Change the cost of an ingredient that is used in a dish (Menu module): the dish's cost updates too.
- [ ] Projects: add, edit and delete a project; a deleted project still shows `projects_deleted` in the audit log.
Errors
- [ ] Try to delete an employee who has sales: the message says they are still used (no database text).
- [ ] Add a category with the same name twice: "That value already exists…".
- [ ] Turn off Wi-Fi and save something: a plain message appears and the button comes back (not stuck on "Saving…"). Turn Wi-Fi back on.
Money
- [ ] New sale with quantity 0.036 and price 136.25: the line shows ₱4.91, and after saving the sale shows ₱4.91 too.
- [ ] In a terminal: `npm test` → 7 tests pass.

## 24. Hide cost prices and profit, change a member's role, booking fix (Build E) — run migrations 027, 028 and 029 first (after 026), with this version of the app
You need the owner login and one staff or manager login in the same business (Settings → Team & invites).

**See cost prices and profit (new switch)**
- [ ] As the owner: Settings → Team & invites → open the staff member's **Permissions**. The new switch "See cost prices and profit" is **off** for staff and **on** for managers.
- [ ] As the owner, nothing has changed: Products shows Cost and Profit / unit, Inventory shows Stock value and the Cost column, Overview shows Gross profit and Net profit, Reports has Profit & loss and Automated reports, Menu is in the menu (restaurants).
- [ ] Sign in as the staff member (switch off). Products: no Cost or Profit / unit columns. Edit a product: no cost field. **Add** a product: a cost field is there with a note that it is saved but cannot be seen later.
- [ ] Inventory (if they have "Manage stock"): no Stock value, no Cost or Value columns; "Units in stock" instead. Stock in: the cost field is there with the same note. Afterwards, as the owner, the product's cost has changed to include it.
- [ ] Overview (if they have "See all sales"): no Gross profit, Net profit, Stock value or Average food cost tiles. Menu is not in the menu. Reports (if they have "See reports"): no Profit & loss or Automated reports tab.
- [ ] As the owner, switch it **on** for the staff member: after they reload, the cost figures appear for them. Switch it off again.

**Change a member's role**
- [ ] As the owner: Settings → Team & invites → change the staff member's role to Manager in the drop-down → confirm. They now show as Manager with the Manager template (their customized switches are cleared). Change them back to Staff.
- [ ] As an admin (not the owner): the drop-down offers only Manager and Staff, and there is none for other admins, the owner or yourself.
- [ ] Settings → Permission changes lists the role changes ("Role: Staff → Manager").

**Booking fix**
- [ ] Services → New appointment **without ticking any employee** → it saves (before 029 it failed with "division by zero").

## 25. Paging for long lists, step 1 (Sales, Expenses, Customers) — run migration 030 (after 029)
- [ ] Sales: the header shows how many sales are recorded. At most 50 rows show at first, newest first; at the bottom "Showing 50 of N sales" and **Load more** adds the next 50. Nothing appears twice.
- [ ] Search for an item name, a customer name and an amount (for example a total you know, written as 1,500 or ₱1500): the bar shows how many match, their **total** and what is **still owed**, counted over every matching sale, not only the 50 on screen.
- [ ] Payment status and the From/To dates filter the same way. **Clear filters** brings the full list back.
- [ ] Click an old sale far down the list (after Load more): its details open, and adding a payment updates it.
- [ ] Record a new sale: it appears at the top of the list.
- [ ] Expenses: same paging, search (description, vendor, notes, category or amount), category, payment method and dates, with the total of all matches.
- [ ] Customers: 50 at a time in A–Z order with Load more; each row's Sales, Total spent and Owed match the customer's page. A customer's page lists their sales 50 at a time with the right totals.
- [ ] Signed in as a staff member without "See all sales": Sales and customer figures count only their own sales.
## 26. New look: Midnight Emerald design (from branch `abib`, now in `working`) — no migration
Run `npm run dev` on `working`. Check on a phone (or the browser's phone view at 390 px wide) and on a computer.
- [ ] The app opens in **light** (Midnight Emerald light): pale grey-green background, white lists, dark text, a Deep Pine **BizPilot** mark and buttons. The active menu item is pale green with a gold marker on its right edge. Nothing is blue or purple.
- [ ] **Settings → Appearance:** pick **Dark**; the whole app turns near-black pine with mint buttons and links and a gold active-menu marker, like the Midnight Emerald reference. Reload the page: it stays dark with no white flash. Pick **Match this device**, then switch your phone or computer between light and dark: the app follows. Pick **Light** again.
- [ ] **Overview:** one big "Sales in this period" amount, then one list (Cash received, Customers owe you, Expenses, Gross profit, Net profit). There are no boxes with coloured icon squares. Tapping a row opens the matching screen.
- [ ] **Sales, Expenses, Products & Services, Customers, Employees, Projects, Purchases, Suppliers, Menu, Appointments:** each is a list of two-line rows: name and amount on top, details and a status in words underneath ("Paid", "Owes ₱5,200.00", "Running low"). Tapping a row opens or edits that record. The grey bin at the end of a row asks before deleting.
- [ ] Search and filters sit above each list; with a filter on, a line says "Showing X of Y" with **Clear filters**.
- [ ] On a phone nothing runs off the right edge on any screen, and no row text is squeezed into a narrow column. Report tables scroll sideways inside their own box.
- [ ] Text is easy to read everywhere: no tiny or pale grey text, no uppercase labels.
- [ ] Forms (New sale, Add expense, etc.) slide up from the bottom on a phone with labels above every field; Esc closes them on a computer. The sign-in screen shows "Email address" and "Password" labels.
- [ ] Reports: charts use mint green for money in and gold for money out, in both themes. Print still prints the report on white.
- [ ] **Services → Calendar:** booked appointments are grey blocks, in-progress amber, done green; today's date has a dark circle.
- [ ] **Settings → Modules:** each module has an on/off switch that turns Deep Pine (light) or mint (dark) when on.

## 27. 10 per page, loading states, new calendar (from branch `abib`, now in `working`) — needs migration 030 (already on the live project)
`abib`'s migration 024 (list search) was **not** merged: it clashes with migration 027 (hidden cost prices). Sales, Expenses and Customers search in the database through migration 030. (Since migration 031, Products, Stock on hand, Suppliers, Purchases, Employees, Projects and Appointments search in the database too; see section 28.) Run `npm run dev` on `working` and sign in.
- [ ] **Sales, Expenses, Products & Services, Customers, Employees, Projects, Appointments, Purchases, Suppliers and Stock on hand** each show at most **10 rows**, with "Showing 1 to 10 of N" and **Previous / Page 1 of X / Next** under the list. Next and Previous move through the pages; the page jumps back to the title.
- [ ] Type in a search box: a small block of nine green squares ("Searching…") appears **only where the list is**; the title, buttons and filters stay put. The results replace it once you stop typing (about a quarter of a second).
- [ ] Search finds records that are not on the first page (pick an old sale's customer or amount, for example "3850"). Changing a filter or the dates goes back to page 1.
- [ ] With filters on, "Showing X of Y, totalling ₱…" counts **all** matches, not just the 10 on screen.
- [ ] Opening a screen for the first time shows grey placeholder rows (skeleton) for a moment instead of a spinner. Turning a page shows placeholder rows too.
- [ ] Add, edit or delete a sale: the list refreshes by itself.
- [ ] **Calendar:** every date field (sale date, expense date, purchase date, appointment, project dates, report periods, employee dates, evaluations) opens a BizPilot calendar instead of the browser's mm/dd/yyyy box. Today has a gold ring; the chosen day is filled. Tap the month name to jump by month or year. Days you are not allowed to pick (for example a future sale date) are faded.
- [ ] On a computer the calendar opens under the field (above it near the bottom of the screen) and closes with Esc or a click outside. Arrow keys move the day, Enter picks it.
- [ ] **Date filters** (Sales, Expenses, Purchases, reports) open one calendar with quick picks: Today, Yesterday, Last 7 days, Last 30 days, This month, Last month, This year, Any date. Pick a first day and a last day to set a range; the × in the field clears it.
- [ ] On a phone the calendar slides up from the bottom. Long forms (New sale) can be scrolled all the way to the top on a phone.
- [ ] A Staff account sees only what it saw before (search runs with the same access rules).

## 28. Paging step 2, part 1: the other seven lists search the database — run migration 031 (after 030), BEFORE using this app version
Run `supabase/migrations/031_list_paging_step2.sql` in the Supabase SQL Editor first. Then `npm run dev` on `working` and sign in. If a list says "This list needs the latest database update", 031 has not been run yet.
- [ ] **Products & Services, Stock on hand, Suppliers, Purchases, Employees, Projects, Appointments** each show 10 rows a page with Previous / Next, and a count of every match.
- [ ] Search finds an old record: an old purchase by its reference or supplier, a product near the end of the alphabet, a past appointment by customer name.
- [ ] **Appointments → Upcoming** starts with the next appointment, soonest first. **Done** and **Cancelled** start with the most recent.
- [ ] **Products:** cost and profit per unit still show for you (owner). Open a product and save it without changes: its cost price is unchanged.
- [ ] With a **staff** login that has no extra switches: Products and Employees work; Purchases, Suppliers and Projects stay hidden or empty; no cost prices anywhere.
- [ ] **Purchases:** "You owe suppliers" shows the same amount as before.
- [ ] **Projects:** billed, collected and profit per project look the same as before. Opening a project from the list shows its page.

## 29. Paging step 2, part 2: totals from the database, lighter sign-in — run migration 032 (after 031), BEFORE using this app version
Run `supabase/migrations/032_totals_in_database.sql` in the Supabase SQL Editor first. Then `npm run dev` on `working` and sign in.
- [ ] **Overview:** "Owed on projects", the top projects and "Top staff this month" show the same figures as before.
- [ ] **Services → Staff performance:** jobs, revenue and collected per person look right for this month and for a longer date range.
- [ ] **Projects → Profit by client** and one **project page:** billed, collected, still owed, expenses and profit look the same as before; the project's sales and expenses are listed; "Link an existing sale" offers sales.
- [ ] **A customer's page:** total spent, owes you, number of sales and last purchase are right; the sales list pages with Previous / Next.
- [ ] **Open a sale that is not fully paid and record a payment:** Received, Balance due and the status update in the window straight away. Do the same for a purchase.
- [ ] **Reports → Export data:** the button shows progress ("Preparing sales…") and the CSV has every sale and expense.
- [ ] **My work** (staff login linked to an employee): this month's sales, your share and the amount owed look right.
- [ ] **Sign-in is lighter:** in the browser's developer tools (Network tab), signing in no longer downloads the `sales`, `expenses`, `purchases` or `sale_staff` tables.
- [ ] Record a sale, an expense and a purchase: each list refreshes by itself.

## 30. Upper limits and price lock — run migration 035, BEFORE using this app version
Run `supabase/migrations/035_limits_and_price_lock.sql` in the Supabase SQL Editor first. Then `npm run dev` on the branch with 035 and sign in.
- [ ] **Owner:** record a sale and change a product's price on the line (for example ₱50 → ₱45). It saves.
- [ ] **Owner:** try a quantity of 2,000,000. You see "A quantity can be at most 1,000,000. Check for a typing mistake" and nothing is saved.
- [ ] **Owner:** try an expense of ₱200,000,000. You see "An amount can be at most ₱100,000,000…".
- [ ] **Manager or staff login:** in New sale, pick a listed product. The unit price fills in and cannot be changed. A **custom item** can still be priced by hand, and a **discount** can still be given.
- [ ] **Manager login:** open a product in Products & Services. Selling price cannot be changed ("Only the owner or an admin can change a saved price"); other fields still save.
- [ ] **Manager or staff login** (Services on): book a listed service. The price is filled in and cannot be changed; for an hourly service it follows the length. Open an existing appointment: its price cannot be changed. Mark one done: the final price cannot be changed.
- [ ] **Owner or admin:** all of the above prices can be changed.

## 31. Report number fixes: run migration 036, BEFORE using this app version
Run `supabase/migrations/036_report_number_fixes.sql` in the Supabase SQL Editor first, and switch the app to this version right after (migration first, app straight after). In between, the old app and the new database (or the other way round) disagree about which expenses are "Uncategorized"; nothing breaks, but labels and the filter may not match until both are updated. Then `npm run dev` on `fix/report-numbers` and sign in.
- [ ] **Overview → Top sellers**, last 30 days: "dgrr" shows **₱351.00** (after the ₱12 discount), the same as the sale.
- [ ] **Expenses:** "Offie Sups" says **Uncategorized**, not General. The **Uncategorized** filter finds it.
- [ ] Add an expense with no category: it says Uncategorized, and the Uncategorized filter finds it. Delete it afterwards.
- [ ] An expense in a real category still shows that category and is found by that category's filter.
- [ ] **Reports → Export data:** the uncategorized expense says "Uncategorized" in the category column, not "General".

## 32. Small screen fixes (no database change)
`npm run dev` on `fix/small-ui-bugs`.
- [ ] Signed out, open `/join` (nothing after it): "This invite link is incomplete" shows straight away, and "Go to BizPilot" takes you to the sign-in screen.
- [ ] Open a real invite link: it still shows the invite and the sign-in form.
- [ ] Sign-in screen: the password box has no "At least 6 characters" hint. Press Sign in with empty boxes: "Enter your email and password."
- [ ] Press "Create account": the line under the title reads "Set up BizPilot for your business."; the password hint "At least 6 characters" shows.
- [ ] **Reports → Profit & loss** for a period where expenses are far bigger than sales: the net profit line says "(loss bigger than sales)", not a huge percentage.

## 33. Lists refresh after a save (no database change)
`npm run dev` on `fix/list-refresh`.
- [ ] **Expenses:** add an expense. It shows in the list and the count goes up straight away, without reloading. Edit its amount: the list shows the new amount. Delete it: it disappears and the count goes down.
- [ ] Same with a search typed in the Expenses search box.
- [ ] With more than 10 expenses, go to page 2 and edit or delete one there: you stay on page 2 and the count is right. Deleting the only row on the last page takes you back one page.
- [ ] **Customers** and **Inventory → Suppliers:** add one, then delete it. The list follows each time.
- [ ] **Employees** (and Projects or Appointments if you use them): add and delete a test record; the list follows.

## 34. Forgot password (no database change)
**First, in the Supabase dashboard (once):**
1. Authentication → URL configuration → Redirect URLs: add `<each address you open BizPilot on>/reset`, e.g. `http://localhost:3000/reset` and `http://192.168.254.134:3000/reset`.
2. Authentication → Email templates → Reset password: make the link `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`.
3. Leave the email link lifetime at 1 hour (decision D-15).
Until custom SMTP is set up, only addresses in your Supabase team receive the email. Then `npm run dev` on `feat/forgot-password`.
- [ ] Sign-in screen → **Forgot password?** → your team email → **Send reset link**: the "If an account uses this email…" message. Try an email with no account: the same message.
- [ ] Open the email on another device or browser → **Continue** → set a new password twice → you land in the app with "Password changed. Other devices will be signed out within the hour."
- [ ] Open the same email link again: "This reset link does not work". **Send a new link** opens the reset request.
- [ ] Sign in with the new password on the other device.

## 35. Sliding sidebar, phone menu and section addresses (no database change)
`npm run dev` on `feat/sidebar-and-addresses`.
- [ ] **Computer:** press the button next to the BizPilot mark. The sidebar slides to a strip of icons and the page gets wider. Hover an icon: its name shows. Press the button again: it slides back.
- [ ] Shrink it, then refresh: it is still the strip, with no jump while loading.
- [ ] On the Overview, shrink and grow the sidebar a few times: the dashboard glides with the panel instead of snapping, without stutter.
- [ ] **Phone** (or a narrow window): ☰ opens the menu from the left. Tap a section, tap outside, or press X: it closes.
- [ ] Open Reports, then refresh: still Reports. Open Sales, then Expenses, then press Back twice: Sales, then Reports.
- [ ] With a staff login that cannot see reports, open `/#reports`: you land on the Overview, and Reports never opens.

## 36. Favicon and Page not found (no database change)
`npm run dev` on `feat/icon-and-404`.
- [ ] The browser tab shows the BizPilot mark (dark green square with a briefcase).
- [ ] Open `/does-not-exist`: "Page not found" in a BizPilot card; "Go to BizPilot" takes you to the app.

## 37. Projected sales and days of stock left — migrations 033 and 034 (already on the live project, 18 Nov)
Both migrations are applied, so there is nothing to run first. **There is no screen for these yet:** this section checks the database answers, so the Insights tab can be built on something known to be right. Do it in the Supabase SQL Editor, signed in as yourself.

Paste this, replacing `YOUR-BUSINESS-ID` (Settings shows it, or use the first row of `select id, name from businesses`):
```sql
select jsonb_pretty(sales_forecast('YOUR-BUSINESS-ID', 7, current_date));
select jsonb_pretty(stock_runout('YOUR-BUSINESS-ID', 20, current_date));
```

- [ ] **A business with little history refuses to guess.** `enough_data` is `false` and `reason` is `no_sales` or `not_enough_history`, and `days` is empty. It must never show a figure for a shop that has been running under four weeks.
- [ ] **A weekday you never open on reads as closed, not as missing data.** That day has `"basis": "closed"` and `"projected": "0.00"`. If your shop is closed on Sundays, Sunday should look like this.
- [ ] **A weekday that sold only once or twice gets no number.** `"basis": "too_few_selling_days"` and `projected` is absent. This is the important one: before migration 034 a single large sale on one Thursday produced a projection of **PHP 10,000,138.33** on your live project.
- [ ] **A normal weekday looks sensible.** `"basis": "ok"`, and `projected` is close to what that day usually takes. Compare two or three against Reports → Sales for the same weekday over the last few weeks.
- [ ] **The total only counts the days that have a number.** `days_counted` is less than or equal to `days_asked`, and `total` is the sum of just those days.
- [ ] **Stock: an item you sell steadily shows a believable run-out date.** `daily_use` matches roughly what you sell a day, and `runout_date` is about `stock_qty ÷ daily_use` days away. Sanity-check one item you know well.
- [ ] **A dish's ingredients are counted.** If you sell a dish built from a recipe, its ingredients appear with a `daily_use` above zero, even though the ingredient itself is never sold directly.
- [ ] **A new item is held back, not guessed at.** An item first sold under two weeks ago has `"enough_data": false`, no `days_left` and no `runout_date`.
- [ ] **The counts describe your whole catalogue.** `counted` plus `skipped` equals the number of active, stock-tracked products you have — not the number of rows returned.
- [ ] **A staff login sees only what it should.** Sign in as a cashier without "See all sales" and run the same two queries: the forecast is built only from their own sales, and neither answer contains a cost price, a profit or a stock value anywhere.


## 38. Analytics review fixes — migration 037 (already on the live project, 21 Nov)
Nothing to run first. There is still no screen for these, so this checks the database answers, as section 37 did. Two of these fixes change the numbers, so they are worth your eye before the Insights tab is built on them.

```sql
select jsonb_pretty(sales_forecast('YOUR-BUSINESS-ID', 14, null));
select jsonb_pretty(stock_runout('YOUR-BUSINESS-ID', 20, null));
```
Leaving the last value as `null` is deliberate: it checks the function works out Manila's date for itself.

- [ ] **A cashier is refused, not given a half-answer.** Sign in as someone without "See all sales" and run the first query. It must refuse with *"You need the 'See all sales' permission, because a forecast covers the whole business"*. Before this fix they got a forecast built only from their own sales, with nothing to say so — it looked like the shop's figure.
- [ ] **Today is not treated as a finished day.** `to` in the answer is **yesterday's** date, not today's. Run it in the morning: the projection must not dip just because today has barely started.
- [ ] **Today is still visible.** `month_actual_so_far` includes today's sales.
- [ ] **One unusual day no longer moves the forecast.** If you have had a single very large sale, find that weekday: `projected` should look like an ordinary day of that weekday, while `high` still shows the big one happened. Before this fix a ₱60M order on one Thursday projected ₱7.5M for every Thursday.
- [ ] **Business picking up or slowing down.** `trend` is near `1.0` for a steady shop, below for a slowing one, above for a growing one, and never outside 0.7–1.3.
- [ ] **It says how reliable it is.** `usually_within_percent` is a number once you have about 12 weeks of history, and `null` before that. A big number here means the forecast is not to be trusted yet, and that is the honest answer.
- [ ] **Stock you have run out of doesn't get a date in the past.** An item at zero or below shows `"status": "out_now"`, `days_left` 0 and **no** `runout_date`.
- [ ] **Stock that stopped selling is not called "new".** An item you used to sell but haven't in a month shows `"status": "not_selling"`, not `not_enough_data`. This is your dead stock.
- [ ] **A genuinely new item is still held back.** First sold under two weeks ago → `"status": "not_enough_data"`, no numbers.
- [ ] **The four counts add up.** `counted + out_of_stock + not_selling + still_gathering` equals your active stock-tracked products.
- [ ] **New sales record their time.** Record a sale today, then check it in the SQL Editor: `select description, sold_at from sales order by created_at desc limit 5;` — today's sale has a time. Now record one with an older date: that one's `sold_at` stays empty, because the time isn't known. This is what busiest-hours will be built from, so it needs to start collecting now.

## 39. The Insights tab and the Overview card (no database change)
Nothing to run first; migrations 033, 034 and 037 are already on the live project. This is the first time the analytics appear on a screen, so it is worth a careful look.

**Finding it**
- [ ] **"Insights" is in the menu**, between Employees and Reports, with a sparkle icon.
- [ ] **A cashier cannot see it.** Sign in as someone without "See reports": the menu item is absent. Typing `/#insights` in the address bar must not get them in either.
- [ ] **The page has one heading**, not two.

**Projected sales**
- [ ] **It says what it is based on** — "Based on the 8 weeks to <date>" — and that date is **yesterday**, not today.
- [ ] **A bar chart of the next 14 days**, with a figure above it for the 14-day total, this month so far, and the projected month total.
- [ ] **A day with no figure is listed underneath with the reason**, in plain words such as "Only sold on 1 of 6". It must never be a blank space with nothing said.
- [ ] **A day you never open shows as no bar**, with a line under the chart naming the day and saying it is a zero, not missing data. If you open every day, this line won't appear.
- [ ] **The trend reads as a sentence** — "Steady against last month", or up/down by roughly a percentage.
- [ ] **Accuracy is honest.** With under about 12 weeks of history it says *"Not enough past weeks yet to say how accurate this has been."* Once there is enough it shows "Usually within X%". A big number there means do not lean on the forecast, and that is the correct answer.
- [ ] **A young business is told what it is waiting for**, for example "Projected sales start after 28 days of sales. There are 12 so far, so about 16 more days." Not an error, not a blank screen.

**Days of stock left**
- [ ] **Most urgent first**, each with days left, how much is on hand, roughly how much goes a day, and the run-out date.
- [ ] **An item you have run out of** shows "Out of stock", **0 days** and **no run-out date**. If it has been selling, it also says roughly how many a day you were selling — that is what tells you how urgently to reorder.
- [ ] **Stock that stopped selling is listed separately**, under "Not selling", with how much is sitting on the shelf. This is your dead stock and must not be mixed in with new items.
- [ ] **A new item says it is still gathering history** rather than guessing.
- [ ] **The badges along the top add up** to your active stock-tracked products.

**The Overview**
- [ ] **A "What is coming" card** on the Overview shows the next 7 days and this month, with a "See insights" link that opens the tab.
- [ ] **A "Running out soon" card** lists the items due to run out within 7 days, soonest first. If nothing is urgent the card is absent — that is correct, not a fault.
- [ ] **A stock clerk sees the stock card.** Someone with "Manage stock" but not "See reports" still sees "Running out soon", because quantities are not a report. They do not see "What is coming".
- [ ] **A staff Overview has no card.** Someone without "See all sales" sees their own "My work" Overview and no forecast anywhere.

**Everything, on a phone**
- [ ] **At phone width** both sections stack, nothing runs off the side, and the chart stays readable.
- [ ] **In dark mode** the chart, badges and text are all readable.

---

## 40. Something useful before 4 weeks — migration 039

**Run this first.** Open the Supabase SQL Editor and run `supabase/migrations/039_early_insights.sql` whole. It
only replaces two functions, so re-running it is safe. Until it is run, Insights behaves exactly as it does today.

**The quickest way to see it** (on your own machine, not the live site): open the app in demo mode and use the
grey chip row at the bottom. **"3 days old"** and **"12 days old"** are new. Everything below can be checked from
those two chips in about three minutes, without waiting a month for a real shop to build up history.

**A three-day-old shop — "3 days old"**
- [ ] **Insights no longer shows an empty card.** It says *"Too early to project"* and tells you a daily figure
      needs 7 days of sales, how many there are so far, and roughly how many more days.
- [ ] **Underneath, "What you have taken so far"** shows the total, the middle day, and the best day with its
      date. These are real sales already recorded — check one against the Sales list if you like.
- [ ] **No figure anywhere claims to be about the future.** Every label reads as the past: "so far", "best day".
- [ ] **The Overview's "What is coming" card** says the same thing and adds one line: *"So far: ₱X over 3 days."*

**A twelve-day-old shop — "12 days old"**
- [ ] **A figure appears, and it says it is rough.** The heading is **"Roughly, per day"**, not "Projected".
- [ ] **Directly under it, a sentence** says how many days it rests on, what most days fall between, and about how
      many days until day-by-day patterns start. It must sit under the figure, not at the bottom of the card.
- [ ] **There is no bar chart.** This is deliberate: fourteen identical bars would suggest the app knows your
      Tuesdays from your Fridays, and at twelve days it does not. The chart returns at 28 days.
- [ ] **The freak sale has not moved it.** The sample data has a ₱24,000 catering order on the most recent day.
      The daily figure should be around **₱2,550**, not around ₱4,500. If it jumped, something is wrong.
- [ ] **That order is still visible** as the "Best day" figure. Ignoring it for the projection is not the same as
      hiding it.
- [ ] **On the Overview**, the headings read **"Roughly, next 7 days"** and **"Month, rough total"**, and a line
      underneath says every day is treated the same for now.

**The real shop (28 days and over)**
- [ ] **Nothing has changed.** Open Insights on your actual business: the bar chart, the weekday figures, the
      trend sentence and the accuracy line are all exactly as they were. This migration must not touch them.

**Stock**
- [ ] **A run-out date now appears after 7 days of selling an item, not 14.** If you have an item you started
      selling a week or so ago, it should now have a figure instead of "Gathering history".
- [ ] **A genuinely new item still says it is gathering history** — under a week, it must not guess.

**Permissions — the one worth being fussy about**
- [ ] **Someone with "See reports" but not "See all sales" still sees no forecast at all**, at any age of
      business. A rough figure is still a whole-business figure. If such a person can see one, stop and tell me.

**Everything, on a phone**
- [ ] **At phone width** the rough figure, its sentence and the so-far figures stack without running off the side.
- [ ] **In dark mode** all of it stays readable.

---

## 41. A median of zero is never a figure — migration 040

**Run this first.** Run `supabase/migrations/040_trading_days_not_calendar_days.sql` in the Supabase SQL Editor.
It replaces one function and is safe to re-run. **Do this before showing BizPilot to anyone**, because until it is
run, two of your own live businesses display a wrong answer — see the last two boxes.

**The quick way to see it:** the new **"Barely sells"** chip in demo mode (13 sales spread over 50 days).

- [ ] **Insights says "Sales are too spread out for a daily figure"**, and tells you plainly that you sold on 13
      of the last 50 days, and why a "per day" figure would not mean anything yet.
- [ ] **No ₱0.00 appears anywhere on that card.** Not as a projection, not as a "middle day". If you see a big
      ₱0.00, the migration did not run or the app is on an old build.
- [ ] **The third figure reads "Days with sales — 13 of 50"**, not "Middle day".
- [ ] **No day is labelled "Never sells on this day."** That sentence is only allowed for a shop with a real
      trading pattern.

**The case this must not break — check your real business**
- [ ] **A shop that genuinely closes one day a week still shows a confident ₱0.00 on that day**, and its other
      weekdays still show their normal figures. If your own business closes on Sundays, Insights must still say
      so. This is the whole point of keeping "closed" at all.
- [ ] **Everything else on Insights is unchanged** — the chart, the trend sentence, the accuracy line.

**Your two live businesses — worth looking at specifically**
- [ ] **"Calibrated"** (9 days old, one sale). Before 040 this showed *"Roughly, per day: ₱0.00"*. It should now
      say sales are too spread out, and show the ₱351 it has actually taken.
- [ ] **"test business"** (15 sales over 50 days). Before 040 three weekdays said *"Never sells on this day"*.
      None should now.

---

## 42. Actual sales beside the projection — migration 041

**Run this first.** Run `supabase/migrations/041_history_beside_forecast.sql` in the Supabase SQL Editor. It
replaces one function, adds one field, and changes nothing that already exists — so if you run it and look at
Insights before updating the app, everything will look exactly as it does now. The chart changes once the app is
on the new build.

**On your own business (28+ days of sales)**
- [ ] **The chart now has two kinds of bar.** The left-hand ones are solid: those are days that have actually
      happened. The right-hand ones are faded: those are the projection.
- [ ] **A dashed line marked "today"** sits between them. Everything left of it is fact; everything right is an
      estimate.
- [ ] **The "today" label is not cut off** at the top of the chart.
- [ ] **Hover a solid bar** — it should say "Actually took". Hover a faded one — "Projected".
- [ ] **Now the useful part:** do the faded bars look like a sensible continuation of the solid ones? If your
      real Fridays are tall and the projected Fridays are short, something is wrong and I want to know.
- [ ] **A day you never open has no bar on either side**, and the note under the chart still explains why.

**On a phone**
- [ ] **The chart shows fewer past days than on a laptop** — that is deliberate, so the bars stay thick enough
      to read. You should still see a clear solid-then-faded split with the "today" line between.
- [ ] **No sideways scrolling** on the Insights screen.

**On a young or sparse business — use the demo chips**
- [ ] **"12 days old"** — still no chart at all. The rough daily figure stands alone, as before. A block of past
      bars here would suggest something had been forecast when it has not.
- [ ] **"3 days old"** and **"Barely sells"** — still no chart, still the "what you have taken so far" figures.

## 43. Analytics review fixes — migration 042

**Run this after 041.** Open the Supabase SQL Editor and run `supabase/migrations/042_analytics_review_fixes.sql`
whole. It only replaces the same two functions, so re-running it is safe.

**Stock**
- [ ] **Empty items come first** in "Days of stock left" on Insights, and in "Running out soon" on the Overview,
      ahead of items that still have days left.
- [ ] **A slow seller looks slow.** Pick an item that sells only now and then and sold once in the last week or
      two. Its days left should be roughly "stock x 28 / units sold in 4 weeks", not a few days.
- [ ] **No quantity shows more than 2 decimals**, on either screen ("about 4.29 a day", never "4.2857").

**Forecast**
- [ ] **This month's total includes today.** In the morning, "still to come" is roughly the rest of the month's
      usual days plus what today usually takes beyond what is already recorded today.
- [ ] **The accuracy line** reads *"Off by about X% on average"*, not "Usually within".
- [ ] **A brand-new business on its first day** (record one sale in a test business) says *"Your first day of
      sales"*, not "No sales recorded yet".

**Permissions — unchanged, check once**
- [ ] **A staff login without "See reports" still sees no forecast**, and can still see the stock card on the
      Overview.

## 44. Insights and Overview look and wording (no database change beyond 042)

Open the app in demo mode on your own machine and use the grey switch at the bottom.

- [ ] **Overview has one Stock card**, not two. Each item appears once, with one status, and says when it runs out
      ("Runs out in 2 days") or, if that is not known, "Reorder at …".
- [ ] **"Worst case" → Insights:** no ₱0.00 forecast. It says "Not enough to project yet", and each blank day names its
      weekday ("Only sold on 1 of 8 Wednesdays").
- [ ] **"Max amounts" → Insights:** the stock list shows "Today" for items that run out today, "1 year+" for the
      1,000,000 bottles, "0.001 kg" for saffron (not 0), and only near items are amber "Running out".
- [ ] **The chart's side labels** read "₱30M, ₱60M…", not cut-off numbers. Same on the Overview and Reports charts.
- [ ] **On a phone (or a narrow window)** with "Max amounts", the big figures fit on one line and "This month so far"
      reads normally above its amount.
- [ ] **"Empty" → Insights:** "No sales recorded yet" has a Go to Sales button that opens Sales.
- [ ] **No labels in ALL CAPS** on either screen.

## 45. "Get started" card on the Overview (branch `feat/get-started-card`, no database change)
- [ ] Sign in as the owner of a **new, empty** business: the Overview shows **Get started** with "0 of N done". Steps: add a product, record a sale, add an expense, invite your team. Add stock appears only with Inventory on, and Build a dish only with Menu on.
- [ ] Tap a step: it opens the right screen. Add an expense, go back to the Overview: that step shows **Done** with a tick.
- [ ] **Hide for now:** the card disappears and stays hidden after a reload on this device. On another browser or phone it still shows.
- [ ] Add a product and record a sale: the card is gone for good (also on other devices).
- [ ] Sign in as a **manager**: the card shows without "Invite your team". Turn off "Manage stock" for them: "Add stock" disappears. Turn off "See costs": "Build a dish" disappears. Turn off "See expenses": "Add an expense" disappears.
- [ ] Sign in as **staff**: no card.
- [ ] Open an established business (with sales): the card never appears, not even for a moment.
- [ ] Phone (360 px) and computer, light and dark: nothing runs off the screen.

## 46. Restock counts, names, numbers and rates (no database change)

- [ ] **Overview and Inventory agree.** The Overview's "N to restock" equals Inventory's Running low + Out of stock +
      Runs out within a week, and "Needs attention" in Inventory lists the same items as the Overview's Stock card.
- [ ] **Inventory filter "Runs out within a week"** lists only items above their reorder level that run out soon; they
      read "Running out".
- [ ] **Long product names** on the Overview wrap to two lines; hovering shows the full name.
- [ ] **Big counts have commas:** "2,288 sales recorded", "Showing 1 to 10 of 2,288".
- [ ] **Rates read naturally:** "about 3.3 a day", "about 4 a week", "about 1 a month" — never "0.036 a day".
- [ ] **Insights chart:** the "today" marker sits on today's bar.
- [ ] **Profit warning** about missing cost prices mentions one-off typed items.

## 47. Faster Profit report and Overview — migration 043 (already on the live project, 23 Nov)

The assistant applied it on 23 Nov 2026 and checked that every live business with sales gives identical figures
before and after (Profit report and Overview, 7 periods each). Nothing to run.

- [ ] **The figures look as before:** Reports → Profit & loss and the Overview show the same Sales, Cost of goods
      sold, Expenses and Net profit as you remember. The chart, "Profit by item" and the
      expense categories show the same amounts (items with exactly the same profit may swap places; they are now in
      name order).
- [ ] **Speed:** Reports → Profit & loss opens noticeably faster on a business with a lot of history. Measure it on the
      deployed (production) app, not on `npm run dev`: the dev server spends about 3–4 seconds preparing the screen
      the first time it is opened.
- [ ] **Permissions, unchanged:** a staff login without "See cost prices and profit" still gets no Profit & loss tab
      and no profit figures on the Overview; a staff login with costs but without "See all sales" still sees figures
      for their own sales only.

---

## 48. Fast and slow movers — migration 045

**Run this first.** Run `supabase/migrations/045_product_movers.sql` in the Supabase SQL Editor. It only adds a
function, so nothing that already works can change. Until the app is on the new build, nothing looks different.

**The quickest look:** demo mode, Insights tab, the new **"Fast and slow movers"** card between the forecast and
the stock card.

- [ ] **Every item says what it is** — selling faster, slowing down, stopped selling, new, steady, one large
      order, or too few sales. None is a blank.
- [ ] **A percentage appears only on "selling faster" and "slowing down."** If you see a percentage next to
      "one large order" or "too few sales", tell me — that would be the app claiming something it cannot know.
- [ ] **What changed is at the top.** Biggest movers first, then what has stopped, then the quieter ones.
- [ ] **No badge has a stray dash in front of the word.**
- [ ] **Nothing contradicts the stock card below it** — no item saying "stopped selling" while the card under it
      says it runs out in two days.

**On your own business, once there is a month or two of sales**
- [ ] **Pick an item you know well** and check the two numbers against the Sales list. "60 in 28 days, against 30
      the 4 weeks before" should be something you can verify by hand.
- [ ] **An item you only sell occasionally** should say "too few sales", not guess at a trend.
- [ ] **If you ever take a big one-off order** — a catering job, a bulk sale to one buyer — that item should say
      **"one large order"** and give no percentage. This is the single most important box on this page. If it
      instead says "selling faster", the app is about to make you over-order, and I want to know immediately.

**Permissions**
- [ ] **Someone with "See reports" but not "See all sales" sees no movers at all.** This reads every sale in the
      business, so it must not become a way to read the whole order book one product at a time.

**On a phone**
- [ ] **Names, badges and percentages stack without running off the side**, and it stays readable in dark mode.

## 49. The Overview on one screen — cards (on `working` since 3 Dec 2026, no database change)

**Where:** sign in as the owner, open **Overview** on a laptop.

- [ ] **No scrolling on your laptop.** With the browser window full size, the whole Overview fits: the Sales card with its chart, the six small figures beside it, and one row of cards under them. (A business with many modules switched on may get a second row of cards; that one scrolls a little.)
- [ ] **The top is one row:** "Overview", the dates being shown, and the Period picker. Change the period: every figure and the chart change with it.
- [ ] **Amounts are full**, like ₱178,390.00, never ₱178K (short forms stay on the chart's side axis only).
- [ ] **Everything opens something.** Click each one and check where it lands:
      Sales amount → Sales for the period · Cash received → Sales · Customers owe you → Who owes you ·
      Expenses → Expenses for the period · Gross or Net profit → Profit & loss · Projected next 7 days → Insights ·
      a card's title (with the › arrow) → that page · a stock row → Inventory, items to restock ·
      a top seller → that product · a category → Expenses filtered to it · a recent sale or expense → its list, searched for it ·
      a point on the chart → the day's sales and expenses.
- [ ] **Dark mode** (Settings → Appearance): the cards, the chart and the gold category bar all read clearly.
- [ ] **Phone:** the Overview is one column, Sales first, and nothing scrolls sideways.
- [ ] **Other screens are unchanged** — Sales, Expenses, Reports still use lists, not cards.

## 50. Security fixes — migration 047

(Section 49 is the Overview layout, on branch `feat/overview-layout`.)

**Already on the live project (applied 3 Dec 2026).** It changes rules, not data. You need two logins: your owner login and a **staff** login with
default switches.

**Everyday work still works (owner login)**
- [ ] **Record a sale, take a part payment, then pay the rest.** The sale ends Paid, with the right balance.
- [ ] **Delete that sale.** Stock goes back to exactly what it was before the sale, dish ingredients included.
- [ ] **Record and delete a supplier purchase.** Stock goes up, then back down by the same amount.
- [ ] **Change an item's unit and switch Track stock off and on.** Both save, and Settings → Activity shows the change.
- [ ] **Edit a dish's recipe and its unit conversions** (e.g. 1 cup of flour). Both save.
- [ ] **Change who gets credit on a sale, and who does an appointment.** Both save.
- [ ] **Edit, pause and resume a report schedule.** All three work.
- [ ] **Business name and modules** in Settings still save.

**Dates**
- [ ] **A sale dated next week is refused** with a plain message; a sale dated tomorrow is accepted.
- [ ] **An expense dated next month is accepted** (bills paid ahead).

**What staff can no longer do (staff login)**
- [ ] **Track stock, unit, recipe yield and unit conversions** cannot be changed; the message names "Manage stock".
- [ ] **Changing who gets credit on an older sale** is refused.
- [ ] **Putting themselves on a colleague's booked appointment** is refused. Changing the time or notes still works.

**Invites and removed people**
- [ ] **Make an invite link as an admin, then remove or demote that admin.** The link now says it does not work.

**Report schedules (manager login with "See all expenses" switched off)**
- [ ] **Cannot set up or change a schedule**; the message names the three switches. **Pause and delete still work.**

## 51. QA findings 8–21 — migration 048 and screen fixes

On branch `fix/qa-findings-8-21`. **Migration 048 is on the live project (applied 3 Dec 2026)**; the screen changes need the branch running. Use Calibrated, where the `[SIM]` café history still is. Note: the QA run recorded one 8-slice Banana cake sale dated 2 Dec, so until mid-December it reads "Slowing down" rather than "Stopped"; the checks below hold once that test data is removed or 14 days have passed.

**Insights (needs 048)**
- [ ] **Banana cake** (not sold since 8 Nov): Days of stock left says **Not selling** with "last sold Nov 8, 2026", no run-out date. The Overview's restock count does not include it.
- [ ] **Banana cake** in Fast and slow movers: **Stopped selling**, "Last sold Nov 8, 2026, nothing in the … days since".
- [ ] **Chicken Adobo Rice**: **One large order**, "but one order of 120 plates accounts for the change", with no percentage.

**Sales**
- [ ] **Record a sale with the same item on two lines.** Its title in the list is "Caffe Latte ×2" (needs 048).
- [ ] **Type 0.0004 or 1000001 as a quantity.** The form refuses it before saving.
- [ ] **The item picker** does not offer Coffee beans, Chicken or Paper cups (ingredients with no selling price).
- [ ] **With more than 12 customers**, a "Search customers" box sits above the customer picker and narrows the list as you type.
- [ ] **Double-click Save sale quickly.** One sale is recorded.

**Wording**
- [ ] **Negative figures** (a loss in Reports, stock below zero) start with a true minus sign "−", not a hyphen.
- [ ] **Inventory** shows "−3 slices", not "−3 slice"; Insights rates read like "about 6 kg a week".
- [ ] **Settings → Members** "changed from template" is readable size; **Services** calendar blocks have a full outline.

## 52. Page headers, dropdowns, Insights tabs, Profit paging (branch `feat/ui-overhaul`, no database change)

- [ ] **Sales, Expenses, Products & Services, Customers, Employees:** the title, the count ("5,252 sales recorded") and the main button sit on one row. There is no separate row under the title any more.
- [ ] **Projects, Services, Reports:** the view tabs sit beside the title; on a narrow window they move under it, without a scrollbar.
- [ ] **Any dropdown** (Period on the Overview, payment status on Sales): the arrow sits inside the box with space to the edge, and it shows in dark mode.
- [ ] **Insights → Fast and slow movers:** tabs Selling faster / Steady / Slowing down / Stopped / Other with counts; more than 10 in a tab gives Previous / Next.
- [ ] **Insights → Days of stock left:** tabs Out of stock / Run-out date / Not selling / Gathering history.
- [ ] **Reports → Profit & loss → Profit per product or service:** 10 items, then Previous / Next. **Print** still lists every item.
- [ ] **Sidebar slide:** turn on Windows Settings → Accessibility → Visual effects → **Animation effects**, reload, and shrink / expand the menu: it slides again.

## 53. Staff home screen (branch `feat/staff-home`, no database change)

Sign in as a staff login (no "See all sales").
- [ ] **Greeting** uses their first name when their login is linked to an employee.
- [ ] **With "Record sales":** New sale sits beside the title and opens the New sale form at once. Record a sale paid by GCash: **Today** shows it under GCash, and the money taken goes up.
- [ ] **Take a payment** appears only when one of their sales still owes money, and opens Sales filtered to unpaid and part paid.
- [ ] **With "Manage stock":** To do lists items out, low or running out; each opens Inventory.
- [ ] **Commission** shows under This month only when their employee rate is above 0%.
- [ ] **Without "Record sales":** no New sale, no Today card.

