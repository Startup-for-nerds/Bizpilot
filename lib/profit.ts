import { demoSummary } from "./dashboard";
import { round2, toNumber } from "./format";
import type { Category, Expense, Sale, SaleItem } from "./types";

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

/** Preview mode only: the same report from the sample rows and their lines (`lines` keyed by sale id). */
export function demoProfit(sales: Sale[], expenses: Expense[], categories: Category[], from: string, to: string, detail: boolean, lines: Record<string, SaleItem[]> = {}): ProfitReport {
  const d = demoSummary(sales, expenses, categories, from, to, lines);
  const s = d.sales.total, e = d.expenses.total, cogs = d.gross_profit.cogs;
  const gross = round2(s - cogs), net = round2(gross - e);
  const pct = (n: number) => (s === 0 ? null : Math.round((n / s) * 1000) / 10);
  const rep: ProfitReport = {
    from, to, granularity: d.granularity,
    summary: {
      sales: s, discounts: d.sales.discounts, cogs, gross_profit: gross, expenses: e, net_profit: net,
      gross_margin_pct: pct(gross), net_margin_pct: pct(net),
      coverage_pct: d.gross_profit.coverage_pct, missing_cost_items: d.gross_profit.missing_cost_items,
    },
  };
  if (detail) {
    const inRange = (k: string) => k >= from && k <= to;
    const rows = sales.filter((x) => inRange(x.sale_date));
    const bucket = (k: string) => (d.granularity === "day" ? k : `${k.slice(0, 7)}-01`);
    const cogsBy = new Map<string, number>();
    const items = new Map<string, { item_type: SaleItem["item_type"]; quantity: number; revenue: number; cogs: number; missing_cost_lines: number }>();
    for (const x of rows)
      for (const i of lines[x.id] ?? []) {
        const qty = toNumber(i.quantity), lineCogs = qty * toNumber(i.unit_cost);
        const k = bucket(x.sale_date);
        cogsBy.set(k, (cogsBy.get(k) ?? 0) + lineCogs);
        const t = items.get(i.item_name) ?? { item_type: i.item_type, quantity: 0, revenue: 0, cogs: 0, missing_cost_lines: 0 };
        items.set(i.item_name, {
          item_type: t.item_type, quantity: t.quantity + qty, revenue: t.revenue + toNumber(i.line_total),
          cogs: t.cogs + lineCogs, missing_cost_lines: t.missing_cost_lines + (i.item_type === "product" && i.unit_cost == null ? 1 : 0),
        });
      }
    rep.series = d.series.map((x) => {
      const c = round2(cogsBy.get(x.day) ?? 0);
      return { day: x.day, sales: x.sales, cogs: c, expenses: x.expenses, gross: round2(x.sales - c), net: round2(x.sales - c - x.expenses) };
    });
    rep.items = [...items.entries()].map(([name, t]) => ({
      name, item_type: t.item_type, quantity: t.quantity, revenue: round2(t.revenue), cogs: round2(t.cogs),
      profit: round2(t.revenue - t.cogs),
      margin_pct: t.revenue === 0 ? null : Math.round(((t.revenue - t.cogs) / t.revenue) * 1000) / 10,
      missing_cost_lines: t.missing_cost_lines,
    })).sort((a, b) => b.revenue - a.revenue);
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
  return `${v < 0 ? "\u2212" : ""}${Math.abs(v)}%${suffix}`;
}
