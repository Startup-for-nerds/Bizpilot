# Staff and permissions simulation — 3 Dec 2026

**Where:** the live project, business **Calibrated** (owner admin123@test.com), which already holds five months of `[SIM]` café data from the 2 Dec QA run. The app ran locally from `working` (`b662a20`) against the live database, driven in the owner's own Chrome. Each login had its own address so all four stayed signed in side by side: owner `localhost:3002`, manager `127.0.0.1:3002`, cashier `cashier.localhost:3002`, kitchen `kitchen.localhost:3002`. The owner typed every password; the assistant typed none.

## What was done, all through the app

| Step | Result |
|---|---|
| Add 5 employees on the Employees page (owner) | `[SIM]` Ana Reyes (Head barista, hired Jul 2, 2%), Jomar Dela Cruz (Barista, Jul 15, 2%), Liza Santos (Cashier, Aug 1, 1%), Paolo Mendoza (Cook, Sep 1), Kat Villanueva (Kitchen helper, Nov 20). "Employee added" each time. |
| Remove an employee who left | Jomar set to **Resigned**; the app filled in today as the last day. Listed as "1 former, left Dec 3, 2026". Record kept. |
| Delete an employee with no history | Kat **deleted** after the app's own warning. Gone from every list. |
| Invite three logins (Settings → Team & invites) | Manager linked to Ana, Staff linked to Liza, Staff linked to Paolo; each invite locked to its email. All three accepted. |
| Change switches | Manager: **See reports off**. Kitchen: **Record sales off, Manage stock on**. Cashier: Staff defaults. Each shows "changed from template" and a toast. |
| Remove a login | Cashier removed. Their open page showed "You do not have permission"; after a reload they see only "Set up your business". Liza's employee record was unlinked; her past work stays. |

An earlier attempt added the employees directly in the database; at the owner's request it was undone (5 employees and 274 sale credits removed). The 277 Activity-log lines from it remain, because the log is never edited.

## Screens per login (menu, and typing the address directly)

| Screen | Manager (reports off) | Cashier (staff) | Kitchen (staff, stock on, sales off) |
|---|---|---|---|
| Overview | Full Overview, no "Projected" tile | "My work" (own sales only) | "My work" |
| Sales | 5,252 sales, New sale | 0 (own only), New sale | 0 (own only), **no New sale** |
| Expenses | 107 | 0 (own only), Add expense | 0 (own only), Add expense |
| Products & Services | Yes | Yes, Add item | Yes, Add item |
| Menu | Yes | **Hidden; `#menu` opens My work** | **Hidden; `#menu` opens My work** |
| Inventory | Yes, with stock value | Units only (no value), **no Stock in / Adjust** | Units only, **Stock in shown** |
| Customers | Yes | Yes | Yes |
| Employees | 3 + 1 former, Add employee | List only, no Add | List only, no Add |
| Insights | **Hidden; `#insights` opens Overview** | Hidden; `#insights` opens My work | Hidden; `#insights` opens My work |
| Reports | **Hidden; `#reports` opens Overview** | Hidden; `#reports` opens My work | Hidden; `#reports` opens My work |
| Settings | Yes | Yes (role shown as Staff) | Yes |

Every hidden screen also stayed shut when its address was typed.

## Database checks, as each person (writes undone)

| Probe | Manager | Cashier | Kitchen |
|---|---|---|---|
| Sales visible | 5,252 | 0 | 0 |
| Expenses visible | 107 | 0 | 0 |
| Profit report | allowed | refused (cost prices) | refused (cost prices) |
| Sales report / dashboard totals | allowed | allowed, own sales only (0) | allowed, own sales only (0) |
| Fast and slow movers | refused ("See reports") | refused | refused |
| Record a sale | allowed | allowed | **refused** |
| Stock in | allowed | **refused** | allowed |
| Delete a sale | allowed | 0 rows | 0 rows |
| Add an employee | allowed | refused | refused |
| Rename the business | 0 rows | 0 rows | 0 rows |
| After removal: anything in Calibrated | — | 0 rows everywhere | — |

Afterwards Calibrated still had 5,252 sales and no stray rows from the probes.

## Findings

1. **The owner's Team list does not update when someone joins.** After the manager accepted, Settings still showed the invite as "Waiting" and no new member until the page was reloaded. Small fix: reload the team list when the window regains focus, or after an invite is accepted.
2. **"See reports" off hides the screens, not the numbers.** The manager without it still gets profit and sales reports from the database, because those only total what the person may already see (their sales and costs). That matches the switch's wording ("No Reports tab and no saved reports"), but an owner might expect it to mean "cannot see the business's totals". Decide whether that is enough.
3. **Staff can add catalog items.** Products & Services shows "Add item" to staff, and the database allows it. There is no switch for it. Decide whether only managers and up, or a "Manage catalog" switch, should allow it.
4. **Kitchen's empty Sales page still says "Record a sale with one or more items…"** to someone who cannot record sales (the button is correctly hidden). Wording only.

## Test data added

All in Calibrated: employees `[SIM]` Ana Reyes, Liza Santos, Paolo Mendoza (active) and Jomar Dela Cruz (resigned); logins cal.manager@test.com (manager) and cal.kitchen@test.com (staff), and cal.cashier@test.com (account exists, removed from Calibrated); three accepted invites marked `[SIM]`. Remove them together with the rest of the `[SIM]` data when the owner asks.
