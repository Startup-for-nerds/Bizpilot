import { dayKey, round2, toNumber } from "./format";
import type { Category, Expense, Sale, SaleItem } from "./types";

/** Shape returned by the database function dashboard_summary() (see migration 005). */
export type DashboardSummary = {
  granularity: "day" | "month";
  from: string;
  to: string;
  sales: { total: number; count: number; discounts: number };
  cash_received: number;
  outstanding: { total: number; count: number };
  expenses: { total: number; count: number };
  /** profit = sales - cogs. coverage_pct = share of PRODUCT sales that had a cost price (null = no product sales). */
  gross_profit: { cogs: number; profit: number; coverage_pct: number | null; missing_cost_items: number };
  /** True when the person may not see cost prices and profit (migration 027): the profit figures are then empty. */
  costs_hidden?: boolean;
  /** sales - cogs - expenses */
  net_profit: number;
  series: { day: string; sales: number; expenses: number }[];
  top_items: { name: string; revenue: number; quantity: number }[];
  top_expense_categories: { name: string; total: number }[];
  recent_sales: { id: string; description: string; amount: number; sale_date: string; payment_status: "paid" | "partial" | "unpaid" }[];
  recent_expenses: { id: string; description: string; amount: number; expense_date: string; category: string }[];
};

export type Preset = "today" | "7d" | "30d" | "month" | "last_month" | "year" | "custom";
export const PRESET_LABEL: Record<Preset, string> = {
  today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", last_month: "Last month", year: "This year", custom: "Custom range",
};

const fromKey = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function rangeFor(preset: Preset, customFrom: string, customTo: string): { from: string; to: string } {
  const today = new Date();
  const t = dayKey(today);
  switch (preset) {
    case "today": return { from: t, to: t };
    case "7d": return { from: dayKey(addDays(today, -6)), to: t };
    case "30d": return { from: dayKey(addDays(today, -29)), to: t };
    case "month": return { from: dayKey(new Date(today.getFullYear(), today.getMonth(), 1)), to: t };
    case "last_month": return { from: dayKey(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: dayKey(new Date(today.getFullYear(), today.getMonth(), 0)) };
    case "year": return { from: dayKey(new Date(today.getFullYear(), 0, 1)), to: t };
    default: return { from: customFrom, to: customTo };
  }
}

/** The period of equal length immediately before [from, to]. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const f = fromKey(from), t = fromKey(to);
  const days = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  return { from: dayKey(addDays(f, -days)), to: dayKey(addDays(f, -1)) };
}

/** Percent change, or null when there is nothing to compare with (previous period was zero). */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

/**
 * Preview-mode only: builds the same summary from the in-memory demo rows. (Connected mode never does this; the
 * database computes it.) `lines` are the sale's items: with them, cost of goods, best sellers and the cost-coverage
 * figure are worked out exactly as `dashboard_summary` does in migration 005. Rows with no lines - the dev-only QA
 * variants - still get everything that does not need items.
 */
export function demoSummary(sales: Sale[], expenses: Expense[], categories: Category[], from: string, to: string, lines: Record<string, SaleItem[]> = {}): DashboardSummary {
  const days = Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86400000) + 1;
  const granularity = days > 92 ? "month" : "day";
  const bucket = (k: string) => (granularity === "day" ? k : `${k.slice(0, 7)}-01`);
  const inRange = (k: string) => k >= from && k <= to;

  const s = sales.filter((x) => inRange(x.sale_date));
  const e = expenses.filter((x) => inRange(x.expense_date));
  const salesBy = new Map<string, number>(), expBy = new Map<string, number>();
  s.forEach((x) => salesBy.set(bucket(x.sale_date), (salesBy.get(bucket(x.sale_date)) ?? 0) + toNumber(x.amount)));
  e.forEach((x) => expBy.set(bucket(x.expense_date), (expBy.get(bucket(x.expense_date)) ?? 0) + toNumber(x.amount)));

  const keys: string[] = [];
  for (let d = fromKey(from); d <= fromKey(to); d = addDays(d, 1)) { const k = bucket(dayKey(d)); if (keys[keys.length - 1] !== k) keys.push(k); }

  const catTotals = new Map<string, number>();
  e.forEach((x) => { const n = categories.find((c) => c.id === x.category_id)?.name ?? "Uncategorized"; catTotals.set(n, (catTotals.get(n) ?? 0) + toNumber(x.amount)); });
  const recentS = [...sales].sort((a, b) => b.sale_date.localeCompare(a.sale_date)).slice(0, 5);
  const recentE = [...expenses].sort((a, b) => b.expense_date.localeCompare(a.expense_date)).slice(0, 5);
  const owing = sales.filter((x) => toNumber(x.amount) > toNumber(x.amount_paid));

  // Cost of goods, best sellers and cost coverage, the way migration 005 works them out of sale_items. A line's
  // share of the sale ("net") carries the sale's discount, so coverage is measured on what was actually charged.
  const salesTotal = s.reduce((t, x) => t + toNumber(x.amount), 0);
  let cogs = 0;
  const covered = { net: 0, withCost: 0, missing: 0 };
  const itemTotals = new Map<string, { revenue: number; quantity: number }>();
  for (const x of s) {
    const subtotal = toNumber(x.subtotal);
    for (const i of lines[x.id] ?? []) {
      const qty = toNumber(i.quantity);
      cogs += qty * toNumber(i.unit_cost);
      const t = itemTotals.get(i.item_name) ?? { revenue: 0, quantity: 0 };
      itemTotals.set(i.item_name, { revenue: t.revenue + toNumber(i.line_total), quantity: t.quantity + qty });
      if (i.item_type !== "product") continue;
      const net = subtotal ? (toNumber(i.line_total) * toNumber(x.amount)) / subtotal : 0;
      covered.net += net;
      if (i.unit_cost == null) covered.missing += 1; else covered.withCost += net;
    }
  }

  return {
    granularity, from, to,
    sales: { total: round2(s.reduce((t, x) => t + toNumber(x.amount), 0)), count: s.length, discounts: round2(s.reduce((t, x) => t + toNumber(x.discount_amount), 0)) },
    cash_received: round2(s.reduce((t, x) => t + toNumber(x.amount_paid), 0)), // demo approximation: payments are not tracked by date here
    outstanding: { total: round2(owing.reduce((t, x) => t + toNumber(x.amount) - toNumber(x.amount_paid), 0)), count: owing.length },
    expenses: { total: round2(e.reduce((t, x) => t + toNumber(x.amount), 0)), count: e.length },
    gross_profit: { cogs: round2(cogs), profit: round2(salesTotal - cogs), coverage_pct: covered.net === 0 ? null : Math.round((100 * covered.withCost) / covered.net * 10) / 10, missing_cost_items: covered.missing },
    net_profit: round2(salesTotal - cogs - e.reduce((a, x) => a + toNumber(x.amount), 0)),
    series: keys.map((k) => ({ day: k, sales: round2(salesBy.get(k) ?? 0), expenses: round2(expBy.get(k) ?? 0) })),
    top_items: [...itemTotals.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5)
      .map(([name, t]) => ({ name, revenue: round2(t.revenue), quantity: t.quantity })),
    top_expense_categories: [...catTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, total]) => ({ name, total: round2(total) })),
    recent_sales: recentS.map((x) => ({ id: x.id, description: x.description, amount: toNumber(x.amount), sale_date: x.sale_date, payment_status: x.payment_status })),
    recent_expenses: recentE.map((x) => ({ id: x.id, description: x.description, amount: toNumber(x.amount), expense_date: x.expense_date, category: categories.find((c) => c.id === x.category_id)?.name ?? "Uncategorized" })),
  };
}

/** Filters the dashboard hands to another tab when you click a tile, chart point or list item. */
/** `new: "sale"` opens the Sales page with the New sale form already open (the staff home screen's main button). */
export type NavFilter = { from?: string; to?: string; status?: string; q?: string; cat?: string; tab?: string; new?: "sale" };

/**
 * The "missing cost price" warning (audit 23 Nov 2026). The old wording told the owner to add cost prices in Products &
 * Services even when the lines without one were one-off items typed into a sale, which have no product to add a cost
 * to. The database does not say which kind the missing lines are, so the sentence covers both.
 */
export function costCoverageNote(pct: number | null, missing: number): string {
  const lines = `${missing.toLocaleString("en-PH")} item line${missing === 1 ? "" : "s"}`;
  return `Only ${pct ?? 0}% of product sales in this period have a cost price (${lines} without one), so profit is overstated. `
    + "Add cost prices in Products & Services for items you sell regularly; one-off items typed into a sale have no cost to add.";
}
