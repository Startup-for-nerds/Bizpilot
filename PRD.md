# BizPilot — Product Requirements Document (PRD)

_Version 1.0 · 10 Nov 2026 · Owner: project owner · Status of each item mirrors `PROJECT_ROADMAP.md`_

Legend: ✅ built and tested · 🟡 partial · ⬜ not started · ⏸ paused · 📋 planned (requirement agreed, not scheduled)

---

## 1. Product summary

BizPilot is a multi-tenant web app that helps small businesses in Davao City (and the Philippines generally) run their day-to-day operations: record sales and expenses, track stock, know who owes them money, and see whether they are actually making a profit. The app adapts to the type of business (retail, restaurant/cafe, service provider, agency) by switching modules on and off.

**Problem.** Small business owners track sales in notebooks, spreadsheets and chat messages. They do not know their real profit (they forget cost of goods), lose track of unpaid customer balances, run out of stock unexpectedly, and cannot produce simple reports.

**Goal.** One place, usable on a phone, where an owner and their staff record what happens, and the owner gets accurate numbers without accounting knowledge.

**Currency and locale.** Philippine peso (₱, PHP), English UI, timezone Asia/Manila (UTC+8), dates shown as `10 Nov 2026`.

---

## 2. Scope

### 2.1 In scope (current product, Phases 0 – 0.5)
- Accounts, business creation, team members with roles, per-business data isolation
- Products and services, categories, customers
- Sales with line items, discounts and payments (paid / partial / unpaid)
- Expenses with categories, vendors, payment methods and receipts
- Dashboard with period filters, comparisons and drill-down
- Reports: Profit & loss, Sales, Expenses, Cash flow, Who owes you (receivables aging); print, CSV, PDF
- Automated reporting: schedules, report history (frozen snapshots), email delivery (built, paused)
- Industry modules switched on per business: Retail inventory, Supplier purchases, Restaurant menu & recipes, Service providers, Agencies

### 2.2 Planned (agreed requirements, not yet built)
| Item | Status | Notes |
|---|---|---|
| Google sign-in | 📋 | In addition to email + password |
| Two-factor authentication (MFA, authenticator app) | 📋 | Required for owners/admins once built |
| Paid subscriptions | 📋 | Provider not decided (PayMongo, Xendit or Stripe are candidates); plans and prices not decided |
| Redis caching | 📋 | Upstash Redis called from Supabase Edge Functions; dashboard/report caching |
| Historical data import (Excel/CSV) | 📋 | After Phase 0.5; see `docs/HISTORICAL_DATA_MIGRATION.md` |
| Business switcher, pagination, load tests | ⬜ | Deferred by owner |
| Phases 0.6 – 1.1 | ⬜ | See master prompt |

### 2.3 Out of scope (for now)
- Full double-entry accounting, BIR tax filing, payroll
- Point-of-sale hardware (barcode scanners, receipt printers, cash drawers)
- Offline mode
- Native mobile apps (the web app must work well on phones instead)
- OCR / automatic receipt reading
- Platform super-admin panel (not planned; see Security.md rules 6 and 24)

---

## 3. Users and roles

### 3.1 Personas
| Persona | Description | Main needs |
|---|---|---|
| **Owner** (e.g. sari-sari / retail store owner, cafe owner) | Runs the business, often not an accountant, mostly on a phone | Know profit, who owes money, what to restock; simple reports |
| **Manager** | Runs daily operations for the owner | Record sales, purchases and expenses; manage stock |
| **Staff / cashier** | Records sales at the counter | Fast sale entry; cannot delete or see sensitive settings |
| **Accountant / bookkeeper** (invited as admin or manager) | Reviews numbers monthly | Reports, CSV/PDF export |

### 3.2 Roles and permissions
| Capability | Owner | Admin | Manager | Staff |
|---|---|---|---|---|
| View business data | ✅ | ✅ | ✅ | ✅ |
| Create sales, payments, expenses | ✅ | ✅ | ✅ | ✅ |
| Edit records | ✅ | ✅ | ✅ | ✅ (as the RLS policies allow) |
| Delete records | ✅ | ✅ | ✅ | ❌ |
| Record supplier purchases | ✅ | ✅ | ✅ | ❌ |
| Settings, modules, members | ✅ | ✅ | ❌ | ❌ |
| Billing / subscription (📋 proposed) | ✅ | ❌ | ❌ | ❌ |
| Delete the business | ✅ | ❌ | ❌ | ❌ |

Permissions are enforced in the database (row-level security), never only by hiding buttons. See Security.md.

---

## 4. User journeys

### J1 — Sign up and set up a business
1. Visitor opens BizPilot, signs up with email + password (later also Google).
2. Confirms email.
3. Creates a business: name and **business type** (Retail, Restaurant & Cafe, Service provider, Agency, Other). Creation is atomic (`create_business`), so no half-created businesses.
4. The app turns on default modules for the type (e.g. Restaurant & Cafe → Menu + Inventory) and shows an Overview tailored to those modules.
5. Owner lands on Overview with empty states that point to the first action ("Add your first product").

### J2 — Add what you sell
1. Owner opens Products & services → Add.
2. Enters name, category, price, cost price, and (if Inventory is on) whether to track stock.
3. Sees profit per unit (₱ and %) immediately.

### J3 — Record a sale (the most frequent journey; must be fast on a phone)
1. Staff taps New sale.
2. Picks items (stock hint shown if tracked), quantities, optional line and sale discounts.
3. Optionally links a customer.
4. Records payment: full, partial or none, with payment method.
5. Saves. The database function `create_sale` snapshots prices, deducts stock, and updates customer balance. The sale appears with status badge, e.g. `Unpaid (0 days)`.

### J4 — Collect money owed
1. Owner opens Reports → Who owes you, or taps the Outstanding tile on Overview.
2. Sees customers ordered by amount and age.
3. Opens a sale and adds a payment (`add_sale_payment`); overpayment is rejected.

### J5 — Record an expense
1. Manager opens Expenses → Add: date, amount, category, vendor, method, optional receipt photo/PDF.
2. Receipt is compressed in the browser and uploaded (Security.md rule 17; BizPilot's limits are 5 files and 5 MB per file).

### J6 — Restock (Retail inventory + Supplier purchases)
1. Overview shows "Needs restocking".
2. Manager records a purchase from a supplier (several products), pays now or later.
3. Stock and average cost update automatically. Supplier payment counts as money out in Cash flow, not as an expense.

### J7 — Check how the business is doing
1. Owner opens Overview, picks a period (Today, this week, this month, custom).
2. Sees sales, cash received, outstanding, gross and net profit, comparison with previous period, top sellers, top expense categories.
3. Taps any tile or chart point to open the matching tab with filters applied.

### J8 — Get reports
1. Owner opens Reports, picks a report and filters, then Print, CSV or Download PDF.
2. Or sets a schedule (daily/weekly/monthly); snapshots are saved to report history (email delivery paused).

### J9 — Invite the team
1. Owner opens Settings → Members, invites by email with a role.
2. Invitee signs up or signs in and joins the business.

### J10 — Restaurant: build the menu
1. Owner creates dishes from ingredients (products), with servings per batch.
2. Sees cost per serving, food cost %, rating (Healthy / Watch / High) and profit per serving; costs follow ingredient cost changes.

### J11 — Subscribe (📋 planned)
1. Owner opens Settings → Billing, picks a plan, pays through the payment provider's hosted checkout.
2. The server activates the plan only after a verified provider webhook (never from the browser).

---

## 5. Feature specifications

Each spec lists: purpose, rules, and acceptance criteria. "Must" = required for the feature to be accepted.

### F1 Authentication and accounts — ✅ email/password · 📋 Google, MFA
- Email + password sign-up with email confirmation; password reset by expiring link.
- 📋 Google sign-in (OAuth with PKCE); accounts with the same verified email are linked, not duplicated.
- 📋 MFA (authenticator app, TOTP) — must be required for owners and admins before sensitive actions (members, billing, delete business).
- ✅ Sessions in secure cookies with `@supabase/ssr`, refreshed by middleware on every request (security foundation part 1; live test pending).
- **Accept:** a signed-out user cannot reach any app page or data; reset links expire and work once.

### F2 Businesses, members, modules — ✅ (switching ⬜)
- `create_business` creates the business and the owner membership in one transaction.
- Per-business module switches (`businesses.modules`, `lib/modules.ts`) drive the menu and Overview widgets.
- Only the first business a user belongs to loads (business switcher ⬜).
- **Accept:** turning a module off hides its tab and widgets without deleting its data.

### F3 Products, services, categories — ✅
- Fields: name, type (product/service), category, price, cost price, track stock (if Inventory on).
- Shows profit per unit in ₱ and %. Search by name and amount.
- **Accept:** price changes never alter past sales (prices are snapshotted).

### F4 Customers — ✅
- Contact details, purchase history, total spending, balance owed.

### F5 Sales — ✅
- Line items, line and sale discounts, customer link, payments (paid / partial / unpaid), payment method.
- Written only through database functions (`create_sale`, `add_sale_payment`); direct inserts are blocked.
- Status badge shows age from sale date, e.g. `Unpaid (40 days)` (no payment terms yet).
- Sales cannot be edited; delete and re-enter (stock is restored on delete).
- **Must:** prices, totals and discount limits are computed and checked in the database, not trusted from the browser (Security.md rule 33).

### F6 Expenses — ✅
- Date, amount, category (shared categories), vendor, method, notes, receipt attachments, search/filters, edit/delete.
- Recurrence fields stored but not auto-created yet.
- Product purchases must not also be entered as expenses (net profit rule).

### F7 Receipts / attachments — ✅ (live Storage not verified)
- Photo or PDF for sales and expenses; compressed in browser; max 5 files per record, 5 MB each.

### F8 Dashboard (Overview) — ✅
- Database-side summary (`dashboard_summary`): period filters incl. Today, previous-period comparison, cash received, outstanding, gross profit, net profit (sales − COGS − expenses) with cost-coverage warning, top sellers, top expense categories, trend chart.
- Every tile, chart point and list item opens the matching tab with filters applied.
- Module widgets appear only when the module is on.

### F9 Reports — ✅ (Sales/Expense report screens 🟡 not fully tested)
- Profit & loss, Sales (filters by product/customer), Expenses, Cash flow (money in by payment date, money out by expense/supplier payment date, running net, by method), Who owes you (aging).
- Print, CSV, PDF download (client-side jsPDF).

### F10 Automated reporting — ✅ schedules/history · ⏸ email
- Schedules (daily/weekly/monthly/custom time), Generate now, frozen snapshots in report history, notification preferences.
- Email delivery via Resend + Edge Function: built, paused by owner.

### F11 Retail inventory — ✅
- Track stock per product; stock in, damaged/lost, stock count adjustments; automatic deduction on sale (negative stock allowed with warning); average cost on stock in; low/out-of-stock status; stock value; stock history; suppliers.

### F12 Supplier purchases — ✅
- Multi-product purchases, pay now or later with part-payments, "You owe suppliers" total, filters; deleting a purchase takes its stock back. Owner/admin/manager only.

### F13 Restaurant menu & recipes — ✅ 3a · ✅ 3b
- 3a (migration 014): dishes from ingredients, servings per batch, cost per serving, food cost % rating, profit per serving, Overview tiles.
- 3b (migration 015): recipes in any unit (cup, tbsp, g, ml…) converted to the ingredient's stock unit (weight↔volume via a one-time per-ingredient conversion); selling a dish takes its ingredients out of stock (restored if the sale is deleted; skipped when the dish itself is stock-tracked).
- ⬜ Not built (needs approval): waste/spoilage tracking, menu-engineering report, sub-recipes.

### F14 Service providers — ✅ (migration 016)
- Optional Services module (on by default for Professional Services): staff list (no login needed; managed by owner/admin/manager), appointments/jobs Booked → In progress → Done / Cancelled where "Mark done" records the sale in one step, staff chosen on sales, staff performance report, Overview tiles.
- ✅ Build A/B (migrations 017–018): Employees tab for every industry (employment status, private details for managers only), unit dropdown, hourly-priced services with usual duration, calendar grid, staff commissions (employee % with optional per-service rates; earned follows payments), per-customer history page.
- ⬜ Not built: recurring appointments, reminders, online booking, payroll / commission tiers.

### F15 Agencies — ⬜ (Phase 0.5 step 5)
- Projects, client billing, profitability per client/project. Layout to be agreed first.

### F16 Paid subscriptions — 📋
- Plans, limits per plan, hosted checkout, webhook-driven activation, grace period, invoices/receipts.
- **Must:** plan and price come from the server/provider; the browser never sends an amount that is trusted (Security.md rules 32 and 33).
- Open decisions: provider, plan names, prices, free tier, what each plan limits.

### F17 Historical data import — 📋 (after Phase 0.5)
- See `docs/HISTORICAL_DATA_MIGRATION.md`: one record type at a time, owner/admin/manager only, file parsed in browser and never uploaded, 10 MB / 20,000 rows, skip-and-report bad rows.

---

## 6. Business rules (single source of truth)
- **Net profit** = Sales − Cost of goods sold − Expenses.
- **Gross profit** = Sales − Cost of goods sold.
- Supplier purchases are not expenses; they become cost when goods are sold. Supplier payments are money out in Cash flow.
- Products without a cost price overstate profit; the dashboard warns.
- "Overdue" age is counted from the sale date until payment terms exist.
- Past sales keep the price, cost and discount at the time of sale.
- Lists page and search in the database (migrations 030–031) and totals are worked out there (032), so every list and total covers every record. Pick lists (products, customers, employees, suppliers) and, with Services, appointments still load up to 5,000 rows each.

## 7. Non-functional requirements
| Area | Requirement |
|---|---|
| Devices | Works on a 360 px wide phone and on desktop; touch targets ≥ 44 px |
| Performance | Overview loads in < 2 s on 4G for a business with 60,000 sales (dashboard summary ~19 ms in DB, measured) |
| Security | Everything in `Security.md`, always |
| Data isolation | No user can ever read or change another business's data |
| Reliability | Money calculations are done in the database; migrations are safe to re-run |
| Accessibility | WCAG 2.1 AA contrast, keyboard usable, labels on every input |
| Language | Plain English; no accounting jargon without a short explanation |

## 8. Success metrics (proposed)
- A new owner records a first sale within 5 minutes of signing up.
- 80% of active businesses record at least one sale per day.
- Reported profit matches independent SQL to the cent (already used as the test standard).

## 9. Open questions
1. Subscription provider, plans, prices, free tier.
2. Overview layout per industry (agreed before each module is built).
3. Payment terms for customers (would change "overdue").
4. When to schedule business switching and pagination.
