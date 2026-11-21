# Role screens: which roles see which screens — design

_20 Nov 2026. **Approved by the owner 21 Nov 2026.** Nothing is built yet. Roadmap: Stage 4, "Overview show/hide switches" (widened by the owner to whole screens per role)._

## 1. Intent

The owner decides, for the whole business, which screens and Overview sections each role can use. Hiding a screen must also **protect** its data: the database refuses it, not only the menu. Owners and admins can change these settings, and the owner can still give one person more or less than their role.

**Owner's answers (20 Nov 2026):**
- Per business; the owner specifies which roles see which screens and modules.
- Hiding a screen hides **and protects** (the database refuses that role's access to its data).
- Owners **and admins** can change the settings.
- Per-person changes on top of the role stay.

This replaces the 18 Nov answer 11 (`docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §8: Overview sections hidden for the whole business, same for everyone).

## 2. Goals, non-goals, anti-goals

**Goals**
- A "Roles" grid in Settings: one row per screen switch and Overview section, one column per role (Manager, Staff).
- Each screen switch, when off, hides the tab **and** the database refuses that screen's data for that person.
- Per-person overrides keep working exactly as today (Settings → Team).
- Nothing changes for any existing business until an owner or admin changes the grid.

**Non-goals**
- Changing what owners and admins can do (they keep full access).
- Per-person Overview layouts (the layout is per role).
- New roles beyond owner, admin, manager, staff.

**Anti-goals** (would make it a failure even if it works)
- A hidden screen whose data can still be read through the database by that person.
- Hiding something that breaks another job the person still has (a cashier who cannot pick a customer when recording a sale).
- Two settings that can contradict each other (a screen "on" while its permission switch is "off").
- Lists noticeably slower because of the extra checks (Optimization rule 7).

## 3. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | **Add screen switches to the existing permission system** (migration 024's switches) and make each role's starting set editable per business | One system: the switches are already enforced by the database, logged, and adjustable per person. More database work up front (new switches, table rules). | **Chosen** |
| B | A separate "screen access" list next to the switches | Two systems overlap ("Reports" screen vs the "See reports" switch), can say opposite things, and every rule is checked twice | Rejected |
| C | Hide-only per role, protection left to today's switches | Quick, but the owner chose "hide and protect" | Rejected by the owner |

## 4. Design

### 4.1 How permissions work today (unchanged parts)
- `member_permissions` stores, per person, only the switches that differ from their role's starting set.
- `perm_value(role, perms, key)` gives the value; `has_perm(business, key)` and `my_perm_businesses(key)` are used by table rules and functions.
- Owners and admins always have every switch on. Managers start with all on; staff start with only "Record sales and take payments".
- `set_member_permissions` changes one person's switches (owner and admin only) and writes the audit log.

### 4.2 What changes
1. **Each role's starting set becomes editable per business.** New table `role_permissions (business_id, role, perms)` with `role` in (`manager`, `staff`). Like `member_permissions`, it stores only the differences from the built-in starting set. Value of a switch for a person = their own override if set, else the business's role setting if set, else the built-in default. Owners and admins: always on.
2. **New screen switches** (added to `permission_keys()` and `lib/permissions.ts`):

| Switch (key) | Label | Off means: hidden and refused | Still allowed, so other work keeps working |
|---|---|---|---|
| `use_expenses` | Expenses | No Expenses tab; cannot see or add any expense | — |
| `manage_products` | Products & Services | No tab; cannot add, edit or remove products, services or categories | Reading names and prices when selling |
| `view_customers` | Customers | No tab; cannot read phone, email, address, notes or a customer's history | Picking a customer by name when recording a sale (through a function that returns only id and name) |
| `view_employees` | Employees | No tab | Employee names when crediting a sale or booking (private details are already protected by "Manage employees" and "See others' commissions and pay") |
| `view_appointments` | Services and appointments | No tab; cannot see or book appointments | — |
| `view_inventory` | Inventory | No tab; no stock history | Selling still deducts stock |
| `view_menu` | Menu and recipes | No tab; no recipes | Selling dishes still deducts ingredients |

   Existing switches that are screens join the grid unchanged: "See reports" (Reports tab), "Projects and billing" (Projects tab), "Purchases and suppliers", "See cost prices and profit". The Sales tab shows to anyone who can record or see sales, as today. Settings is unchanged.

3. **Built-in starting values of the new switches = what each role can do today**, so nothing changes on rollout: managers all on; staff `use_expenses`, `manage_products`, `view_customers`, `view_employees`, `view_appointments`, `view_inventory` on, `view_menu` off (Menu already needs "See cost prices", which staff do not have).
4. **Table rules** (row-level security) and functions use the new switches:
   - `expenses`: read and insert need `use_expenses` (the existing `view_expenses` still decides "everyone's" vs "only my own").
   - `products`, `categories`: insert, update and delete need `manage_products` (today any member can update). The existing price lock (035) stays.
   - `customers`: read needs `view_customers`; a new `customer_picklist(business)` returns id and name for people with "Record sales"; insert stays possible while recording a sale (decision for the builder: through the sale function or the picker).
   - `appointments` (and their links): read and write need `view_appointments`.
   - `stock_movements`: read needs `view_inventory`.
   - recipe tables: read needs `view_menu`.
   - `dashboard_summary` and other Overview functions leave out the parts the person's switches refuse (no expense totals without `use_expenses`, and so on).
5. **New function `set_role_permissions(business, role, perms)`**: owners and admins only; validates keys and values; writes the audit log (who, which role, which switch, before and after).
6. **Overview sections per role.** Each section belongs to a screen switch and disappears automatically when that switch is off (and its data is left out, point 4). The grid can also hide a section for a role while the screen stays on: that is **layout only** (the same data is reachable on the screen), stored with the role's settings. Sections: Sales in this period · Money summary (cash received, owed, expenses, profit) · Sales and expenses chart · Recent sales · Recent expenses · Projects · Appointments · Menu · Stock · Top sellers · Biggest expense categories.

### 4.3 What people see
- **Settings → Roles** (new section, owners and admins): a grid, rows = switches grouped as "Screens", "What they can do", "Overview sections"; columns = Manager, Staff. Each cell is a switch with the same "off means" wording as today. A note at the top: "Owners and admins always see everything. Changes apply to everyone with that role, except people you have set differently under Team."
- **Settings → Team** (existing): each person's switches now include the new ones; a switch that differs from their role shows "set for this person" with a way back to the role's setting.
- **Menu and Overview**: tabs and sections follow the person's switches. Someone opening an address they cannot use (`/#customers`) lands on Overview, as today.
- Phone: the grid scrolls inside its card at 360 px; labels stay readable.

### 4.4 Calls made by the assistant (for the owner to check)
- **Admins always see everything**, as today. The grid has Manager and Staff columns only: if admins could restrict admins while also editing the grid, they could lift their own restrictions.
- **Nothing changes until someone changes the grid** (built-in values = today's behaviour).
- **Products & Services off also stops editing products.** Today any member can edit product names and details (only prices are locked); this closes that for roles with the switch off.
- **Migration 038.** Kirk has 037; the spreadsheet import moves to 039 and later.

## 5. Constraints and rules

- **Security.md:** 4, 23 (row-level security on the new table, with policies for every action) · 6, 24 (every switch enforced by the database) · 7, 8 (business and role checked in the functions; a role setting cannot be written for another business; owners/admins only) · 15 (switch keys and values validated) · 18 (`customer_picklist` returns id and name only) · 29 (role changes in the audit log). Attack tests 2, 3 and 15 for each new switch.
- **Optimization.md:** 2 (index on `role_permissions`), 6 (time the Sales, Expenses and Customers lists and the Overview before and after: every check now also reads the role setting), 10 (filtering stays in the database), 21 (no extra re-renders in the menu).
- `Agents.md` §3: idempotent migration, tested on the scratch database (apply, re-apply, every role).

## 6. Testing
- Scratch database: for each new switch, a manager and a staff member with it on, off by role, off by role but on for that person, and on by role but off for that person; each table rule refused or allowed accordingly; owners and admins unaffected; outsiders and signed-out visitors refused.
- The cashier case: staff with Customers off can still record a sale with a customer picked by name.
- Overview: totals match independent sums for each combination; refused parts are absent, not zero.
- Browser: menu and Overview for each role, the Roles grid at 360 px and on a computer.
- Speed: list and Overview timings before and after.
- `docs/TEST_CHECKLIST.md`: owner steps with a staff login.

## 7. Left to the builder
- Exact wording of each switch's "off means" text (following §4.2).
- How a staff member with Customers off adds a new customer while recording a sale (through the sale function or the picker).
- Storage shape of the Overview layout (inside the role's settings or its own column).
