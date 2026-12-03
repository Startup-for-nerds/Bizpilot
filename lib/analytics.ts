"use client";

import { supabase } from "./supabase";
import { explain } from "./errors";
import type { Product, RecipeLine, Sale, SaleItem } from "./types";
import { RUNNING_OUT_DAYS } from "./inventory";
import { qtyUnit, unitFor } from "./format";

/** Re-exported so screens keep importing the threshold from one place; the rule itself lives in lib/inventory.ts. */
export { RUNNING_OUT_DAYS };

/**
 * Stage 2 analytics: projected sales and days of stock left (migrations 033, 034, 037 and 039).
 *
 * The thinking lives in the database, not here. The screen's job is to say plainly what the answer means and, just as
 * often, that there is no answer yet. Decision D-04: a forecast built on thin history is worse than no forecast,
 * because one bad reorder suggestion loses a customer for good. So every shape below has a way to say "not yet" and
 * the screen must show it as information, not as an error or an empty screen.
 *
 * Migration 039 turned that one cliff into three steps (D-18). The rule above still holds for the weekday forecast,
 * which genuinely needs 4 weeks. But under it there are now two weaker, clearly-labelled answers instead of a blank
 * screen: a plain daily figure from one week of trading, and before even that, a description of what has actually
 * been taken so far. The screen must never present the middle step as though it were the weekday forecast - the
 * safety is in the labelling, so the labelling is not decoration.
 *
 * Each loader has a demo twin that works from the sample rows in memory, so demo mode keeps working with no database.
 * The twins follow the same rules as the SQL; where they differ they say so.
 */

type R<T> = { data?: T; error?: string };

const MISSING = "This needs the latest database update. Run migration 039 in the Supabase SQL Editor.";

async function call<T>(fn: string, args: Record<string, unknown>): Promise<R<T>> {
  if (!supabase) return { error: "Not connected." };
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: error.code === "PGRST202" || error.code === "42883" ? MISSING : explain(error) };
  return { data: data as T };
}

/* ------------------------------------------------------------------ */
/* Projected sales                                                     */
/* ------------------------------------------------------------------ */

/**
 * How much the figures rest on. The screen MUST look at this before it shows anything, because the three modes make
 * very different claims and must not be worded the same way:
 *   none      under a week of trading. No forward figure at all - only `so_far`, which is arithmetic on the past
 *   simple    one week to four. One plain figure for every day, with a range. No weekday pattern is claimed
 *   weekday   four weeks and over. The real forecast: a median per weekday, a trend and an accuracy figure
 */
export type ForecastMode = "none" | "simple" | "weekday";

/** Why a day has no number, or what kind of number it has. These do not mean the same thing. */
export type DayBasis = "ok" | "simple" | "closed" | "too_few_selling_days" | "too_few_weeks";

export type ForecastDay = {
  date: string;
  weekday: number;              // 1 = Monday .. 7 = Sunday
  projected: number | null;     // null unless basis is 'ok', 'simple' or 'closed'
  low: number | null;
  high: number | null;
  basis: DayBasis;
  weeks_seen: number | null;    // how many of that weekday are in the window; null in simple mode on purpose
  days_with_sales: number | null;  // how many of those actually sold something; null in simple mode on purpose
};

/**
 * One real day's takings (migration 041). The chart draws these beside the projection so an owner can judge it
 * rather than take it on faith. A quiet day is 0, never missing: a gap in a bar chart reads as "no data" when the
 * truth is "we were closed".
 */
export type HistoryDay = { date: string; total: number };

/** What has actually been taken. Available in every mode, from the very first sale, because it cannot be wrong. */
export type SoFar = {
  days_traded: number;          // days that took something
  days_counted: number;         // calendar days since the first sale, quiet days included
  total: number;
  typical_day: number;          // the middle day, quiet days included
  best_date: string | null;
  best_amount: number;
};

export type Forecast = {
  mode: ForecastMode;
  enough_data: boolean;
  /**
   * Why there is no forward figure. These need different sentences on screen (migration 040, D-19):
   *   not_enough_history    open a few days, trading normally. "Wait a bit longer" is the right advice
   *   too_few_selling_days  open a while but barely sold, so the middle day is empty and a daily rate would be
   *                         PHP 0.00. Telling this owner to wait would be wrong - waiting is not what fixes it
   */
  reason: "no_sales" | "first_day" | "not_enough_history" | "too_few_selling_days" | null;
  days_traded?: number;
  needs_selling_days?: number;
  as_of: string;
  history_days: number;
  needs_days: number;           // what THIS mode needed: 7 for a daily figure
  days_to_go?: number;          // days until a daily figure appears (mode 'none' only)
  weekday_needs_days?: number;  // 28
  weekday_in_days?: number;     // days until the weekday forecast appears
  so_far?: SoFar;
  /** The last 8 weeks of real daily takings, oldest first. Capped to the window the figures were drawn from. */
  history?: HistoryDay[];
  from?: string;
  to?: string;                  // the last COMPLETE day, i.e. yesterday
  trend?: number | null;        // 0.7 to 1.3; 1 means steady. null in simple mode: nothing to compare against yet
  days: ForecastDay[];
  // simple mode only: the one figure and the middle half of the spread around it
  simple_daily?: number;
  simple_low?: number;
  simple_high?: number;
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
 *   not_selling      sold before, but not once in the last 4 weeks, or not once in the last 14 days (migration
 *                    048: a dropped item still has a rate, and was told it would "run out in 5 days")
 *   not_enough_data  genuinely new: under 7 days since its first sale (was 14 before migration 039)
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
  /** Migration 048: the last day it sold or was used in a dish. Absent from older databases. */
  last_sold?: string | null;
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
  idle_days?: number;           // migration 048: 14
  items: StockItem[];
};

export async function fetchStockRunout(businessId: string, limit = 50, today?: string): Promise<R<StockRunout>> {
  return call<StockRunout>("stock_runout", { p_business_id: businessId, p_limit: limit, p_today: today ?? null });
}

/**
 * Fast and slow movers (migration 045). Which products are speeding up, which are dying.
 *
 *   rising / falling   sold on 3+ days in BOTH windows and moved by at least 25%
 *   steady             sold enough to judge, and did not move much
 *   new                no sales in the earlier window, so there is nothing to compare against
 *   stopped            sold before, nothing in the last 4 weeks or in the last 14 days (048). Money sitting on a shelf
 *   one_off            more than half of a window came from a single order, or (048) the trend disappears once one
 *                      order far bigger than usual is set aside. The comparison is about that order, not the item.
 *                      No percentage is given, on purpose
 *   too_few_sales      under 3 selling days in a window. D-16's bar, per item
 */
export type MoverStatus =
  | "rising" | "falling" | "steady" | "new" | "stopped" | "one_off" | "too_few_sales";

export type Mover = {
  product_id: string;
  name: string;
  unit: string | null;
  status: MoverStatus;
  recent_qty: number;
  prior_qty: number;
  recent_revenue: number;
  recent_days: number;
  prior_days: number;
  /** Only present for rising, falling and steady. Absent elsewhere so it cannot be read as a claim. */
  change_percent?: number | null;
  /** Migration 048: the last day it sold in the 8 weeks. */
  last_sold?: string | null;
  /** Migration 048, 'one_off' only: the order the verdict is about, and whether it fell in the recent 4 weeks. */
  big_order_qty?: number | null;
  big_order_recent?: boolean | null;
};

export type Movers = {
  as_of: string;
  counted_to: string;
  recent_from: string;
  prior_from: string;
  window_days: number;
  needs_days: number;
  move_percent: number;
  rising: number;
  falling: number;
  steady: number;
  new_items: number;
  stopped: number;
  too_few_sales: number;
  one_off: number;
  items: Mover[];
};

export async function fetchMovers(businessId: string, limit = 50, today?: string): Promise<R<Movers>> {
  return call<Movers>("product_movers", { p_business_id: businessId, p_limit: limit, p_today: today ?? null });
}

/* ------------------------------------------------------------------ */
/* Demo twins                                                          */
/* ------------------------------------------------------------------ */

const MIN_HISTORY = 28;   // D-04: the weekday method needs 4 weeks
const MIN_SIMPLE = 7;     // D-18: a plain daily figure needs one full week
const MIN_WEEKDAY = 3;    // D-04
const MIN_SELLING = 3;    // D-16
const WINDOW = 56;
const MIN_STOCK_DAYS = 7; // D-18: was 14. Days of stock left is rate x quantity, not a forecast
const IDLE_DAYS = 14;     // migration 048: no sale for this long means not selling / stopped

// Every date in the twins is a calendar day held as UTC midnight, and all arithmetic on it is UTC, so the result does
// not depend on the time zone of the computer running it. Mixing UTC parsing with local getDay()/setDate() made the
// weekday and month start drift by a day outside UTC+8 (review finding 7).
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; };
/** 1 = Monday .. 7 = Sunday, matching Postgres isodow. */
const isoDow = (d: Date) => ((d.getUTCDay() + 6) % 7) + 1;
/** Today's date in Manila, like manila_today() in the database (review finding 3: UTC is a day behind before 8am). */
export const manilaToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Postgres isodow (1 = Monday) to its name. Taken from the number, never re-parsed from a date string. */
export const weekdayName = (isodow: number) => WEEKDAYS[(isodow - 1 + 7) % 7];

/** Matches Postgres percentile_cont: the position is interpolated, not rounded to a row. */
function quantile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = p * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function median(values: number[]): number {
  return quantile(values, 0.5);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The same method as sales_forecast, over the sample rows: daily totals for the last 8 complete days-of-week, the
 * median per weekday, and the same three gates. The trend factor is left at 1 here; the demo data is flat, and a
 * second approximation of it would only drift from the SQL without telling anyone anything.
 */
export function demoForecast(sales: Sale[], days = 14, now = new Date()): Forecast {
  const today = day(manilaToday(now));
  const end = addDays(today, -1);                       // yesterday: today is a part-day
  const dates = sales.map((s) => s.sale_date).filter(Boolean).sort();
  const asOf = iso(today);
  const monthStart = asOf.slice(0, 8) + "01";
  const monthRows = sales.filter((s) => s.sale_date >= monthStart && s.sale_date <= asOf);
  const monthActual = round2(monthRows.reduce((n, s) => n + Number(s.amount ?? 0), 0));
  const todayActual = round2(monthRows.filter((s) => s.sale_date === asOf).reduce((n, s) => n + Number(s.amount ?? 0), 0));
  const lastOfMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
  // Sales only today: the shop has started, today just is not a complete day yet (review finding 6).
  if (dates.length && dates[0] === asOf) {
    return { mode: "none", enough_data: false, reason: "first_day", as_of: asOf, history_days: 0,
             needs_days: MIN_SIMPLE, days_to_go: MIN_SIMPLE,
             weekday_needs_days: MIN_HISTORY, weekday_in_days: MIN_HISTORY, days: [] };
  }
  if (!dates.length || dates[0] > iso(end)) {
    return { mode: "none", enough_data: false, reason: "no_sales", as_of: asOf, history_days: 0,
             needs_days: MIN_SIMPLE, weekday_needs_days: MIN_HISTORY, weekday_in_days: MIN_HISTORY,
             days: [], history: [] };
  }
  const first = day(dates[0]);
  const from = new Date(Math.max(first.getTime(), addDays(end, -(WINDOW - 1)).getTime()));
  const historyDays = Math.round((end.getTime() - from.getTime()) / 86400000) + 1;

  // Every date in the window, with that day's takings. A quiet day counts as zero, so it is not hidden by averaging
  // only the days that sold. Built before the tier is decided, because every tier reads from it.
  const byDate = new Map<string, number>();
  for (let d = new Date(from); d <= end; d = addDays(d, 1)) byDate.set(iso(d), 0);
  for (const s of sales) {
    if (byDate.has(s.sale_date)) byDate.set(s.sale_date, (byDate.get(s.sale_date) ?? 0) + Number(s.amount ?? 0));
  }
  const totals = [...byDate.values()];
  const best = [...byDate.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const soFar: SoFar = {
    days_traded: totals.filter((t) => t > 0).length,
    days_counted: totals.length,
    total: round2(totals.reduce((a, b) => a + b, 0)),
    typical_day: round2(median(totals)),
    best_date: best?.[0] ?? null,
    best_amount: round2(best?.[1] ?? 0),
  };
  const common = {
    as_of: asOf, history_days: historyDays, from: iso(from), to: iso(end),
    weekday_needs_days: MIN_HISTORY, weekday_in_days: Math.max(0, MIN_HISTORY - historyDays),
    so_far: soFar, days_traded: soFar.days_traded, needs_selling_days: MIN_SELLING,
    // byDate already spans exactly the window the figures come from, and every date in it is present, so a
    // quiet day arrives as 0 rather than as a hole in the chart.
    history: [...byDate.entries()].map(([date, total]) => ({ date, total: round2(total) })),
  };

  // Under a week: say what has happened, promise nothing.
  if (historyDays < MIN_SIMPLE) {
    return { ...common, mode: "none", enough_data: false, reason: "not_enough_history",
             needs_days: MIN_SIMPLE, days_to_go: MIN_SIMPLE - historyDays, days: [] };
  }

  // D-19: a median of zero is never presented as a figure. Most days taking nothing means "per day" describes
  // nothing, and PHP 0.00 shown as a projection reads as a broken screen rather than as a refusal. In practice
  // this offers a daily figure only to a business trading on more than half its days.
  const mid = round2(median(totals));
  if (historyDays < MIN_HISTORY && mid <= 0) {
    return { ...common, mode: "none", enough_data: false, reason: "too_few_selling_days",
             needs_days: MIN_SIMPLE, days_to_go: Math.max(0, MIN_SIMPLE - historyDays), days: [] };
  }

  // One week to four: one plain figure a day, with the middle half of the spread. No weekday pattern is claimed,
  // so weeks_seen and days_with_sales stay null - the screen uses that to word it differently.
  if (historyDays < MIN_HISTORY) {
    const lo = round2(quantile(totals, 0.25));
    const hi = round2(quantile(totals, 0.75));
    const out: ForecastDay[] = [];
    for (let i = 0; i < days; i++) {
      const dt = addDays(today, i);
      out.push({ date: iso(dt), weekday: isoDow(dt), projected: mid, low: lo, high: hi,
                 basis: "simple", weeks_seen: null, days_with_sales: null });
    }
    const daysLeftInMonth = Math.max(0, Math.round((lastOfMonth.getTime() - today.getTime()) / 86400000));
    // The days after today, plus whatever today's usual figure still exceeds what today has taken (finding 4).
    const monthRest = round2(mid * daysLeftInMonth + Math.max(0, mid - todayActual));
    return {
      ...common, mode: "simple", enough_data: true, reason: null, needs_days: MIN_SIMPLE,
      simple_daily: mid, simple_low: lo, simple_high: hi, days: out,
      total: round2(mid * days), days_counted: days, days_asked: days, daily_average: mid,
      month_actual_so_far: monthActual, month_projected_rest: monthRest,
      month_total: round2(monthActual + monthRest),
      trend: null, usually_within_percent: null,
    };
  }

  const perDow = new Map<number, number[]>();
  for (const [date, total] of byDate) {
    const w = isoDow(day(date));
    perDow.set(w, [...(perDow.get(w) ?? []), total]);
  }

  /** Established = enough selling days AND a median above zero. Both halves matter: 3 selling days out of 8 clears
   *  MIN_SELLING but still leaves the middle day empty, and before D-19 that was marked "ok" and projected 0.00. */
  const established = (vals: number[]) =>
    vals.filter((v) => v > 0).length >= MIN_SELLING && median(vals) > 0;

  // D-19: "closed" asserts a habit — "never sells on this day". That is only knowledge if the shop has an
  // established pattern somewhere. A shop trading 15 days in 50 has none, so its quiet Mondays mean only that it
  // barely trades, and with nothing to draw the honest answer is the so-far figures instead of an empty chart.
  if (![...perDow.values()].some(established)) {
    return { ...common, mode: "none", enough_data: false, reason: "too_few_selling_days",
             needs_days: MIN_SIMPLE, days_to_go: 0, weekday_in_days: 0, days: [] };
  }

  const out: ForecastDay[] = [];
  let total = 0, counted = 0;
  for (let i = 0; i < days; i++) {
    const dt = addDays(today, i);
    const w = isoDow(dt);
    const vals = perDow.get(w) ?? [];
    const sold = vals.filter((v) => v > 0).length;
    const basis: DayBasis = vals.length < MIN_WEEKDAY ? "too_few_weeks"
      : sold === 0 ? "closed"
      : sold < MIN_SELLING ? "too_few_selling_days"
      : median(vals) <= 0 ? "too_few_selling_days"   // D-19: a median of zero is never a figure
      : "ok";
    const mid = basis === "ok" ? Math.round(median(vals) * 100) / 100 : null;
    if (basis === "ok" && mid !== null) { total += mid; counted++; } else if (basis === "closed") counted++;
    out.push({
      date: iso(dt), weekday: w,
      projected: basis === "ok" ? mid : basis === "closed" ? 0 : null,
      low: basis === "ok" ? Math.min(...vals) : null,
      high: basis === "ok" ? Math.max(...vals) : null,
      basis, weeks_seen: vals.length, days_with_sales: sold,
    });
  }

  // The rest of this month, from the same weekday medians. Without this the screen shows the month total equal to
  // the month so far, with "plus PHP 0.00 still to come", which reads as though the shop were closing for the month.
  const usual = (d: Date) => {
    const vals = perDow.get(isoDow(d)) ?? [];
    return vals.filter((v) => v > 0).length >= MIN_SELLING ? median(vals) : 0;
  };
  // Today adds whatever its usual figure still exceeds what it has taken so far, never below zero (finding 4).
  let monthRest = Math.max(0, usual(today) - todayActual);
  for (let d = addDays(today, 1); d <= lastOfMonth; d = addDays(d, 1)) monthRest += usual(d);

  return {
    ...common, mode: "weekday", enough_data: true, reason: null, needs_days: MIN_HISTORY,
    // Like migration 042: no trend until there is a whole earlier 4 weeks to compare with.
    trend: historyDays >= WINDOW ? 1 : null, days: out,
    total: round2(total), days_counted: counted, days_asked: days,
    daily_average: counted ? round2(total / counted) : 0,
    month_actual_so_far: monthActual,
    month_projected_rest: round2(monthRest),
    month_total: round2(monthActual + monthRest),
    usually_within_percent: null,   // the demo data is too short to check honestly, so it claims nothing
  };
}

/**
 * The demo twin for days of stock left: the same shape, the same four statuses and the same rules as the database
 * function (migration 042), read off the sample sales instead of `stock_movements`.
 *
 * It counts what the lines of each sale actually contained, and expands a dish into its recipe the way a
 * `recipe_use` movement would, so a latte draws down beans and milk. Sample sales that carry no lines at all (the
 * dev-only QA variants in `lib/qa-data.ts` are rows without items) fall back to sharing the window's sales evenly
 * across the shelf - rough, but it keeps the Stock card working on those variants instead of showing an empty one.
 */
export function demoStockRunout(
  products: Product[], sales: Sale[], now = new Date(),
  lines: Record<string, SaleItem[]> = {}, recipes: RecipeLine[] = [],
): StockRunout {
  const today = day(manilaToday(now));
  const end = addDays(today, -1);
  const from = addDays(end, -27);
  const tracked = products.filter((p) => p.is_active && p.track_stock);

  const windowSales = sales.filter((s) => s.sale_date >= iso(from) && s.sale_date <= iso(end));
  const itemsOf = (s: Sale) => lines[s.id] ?? [];
  const hasLines = sales.some((s) => itemsOf(s).length > 0);

  // How much of each product a sale consumed: the line itself, plus the recipe behind a dish.
  const usedBy = (s: Sale) => {
    const out = new Map<string, number>();
    const add = (id: string, qty: number) => out.set(id, (out.get(id) ?? 0) + qty);
    for (const i of itemsOf(s)) {
      if (!i.product_id) continue;                                   // a custom line belongs to no product
      add(i.product_id, Number(i.quantity));
      for (const r of recipes.filter((r) => r.product_id === i.product_id))
        add(r.ingredient_id, Number(i.quantity) * Number(r.quantity));
    }
    return out;
  };

  const usedInWindow = new Map<string, number>();
  const firstUse = new Map<string, string>();
  const lastUse = new Map<string, string>();
  const everBefore = new Set<string>();
  const later = (m: Map<string, string>, id: string, d: string) => { const x = m.get(id); if (!x || d > x) m.set(id, d); };
  for (const s of windowSales)
    for (const [id, qty] of usedBy(s)) {
      usedInWindow.set(id, (usedInWindow.get(id) ?? 0) + qty);
      const seen = firstUse.get(id);
      if (!seen || s.sale_date < seen) firstUse.set(id, s.sale_date);
      later(lastUse, id, s.sale_date);
    }
  for (const s of sales.filter((s) => s.sale_date < iso(from)))
    for (const [id] of usedBy(s)) { everBefore.add(id); later(lastUse, id, s.sale_date); }
  const idleFrom = iso(addDays(end, -IDLE_DAYS));       // last sale on or before this day: not selling (048)

  // The no-lines fallback, unchanged: one shared rate for every tracked item, believable rather than true.
  const sharedRate = tracked.length && windowSales.length
    ? Math.max(1, Math.round(windowSales.length / tracked.length / 4)) : 0;
  const sharedFirst = windowSales.map((s) => s.sale_date).sort()[0];
  const sharedDays = sharedFirst ? Math.round((end.getTime() - day(sharedFirst).getTime()) / 86400000) + 1 : 0;

  const items: StockItem[] = tracked.map((p) => {
    const qty = Number(p.stock_qty ?? 0);
    const used = hasLines ? usedInWindow.get(p.id) ?? 0 : sharedRate * sharedDays;
    const soldBefore = hasLines ? everBefore.has(p.id) : false;
    // Review finding 2 of migration 042: an item already selling before the window is rated over all 28 days.
    const first = hasLines ? firstUse.get(p.id) : sharedFirst;
    const daysOfData = hasLines
      ? (soldBefore ? 28 : first ? Math.round((end.getTime() - day(first).getTime()) / 86400000) + 1 : 0)
      : sharedDays;

    const lastSold = hasLines ? lastUse.get(p.id) ?? null : null;
    const status: StockStatus = qty <= 0 ? "out_now"
      : used <= 0 && soldBefore ? "not_selling"
      : lastSold && lastSold <= idleFrom ? "not_selling"
      : daysOfData < MIN_STOCK_DAYS || used <= 0 ? "not_enough_data"
      : "ok";
    const use = status === "ok" ? Math.round((used / daysOfData) * 10000) / 10000 : null;
    const daysLeft = status === "ok" && use ? Math.floor(qty / use) : status === "out_now" ? 0 : null;
    return {
      product_id: p.id, name: p.name, unit: p.unit ?? null, stock_qty: qty,
      reorder_level: p.reorder_level == null ? null : Number(p.reorder_level),
      daily_use: use,
      days_left: daysLeft,
      runout_date: status === "ok" && daysLeft !== null ? iso(addDays(today, daysLeft)) : null,
      days_of_data: daysOfData, status, last_sold: lastSold,
      below_reorder_level: p.reorder_level != null && qty <= Number(p.reorder_level),
    };
  }).sort((a, b) => {
    // Out of stock first, as in migration 042 (review finding 1).
    const rank = (s: StockStatus) => (s === "out_now" ? 0 : s === "ok" ? 1 : s === "not_selling" ? 2 : 3);
    return rank(a.status) - rank(b.status)
      || (a.days_left ?? Infinity) - (b.days_left ?? Infinity)
      || a.name.localeCompare(b.name);
  });

  const count = (s: StockStatus) => items.filter((i) => i.status === s).length;
  return {
    as_of: iso(today), counted_to: iso(end), window_days: 28, needs_days: MIN_STOCK_DAYS, idle_days: IDLE_DAYS,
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
    case "simple": return null;     // the caveat belongs once under the whole section, not on all 14 days
    case "closed": return "Never sells on this day";
    case "too_few_selling_days":
      return `Only sold on ${d.days_with_sales} of ${d.weeks_seen} ${weekdayName(d.weekday)}s`;
    case "too_few_weeks":
      return `Only ${d.weeks_seen} ${weekdayName(d.weekday)}${d.weeks_seen === 1 ? "" : "s"} so far, needs ${MIN_WEEKDAY}`;
  }
}

/**
 * The sentence that sits under a 'simple' figure. It has to carry three things without sounding like a disclaimer:
 * what the figure rests on, how much it actually moves day to day, and when the real thing arrives. An owner who
 * reads only the number and ignores this should still not be misled, which is why the word "roughly" is in the
 * figure's own heading on the screen rather than only down here.
 */
export function simpleCaveat(f: Forecast, money: (n: number) => string): string {
  const togo = f.weekday_in_days ?? Math.max(0, MIN_HISTORY - f.history_days);
  const range = f.simple_low != null && f.simple_high != null && f.simple_high > f.simple_low
    ? ` Most days fall between ${money(f.simple_low)} and ${money(f.simple_high)}.` : "";
  const next = togo > 0
    ? ` Day-by-day patterns start in about ${togo} ${togo === 1 ? "day" : "days"}.` : "";
  return `A rough figure from ${f.history_days} days of sales, so it treats every day the same.${range}${next}`;
}

/**
 * What is missing before any forward figure can be shown. The three reasons need genuinely different sentences,
 * and the third is the one worth getting right: telling an owner who has been open three weeks and sold twice to
 * "wait a few more days" is wrong advice, because waiting is not what fixes it. Their problem is sales, and the
 * screen should not imply the app is the thing that is not ready.
 */
export function forecastWait(f: Forecast): { title: string; detail: string } {
  if (f.reason === "no_sales") {
    return { title: "No sales recorded yet",
             detail: `Record a few sales and a daily figure appears after ${f.needs_days} days.` };
  }
  if (f.reason === "first_day") {
    return { title: "Your first day of sales",
             detail: `Today is not over yet, so it is not counted. A daily figure appears after ${f.needs_days} full days.` };
  }
  if (f.reason === "too_few_selling_days") {
    const traded = f.days_traded ?? 0;
    return {
      title: "Sales are too spread out for a daily figure",
      detail: `You have sold on ${traded} of the last ${f.history_days} days. A "per day" figure only means `
            + `something once most days have sales in them, so there is none here yet rather than a misleading `
            + `one. Here is what you have actually taken.`,
    };
  }
  const togo = f.days_to_go ?? Math.max(0, f.needs_days - f.history_days);
  return {
    title: "Too early to project",
    detail: `A daily figure needs ${f.needs_days} days of sales. There ${f.history_days === 1 ? "is" : "are"} `
          + `${f.history_days} so far, so about ${togo} more ${togo === 1 ? "day" : "days"}. `
          + `Here is what the shop has taken in the meantime.`,
  };
}

/**
 * The accuracy figure as words. It is the AVERAGE miss over up to 4 past weeks, so one bad week is averaged in, not
 * ruled out; "usually within" overstated it (review finding 8).
 */
export const accuracyLabel = (pct: number) => `Off by about ${pct}% on average`;

/** A quantity for the screen. Lives in format.ts with the other formatters; re-exported here
 *  because every screen already imports it from analytics. */
export { trimQty } from "./format";

/**
 * A selling rate the way a person says it (audit 23 Nov 2026): "about 12 a day", "about 3.3 a day", and under one a
 * day "about 4 a week" or, slower still, "about 1 a month", never "about 0.036 a day" or "3.286 a day".
 */
export function rateLabel(perDay: number, unit?: string | null): string {
  const v = Number(perDay);
  if (!Number.isFinite(v) || v <= 0) return "none lately";
  // QA 2 Dec 2026, finding 15: "about 6 kg a week", not "about 6 a week" beside "Stock: 7.184 kg".
  const say = (n: number, shown: string, per: string) => {
    const u = unitFor(n, unit);
    return `about ${shown}${u ? ` ${u}` : ""} a ${per}`;
  };
  if (v >= 10) { const n = Math.round(v); return say(n, n.toLocaleString("en-PH"), "day"); }
  if (v >= 1) { const n = Math.round(v * 10) / 10; return say(n, n.toLocaleString("en-PH", { maximumFractionDigits: 1 }), "day"); }
  if (v * 7 >= 1) { const n = Math.round(v * 7); return say(n, String(n), "week"); }
  const n = Math.max(1, Math.round(v * 30));
  return say(n, String(n), "month");
}

/** "Saturday, Sunday or Monday": a list joined the way a person writes it. */
export const listOr = (items: string[]) => new Intl.ListFormat("en-GB", { type: "disjunction" }).format(items);

/** True when at least one coming day carries a real figure. Closed days alone are not a projection. */
export const hasProjection = (f: Forecast) => f.mode === "simple" || f.days.some((d) => d.basis === "ok");

/** What a forecast rests on, in words: "Based on 5 weeks to Nov 20, 2026". */
export function basedOnLabel(f: Forecast, dateLabel: (s: string) => string): string | null {
  if (!f.to || f.mode === "none") return null;
  if (f.mode === "simple") return `Based on ${f.history_days} days to ${dateLabel(f.to)}`;
  const weeks = Math.floor(f.history_days / 7);
  return `Based on ${weeks} weeks to ${dateLabel(f.to)}`;
}

/** The days-left column of a stock row, and the words that go with it (review of 21 Nov 2026, findings 4 and 5). */
export function stockTiming(i: StockItem, date: (s: string) => string = (x) => x): { amount: string; unit: string; when: string | null; urgent: boolean } {
  if (i.status === "out_now") return { amount: "0", unit: "days", when: null, urgent: true };
  if (i.status !== "ok" || i.days_left == null) return { amount: "—", unit: "", when: null, urgent: false };
  if (i.days_left === 0) return { amount: "Today", unit: "", when: "runs out today", urgent: true };
  if (i.days_left > 365) return { amount: "1 year+", unit: "", when: "more than a year of stock", urgent: false };
  return {
    amount: i.days_left.toLocaleString("en-PH"),
    unit: i.days_left === 1 ? "day" : "days",
    when: i.runout_date ? `runs out ${date(i.runout_date)}` : null,
    urgent: i.days_left <= RUNNING_OUT_DAYS,
  };
}

export const IN_STOCK = { label: "In stock", tone: "muted" as const };

export const STOCK_WORDS: Record<StockStatus, { label: string; tone: "pos" | "neg" | "warn" | "muted" }> = {
  ok:              { label: "Running out",      tone: "warn" },   // only when stockTiming().urgent; else IN_STOCK
  out_now:         { label: "Out of stock",     tone: "neg" },
  not_selling:     { label: "Not selling",      tone: "muted" },
  not_enough_data: { label: "Gathering history", tone: "muted" },
};

/**
 * How each verdict is worded and toned. "Stopped" is deliberately neutral rather than negative: an item that has
 * stopped selling is information the owner can act on, not a telling-off.
 */
export const MOVER_WORDS: Record<MoverStatus, { label: string; tone: "pos" | "neg" | "warn" | "muted" }> = {
  rising:        { label: "Selling faster",   tone: "pos" },
  falling:       { label: "Slowing down",     tone: "warn" },
  stopped:       { label: "Stopped selling",  tone: "neg" },
  new:           { label: "New",              tone: "muted" },
  steady:        { label: "Steady",           tone: "muted" },
  one_off:       { label: "One large order",  tone: "muted" },
  too_few_sales: { label: "Too few sales",    tone: "muted" },
};

/** The sentence under an item. Says what the figures are, and for the two refusals, why there is no figure. */
export function moverDetail(m: Mover, movers: Movers, qty: (n: number) => string, date: (s: string) => string = (s) => s): string {
  const amount = (n: number) => qtyUnit(n, m.unit, qty(n));   // "60 cups", not "60 cup"
  const sold = `${amount(m.recent_qty)} in ${movers.window_days} days`;
  // Migration 048: an item that sold early in the window and then stopped. Say when, not a percentage.
  if (m.status === "stopped" && m.recent_qty > 0 && m.last_sold) {
    const since = Math.round((day(movers.counted_to).getTime() - day(m.last_sold).getTime()) / 86400000);
    return `Last sold ${date(m.last_sold)}, nothing in the ${since} days since`;
  }
  if (m.status === "one_off" && m.big_order_qty) {
    const when = m.big_order_recent ? "" : " in the 4 weeks before";
    return `${sold}, but one order of ${amount(m.big_order_qty)}${when} accounts for the change, so this says more about that order than about the item`;
  }
  switch (m.status) {
    case "rising":
    case "falling":
      return `${sold}, against ${amount(m.prior_qty)} the 4 weeks before`;
    case "steady":
      return `${sold}, about the same as the 4 weeks before`;
    case "new":
      return `${sold}. Nothing in the 4 weeks before, so there is no trend to show yet`;
    case "stopped":
      return `Nothing in ${movers.window_days} days, after ${amount(m.prior_qty)} the 4 weeks before`;
    case "one_off":
      return `${sold}, but over half of that was one order, so this says more about that order than about the item`;
    case "too_few_sales":
      return `${sold}, spread over too few days to compare. It needs ${movers.needs_days} selling days in each 4 weeks`;
  }
}

/* ------------------------------------------------------------------ */
/* Movers: the shared rules, and the demo twin                         */
/* ------------------------------------------------------------------ */

const MOVER_MIN_DAYS = 3;     // D-16's three examples, per item, per window
const MOVER_MOVE = 0.25;      // below this the wording would outrun the arithmetic
const MOVER_DOMINANT = 0.5;   // one line being more than this much of a window means the window IS that line
const MOVER_LARGE = 0.2;      // 048: a line this share of a window, and
const MOVER_OUTLIER = 5;      // this many times its median line, is checked for making the trend on its own
const MOVER_IDLE_DAYS = 14;   // 048: no sale for this long is 'stopped'

/**
 * The verdict, exactly as migration 045 decides it. Kept as its own function because it is the whole feature: the
 * screen is a list, but this is the part that can be wrong about someone's shop.
 *
 * The order of the tests matters and is not arbitrary. `one_off` is checked BEFORE the 25% threshold, because an
 * item whose window is one catering order has no meaningful percentage to compare in the first place - checking
 * the threshold first would label it rising and then never reconsider.
 */
export function classifyMover(w: {
  recentQty: number; priorQty: number;
  recentDays: number; priorDays: number;
  recentBiggest: number; priorBiggest: number;
  /** Migration 048. Median line of each window; omitted means "no outlier", which is 045's behaviour. */
  recentMedian?: number; priorMedian?: number;
  /** Migration 048. Days from the last sale to the last counted day. */
  daysSinceLastSale?: number;
}): MoverStatus {
  if (w.recentQty === 0 && w.priorQty > 0) return "stopped";
  if ((w.daysSinceLastSale ?? 0) >= MOVER_IDLE_DAYS) return "stopped";
  if (w.priorQty === 0 && w.recentQty > 0) return "new";
  if (w.recentDays < MOVER_MIN_DAYS || w.priorDays < MOVER_MIN_DAYS) return "too_few_sales";
  if (w.priorQty <= 0) return "too_few_sales";
  if (w.recentBiggest > w.recentQty * MOVER_DOMINANT) return "one_off";
  if (w.priorBiggest > w.priorQty * MOVER_DOMINANT) return "one_off";
  const change = (w.recentQty - w.priorQty) / w.priorQty;
  // 048: a claimed trend that disappears once one far-bigger-than-usual order is set aside, from the window
  // that drives it only. Trimming every window was rejected in 045 (it flagged a steady rice shop).
  const outlier = (big: number, total: number, med?: number) =>
    med != null && big > total * MOVER_LARGE && big >= med * MOVER_OUTLIER;
  if (change >= MOVER_MOVE && outlier(w.recentBiggest, w.recentQty, w.recentMedian)
      && (w.recentQty - w.recentBiggest - w.priorQty) / w.priorQty < MOVER_MOVE) return "one_off";
  if (change <= -MOVER_MOVE && outlier(w.priorBiggest, w.priorQty, w.priorMedian)) {
    const rest = w.priorQty - w.priorBiggest;
    if (rest <= 0 || (w.recentQty - rest) / rest > -MOVER_MOVE) return "one_off";
  }
  if (Math.abs(change) < MOVER_MOVE) return "steady";
  return change > 0 ? "rising" : "falling";
}

/**
 * Demo mode has no product line items at all - a demo sale carries one made-up custom line (workspace.tsx). So
 * unlike the forecast twin, this cannot be computed from the demo sales, and pretending otherwise would be worse
 * than saying so. Each product instead gets a fixed, deterministic profile, which is then put through
 * classifyMover above - the same rules the database uses. The shape on screen is therefore real even though the
 * quantities are invented, and the one case worth demonstrating, a single catering order, is included.
 */
export function demoMovers(products: Product[], now = new Date()): Movers {
  const today = new Date(iso(now));
  const end = addDays(today, -1);
  const live = products.filter((p) => p.is_active !== false).slice(0, 9);

  // recent, prior, recentDays, priorDays, recentBiggest, priorBiggest
  //
  // The ORDER matters, and not for arithmetic reasons. The stock card on the same screen lists the items running
  // out soonest, and its demo twin picks those from the front of the same product list. If "stopped selling" sat
  // near the front, demo mode would show one card saying an item has not sold in 4 weeks directly above another
  // saying it runs out in 2 days. Both are invented, but a reader cannot know that, and a demo that argues with
  // itself reads as a broken product. So the quiet verdicts are kept to the end of the list.
  const profiles: [number, number, number, number, number, number][] = [
    [60, 30, 3, 3, 20, 10],     // rising
    [32, 80, 4, 4, 8, 20],      // falling
    [115, 15, 4, 3, 100, 5],    // one large order: the case the rules exist for
    [55, 50, 5, 5, 11, 10],     // steady
    [15, 0, 3, 0, 5, 0],        // new
    [300, 300, 3, 3, 100, 100], // genuine bulk seller: large orders, but none is half the window
    [24, 40, 4, 4, 6, 10],      // falling
    [15, 10, 3, 2, 5, 5],       // too few selling days
    [0, 18, 0, 3, 0, 6],        // stopped — last, for the reason above
  ];

  const items: Mover[] = live.map((p, i) => {
    const [rq, pq, rd, pd, rb, pb] = profiles[i % profiles.length];
    const status = classifyMover({
      recentQty: rq, priorQty: pq, recentDays: rd, priorDays: pd, recentBiggest: rb, priorBiggest: pb,
    });
    const change = pq > 0 ? ((rq - pq) / pq) * 100 : null;
    return {
      product_id: p.id, name: p.name, unit: p.unit ?? null, status,
      recent_qty: rq, prior_qty: pq,
      recent_revenue: round2(rq * Number(p.selling_price ?? 0)),
      recent_days: rd, prior_days: pd,
      change_percent: status === "rising" || status === "falling" || status === "steady"
        ? round2(change ?? 0) : null,
    };
  });

  const order: MoverStatus[] = ["rising", "falling", "stopped", "new", "steady", "one_off", "too_few_sales"];
  items.sort((a, b) =>
    order.indexOf(a.status) - order.indexOf(b.status) ||
    Math.abs(b.change_percent ?? 0) - Math.abs(a.change_percent ?? 0) ||
    b.recent_qty - a.recent_qty || a.name.localeCompare(b.name));

  const count = (s: MoverStatus) => items.filter((i) => i.status === s).length;
  return {
    as_of: iso(today), counted_to: iso(end),
    recent_from: iso(addDays(end, -27)), prior_from: iso(addDays(end, -55)),
    window_days: 28, needs_days: MOVER_MIN_DAYS, move_percent: MOVER_MOVE * 100,
    rising: count("rising"), falling: count("falling"), steady: count("steady"),
    new_items: count("new"), stopped: count("stopped"),
    too_few_sales: count("too_few_sales"), one_off: count("one_off"),
    items,
  };
}
