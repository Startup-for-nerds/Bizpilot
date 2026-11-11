export type Role = "owner" | "admin" | "manager" | "staff";

/** Optional feature modules a business has switched on (Phase 0.5). Keys: see lib/modules.ts. */
export type Business = { id: string; name: string; industry: string; modules?: Record<string, boolean> };

export type PaymentStatus = "unpaid" | "partial" | "paid";

/** `amount` is the sale TOTAL (revenue). `amount_paid` is cash received so far. */
export type Sale = {
  id: string;
  description: string;
  amount: number;
  subtotal: number;
  discount_amount: number;
  amount_paid: number;
  payment_status: PaymentStatus;
  customer_id: string | null;
  staff_id?: string | null; // who did the work (Services module)
  project_id?: string | null; // project this was billed on (Projects module)
  sale_date: string; // YYYY-MM-DD
  payment_method?: string | null;
  notes?: string | null;
  created_at: string;
};

export type SaleItem = {
  id: string;
  sale_id: string;
  product_id: string | null;
  item_name: string;
  item_type: "product" | "service" | "custom";
  quantity: number;
  unit_price: number;
  unit_cost: number | null;
  discount_amount: number;
  line_total: number;
};

export type SalePayment = {
  id: string;
  sale_id: string;
  amount: number;
  method: string;
  paid_at: string;
};

export type Expense = {
  id: string;
  description: string;
  amount: number;
  expense_date: string; // YYYY-MM-DD
  payment_method: string;
  vendor: string | null;
  notes: string | null;
  category_id: string | null;
  category?: string | null; // legacy text column, only a fallback
  recurrence: "none" | "weekly" | "monthly" | "quarterly" | "yearly";
  next_due_date: string | null;
  project_id?: string | null;
  created_at: string;
};

export type Attachment = {
  id: string;
  sale_id: string | null;
  expense_id: string | null;
  file_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

export type Category = {
  id: string;
  kind: "product" | "expense";
  name: string;
  created_at: string;
};

export type Product = {
  id: string;
  category_id: string | null;
  item_type: "product" | "service";
  name: string;
  description: string | null;
  sku: string | null;
  unit: string;
  /** Usual length of a service in minutes (migration 017). */
  default_duration_minutes?: number | null;
  selling_price: number;
  cost_price: number | null;
  is_active: boolean;
  /** Inventory module (migration 012). Absent before the migration is run. */
  /** Menu module (migration 014). */
  is_dish?: boolean;
  recipe_yield?: number;
  track_stock?: boolean;
  stock_qty?: number;
  reorder_level?: number;
  created_at: string;
};

export type Supplier = {
  id: string; name: string; contact_person: string | null; phone: string | null; email: string | null;
  address: string | null; notes: string | null; is_active: boolean; created_at: string;
};

export type Purchase = {
  id: string; supplier_id: string | null; purchase_date: string; reference: string | null; description: string;
  amount: number; amount_paid: number; payment_status: PaymentStatus; notes: string | null; created_at: string;
};
export type PurchaseItem = { id: string; purchase_id: string; product_id: string | null; item_name: string; quantity: number; unit_cost: number; line_total: number };
export type PurchasePayment = { id: string; purchase_id: string; amount: number; method: string; paid_at: string };

/** quantity is always in the ingredient's stock unit; input_* remember what was typed (e.g. 2 cup). */
export type RecipeLine = { id: string; product_id: string; ingredient_id: string; quantity: number; input_quantity?: number | null; input_unit?: string | null; created_at: string };
export type UnitConversion = { id: string; product_id: string; unit: string; factor: number };

export type StockMovementType = "stock_in" | "sale" | "sale_return" | "adjustment" | "damaged" | "recipe_use";
export type StockMovement = {
  id: string; product_id: string; movement_type: StockMovementType; quantity: number; balance_after: number;
  unit_cost: number | null; supplier_id: string | null; sale_id: string | null; movement_date: string; note: string | null; created_at: string;
};

export type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
};

/** Phase 0.5 step 4 (Service providers). Staff do not need a login. */
export type EmploymentStatus = "active" | "on_leave" | "resigned" | "terminated";
/** Employees (migration 017). `active` follows `status` automatically; only active people can be picked for new work. */
export type StaffMember = { id: string; name: string; title: string | null; phone: string | null; active: boolean; user_id?: string | null; status: EmploymentStatus; end_date: string | null; created_at: string };
/** Private details, visible to owner/admin/manager only. One row per employee. */
export type EmployeeDetail = { id: string; staff_id: string; email: string | null; address: string | null; emergency_name: string | null; emergency_phone: string | null; hire_date: string | null; end_reason: string | null; notes: string | null; commission_rate?: number };
/** A service's own commission rate (percent); overrides the employee's default for that service. Managers only. */
export type ServiceCommission = { id: string; product_id: string; commission_rate: number };
export type AppointmentStatus = "booked" | "in_progress" | "done" | "cancelled";
export type Appointment = {
  id: string; customer_id: string | null; staff_id: string | null; product_id: string | null;
  service_name: string; price: number; starts_at: string; duration_minutes: number;
  status: AppointmentStatus; notes: string | null; sale_id: string | null; created_at: string;
};

/** Phase 0.5 step 5 (Agencies & professional services). */
export type ProjectStatus = "planned" | "active" | "on_hold" | "completed" | "cancelled";
export type Project = { id: string; customer_id: string | null; name: string; description: string | null; status: ProjectStatus; start_date: string | null; due_date: string | null; budget: number; notes: string | null; created_at: string };

/** Phase 0.5 build C: several employees per appointment, and confidential evaluations. */
export type AppointmentStaff = { id: string; appointment_id: string; staff_id: string; share_percent: number };
/** Build D1: who shares the credit for a sale (copied from the appointment). Sales without rows credit sales.staff_id 100%. */
export type SaleStaff = { id: string; sale_id: string; staff_id: string; share_percent: number };
export type AccessLogEntry = { id: string; evaluation_id: string | null; evaluation_title: string | null; customer_id: string | null; share_id: string | null; actor_label: string | null; action: string; detail: string | null; ip: string | null; created_at: string };
export type TeamMember = { user_id: string; email: string; role: Role; joined_at: string; staff_id: string | null; staff_name: string | null };
export type BusinessInvite = { id: string; role: Exclude<Role, "owner">; staff_id: string | null; email: string | null; label: string | null; expires_at: string; revoked_at: string | null; accepted_at: string | null; created_at: string };
export type Evaluation = {
  id: string; customer_id: string; appointment_id: string | null; title: string; evaluation_date: string; summary: string | null;
  file_path: string | null; file_name: string | null; mime_type: string | null; size_bytes: number | null; author_id: string; created_at: string;
};
export type EvaluationShare = { id: string; evaluation_id: string; label: string | null; expires_at: string; revoked_at: string | null; locked_at?: string | null; failed_attempts?: number; opened_count: number; last_opened_at: string | null; created_at: string };
