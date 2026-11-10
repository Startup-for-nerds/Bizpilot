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
  selling_price: number;
  cost_price: number | null;
  is_active: boolean;
  /** Inventory module (migration 012). Absent before the migration is run. */
  track_stock?: boolean;
  stock_qty?: number;
  reorder_level?: number;
  created_at: string;
};

export type Supplier = {
  id: string; name: string; contact_person: string | null; phone: string | null; email: string | null;
  address: string | null; notes: string | null; is_active: boolean; created_at: string;
};

export type StockMovementType = "stock_in" | "sale" | "sale_return" | "adjustment" | "damaged";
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
