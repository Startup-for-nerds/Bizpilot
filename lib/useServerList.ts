"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Rows per page on every list screen. */
export const PAGE_SIZE = 10;

/** One page from a search_* database function (migration 024). Totals and extras arrive with the first page only. */
export type SearchPage<T> = { rows: T[]; next: unknown | null; total?: number | null; amount?: number | null } & Record<string, unknown>;

/**
 * "loading": the first load (skeleton). "searching": the search or filters changed (the search loader, in the list only).
 * "paging": another page is on its way (skeleton rows, in the list only). "ready": rows are current. "error": it failed.
 */
export type ListStatus = "loading" | "searching" | "paging" | "ready" | "error";

export type ServerList<T> = {
  /** The rows of the current page. */
  rows: T[];
  status: ListStatus;
  error: string | null;
  /** Matches across all pages. */
  total: number | null;
  /** Sum of the matching amounts (sales, expenses, purchases), across all pages; null in demo mode. */
  amount: number | null;
  /** Extra figures the function returns with the first page (e.g. owed, upcoming, former). */
  extra: Record<string, unknown>;
  page: number;
  pageCount: number;
  canPrev: boolean;
  canNext: boolean;
  prev: () => void;
  next: () => void;
  retry: () => void;
};

type Options<T> = {
  /** Everything the search depends on, serialised (search text, filters, business). A change goes back to page 1. */
  query: string;
  /** Goes up when the underlying records change (after a save or delete): refresh the current page quietly. */
  version: number;
  /** Connected mode: fetch pages from the database. Demo mode: page through `demoRows` (filtered in memory by the screen). */
  remote: boolean;
  /** Fetch one page. `after` is the cursor returned with the previous page (null for page 1). Include p_limit: PAGE_SIZE. */
  fetchPage: (after: unknown | null) => Promise<{ data?: SearchPage<T>; error?: string | null }>;
  demoRows: T[];
  /** Wait after the last keystroke before searching (Performance.md §3.3: 250 ms). */
  debounceMs?: number;
};

/**
 * Server-side list: search, filters and totals run in the database (Performance.md §2.4), ten rows a page.
 * Paging uses the cursor each page returns, so page 40 is as quick as page 1. Outdated answers are dropped.
 */
export function useServerList<T>({ query, version, remote, fetchPage, demoRows, debounceMs = 250 }: Options<T>): ServerList<T> {
  const [rows, setRows] = useState<T[]>([]);
  const [status, setStatus] = useState<ListStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [page, setPage] = useState(1);
  /** cursors[i] fetches page i + 1; cursors[0] is null (page 1). */
  const [cursors, setCursors] = useState<unknown[]>([null]);
  const [hasNext, setHasNext] = useState(false);
  const reqId = useRef(0);
  const loaded = useRef(false);
  const lastQuery = useRef<string | null>(null);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const pageRef = useRef(page); pageRef.current = page;
  const cursorsRef = useRef(cursors); cursorsRef.current = cursors;

  /** Put one fetched page on screen. Totals and extras arrive with page 1 only. */
  const apply = useCallback((pageNo: number, r: { data?: SearchPage<T>; error?: string | null }) => {
    if (r.error || !r.data) { setError(r.error ?? "Could not load this list."); setStatus("error"); return; }
    const { rows: list, next: nx, total: t, amount: a, ...rest } = r.data;
    setRows(list);
    setHasNext(nx != null);
    setCursors((c) => { const copy = c.slice(0, pageNo); copy[pageNo] = nx ?? null; return copy; });
    setPage(pageNo);
    if (pageNo === 1) { setTotal(t ?? null); setAmount(a ?? null); setExtra(rest); }
    setError(null); setStatus("ready"); loaded.current = true;
  }, []);

  const load = useCallback(async (id: number, pageNo: number, cursor: unknown | null) => {
    const r = await fetchRef.current(cursor);
    if (id !== reqId.current) return; // a newer request replaced this one
    apply(pageNo, r);
  }, [apply]);

  /** After a save or delete: refresh the page on screen. Past page 1, page 1 is fetched alongside for the totals,
   *  and if the page on screen is now empty (its last row was deleted) the list steps back one page. */
  const refresh = useCallback(async (id: number) => {
    const pageNo = pageRef.current, cursor = cursorsRef.current[pageNo - 1];
    if (pageNo === 1 || cursor == null) return load(id, 1, null);
    const [first, cur] = await Promise.all([fetchRef.current(null), fetchRef.current(cursor)]);
    if (id !== reqId.current) return;
    if (first.error || !first.data) return apply(1, first);
    const { total: t, amount: a, ...rest } = first.data;
    setTotal(t ?? null); setAmount(a ?? null); setExtra(Object.fromEntries(Object.entries(rest).filter(([k]) => k !== "rows" && k !== "next")));
    if (cur.data && cur.data.rows.length === 0) {
      if (pageNo - 1 === 1) return apply(1, first);
      return load(id, pageNo - 1, cursorsRef.current[pageNo - 2]);
    }
    apply(pageNo, cur);
  }, [apply, load]);

  // A new search or filter: back to page 1. Show the loader in the list right away; ask once typing pauses.
  useEffect(() => {
    const changed = lastQuery.current !== null && lastQuery.current !== query;
    lastQuery.current = query;
    const id = ++reqId.current;
    setPage(1);
    if (!remote) {
      if (!changed) { setStatus("ready"); loaded.current = true; return; }
      setStatus("searching");
      const t = setTimeout(() => { if (id === reqId.current) setStatus("ready"); }, debounceMs);
      return () => clearTimeout(t);
    }
    setStatus(loaded.current ? "searching" : "loading");
    const t = setTimeout(() => { load(id, 1, null); }, loaded.current ? debounceMs : 0);
    return () => clearTimeout(t);
  }, [query, remote, debounceMs, load]);

  // The records changed (a save or delete): refresh the page on screen quietly, keeping its rows until the answer arrives.
  const seenVersion = useRef(version);
  useEffect(() => {
    if (version === seenVersion.current) return;
    seenVersion.current = version;
    if (!remote || !loaded.current) return;
    refresh(++reqId.current);
  }, [version, remote, refresh]);

  const pageCountRemote = total != null ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : page + (hasNext ? 1 : 0);
  const goTo = useCallback((pageNo: number) => {
    if (!remote) { setPage(pageNo); return; }
    const cursor = cursors[pageNo - 1];
    if (pageNo > 1 && cursor == null) return;
    setStatus("paging");
    load(++reqId.current, pageNo, cursor);
  }, [remote, cursors, load]);

  const retry = useCallback(() => {
    if (!remote) return;
    setStatus(loaded.current ? "searching" : "loading");
    load(++reqId.current, 1, null);
  }, [remote, load]);

  if (!remote) {
    const count = Math.max(1, Math.ceil(demoRows.length / PAGE_SIZE));
    const p = Math.min(page, count);
    return {
      rows: demoRows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), status, error: null, total: demoRows.length, amount: null, extra: {},
      page: p, pageCount: count, canPrev: p > 1, canNext: p < count, prev: () => setPage(Math.max(1, p - 1)), next: () => setPage(Math.min(count, p + 1)), retry,
    };
  }
  return {
    rows, status, error, total, amount, extra, page, pageCount: pageCountRemote,
    canPrev: page > 1 && status === "ready", canNext: hasNext && status === "ready", prev: () => goTo(page - 1), next: () => goTo(page + 1), retry,
  };
}
