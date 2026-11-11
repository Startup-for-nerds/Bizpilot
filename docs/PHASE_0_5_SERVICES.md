# Phase 0.5 step 4 — Service providers (migration 016)

Built to the owner's choices: appointments + jobs, staff assigned on each sale/job (staff need no login), and an optional module.

## What it adds
- **Module "Services, jobs & staff"** (`businesses.modules.services`). On by default for *Professional Services*; any business can switch it on in Settings. Adds the **Services** tab and Overview tiles.
- **Staff** (`staff_members`): name, role/title, phone, active. Owner/admin/manager add, edit and delete; everyone in the business can see them. A person with sales or appointments cannot be deleted (use Inactive).
- **Appointments / jobs** (`appointments`): customer (optional), staff (optional), catalog service (optional) or a typed service, price, start time, duration, notes. Status: Booked → In progress → Done, or Cancelled (can be re-opened). Changed only through functions: `save_appointment`, `set_appointment_status`, `complete_appointment`, `delete_appointment`. Any member can use them.
- **Mark done** (`complete_appointment`) calls the existing `create_sale` in the same transaction: one sale with the customer, service, final price and amount received, naming the staff member. Revenue is therefore recorded once, appears in Sales, Profit and Receivables, and stock/recipe rules still apply if the service is a tracked product.
- **Staff on sales**: `sales.staff_id` + `set_sale_staff()`. The New sale form has "Done by" when the module is on. Connected mode saves the sale first, then names the staff member (if that second step fails, the sale is kept and you are told).
- **Staff performance** (Services → Staff performance): per staff member for a date range: jobs (sales), revenue, collected, average per job, share. Taken from the sales themselves, so it matches the Sales report. Sales with no staff appear as "Not assigned to anyone".
- **Overview**: Appointments today, Top staff this month, Next appointments.

## Already existed and is reused
Service catalog = Products & Services (type Service). Client management = Customers. Service revenue = Sales and the reports.

## Decisions and limits
- Staff and the member list (people with a BizPilot login) are separate. An employee can be linked to a login (Build C).
- Clashes for the same staff member are a warning only.
- Times are stored with time zone and shown in the browser's time zone.
- Not included: recurring appointments, reminders/SMS, online booking, calendar grid, staff commissions or payroll, per-client history page, appointment deposits. These can be added later on request.

## Update: Build A (migration 017)
- The Staff tab moved out of Services into **Employees**, a tab every business has. Same table (`staff_members`), now with employment status (Active, On leave, Resigned, Terminated) and a last day. Only Active people are offered on new sales and appointments; former employees keep their history. Personal details (email, address, emergency contact, hire date, reason for leaving, notes) are in `employee_details`, visible to owner/admin/manager only.
- Appointment duration is typed in minutes or hours. A service whose unit is **hour** is priced by length (rate x hours) when an appointment is booked; other units are flat prices. Services can have a usual duration that fills in on booking.
- Unit dropdown (with Other...) for products and services, and clearer "Date from / Date to" filters.

## Update: Build B (migration 018)
- **Calendar** (Services → Calendar): week view (Monday to Sunday), appointments as blocks by time and length, overlap shown side by side, employee filter, click an empty slot to book, click a block to edit. Cancelled appointments are hidden.
- **Staff commissions** (migration 018, owner/admin/manager only): one default rate per employee, optional per-service rate that overrides it. Commission is on the sale amount after discounts; Earned follows what customers have paid, Pending is the rest. Chosen as the simplest widely used model (flat percentage per person with optional per-service overrides). Not built: tiers, base pay, deductions, draws, payroll.
- **Customer history page** (Customers → click a name): totals, appointments and every sale with who did the work.

## Update: Build C (migration 021): several employees per job, and confidential evaluations
**Several employees on one appointment.** Tick any number of employees when booking. The first ticked is the **lead**: the sale made when the job is done, the staff performance figures and the commission are credited to the lead only (splitting revenue or commission between employees is not built). All assigned employees show on the list and the calendar, and the calendar filter and the clash warning look at everyone assigned.

**Evaluations (Services → Evaluations).** For therapy and similar services: a short note, a file (PDF, Word or photo, up to 10 MB), or both, for one client and optionally one appointment.
- **Who can open one:** the person who wrote it; the employees assigned to its appointment, but only when their employee record is linked to their own BizPilot login (Employees → edit → BizPilot login, owner/admin only) and they are Active or On leave; and the owner and admins. Managers, front desk and other staff see nothing unless they are assigned. This is enforced by the database (row-level security and storage rules), not only by the screen.
- **Client or guardian access:** the author, an assigned employee or an owner/admin creates a **private link** that works for 1 to 30 days (default 7). The link opens a plain page (no sign-in) with the title, date, note and the file. Only a hash of the link's secret is stored, so a link cannot be recovered later, only replaced. Links can be switched off at any time, and the page shows the same message for expired, switched-off and made-up links. The secret sits after the `#` in the address, so it is not sent to the web server or written to its logs. Opens are counted.
- **Files** live in a private storage bucket called `evaluations`. Downloads use short-lived (two minute) addresses.
- Deleting an evaluation removes the row, the file and its links. A client with evaluations cannot be deleted.

**Limits and assumptions (please confirm):**
- Owner and admins can see every evaluation (so work is not lost when an employee leaves). Say if owner/admin should NOT see them.
- Anyone holding a link can read the evaluation until it expires (no PIN or ID check). Send it only to the right person.
- There is no log of which staff opened an evaluation (only share links count their opens).
- Linking an employee to a login needs the person to be a business member already; there is still no member-invite screen (add members with SQL as before).
- Not tested against the live Supabase project: the storage bucket and policies were tested on a scratch Postgres with stand-ins for Supabase's storage tables.

## Update: Build D1 (migration 022)
- **PIN on client links.** Each link gets a random 6-digit PIN, shown once next to the link; send them separately. The link page asks for the PIN before it shows anything except the business name. Five wrong PINs lock the link permanently. After the right PIN, the file can be downloaded for 10 minutes (each download address lasts 2 minutes). Only hashes of the link secret and the PIN are stored, and these columns cannot be read from the app. Links made before 021 are switched off.
- **Evaluation access log** (Settings → Evaluation access log, owner/admin only): created, edited, deleted, opened by staff, blocked attempts to open without access, link created/switched off, opened by link, wrong PIN, link locked, expired/switched-off link used; with who, when and (where Supabase passes it) the IP address. Entries cannot be changed or deleted by anyone, and are kept for good. Limit: reading the database directly (not through the app) is blocked but not listed.
- **Team & invites** (Settings → Team & invites, owner/admin): list of people who can log in, invite links (role, optional employee record to link automatically, optional email lock, 1–30 days, single use, can be switched off), removing a member (owner cannot be removed; only the owner removes or invites an admin). Email sending of invites comes when email delivery is set up. A person who already belongs to another business still opens their first business (no business switcher yet).
- **Split credit.** Every employee on an appointment has a share (%), equal by default and editable; total must be 100%. When the job is done, the shares are copied to the sale; staff performance, the Overview and commissions use each share and each employee's own rate. Older sales keep 100% for their one employee. Choosing a single employee on a sale in Sales resets it to 100% for that person.
