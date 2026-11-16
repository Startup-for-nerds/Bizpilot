"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Category, Customer, Expense, Sale } from "./types";
import { amountMatches } from "./search";
import { expenseCategory } from "./expenses";
import { round2, toNumber } from "./format";

/**
 * Paging for long lists (migration 030). Sales, Expenses and Customers ask the database for one page at a time
 * ("the next 50 after this row"), with search, filters and totals done by the database over the whole filtered set.
 * The same filter rules are written here once more for demo mode and for a database that has not run 030 yet.
 */
export const PAGE_SIZE = 50;

export type Page<T, Tot> = { rows: T[]; next_cursor: unknown | null; totals: Tot | null };
export type PageResult<T, Tot> = { error: string | null; data?: Page<T, Tot> };

export type SalesFilter = { q: string; status: string; from: string; to: string; customerId?: string | null };
export type SalesTotals = { count: number; amount: number; balance: number };
export type ExpenseFilter = { q: string; category: string; method: string; from: string; to: string };
export type ExpenseTotals = { count: number; amount: number };
export type CustomerWithStats = Customer & { sales_count: number; spent: number; owed: number };
export type CustomerTotals = { count: number };

/** Rule shared with list_sales(): text in the description or customer name, or an amount (total, paid or balance). */
export function filterSales(rows: Sale[], f: SalesFilter, customerName: (id: string | null) => string | null): Sale[] {
  const term = f.q.trim().toLowerCase();
  return rows
    .filter((s) =>
      (f.status === "all" || (f.status === "owing" ? s.payment_status !== "paid" : s.payment_status === f.status)) &&
      (!f.from || s.sale_date >= f.from) && (!f.to || s.sale_date <= f.to) &&
      (!f.customerId || s.customer_id === f.customerId) &&
      (!term || s.description.toLowerCase().includes(term) || (customerName(s.customer_id) ?? "").toLowerCase().includes(term) ||
        amountMatches(term, [s.amount, s.amount_paid, round2(toNumber(s.amount) - toNumber(s.amount_paid))])))
    .sort((a, b) => b.sale_date.localeCompare(a.sale_date) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

/** Rule shared with list_expenses(). */
export function filterExpenses(rows: Expense[], f: ExpenseFilter, categories: Category[]): Expense[] {
  const term = f.q.trim().toLowerCase();
  return rows
    .filter((e) =>
      (f.category === "all" || (f.category === "none" ? !e.category_id && !e.category?.trim() : e.category_id === f.category)) &&
      (f.method === "all" || e.payment_method === f.method) &&
      (!f.from || e.expense_date >= f.from) && (!f.to || e.expense_date <= f.to) &&
      (!term || [e.description, e.vendor, e.notes, expenseCategory(e, categories)].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, [e.amount])))
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

/** Rule shared with list_customers(): name, email, phone, address or notes; figures from the sales the person may see. */
export function filterCustomers(rows: Customer[], q: string, sales: Sale[]): CustomerWithStats[] {
  const term = q.trim().toLowerCase();
  const stats = new Map<string, { n: number; spent: number; owed: number }>();
  for (const s of sales) {
    if (!s.customer_id) continue;
    const e = stats.get(s.customer_id) ?? { n: 0, spent: 0, owed: 0 };
    e.n += 1; e.spent += toNumber(s.amount); e.owed += toNumber(s.amount) - toNumber(s.amount_paid);
    stats.set(s.customer_id, e);
  }
  return rows
    .filter((c) => !term || [c.name, c.email, c.phone, c.address, c.notes].some((v) => v?.toLowerCase().includes(term)))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id))
    .map((c) => { const s = stats.get(c.id); return { ...c, sales_count: s?.n ?? 0, spent: round2(s?.spent ?? 0), owed: round2(s?.owed ?? 0) }; });
}

/** One page out of a list that is already in memory (demo mode, or the database has not run migration 030 yet). */
export function localPage<T, Tot>(all: T[], cursor: unknown | null, totals: (all: T[]) => Tot, size = PAGE_SIZE): Page<T, Tot> {
  const start = typeof cursor === "number" ? cursor : 0;
  const rows = all.slice(start, start + size);
  return { rows, next_cursor: start + size < all.length ? start + size : null, totals: start === 0 ? totals(all) : null };
}

/**
 * A list that loads one page at a time. It starts over (first page) when the filters change (after a short pause while
 * typing) or when `version` changes (something was added, edited or deleted). `loadMore` adds the next page.
 */
export function usePagedList<T, F, Tot>(fetchPage: (f: F, cursor: unknown | null) => Promise<PageResult<T, Tot>>, filters: F, version: number, enabled = true, debounceMs = 300) {
  const [rows, setRows] = useState<T[]>([]);
  const [totals, setTotals] = useState<Tot | null>(null);
  const [cursor, setCursor] = useState<unknown | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(filters);
  const req = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const first = useRef(true);

  const loadFirst = useCallback(async () => {
    const n = ++req.current;
    setLoading(true); setError(null);
    const r = await fetchRef.current(JSON.parse(key) as F, null);
    if (n !== req.current) return; // a newer request replaced this one
    if (r.error || !r.data) { setError(r.error ?? "Could not load the list."); setLoading(false); return; }
    setRows(r.data.rows); setTotals(r.data.totals); setCursor(r.data.next_cursor); setLoading(false);
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    // Typing in the search box waits a moment; the first load and saved changes reload at once.
    const wait = first.current ? 0 : debounceMs;
    first.current = false;
    const t = setTimeout(loadFirst, wait);
    return () => clearTimeout(t);
  }, [loadFirst, version, enabled, debounceMs]);

  const loadMore = useCallback(async () => {
    if (cursor == null || loadingMore) return;
    const n = req.current;
    setLoadingMore(true);
    const r = await fetchRef.current(JSON.parse(key) as F, cursor);
    setLoadingMore(false);
    if (n !== req.current) return;
    if (r.error || !r.data) { setError(r.error ?? "Could not load more."); return; }
    setRows((x) => [...x, ...r.data!.rows]); setCursor(r.data.next_cursor);
  }, [cursor, loadingMore, key]);

  return { rows, totals, loading, loadingMore, error, hasMore: cursor != null, loadMore, reload: loadFirst };
}
