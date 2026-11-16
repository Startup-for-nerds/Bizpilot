import { supabase } from "./supabase";
import { explain } from "./errors";
import type { SearchPage } from "./useServerList";

/**
 * Lists that page in the database today. Sales, Expenses and Customers use migration 030 (list_sales, list_expenses,
 * list_customers). The other lists page through the rows already loaded in the workspace until a later migration
 * adds database paging for them (docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md §8.1).
 */
const ON_SERVER = { search_sales: "list_sales", search_expenses: "list_expenses", search_customers: "list_customers" } as const;

/** Does this list page in the database? When false the screen pages through rows in memory (like demo mode). */
export const onServer = (fn: SearchFn) => fn in ON_SERVER;

type ListPage = { rows: unknown[]; next_cursor: unknown | null; totals: { count?: number; amount?: number; balance?: number } | null };

/** Calls the database list function for one page and returns it in the shape the screens use. Errors come back as plain text. */
export async function searchPage<T>(fn: SearchFn, params: Record<string, unknown>, after: unknown | null): Promise<{ data?: SearchPage<T>; error?: string }> {
  if (!supabase) return { error: "Not connected." };
  const target = (ON_SERVER as Record<string, string>)[fn];
  if (!target) return { error: "This list is not available yet." };
  // list_* take "all" instead of null for "no filter", and the cursor as p_cursor.
  const args: Record<string, unknown> = { p_business_id: params.p_business_id, p_q: params.p_q ?? null, p_cursor: after ?? null, p_limit: params.p_limit ?? null };
  if (fn === "search_sales") Object.assign(args, { p_status: params.p_status ?? "all", p_from: params.p_from ?? null, p_to: params.p_to ?? null, p_customer_id: params.p_customer_id ?? null });
  if (fn === "search_expenses") Object.assign(args, { p_category: params.p_category ?? "all", p_method: params.p_method ?? "all", p_from: params.p_from ?? null, p_to: params.p_to ?? null });
  const { data, error } = await supabase.rpc(target, args);
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202") return { error: "This list needs the latest database update. Run migration 030 in the Supabase SQL Editor." };
    if (error.code === "42501") return { error: "You do not have permission to see this list." };
    return { error: explain(error) };
  }
  const page = data as ListPage;
  return { data: { rows: page.rows as T[], next: page.next_cursor ?? null, total: page.totals?.count ?? null, amount: page.totals?.amount ?? null } as SearchPage<T> };
}

export type SearchFn =
  | "search_sales" | "search_expenses" | "search_products" | "search_customers" | "search_purchases"
  | "search_suppliers" | "search_staff" | "search_projects" | "search_appointments";

/** Empty strings and "all" mean "no filter". */
export const opt = (v: string | null | undefined) => (v && v !== "all" ? v : null);
