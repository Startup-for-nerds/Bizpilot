# Historical Data Migration & Spreadsheet Importing

**Status: PLANNED. NOT IMPLEMENTED. No code or database change has been made for this feature.**
This document records the requirements and how they fit the current architecture, so the feature can be built later
without rework. It must not be implemented until the project owner authorizes it and assigns it a roadmap phase.

## 1. Goal
Let a business move existing records from Excel (.xlsx), CSV and possibly Google Sheets into BizPilot without re-typing:
sales, expenses, products and services, customers, and later inventory.

## 2. Workflow (as specified)
1. **Upload** an .xlsx or .csv file.
2. **Recognize** the sheet and its columns.
3. **Map** spreadsheet columns to BizPilot fields.
4. **Preview** the records.
5. **Validate**: missing values, invalid values, formatting problems, likely duplicates.
6. **Import** the valid records into the business.
7. **Summary**: imported, skipped, and needing correction.

## 3. Requirements (as specified)
- Every record gets the correct `business_id`; Supabase/PostgreSQL compatible; existing RLS respected.
- Original transaction dates preserved.
- Imported records distinguishable from records created in BizPilot.
- Duplicate imports prevented where reasonably possible.
- Import history: file name, date, user, results.
- Transaction safety: a failed import must not leave inconsistent data.
- Large spreadsheets supported without overwhelming the app or database.
- The user's original spreadsheet is never modified or deleted.

## 4. How the current architecture fits (findings from inspecting the code)

| Area | Today | Consequence for importing |
|---|---|---|
| Tenant isolation | Every business table has `business_id`; RLS through `is_business_member` / `my_business_ids()`; composite FKs keep references in one business; `business_id` cannot be changed after insert | Imports must write through database functions that check membership and role and set `business_id` themselves. The browser must never be trusted to pick it freely. |
| Sales | Direct insert/update on `sales` is **blocked**. Sales are created only by `create_sale` (one sale per call, totals recomputed on the server) and payments by `add_sale_payment` | A bulk import needs its own server function (e.g. `import_sales_batch`), because calling `create_sale` thousands of times is slow and not atomic. It must keep the same money rules: `amount = subtotal − discount`, payments drive `amount_paid` and `payment_status`. |
| Dates | `sales.sale_date`, `sale_payments.paid_at`, `expenses.expense_date` are plain dates; `created_at` is the insert time | Original dates fit as they are. `created_at` will show the import time, so imported rows must be marked another way (see §5). |
| Cost of goods | Each sale item copies the product's cost at the time of sale (`unit_cost`) | Historical cost is usually unknown. Imported items would have `unit_cost = null` and show up in the dashboard's "products without a cost price" warning unless the owner chooses a rule (decision D3). |
| Categories / SKUs | Unique category name and unique SKU per business already exist | These give natural duplicate detection for products and categories. Sales, expenses and customers need a new duplicate rule. |
| Money in payments | Payment rows are created per sale; paid sales have a payment dated the sale date | An imported "paid" sale needs one payment row dated on the sale date (method from the file or "Cash"). |
| Inventory | **No inventory module exists** (Phase 0.5) | Inventory import cannot be built before Phase 0.5. |
| List size | Lists in the app load at most **5,000 rows** per table and filter in the browser; customer totals are computed from the loaded sales | Years of history will exceed 5,000 rows, and lists/customer totals would silently be incomplete. Reports and the dashboard are computed in the database and stay correct. **Pagination / server-side filtering is a prerequisite** for importing large histories (it is already on the deferred scalability list). |
| Roles | Delete limited to owner/admin/manager; staff can create sales/expenses | Importing is a bulk, hard-to-reverse action; proposed to allow owner/admin/manager only (decision D4). |

## 5. Proposed design (for approval, not built)

**5.1 Marking imported data.** Add two nullable columns to `sales`, `expenses`, `products`, `customers`:
`source text not null default 'app' check (source in ('app','import'))` and `import_batch_id uuid`.
Reports can then include or separate imported history, and a bad import can be removed by batch.

**5.2 Import history.** New table `import_batches`: `id, business_id, kind (sales|expenses|products|customers|inventory), file_name, file_size, file_hash, status (previewed|importing|completed|failed|undone), rows_total, rows_imported, rows_skipped, rows_with_errors, error_report jsonb, created_by, created_at, completed_at`. RLS: members read; owner/admin/manager insert and update their business only.

**5.3 Duplicate prevention.**
- Whole file: `file_hash` compared with earlier batches, warns "this file was already imported on …".
- Row level: `import_hash` column (hash of date + amount + description + customer/vendor + a row occurrence number) with a unique index per business, so repeating an import cannot create the same rows twice, and two genuinely identical rows in one file are both kept.
- Products by SKU or name; customers by phone, email, then name; categories by name (all already partially enforced).
- The preview marks likely duplicates; the owner chooses skip or import anyway.

**5.4 Reading the file.** Parse in the **browser** (read-only File API with an .xlsx/CSV parser library), so the original file stays on the user's computer, is never modified, and is not uploaded unless the owner decides to keep a copy for audit (decision D5). Dates, currency symbols and thousands separators are normalized in the browser; the owner confirms the date format (DD/MM vs MM/DD is ambiguous). The server validates everything again; it never trusts the browser's validation.

**5.5 Safe, scalable writing.** Rows go to the server in chunks (about 500) through `SECURITY DEFINER` functions. Each chunk is one database transaction: it fully succeeds or fully rolls back. The batch row tracks progress, so a failed run can be resumed or undone. **Undo** = delete every row with that `import_batch_id` (only owner/admin/manager). Initial limit suggestion: 50,000 rows or 20 MB per file.

**5.6 Order and references.** Import order: categories → products/services → customers → sales (with payments) / expenses. Sales rows refer to customers and products by name/SKU, matched inside the same business; unmatched names are reported, or created as customers/custom items by the owner's choice.

**5.7 Google Sheets.** Requires Google OAuth and the Sheets API (new external dependency and secrets handling). Not planned for the first version; the owner can download the sheet as .xlsx/CSV and use the same flow.

## 6. Prerequisites in the existing roadmap
1. Lists with pagination / server-side filtering (deferred scalability item).
2. Business switching and role handling stable (Phase 0 items).
3. Phase 0.5 inventory module before importing inventory.
4. Phase 0.3 reports finished, so imported history shows up correctly.

## 7. Decisions
The project owner asked that these follow the approach of established accounting tools (QuickBooks, Xero). Their help pages could
not be read in full when this was written, so no exact limits of those products are quoted; the choices below follow how such tools
generally work (setup-time import, download-a-template, column mapping, preview with row-level errors, admin-only import,
skip-or-fix invalid rows) and are recorded as the working defaults. They can be changed on request.

| # | Question | Decision (working default) |
|---|---|---|
| D2 | First scope | One record type per import, in dependency order: **products & services, customers, expenses, sales**. Inventory only after Phase 0.5. |
| D3 | Historical cost on imported sales | Cost is **left blank by default** (honest: the real cost then is unknown). Optional tick box "estimate cost from the product's current cost price", off by default and labeled as an estimate. |
| D4 | Who may import | **Owner, admin and manager** only. Staff cannot. |
| D5 | Keep a copy of the uploaded file | **No.** The file is read in the browser and never uploaded. Only the file name, size and a fingerprint (hash) go into the import history. |
| D6 | First-version limits | **.xlsx and .csv, up to 10 MB and 20,000 rows per file**, imported in chunks of about 500 rows. Raise later if needed. |
| D7 | Bad rows | Rows with errors are **skipped and listed** (downloadable error file with the reason per row); good rows still import. Each chunk is all-or-nothing. |
| D8 | Templates | Provide a **downloadable template** per record type, plus column mapping for files that do not follow it. |
| D1 | Which roadmap phase | **Decided by the project owner: after Phase 0.5** (Phase 0.5 inventory module and list pagination come first). |
