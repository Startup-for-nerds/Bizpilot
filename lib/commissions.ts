import type { Sale, SaleItem } from "./types";

/** Per employee, for a date range. Mirrors the database function staff_commissions() (used in demo mode). */
export type CommissionRow = { staff_id: string; jobs: number; revenue: number; collected: number; commission: number; earned: number; pending: number };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Commission on the sale amount after discounts. Each sale line uses the service's own rate if it has one, otherwise the employee's
 * default rate. Earned = the part matching what the customer has paid so far; pending = the rest.
 */
export function computeCommissions(
  sales: Sale[], itemsOf: (saleId: string) => SaleItem[], empRate: (staffId: string) => number,
  serviceRate: (productId: string) => number | null, from: string, to: string,
): CommissionRow[] {
  const by = new Map<string, CommissionRow>();
  for (const s of sales) {
    if (!s.staff_id || (from && s.sale_date < from) || (to && s.sale_date > to)) continue;
    const base = empRate(s.staff_id), items = itemsOf(s.id);
    const total = items.reduce((t, i) => t + Number(i.line_total), 0);
    const weighted = items.reduce((t, i) => t + Number(i.line_total) * ((i.product_id ? serviceRate(i.product_id) : null) ?? base), 0);
    const eff = total > 0 ? weighted / total : base;
    const amount = Number(s.amount), paid = Math.min(Number(s.amount_paid), amount);
    const commission = r2((amount * eff) / 100), earned = amount > 0 ? r2((commission * paid) / amount) : 0;
    const row = by.get(s.staff_id) ?? { staff_id: s.staff_id, jobs: 0, revenue: 0, collected: 0, commission: 0, earned: 0, pending: 0 };
    row.jobs += 1; row.revenue = r2(row.revenue + amount); row.collected = r2(row.collected + paid);
    row.commission = r2(row.commission + commission); row.earned = r2(row.earned + earned); row.pending = r2(row.commission - row.earned);
    by.set(s.staff_id, row);
  }
  return [...by.values()].sort((a, b) => b.commission - a.commission);
}
