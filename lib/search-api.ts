import { supabase } from "./supabase";
import { explain } from "./errors";
import type { SearchPage } from "./useServerList";

/**
 * Every list pages in the database. Sales, Expenses and Customers use migration 030; Products (and Stock on hand),
 * Suppliers, Purchases, Employees, Projects and Appointments use migration 031. The screens keep the names they were
 * written with ("search_*"); this maps each to its database function.
 */
const ON_SERVER = {
  search_sales: "list_sales", search_expenses: "list_expenses", search_customers: "list_customers",
  search_products: "list_products", search_suppliers: "list_suppliers", search_purchases: "list_purchases",
  search_staff: "list_staff", search_projects: "list_projects", search_appointments: "list_appointments",
} as const;
const MIGRATION_030 = new Set<SearchFn>(["search_sales", "search_expenses", "search_customers"]);

/** Does this list page in the database? When false the screen pages through rows in memory (like demo mode). */
export const onServer = (fn: SearchFn) => fn in ON_SERVER;

type ListPage = { rows: unknown[]; next_cursor: unknown | null; totals: ({ count?: number; amount?: number } & Record<string, unknown>) | null };

/** Calls the database list function for one page and returns it in the shape the screens use. Errors come back as plain text. */
export async function searchPage<T>(fn: SearchFn, params: Record<string, unknown>, after: unknown | null): Promise<{ data?: SearchPage<T>; error?: string }> {
  if (!supabase) return { error: "Not connected." };
  const target = ON_SERVER[fn];
  let args: Record<string, unknown> = { ...params, p_cursor: after ?? null };
  // list_sales / list_expenses (030) take "all" instead of null for "no filter".
  if (fn === "search_sales") args = { ...args, p_status: params.p_status ?? "all" };
  if (fn === "search_expenses") args = { ...args, p_category: params.p_category ?? "all", p_method: params.p_method ?? "all" };
  const { data, error } = await supabase.rpc(target, args);
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202") return { error: `This list needs the latest database update. Run migration ${MIGRATION_030.has(fn) ? "030" : "031"} in the Supabase SQL Editor.` };
    if (error.code === "42501") return { error: "You do not have permission to see this list." };
    return { error: explain(error) };
  }
  const page = data as ListPage;
  // Extra figures that come with the first page (owed, upcoming, former…) are passed on as they are.
  const { count, amount, ...extra } = page.totals ?? {};
  return { data: { ...extra, rows: page.rows as T[], next: page.next_cursor ?? null, total: count ?? null, amount: amount ?? null } as SearchPage<T> };
}

export type SearchFn =
  | "search_sales" | "search_expenses" | "search_products" | "search_customers" | "search_purchases"
  | "search_suppliers" | "search_staff" | "search_projects" | "search_appointments";

/** Empty strings and "all" mean "no filter". */
export const opt = (v: string | null | undefined) => (v && v !== "all" ? v : null);
