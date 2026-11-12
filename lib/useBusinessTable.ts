"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

export type TableState<T> = {
  rows: T[];
  /** Goes up every time the rows change (load, create, update, delete), so server-side lists know to refresh. */
  version: number;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  create: (values: Record<string, unknown>) => Promise<{ error: string | null; row?: T }>;
  update: (id: string, values: Record<string, unknown>) => Promise<{ error: string | null }>;
  remove: (id: string) => Promise<{ error: string | null }>;
};

type Opts<T> = {
  businessId: string | null;
  userId: string | null;
  demo: boolean;
  seed: T[];
  orderBy?: string;
  ascending?: boolean;
  /** Columns to load (default all). Needed for tables where some columns are not readable, e.g. secrets. */
  columns?: string;
};

function explain(error: { message: string; code?: string }): string {
  if (error.code === "23505") return "That value already exists (for example a duplicate name or SKU).";
  if (error.code === "42501" || /row-level security/i.test(error.message))
    return "You do not have permission to do that.";
  if (error.code === "42P01") return "A database table is missing. Run the latest SQL migration (see README).";
  return error.message;
}

/**
 * Loads and mutates one business-owned table.
 * - Demo mode: operates on an in-memory copy of `seed` (nothing is persisted).
 * - Connected mode: reads/writes Supabase, always scoped by business_id (RLS enforces it server-side too).
 */
export function useBusinessTable<T extends { id: string }>(table: string, opts: Opts<T>): TableState<T> {
  const { businessId, userId, demo, orderBy = "created_at", ascending = false, columns = "*" } = opts;
  const seedRef = useRef(opts.seed);
  const requestId = useRef(0);
  const [rows, setRows] = useState<T[]>(demo ? opts.seed : []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);

  const reload = useCallback(async () => {
    if (demo) return;
    const id = ++requestId.current;
    if (!supabase || !businessId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from(table)
      .select(columns)
      .eq("business_id", businessId)
      .order(orderBy, { ascending })
      .limit(5000);
    if (id !== requestId.current) return; // a newer request superseded this one
    if (err) {
      setError(explain(err));
      setRows([]);
    } else setRows((data ?? []) as unknown as T[]);
    setLoading(false);
    bump();
  }, [demo, businessId, table, orderBy, ascending, columns]);

  useEffect(() => {
    if (!demo) {
      setRows([]); // never leak the previous business's rows while the next load runs
      reload();
    }
  }, [demo, businessId, reload]);

  const create: TableState<T>["create"] = async (values) => {
    if (demo) {
      const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...values } as unknown as T;
      setRows((r) => [row, ...r]); bump();
      return { error: null, row };
    }
    if (!supabase || !businessId || !userId) return { error: "No active business workspace." };
    const { data, error: err } = await supabase
      .from(table)
      .insert({ ...values, business_id: businessId, created_by: userId })
      .select()
      .single();
    if (err) return { error: explain(err) };
    await reload();
    return { error: null, row: data as unknown as T };
  };

  const update: TableState<T>["update"] = async (id, values) => {
    if (demo) {
      setRows((r) => r.map((x) => (x.id === id ? ({ ...x, ...values } as T) : x))); bump();
      return { error: null };
    }
    if (!supabase || !businessId) return { error: "No active business workspace." };
    const { data, error: err } = await supabase
      .from(table)
      .update(values)
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id");
    if (err) return { error: explain(err) };
    if (!data?.length) return { error: "Nothing was updated. You may not have permission." };
    await reload();
    return { error: null };
  };

  const remove: TableState<T>["remove"] = async (id) => {
    if (demo) {
      setRows((r) => r.filter((x) => x.id !== id)); bump();
      return { error: null };
    }
    if (!supabase || !businessId) return { error: "No active business workspace." };
    const { data, error: err } = await supabase
      .from(table)
      .delete()
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id");
    if (err) return { error: explain(err) };
    if (!data?.length) return { error: "Nothing was deleted. Only owners, admins, and managers can delete." };
    await reload();
    return { error: null };
  };

  return { rows, version, loading, error, reload, create, update, remove };
}
