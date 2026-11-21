"use client";

import { supabase } from "./supabase";
import { explain } from "./errors";
import type { Product, Sale } from "./types";

/**
 * Stage 2 analytics: projected sales and days of stock left (migrations 033, 034 and 037).
 *
 * The thinking lives in the database, not here. The screen's job is to say plainly what the answer means and, just as
 * often, that there is no answer yet. Decision D-04: a forecast built on thin history is worse than no forecast,
 * because one bad reorder suggestion loses a customer for good. So every shape below has a way to say "not yet" and
 * the screen must show it as information, not as an error or an empty screen.
 *
 * Each loader has a demo twin that works from the sample rows in memory, so demo mode keeps working with no database.
 * The twins follow the same rules as the SQL; where they differ they say so.
 */

type R<T> = { data?: T; error?: string };

const MISSING = "This needs the latest database update. Run migration 037 in the Supabase SQL Editor.";

async function call<T>(fn: string, args: Record<string, unknown>): Promise<R<T>> {
  if (!supabase) return { error: "Not connected." };
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: error.code === "PGRST202" || error.code === "42883" ? MISSING : explain(error) };
  return { data: data as T };
}

/* ------------------------------------------------------------------ */
/* Projected sales                                                     */
/* ------------------------------------------------------------------ */

/** Why a day has no number. The screen says each of these differently; they do not mean the same thing. */
export type DayBasis = "ok" | "closed" | "too_few_selling_days" | "too_few_weeks";

export type ForecastDay = {
  date: string;
  weekday: number;              // 1 = Monday .. 7 = Sunday
  projected: number | null;     // null unless basis is 'ok' or 'closed'
  low: number | null;
  high: number | null;
  basis: DayBasis;
  weeks_seen: number;           // how many of that weekday are in the window
  days_with_sales: number;      // how many of those actually sold something
};

export type Forecast = {
  enough_data: boolean;
  reason: "no_sales" | "not_enough_history" | null;
  as_of: string;
  history_days: number;
  needs_days: number;
  days_to_go?: number;
  from?: string;
  to?: string;                  // the last COMPLETE day, i.e. yesterday
  trend?: number;               // 0.7 to 1.3; 1 means steady
  days: ForecastDay[];
  total?: number;
  days_counted?: number;
  days_asked?: number;
  daily_average?: number;
  month_actual_so_far?: number;
  month_projected_rest?: number;
  month_total?: number;
  usually_within_percent?: number | null;   // null until there is enough history to check honestly
};

export async function fetchForecast(businessId: string, days = 14, today?: string): Promise<R<Forecast>> {
  return call<Forecast>("sales_forecast", { p_business_id: businessId, p_days: days, p_today: today ?? null });
}

/* ------------------------------------------------------------------ */
/* Days of stock left                                                  */
/* ------------------------------------------------------------------ */

/**
 * Four states, because "no number" meant four different things and the screen could not tell them apart:
 *   ok               a real figure: days left and a run-out date
 *   out_now          stock is zero or below. There is no run-out date, because it has already happened
 *   not_selling      sold before, but not once in the last 4 weeks. This is dead stock, NOT a new item
 *   not_enough_data  genuinely new: under 14 days since its first sale
 */
export type StockStatus = "ok" | "out_now" | "not_selling" | "not_enough_data";

export type StockItem = {
  product_id: string;
  name: string;
  unit: string | null;
  stock_qty: number;
  reorder_level: number | null;
  daily_use: number | null;     // set whenever there is enough history, including for an item that has run out
  days_left: number | null;
  runout_date: string | null;
  days_of_data: number;
  status: StockStatus;
  below_reorder_level: boolean;
};

export type StockRunout = {
  as_of: string;
  counted_to: string;
  window_days: number;
  needs_days: number;
  counted: number;              // these four count EVERY tracked item, not just the ones returned
  out_of_stock: number;
  not_selling: number;
  still_gathering: number;
  items: StockItem[];
};

export async function fetchStockRunout(businessId: string, limit = 50, today?: string): Promise<R<StockRunout>> {
  return call<StockRunout>("stock_runout", { p_business_id: businessId, p_limit: limit, p_today: today ?? null });
}

/* ------------------------------------------------------------------ */
/* Demo twins                                                          */
/* ------------------------------------------------------------------ */

const MIN_HISTORY = 28;   // D-04
const MIN_WEEKDAY = 3;    // D-04
const MIN_SELLING = 3;    // D-16
const WINDOW = 56;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** 1 = Monday .. 7 = Sunday, matching Postgres isodow. */
const isoDow = (d: Date) => ((d.getDay() + 6) % 7) + 1;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * The same method as sales_forecast, over the sample rows: daily totals for the last 8 complete days-of-week, the
 * median per weekday, and the same three gates. The trend factor is left at 1 here; the demo data is flat, and a
 * second approximation of it would only drift from the SQL without telling anyone anything.
 */
export function demoForecast(sales: Sale[], days = 14, now = new Date()): Forecast {
  const today = new Date(iso(now));
  const end = addDays(today, -1);                       // yesterday: today is a part-day
  const dates = sales.map((s) => s.sale_date).filter(Boolean).sort();
  const asOf = iso(today);
  if (!dates.length || dates[0] > iso(end)) {
    return { enough_data: false, reason: "no_sales", as_of: asOf, history_days: 0, needs_days: MIN_HISTORY, days: [] };
  }
  const first = new Date(dates[0]);
  const from = new Date(Math.max(first.getTime(), addDays(end, -(WINDOW - 1)).getTime()));
  const historyDays = Math.round((end.getTime() - from.getTime()) / 86400000) + 1;
  if (historyDays < MIN_HISTORY) {
    return { enough_data: false, reason: "not_enough_history", as_of: asOf, history_days: historyDays,
             needs_days: MIN_HISTORY, days_to_go: MIN_HISTORY - historyDays, from: iso(from), to: iso(end), days: [] };
  }

  // Every date in the window, with that day's takings. A quiet day counts as zero, so it is not hidden by averaging
  // only the days that sold.
  const byDate = new Map<string, number>();
  for (let d = new Date(from); d <= end; d = addDays(d, 1)) byDate.set(iso(d), 0);
  for (const s of sales) {
    if (byDate.has(s.sale_date)) byDate.set(s.sale_date, (byDate.get(s.sale_date) ?? 0) + Number(s.amount ?? 0));
  }
  const perDow = new Map<number, number[]>();
  for (const [date, total] of byDate) {
    const w = isoDow(new Date(date));
    perDow.set(w, [...(perDow.get(w) ?? []), total]);
  }

  const out: ForecastDay[] = [];
  let total = 0, counted = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    const w = isoDow(day);
    const vals = perDow.get(w) ?? [];
    const sold = vals.filter((v) => v > 0).length;
    const basis: DayBasis = vals.length < MIN_WEEKDAY ? "too_few_weeks"
      : sold === 0 ? "closed"
      : sold < MIN_SELLING ? "too_few_selling_days"
      : "ok";
    const mid = basis === "ok" ? Math.round(median(vals) * 100) / 100 : null;
    if (basis === "ok" && mid !== null) { total += mid; counted++; } else if (basis === "closed") counted++;
    out.push({
      date: iso(day), weekday: w,
      projected: basis === "ok" ? mid : basis === "closed" ? 0 : null,
      low: basis === "ok" ? Math.min(...vals) : null,
      high: basis === "ok" ? Math.max(...vals) : null,
      basis, weeks_seen: vals.length, days_with_sales: sold,
    });
  }

  const monthStart = iso(new Date(today.getFullYear(), today.getMonth(), 1));
  const monthActual = sales.filter((s) => s.sale_date >= monthStart && s.sale_date <= asOf)
                           .reduce((n, s) => n + Number(s.amount ?? 0), 0);

  // The rest of this month, from the same weekday medians. Without this the screen shows the month total equal to
  // the month so far, with "plus PHP 0.00 still to come", which reads as though the shop were closing for the month.
  const lastOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  let monthRest = 0;
  for (let d = addDays(today, 1); d <= lastOfMonth; d = addDays(d, 1)) {
    const vals = perDow.get(isoDow(d)) ?? [];
    if (vals.filter((v) => v > 0).length >= MIN_SELLING) monthRest += median(vals);
  }

  return {
    enough_data: true, reason: null, as_of: asOf, history_days: historyDays, needs_days: MIN_HISTORY,
    from: iso(from), to: iso(end), trend: 1, days: out,
    total: Math.round(total * 100) / 100, days_counted: counted, days_asked: days,
    daily_average: counted ? Math.round((total / counted) * 100) / 100 : 0,
    month_actual_so_far: Math.round(monthActual * 100) / 100,
    month_projected_rest: Math.round(monthRest * 100) / 100,
    month_total: Math.round((monthActual + monthRest) * 100) / 100,
    usually_within_percent: null,   // the demo data is too short to check honestly, so it claims nothing
  };
}

/**
 * The demo twin for days of stock left. Demo mode has no stock movements, so usage is read from the sample sales
 * instead; the result is the same shape and the same four statuses. The real function reads stock_movements, which
 * also covers a dish's ingredients and returns - neither of which the sample data has.
 */
export function demoStockRunout(products: Product[], sales: Sale[], now = new Date()): StockRunout {
  const today = new Date(iso(now));
  const end = addDays(today, -1);
  const from = addDays(end, -27);
  const tracked = products.filter((p) => p.is_active && p.track_stock);

  // Demo sales carry no line items, so usage is shared out evenly across tracked items by value. It only has to be
  // believable enough to show the screen working.
  const windowSales = sales.filter((s) => s.sale_date >= iso(from) && s.sale_date <= iso(end));
  const perItemPerDay = tracked.length && windowSales.length
    ? Math.max(1, Math.round(windowSales.length / tracked.length / 4)) : 0;
  const firstSale = windowSales.map((s) => s.sale_date).sort()[0];
  const daysOfData = firstSale ? Math.round((end.getTime() - new Date(firstSale).getTime()) / 86400000) + 1 : 0;

  const items: StockItem[] = tracked.map((p) => {
    const qty = Number(p.stock_qty ?? 0);
    const use = perItemPerDay > 0 && daysOfData >= 14 ? perItemPerDay : null;
    const status: StockStatus = qty <= 0 ? "out_now" : use === null ? "not_enough_data" : "ok";
    const daysLeft = status === "ok" && use ? Math.floor(qty / use) : status === "out_now" ? 0 : null;
    return {
      product_id: p.id, name: p.name, unit: p.unit ?? null, stock_qty: qty,
      reorder_level: p.reorder_level == null ? null : Number(p.reorder_level),
      daily_use: use,
      days_left: daysLeft,
      runout_date: status === "ok" && daysLeft !== null ? iso(addDays(today, daysLeft)) : null,
      days_of_data: daysOfData, status,
      below_reorder_level: p.reorder_level != null && qty <= Number(p.reorder_level),
    };
  }).sort((a, b) => {
    const rank = (s: StockStatus) => (s === "ok" ? 0 : s === "out_now" ? 1 : s === "not_selling" ? 2 : 3);
    return rank(a.status) - rank(b.status)
      || (a.days_left ?? Infinity) - (b.days_left ?? Infinity)
      || a.name.localeCompare(b.name);
  });

  const count = (s: StockStatus) => items.filter((i) => i.status === s).length;
  return {
    as_of: iso(today), counted_to: iso(end), window_days: 28, needs_days: 14,
    counted: count("ok"), out_of_stock: count("out_now"),
    not_selling: count("not_selling"), still_gathering: count("not_enough_data"),
    items,
  };
}

/* ------------------------------------------------------------------ */
/* Words for the screen                                                */
/* ------------------------------------------------------------------ */

/**
 * Why a day carries no number, in words an owner can act on. "Closed" is deliberately NOT phrased as missing data:
 * a shop that never opens on a Sunday genuinely takes nothing on a Sunday, and that is knowledge.
 */
export function basisLabel(d: ForecastDay): string | null {
  switch (d.basis) {
    case "ok": return null;
    case "closed": return "Never sells on this day";
    case "too_few_selling_days":
      return `Only sold on ${d.days_with_sales} of ${d.weeks_seen}`;
    case "too_few_weeks":
      return `Only ${d.weeks_seen} so far, needs ${MIN_WEEKDAY}`;
  }
}

/** What is missing before a forecast can be shown, and roughly how long that will take. */
export function forecastWait(f: Forecast): { title: string; detail: string } {
  if (f.reason === "no_sales") {
    return { title: "No sales recorded yet",
             detail: `Projected sales start once there are ${f.needs_days} days of sales to look at.` };
  }
  const togo = f.days_to_go ?? Math.max(0, f.needs_days - f.history_days);
  return {
    title: "Not enough history yet",
    detail: `Projected sales start after ${f.needs_days} days of sales. There ${f.history_days === 1 ? "is" : "are"} `
          + `${f.history_days} so far, so about ${togo} more ${togo === 1 ? "day" : "days"}.`,
  };
}

export const STOCK_WORDS: Record<StockStatus, { label: string; tone: "pos" | "neg" | "warn" | "muted" }> = {
  ok:              { label: "Running out",      tone: "warn" },
  out_now:         { label: "Out of stock",     tone: "neg" },
  not_selling:     { label: "Not selling",      tone: "muted" },
  not_enough_data: { label: "Gathering history", tone: "muted" },
};
