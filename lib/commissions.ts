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
  credits: (sale: Sale) => { staff_id: string; share: number }[] = (s) => (s.staff_id ? [{ staff_id: s.staff_id, share: 100 }] : []),
): CommissionRow[] {
  const by = new Map<string, CommissionRow>();
  for (const s of sales) {
    if ((from && s.sale_date < from) || (to && s.sale_date > to)) continue;
    const items = itemsOf(s.id), total = items.reduce((t, i) => t + Number(i.line_total), 0);
    const amount = Number(s.amount), paid = Math.min(Number(s.amount_paid), amount);
    for (const cr of credits(s)) {
      const base = empRate(cr.staff_id);
      const weighted = items.reduce((t, i) => t + Number(i.line_total) * ((i.product_id ? serviceRate(i.product_id) : null) ?? base), 0);
      const eff = total > 0 ? weighted / total : base;
      const part = (amount * cr.share) / 100, partPaid = (paid * cr.share) / 100;
      const commission = r2((part * eff) / 100), earned = amount > 0 ? r2((part * eff / 100) * paid / amount) : 0;
      const row = by.get(cr.staff_id) ?? { staff_id: cr.staff_id, jobs: 0, revenue: 0, collected: 0, commission: 0, earned: 0, pending: 0 };
      row.jobs += 1; row.revenue = r2(row.revenue + part); row.collected = r2(row.collected + partPaid);
      row.commission = r2(row.commission + commission); row.earned = r2(row.earned + earned); row.pending = r2(row.commission - row.earned);
      by.set(cr.staff_id, row);
    }
  }
  return [...by.values()].sort((a, b) => b.commission - a.commission);
}
