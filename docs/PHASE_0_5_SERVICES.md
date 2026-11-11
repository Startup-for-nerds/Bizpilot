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
- Staff and the member list (people with a BizPilot login) are separate. Linking a staff member to a login is not built.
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
