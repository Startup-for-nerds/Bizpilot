import { demoSummary } from "./dashboard";
import { round2, toNumber } from "./format";
import type { Category, Expense, Sale } from "./types";

/** Shape returned by the database function profit_report() (see migration 006). */
export type ProfitReport = {
  from: string; to: string; granularity: "day" | "month";
  summary: {
    sales: number; discounts: number; cogs: number; gross_profit: number; expenses: number; net_profit: number;
    gross_margin_pct: number | null; net_margin_pct: number | null; coverage_pct: number | null; missing_cost_items: number;
  };
  series?: { day: string; sales: number; cogs: number; expenses: number; gross: number; net: number }[];
  items?: { name: string; item_type: "product" | "service" | "custom"; quantity: number; revenue: number; cogs: number; profit: number; margin_pct: number | null; missing_cost_lines: number }[];
  expense_categories?: { name: string; total: number }[];
};

/** Preview mode only: demo rows carry no item costs, so cost of goods is 0 and there is no per-item breakdown. */
export function demoProfit(sales: Sale[], expenses: Expense[], categories: Category[], from: string, to: string, detail: boolean): ProfitReport {
  const d = demoSummary(sales, expenses, categories, from, to);
  const s = d.sales.total, e = d.expenses.total;
  const pct = (n: number) => (s === 0 ? null : Math.round((n / s) * 1000) / 10);
  const rep: ProfitReport = {
    from, to, granularity: d.granularity,
    summary: { sales: s, discounts: d.sales.discounts, cogs: 0, gross_profit: s, expenses: e, net_profit: round2(s - e), gross_margin_pct: pct(s), net_margin_pct: pct(s - e), coverage_pct: null, missing_cost_items: 0 },
  };
  if (detail) {
    rep.series = d.series.map((x) => ({ day: x.day, sales: x.sales, cogs: 0, expenses: x.expenses, gross: x.sales, net: round2(x.sales - x.expenses) }));
    rep.items = [];
    rep.expense_categories = d.top_expense_categories.map((c) => ({ name: c.name, total: toNumber(c.total) }));
  }
  return rep;
}

/** A margin as the report shows it. At -100% or below the loss is as big as sales or bigger, and a percentage
 *  such as "-34433.3%" says nothing useful, so it is put in words. `suffix` (e.g. " of sales") follows a
 *  percentage only. Margins arrive rounded to 0.1, so "loss equal to sales" covers -100.04% to -99.95%. */
export function marginText(v: number | null, suffix = ""): string {
  if (v == null) return "—";
  if (v < -100) return "loss bigger than sales";
  if (v === -100) return "loss equal to sales";
  return `${v}%${suffix}`;
}
