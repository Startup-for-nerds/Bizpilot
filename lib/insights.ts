"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabase";
import { explain } from "./errors";
import { statsFromTotals, type ClientRow, type ProjectStats } from "./projects";
import type { StaffPerformance } from "./services";
import type { Expense, Project, Sale, StaffMember } from "./types";

/**
 * Totals worked out in the database (migration 032) instead of from every sale downloaded to the phone.
 * Each function has a twin in the screens for demo mode, which still works from the sample rows in memory.
 * Everything runs as the signed-in person, so their permission switches apply exactly as before.
 */

type R<T> = { data?: T; error?: string };
const MISSING = "This needs the latest database update. Run migration 032 in the Supabase SQL Editor.";

async function call<T>(fn: string, args: Record<string, unknown>): Promise<R<T>> {
  if (!supabase) return { error: "Not connected." };
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: error.code === "PGRST202" || error.code === "42883" ? MISSING : explain(error) };
  return { data: data as T };
}

/**
 * Loads a database total and reloads it when `deps` change. In demo mode it returns `demo()` instead and never calls
 * the database. Outdated answers (an older request finishing late) are dropped.
 */
export function useInsight<T>(opts: { enabled: boolean; isDemo: boolean; demo: () => T; load: () => Promise<R<T>>; deps: unknown[] }) {
  const { enabled, isDemo } = opts;
  const demoValue = useMemo(() => (isDemo && enabled ? opts.demo() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isDemo, enabled, ...opts.deps]);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);
  const loadRef = useRef(opts.load);
  loadRef.current = opts.load;
  const reload = useCallback(async () => {
    if (isDemo || !enabled) return;
    const id = ++req.current;
    setLoading(true);
    const r = await loadRef.current();
    if (id !== req.current) return;
    setLoading(false);
    if (r.error) { setError(r.error); return; }
    setError(null);
    setData(r.data ?? null);
  }, [isDemo, enabled]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload, ...opts.deps]);
  if (isDemo) return { data: demoValue, loading: false, error: null, reload };
  // Before the first answer the screen must show loading, not an empty state ("Project not found", zero totals).
  const waiting = enabled && data === null && error === null;
  return { data, loading: waiting || (loading && data === null), error, reload };
}

/** Services → Staff performance and "Top staff this month": same shape as lib/services.ts staffPerformance. */
export async function fetchStaffPerformance(businessId: string, from: string, to: string, staff: StaffMember[]): Promise<R<StaffPerformance[]>> {
  const r = await call<{ staff_id: string | null; jobs: number; revenue: number; collected: number; average: number }[]>(
    "staff_performance", { p_business_id: businessId, p_from: from || null, p_to: to || null });
  if (!r.data) return { error: r.error };
  const byId = new Map(staff.map((s) => [s.id, s]));
  return { data: r.data
    .map((x) => ({ staff: x.staff_id ? byId.get(x.staff_id) ?? null : null, jobs: Number(x.jobs), revenue: Number(x.revenue), collected: Number(x.collected), average: Number(x.average) }))
    .filter((x) => x.staff || x.jobs > 0) };
}

export type ProjectsOverview = { openCount: number; owed: number; top: { p: Project; s: ProjectStats }[] };
type TotalsRow = Project & { billed: number; collected: number; expenses: number; sales_count: number };
const withStats = (p: TotalsRow) => ({ p, s: statsFromTotals(p, { billed: p.billed, collected: p.collected, expenses: p.expenses, salesCount: p.sales_count }) });

/** Overview: open projects, what is still owed on them, top 4 by profit. */
export async function fetchProjectsOverview(businessId: string): Promise<R<ProjectsOverview>> {
  const r = await call<{ open_count: number; owed: number; top: TotalsRow[] }>("projects_overview", { p_business_id: businessId });
  if (!r.data) return { error: r.error };
  return { data: { openCount: Number(r.data.open_count), owed: Number(r.data.owed), top: r.data.top.map(withStats) } };
}

/** Projects → Profit by client. */
export async function fetchClientProfit(businessId: string): Promise<R<ClientRow[]>> {
  const r = await call<ClientRow[]>("client_profitability", { p_business_id: businessId });
  if (!r.data) return { error: r.error };
  return { data: r.data.map((x) => ({ ...x, projects: Number(x.projects), billed: Number(x.billed), collected: Number(x.collected), outstanding: Number(x.outstanding), expenses: Number(x.expenses), profit: Number(x.profit) })) };
}

export type ProjectActivity = {
  project: Project; stats: ProjectStats;
  sales: Pick<Sale, "id" | "sale_date" | "description" | "amount" | "amount_paid" | "payment_status" | "customer_id" | "project_id" | "created_at">[];
  expenses: Pick<Expense, "id" | "expense_date" | "description" | "amount" | "vendor" | "category_id" | "category" | "payment_method" | "project_id" | "created_at">[];
  salesCount: number; expensesCount: number;
  linkable: Pick<Sale, "id" | "sale_date" | "description" | "amount" | "created_at">[];
};

/** One project's page. Null data means the person may not see this project (or it was deleted). */
export async function fetchProjectActivity(projectId: string): Promise<R<ProjectActivity | null>> {
  const r = await call<{ project: Project; totals: { billed: number; collected: number; expenses: number; sales_count: number }; sales: ProjectActivity["sales"];
    expenses: ProjectActivity["expenses"]; expenses_count: number; linkable: ProjectActivity["linkable"] } | null>("project_activity", { p_project_id: projectId });
  if (r.error) return { error: r.error };
  if (!r.data) return { data: null };
  const t = r.data.totals;
  return { data: { project: r.data.project, stats: statsFromTotals(r.data.project, { billed: t.billed, collected: t.collected, expenses: t.expenses, salesCount: t.sales_count }),
    sales: r.data.sales, expenses: r.data.expenses, salesCount: Number(t.sales_count), expensesCount: Number(r.data.expenses_count), linkable: r.data.linkable } };
}

export type MySales = { count: number; myShare: number; owed: number; recent: Pick<Sale, "id" | "sale_date" | "description" | "amount" | "amount_paid" | "payment_status" | "customer_id" | "created_at">[] };

/** My work: the sales this person can see in the period, their share of them, and what is still owed. */
export async function fetchMySales(businessId: string, from: string, to: string): Promise<R<MySales>> {
  const r = await call<{ count: number; my_share: number; owed: number; recent: MySales["recent"] }>("my_sales_summary", { p_business_id: businessId, p_from: from, p_to: to });
  if (!r.data) return { error: r.error };
  return { data: { count: Number(r.data.count), myShare: Number(r.data.my_share), owed: Number(r.data.owed), recent: r.data.recent } };
}

export type ExportRow = { id: string; date: string; description: string; party: string; category?: string; payment_method: string; amount: number;
  amount_paid?: number; balance?: number; payment_status?: string; receipts: number };

/** Every sale or expense for the CSV export, fetched 1,000 at a time. `onProgress` gets the number fetched so far. */
export async function fetchAllForExport(businessId: string, kind: "sales" | "expenses", onProgress?: (n: number) => void): Promise<R<ExportRow[]>> {
  const all: ExportRow[] = [];
  let cursor: unknown = null;
  for (let page = 0; page < 1000; page++) {
    const r = await call<{ rows: ExportRow[]; next_cursor: unknown | null }>("export_activity", { p_business_id: businessId, p_kind: kind, p_cursor: cursor, p_limit: 1000 });
    if (!r.data) return { error: r.error };
    all.push(...r.data.rows);
    onProgress?.(all.length);
    cursor = r.data.next_cursor;
    if (!cursor) break;
  }
  return { data: all };
}
