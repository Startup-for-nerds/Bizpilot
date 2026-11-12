import { supabase } from "./supabase";
import type { SearchPage } from "./useServerList";

/** Calls a search_* database function (migration 024) for one page. Errors come back as plain text. */
export async function searchPage<T>(fn: SearchFn, params: Record<string, unknown>, after: unknown | null): Promise<{ data?: SearchPage<T>; error?: string }> {
  if (!supabase) return { error: "Not connected." };
  const { data, error } = await supabase.rpc(fn, { ...params, p_after: after ?? null });
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202") return { error: "Search needs the latest database update. Run migration 024 in the Supabase SQL Editor." };
    if (error.code === "42501") return { error: "You do not have permission to see this list." };
    return { error: error.message };
  }
  return { data: data as SearchPage<T> };
}

export type SearchFn =
  | "search_sales" | "search_expenses" | "search_products" | "search_customers" | "search_purchases"
  | "search_suppliers" | "search_staff" | "search_projects" | "search_appointments";

/** Empty strings and "all" mean "no filter". */
export const opt = (v: string | null | undefined) => (v && v !== "all" ? v : null);
