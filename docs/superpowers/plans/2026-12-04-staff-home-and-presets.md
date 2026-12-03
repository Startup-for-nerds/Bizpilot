# Staff home screen and access presets — plan, 4 Dec 2026

Status: **plan only, waiting for the owner's Go.** Two pieces of work, each on its own branch from `working`. Part A is screens, plus at most one small read-only database function; Part B needs migration 049.

Background: the 3 Dec simulation (`docs/reviews/2026-12-03-staff-permissions-sim.md`) and the owner's review of the staff home screen ("My work") as a cashier.

---

## Part A — A staff home screen built around the job

Branch `feat/staff-home`. Replaces `components/modules/MyWork.tsx` (93 lines). Every figure comes from data already limited to the person (`my_sales_summary`, `my_commissions`, `stock_runout` where Manage stock is on). The one gap is today's money **by payment method**: if the person's own payments cannot be totalled that way from what they can already read, a small read-only function (`my_day_summary`, own sales only, tested as that person) is added.

### What is wrong today (from the review)
1. No way to start a sale from the home screen; the cashier's main job is one page away.
2. Everything is "this month"; a cashier closes a shift, not a month. Nothing says "today".
3. Three of four tiles are about commission, in words a cashier does not use ("share of sales"); a 0% person sees "0% rate · ₱0.00".
4. Not role-aware: the kitchen login (no sales rights) gets a home screen entirely about sales.
5. The same sentence three times (greeting, subtitle, yellow box), the box reading like a warning.
6. Older look than the new Overview: upper-case labels, a half-width card next to an empty space, raw dates ("2026-12-03").

### The new screen, top to bottom
1. **Title row** like every other page: "Good morning, Liza" and one line: "Your work today". No yellow box; the one-line note about what they can see moves to a small "Why can't I see more?" link that opens a short explanation.
2. **Main action**, only with "Record sales": a large **New sale** button (opens the same New sale form as the Sales page), and **Take a payment** when they have sales with a balance.
3. **Today** (the shift card), only with "Record sales":
   - my sales today: count and total;
   - received today by method: Cash, GCash, Card…, so the drawer can be counted;
   - a link "See today's sales" (Sales filtered to today).
4. **To do**, built from what the person is allowed to do, most urgent first, up to 5 rows:
   - with "Manage stock": items out of stock or running out (the same rule as the Overview's Stock card);
   - with "Record sales": my sales still unpaid ("3 unpaid tabs, ₱1,240");
   - with Services: my next appointments.
   Empty: "Nothing waiting. Have a good shift."
5. **This month** (smaller, below): my sales this month; **commission earned**, shown only when the person's rate is above 0% ("₱312.40 at 1%, ₱40 waits until customers pay"). "Share of sales" is dropped as a separate tile; on shared sales the commission line says "your part of shared sales counted".
6. **My recent sales**: 6 rows, dates as "Dec 3", each opens the sale.

### Who sees what
| Person | Main action | Today | To do | This month |
|---|---|---|---|---|
| Cashier (record sales) | New sale, Take a payment | yes | unpaid tabs | sales, commission if rate > 0 |
| Kitchen (stock, no sales) | — (or Stock in) | — | items to restock | — unless credited on sales |
| Stylist (Services, record sales) | New sale | yes | next appointments, unpaid | sales, commission |

### Checks
Demo data and the live Calibrated logins (cashier re-invited, kitchen), 1366 / 768 / 390 px, light and dark; a login with each switch on and off sees only its own tiles; no figure ever includes another person's sales (checked in the database as that person, like 3 Dec).

Size: about a day. Changelog, checklist section 53.

---

## Part B — Access presets ("Cashier", "Kitchen", "Supervisor")

Branch `feat/access-presets`, migration `049_access_presets.sql`, decision D-28.

### The idea, and my view
Today an owner sets switches person by person: a role (Manager or Staff) is the starting point, then each switch that differs is changed for that one person. With five cashiers that is five people to keep in step, and a new hire starts from the plain role template until someone remembers to change it.

A **preset** is a named set of switches the owner makes once ("Cashier: record sales on, see all sales off, …") plus **which screen opens first**. People are put on a preset when invited or later, and **stay linked**: change the preset and everyone on it changes. A person can still have an exception ("Liza can also see expenses"), shown as "changed from Cashier".

I think it is a good idea and worth doing, for two reasons: it matches how a shop actually thinks (jobs, not individual switches), and it removes the most likely real mistake, a new hire who quietly keeps the wrong access. The risk is the other side of the same coin: one edit changes many people at once, so a careless change can give everyone on the preset more than intended. The plan below makes that visible before it happens and records it afterwards.

### How it works
1. **Settings → Team & invites → Presets**: list, create, edit, delete. A preset has:
   - a name ("Cashier"), a role it is based on (**Staff** or **Manager**; Owner and Admin always have everything, so no presets for them);
   - the switches, starting from that role's template;
   - **opens on**: Overview / My work, Sales, Inventory, Services or Menu (only screens the switches allow).
2. **Starter presets by industry**, offered once and editable: Restaurant & Café gets Cashier, Kitchen, Supervisor; Retail gets Cashier, Stockroom, Supervisor; Services gets Front desk, Stylist/Technician, Supervisor.
3. **Invites** get a "Preset" picker next to Role (picking a preset sets the role). The person joins already on it.
4. **Existing people**: a Preset picker on each member row; "No preset" keeps today's behaviour.
5. **Editing a preset** that people are on shows: "This changes access for 3 people: Liza, Ana, Jo. Liza has her own exception for See all expenses, which stays." Save only after confirming.
6. **Deleting a preset** in use: its people keep exactly the access they have now (their switches are copied to them) and become "No preset". Nothing widens or narrows silently.
7. **Every change is recorded** under Permission changes: preset created, edited (old and new switches), deleted, person moved onto or off a preset.

### Database (migration 049)
- `access_presets` (id, business_id, name, base_role 'staff'|'manager', perms jsonb with every switch, home text, created_by, timestamps). Only owner and admin may read and write, through functions, like `member_permissions` today.
- `business_members.preset_id` (nullable) and `business_invites.preset_id` (nullable).
- **`perm_value` / `has_perm` change**, the one security-critical part: owner/admin → true; else the person's own exception if set; else the **preset's value** if they are on one; else the role template. Every permission check in the app goes through this one function, so it is changed once and tested hard.
- A preset's base role must match the member's role; putting someone on a preset sets their role to its base role in the same step.
- `accept_business_invite` puts the new member on the invite's preset.
- Audited through `audit_write`, like 047.

### Tests (scratch database first, like 047 and 048)
- Each of the 10 switches through role template, preset and personal exception, in every order of precedence.
- Editing a preset changes `has_perm` for everyone on it at once; deleting it leaves each person's effective access unchanged (compared switch by switch before and after).
- Staff, managers and outsiders cannot create, edit, delete or join presets, or put themselves on one; an invite's preset cannot be swapped by the invitee.
- The existing 047 suite (313) and attack suite (257) still pass.
- Then live, with the owner's separate OK, and the same simulation as 3 Dec in the owner's Chrome: make Cashier and Kitchen presets, invite through them, edit Cashier and watch both cashiers change.

Size: two to three days including tests. Changelog, D-28, checklist section 54.

### Questions for the owner (defaults in bold)
1. When a preset is edited, do people on it follow automatically (**yes, linked**), or should it only apply to new people?
2. Offer starter presets by industry (**yes, once, editable**)?
3. Order: **Part A first** (smaller, mostly screens), then Part B.
