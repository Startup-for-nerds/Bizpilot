import type { Role } from "./types";

/**
 * Per-person permissions (Build D2, migration 024; "view_costs" added in migration 027). The database enforces every one of these; this file only gives
 * the screens the names, the wording and the role templates so the menu can hide what a person cannot use.
 */
export const PERMISSION_KEYS = ["view_all_sales", "record_sales", "view_expenses", "view_reports", "view_purchases", "manage_stock", "view_pay", "manage_employees", "view_projects", "view_costs"] as const;
export type PermKey = (typeof PERMISSION_KEYS)[number];
export type Perms = Record<PermKey, boolean>;

export const PERMISSIONS: { key: PermKey; label: string; off: string }[] = [
  { key: "view_all_sales", label: "See all sales", off: "Sees only sales they recorded or are credited for." },
  { key: "record_sales", label: "Record sales and take payments", off: "Cannot record sales, complete appointments or take payments." },
  { key: "view_expenses", label: "See all expenses", off: "Sees only expenses they entered themselves." },
  { key: "view_reports", label: "See reports", off: "No Reports tab and no saved reports." },
  { key: "view_purchases", label: "Purchases and suppliers", off: "Cannot see or record supplier purchases, payments or the supplier list." },
  { key: "manage_stock", label: "Manage stock", off: "Cannot add stock, count stock or record damaged items. Selling still deducts stock." },
  { key: "view_pay", label: "See others' commissions and pay", off: "Sees only their own commission." },
  { key: "manage_employees", label: "Manage employees", off: "Can see the employee list but cannot add, edit or remove people." },
  { key: "view_projects", label: "Projects and billing", off: "No Projects tab; cannot bill a project." },
  { key: "view_costs", label: "See cost prices and profit", off: "No cost prices, stock value, dish costs or profit. Can still type a cost when adding stock or a new product, but cannot read it back." },
];

const all = (v: boolean) => Object.fromEntries(PERMISSION_KEYS.map((k) => [k, v])) as Perms;
export const ALL_PERMS: Perms = all(true);
/** What a role starts with. Mirrors perm_value() in the database. */
export function roleTemplate(role: Role | null): Perms {
  if (role === "staff") return { ...all(false), record_sales: true };
  return all(true); // owner, admin, manager
}
