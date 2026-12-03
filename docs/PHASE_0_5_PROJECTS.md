# Phase 0.5 step 5 — Agencies & professional services (migration 020)

Scope follows the master prompt: project tracking, client billing, service revenue, project expenses, profitability per client or project. Kept deliberately light so it works without training.

## What it adds
- **Optional module "Projects & client billing"** (`businesses.modules.projects`), on by default for Professional Services (together with Services). Adds the **Projects** tab and Overview tiles.
- **Projects** (`projects`): name, client (a customer, optional), status (Planned, Active, On hold, Completed, Cancelled), start/due dates, budget (agreed fee), description, notes. Any member can add and edit; owner/admin/manager can delete. Deleting a project or a client never deletes sales or expenses.
- **Client billing** = sales linked to a project (`sales.project_id`). "Bill client" (`bill_project`) records the sale for the client and links it in one step, so it appears in Sales, Receivables, the Profit report and the customer history page. Existing sales can be linked or unlinked (`set_sale_project`), and the New sale form has a Project picker.
- **Project expenses**: `expenses.project_id`, set from the project page ("Add expense") or the Project picker on the expense form.
- **Audit log**: deleting a project is recorded in the audit log (migration 019), like deleted sales and expenses.
- **Profit** per project = billed (sale amounts) minus the project's expenses; also collected, still owed, margin and % of budget billed. **Profit by client** adds these up across a client's projects. Same basis as the Profit report (billed vs spent, not cash).
- **Overview**: open projects, amount owed on projects, open projects ranked by profit.

## Decisions and limits
- Staff time and salaries are not charged to projects (no time tracking yet), so profit is revenue minus direct project expenses only.
- Figures are worked out in the app from the loaded sales and expenses (like staff performance), not by a database report. Fine for normal volumes; to be moved into the database with the pagination work.
- Not included: invoices with numbers/PDF, recurring retainers, milestones as separate objects, time tracking, project templates, client portal.

## Also in this build
- Calendar cells are clearer: hour and half-hour lines, a status legend, weekend shading, a hover "+ time" highlight and stronger appointment blocks.
