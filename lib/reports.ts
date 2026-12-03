import { round2, toNumber } from "./format";
import type { Category, Customer, Expense, Sale, SaleItem } from "./types";
import { expenseCategory } from "./expenses";

/** Shapes returned by sales_report() and expense_report() (migration 008). */
export type SalesReportData = {
  from: string; to: string; granularity: "day" | "month";
  summary: { count: number; subtotal: number; discounts: number; total: number; received: number; balance: number; average: number };
  series: { day: string; sales: number; count: number }[];
  by_customer: { name: string; total: number; count: number }[];
  by_item: { name: string; item_type: string; quantity: number; revenue: number }[];
  rows: { id: string; sale_date: string; customer: string; description: string; subtotal: number; discount_amount: number; amount: number; amount_paid: number; balance: number; payment_status: "paid" | "partial" | "unpaid" }[];
};
export type ExpenseReportData = {
  from: string; to: string; granularity: "day" | "month";
  summary: { count: number; total: number; average: number; largest: number };
  series: { day: string; expenses: number; count: number }[];
  by_category: { name: string; total: number; count: number }[];
  by_method: { name: string; total: number; count: number }[];
  by_vendor: { name: string; total: number; count: number }[];
  rows: { id: string; expense_date: string; description: string; vendor: string | null; category: string; payment_method: string; amount: number }[];
};
export type SalesReportFilter = { customerId?: string; productId?: string; status?: string; limit?: number };
export type ExpenseReportFilter = { category?: string; method?: string; limit?: number };

const keyToDate = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function buckets(from: string, to: string) {
  const days = Math.round((keyToDate(to).getTime() - keyToDate(from).getTime()) / 86400000) + 1;
  const granularity: "day" | "month" = days > 92 ? "month" : "day";
  const bucket = (k: string) => (granularity === "day" ? k : `${k.slice(0, 7)}-01`);
  const keys: string[] = [];
  for (let d = keyToDate(from); d <= keyToDate(to); d.setDate(d.getDate() + 1)) { const k = bucket(dayStr(d)); if (keys[keys.length - 1] !== k) keys.push(k); }
  return { granularity, bucket, keys };
}
const group = <T,>(rows: T[], key: (r: T) => string, val: (r: T) => number) => {
  const m = new Map<string, { total: number; count: number }>();
  rows.forEach((r) => { const k = key(r); const c = m.get(k) ?? { total: 0, count: 0 }; c.total += val(r); c.count += 1; m.set(k, c); });
  return [...m.entries()].map(([name, v]) => ({ name, total: round2(v.total), count: v.count })).sort((a, b) => b.total - a.total);
};

/** Preview mode only. Demo sales carry no line items, so there is no per-item breakdown and no product filter. */
/** Preview mode only: the same report from the sample rows. `lines` are the sales' items, keyed by sale id. */
export function demoSalesReport(sales: Sale[], customers: Customer[], from: string, to: string, f: SalesReportFilter, lines: Record<string, SaleItem[]> = {}): SalesReportData {
  const { granularity, bucket, keys } = buckets(from, to);
  const name = (id: string | null) => customers.find((c) => c.id === id)?.name ?? "Walk-in / no customer";
  const rows = sales.filter((s) => s.sale_date >= from && s.sale_date <= to && (!f.customerId || s.customer_id === f.customerId)
    && (!f.status || (f.status === "owing" ? s.payment_status !== "paid" : s.payment_status === f.status))
    // Migration 008: a product filter keeps the sales that contain that item, and the whole report narrows with it.
    && (!f.productId || (lines[s.id] ?? []).some((i) => i.product_id === f.productId)))
    .sort((a, b) => b.sale_date.localeCompare(a.sale_date));
  const total = rows.reduce((t, s) => t + toNumber(s.amount), 0);
  const by = new Map<string, { v: number; n: number }>();
  rows.forEach((s) => { const k = bucket(s.sale_date); const c = by.get(k) ?? { v: 0, n: 0 }; c.v += toNumber(s.amount); c.n += 1; by.set(k, c); });
  return {
    from, to, granularity,
    summary: { count: rows.length, subtotal: round2(rows.reduce((t, s) => t + toNumber(s.subtotal), 0)), discounts: round2(rows.reduce((t, s) => t + toNumber(s.discount_amount), 0)),
      total: round2(total), received: round2(rows.reduce((t, s) => t + toNumber(s.amount_paid), 0)), balance: round2(rows.reduce((t, s) => t + toNumber(s.amount) - toNumber(s.amount_paid), 0)), average: rows.length ? round2(total / rows.length) : 0 },
    series: keys.map((k) => ({ day: k, sales: round2(by.get(k)?.v ?? 0), count: by.get(k)?.n ?? 0 })),
    by_customer: group(rows, (s) => name(s.customer_id), (s) => toNumber(s.amount)).slice(0, 10),
    by_item: (() => {
      // Revenue is the line's share of what was actually charged, so the sale's discount is carried, as in 008.
      const t = new Map<string, { item_type: string; quantity: number; revenue: number }>();
      for (const s of rows)
        for (const i of (lines[s.id] ?? []).filter((i) => !f.productId || i.product_id === f.productId)) {
          const sub = toNumber(s.subtotal);
          const net = sub ? (toNumber(i.line_total) * toNumber(s.amount)) / sub : 0;
          const c = t.get(i.item_name) ?? { item_type: i.item_type, quantity: 0, revenue: 0 };
          t.set(i.item_name, { item_type: c.item_type, quantity: c.quantity + toNumber(i.quantity), revenue: c.revenue + net });
        }
      return [...t.entries()].map(([name, v]) => ({ name, item_type: v.item_type, quantity: v.quantity, revenue: round2(v.revenue) }))
        .sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    })(),
    rows: rows.slice(0, f.limit ?? 500).map((s) => ({ id: s.id, sale_date: s.sale_date, customer: name(s.customer_id), description: s.description, subtotal: toNumber(s.subtotal), discount_amount: toNumber(s.discount_amount), amount: toNumber(s.amount), amount_paid: toNumber(s.amount_paid), balance: round2(toNumber(s.amount) - toNumber(s.amount_paid)), payment_status: s.payment_status })),
  };
}

export function demoExpenseReport(expenses: Expense[], categories: Category[], from: string, to: string, f: ExpenseReportFilter): ExpenseReportData {
  const { granularity, bucket, keys } = buckets(from, to);
  const cat = (e: Expense) => expenseCategory(e, categories);
  const rows = expenses.filter((e) => e.expense_date >= from && e.expense_date <= to
    && (!f.category || (f.category === "none" ? !e.category_id : e.category_id === f.category)) && (!f.method || e.payment_method === f.method))
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  const total = rows.reduce((t, e) => t + toNumber(e.amount), 0);
  const by = new Map<string, { v: number; n: number }>();
  rows.forEach((e) => { const k = bucket(e.expense_date); const c = by.get(k) ?? { v: 0, n: 0 }; c.v += toNumber(e.amount); c.n += 1; by.set(k, c); });
  return {
    from, to, granularity,
    summary: { count: rows.length, total: round2(total), average: rows.length ? round2(total / rows.length) : 0, largest: rows.length ? Math.max(...rows.map((e) => toNumber(e.amount))) : 0 },
    series: keys.map((k) => ({ day: k, expenses: round2(by.get(k)?.v ?? 0), count: by.get(k)?.n ?? 0 })),
    by_category: group(rows, cat, (e) => toNumber(e.amount)),
    by_method: group(rows, (e) => e.payment_method, (e) => toNumber(e.amount)),
    by_vendor: group(rows.filter((e) => e.vendor?.trim()), (e) => e.vendor as string, (e) => toNumber(e.amount)).slice(0, 10),
    rows: rows.slice(0, f.limit ?? 500).map((e) => ({ id: e.id, expense_date: e.expense_date, description: e.description, vendor: e.vendor, category: cat(e), payment_method: e.payment_method, amount: toNumber(e.amount) })),
  };
}

/** Shape returned by the database function cash_flow() (see migration 009). */
export type CashFlowData = {
  from: string; to: string; granularity: "day" | "month";
  summary: { cash_in: number; cash_out: number; net_cash_flow: number; payments_count: number; expenses_count: number; supplier_payments?: number; supplier_payments_count?: number };
  sales_on_credit: number;
  purchases_on_credit?: number;
  series: { day: string; cash_in: number; cash_out: number; net: number; running_net: number }[];
  by_method: { method: string; cash_in: number; cash_out: number }[];
};

/** Preview mode only. Demo sales have no payment dates, so money received is counted on the sale date. */
export function demoCashFlow(sales: Sale[], expenses: Expense[], from: string, to: string): CashFlowData {
  const days = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1;
  const granularity = days > 92 ? "month" : "day";
  const bucket = (k: string) => (granularity === "day" ? k : `${k.slice(0, 7)}-01`);
  const inR = (k: string) => k >= from && k <= to;
  const s = sales.filter((x) => inR(x.sale_date) && toNumber(x.amount_paid) > 0), e = expenses.filter((x) => inR(x.expense_date));
  const keys = new Set<string>();
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) keys.add(bucket(d.toISOString().slice(0, 10)));
  const inBy = new Map<string, number>(), outBy = new Map<string, number>(), meth = new Map<string, { i: number; o: number }>();
  s.forEach((x) => { inBy.set(bucket(x.sale_date), (inBy.get(bucket(x.sale_date)) ?? 0) + toNumber(x.amount_paid)); const m = x.payment_method || "Other"; const c = meth.get(m) ?? { i: 0, o: 0 }; c.i += toNumber(x.amount_paid); meth.set(m, c); });
  e.forEach((x) => { outBy.set(bucket(x.expense_date), (outBy.get(bucket(x.expense_date)) ?? 0) + toNumber(x.amount)); const m = x.payment_method || "Other"; const c = meth.get(m) ?? { i: 0, o: 0 }; c.o += toNumber(x.amount); meth.set(m, c); });
  let run = 0;
  const series = [...keys].sort().map((k) => { const i = round2(inBy.get(k) ?? 0), o = round2(outBy.get(k) ?? 0); run = round2(run + i - o); return { day: k, cash_in: i, cash_out: o, net: round2(i - o), running_net: run }; });
  const cin = round2(s.reduce((t, x) => t + toNumber(x.amount_paid), 0)), cout = round2(e.reduce((t, x) => t + toNumber(x.amount), 0));
  return {
    from, to, granularity,
    summary: { cash_in: cin, cash_out: cout, net_cash_flow: round2(cin - cout), payments_count: s.length, expenses_count: e.length },
    sales_on_credit: round2(sales.filter((x) => inR(x.sale_date)).reduce((t, x) => t + Math.max(0, toNumber(x.amount) - toNumber(x.amount_paid)), 0)),
    series,
    by_method: [...meth.entries()].map(([method, v]) => ({ method, cash_in: round2(v.i), cash_out: round2(v.o) })).sort((a, b) => b.cash_in + b.cash_out - (a.cash_in + a.cash_out)),
  };
}
