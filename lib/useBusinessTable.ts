"use client";

import { uid } from "./uid";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { explain } from "./errors";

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
  /** Set false to skip loading (a module that is switched off, or a screen not opened yet). Demo data ignores it. */
  enabled?: boolean;
  /** Re-download the whole table after each change. Needed only when a database trigger changes OTHER rows of the same table. */
  refetch?: boolean;
  /** Columns to load (default all). Needed for tables where some columns are not readable, e.g. secrets. */
  columns?: string;
};

/**
 * Loads and mutates one business-owned table.
 * - Demo mode: operates on an in-memory copy of `seed` (nothing is persisted).
 * - Connected mode: reads/writes Supabase, always scoped by business_id (RLS enforces it server-side too).
 */
export function useBusinessTable<T extends { id: string }>(table: string, opts: Opts<T>): TableState<T> {
  const { businessId, userId, demo, orderBy = "created_at", ascending = false, columns = "*", enabled = true, refetch = false } = opts;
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
    if (!supabase || !businessId || !enabled) {
      setRows([]);
      setLoading(false);
      // Still signal "this table changed": screens that page this table in the database (migrations 030–032) refresh on it.
      if (enabled === false && businessId) bump();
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
  }, [demo, businessId, table, orderBy, ascending, columns, enabled]);

  useEffect(() => {
    if (!demo) {
      setRows([]); // never leak the previous business's rows while the next load runs
      reload();
    }
  }, [demo, businessId, reload]);

  // After a change, put the row the database returned into the list instead of downloading the table again,
  // and bump `version` so screens that page this table in the database (useServerList) refresh too.
  // shortcut: correct only while no trigger changes other rows of the same table; such a table passes refetch (products does).
  const place = (row: T) =>
    setRows((r) => [row, ...r.filter((x) => x.id !== row.id)].sort((a, b) => {
      const x = String((a as Record<string, unknown>)[orderBy] ?? ""), y = String((b as Record<string, unknown>)[orderBy] ?? "");
      return ascending ? x.localeCompare(y) : y.localeCompare(x);
    }));

  const create: TableState<T>["create"] = async (values) => {
    if (demo) {
      const row = { id: uid(), created_at: new Date().toISOString(), ...values } as unknown as T;
      setRows((r) => [row, ...r]); bump();
      return { error: null, row };
    }
    if (!supabase || !businessId || !userId) return { error: "No active business workspace." };
    const { data, error: err } = await supabase
      .from(table)
      .insert({ ...values, business_id: businessId, created_by: userId })
      .select(columns)
      .single();
    if (err) return { error: explain(err) };
    if (refetch) await reload(); else { place(data as unknown as T); bump(); }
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
      .select(columns);
    if (err) return { error: explain(err) };
    if (!data?.length) return { error: "Nothing was updated. You may not have permission." };
    if (refetch) await reload(); else { place(data[0] as unknown as T); bump(); }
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
    if (refetch) await reload(); else { setRows((r) => r.filter((x) => x.id !== id)); bump(); }
    return { error: null };
  };

  return { rows, version, loading, error, reload, create, update, remove };
}
