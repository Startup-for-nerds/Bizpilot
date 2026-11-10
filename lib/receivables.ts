import { round2, toNumber } from "./format";
import type { Customer, Sale } from "./types";

export type AgingBucket = "d0_30" | "d31_60" | "d61_90" | "d90_plus";
export const BUCKET_LABEL: Record<AgingBucket, string> = { d0_30: "0–30 days", d31_60: "31–60 days", d61_90: "61–90 days", d90_plus: "Over 90 days" };
export const BUCKETS = Object.keys(BUCKET_LABEL) as AgingBucket[];

/** Shape returned by the database function receivables_aging() (see migration 007). */
export type Receivables = {
  as_of: string; total: number; count: number;
  buckets: Record<AgingBucket, { total: number; count: number }>;
  customers: { customer_id: string | null; name: string; total: number; count: number; oldest_days: number; d0_30: number | null; d31_60: number | null; d61_90: number | null; d90_plus: number | null }[];
  sales: { id: string; sale_date: string; customer: string; description: string; amount: number; amount_paid: number; balance: number; payment_status: "paid" | "partial" | "unpaid"; days: number; bucket: AgingBucket }[];
};

const keyToDate = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const bucketFor = (days: number): AgingBucket => (days <= 30 ? "d0_30" : days <= 60 ? "d31_60" : days <= 90 ? "d61_90" : "d90_plus");

/** Preview mode only: the same report from the in-memory demo rows. Connected mode is computed by the database. */
export function demoReceivables(sales: Sale[], customers: Customer[], asOf: string): Receivables {
  const open = sales
    .filter((s) => s.payment_status !== "paid" && toNumber(s.amount) - toNumber(s.amount_paid) > 0 && s.sale_date <= asOf)
    .map((s) => {
      const days = Math.max(0, Math.round((keyToDate(asOf).getTime() - keyToDate(s.sale_date).getTime()) / 86400000));
      return {
        id: s.id, sale_date: s.sale_date, customer_id: s.customer_id, customer: customers.find((c) => c.id === s.customer_id)?.name ?? "Walk-in / no customer",
        description: s.description, amount: toNumber(s.amount), amount_paid: toNumber(s.amount_paid), balance: round2(toNumber(s.amount) - toNumber(s.amount_paid)),
        payment_status: s.payment_status, days, bucket: bucketFor(days),
      };
    });
  const buckets = Object.fromEntries(BUCKETS.map((b) => {
    const rows = open.filter((x) => x.bucket === b);
    return [b, { total: round2(rows.reduce((t, x) => t + x.balance, 0)), count: rows.length }];
  })) as Receivables["buckets"];
  const byCustomer = new Map<string, typeof open>();
  open.forEach((x) => byCustomer.set(x.customer_id ?? "", [...(byCustomer.get(x.customer_id ?? "") ?? []), x]));
  const customerRows = [...byCustomer.entries()].map(([id, rows]) => {
    const sum = (b: AgingBucket) => { const r = rows.filter((x) => x.bucket === b); return r.length ? round2(r.reduce((t, x) => t + x.balance, 0)) : null; };
    return { customer_id: id || null, name: rows[0].customer, total: round2(rows.reduce((t, x) => t + x.balance, 0)), count: rows.length, oldest_days: Math.max(...rows.map((x) => x.days)), d0_30: sum("d0_30"), d31_60: sum("d31_60"), d61_90: sum("d61_90"), d90_plus: sum("d90_plus") };
  }).sort((a, b) => b.total - a.total);
  return {
    as_of: asOf, total: round2(open.reduce((t, x) => t + x.balance, 0)), count: open.length, buckets, customers: customerRows,
    sales: open.sort((a, b) => b.days - a.days || b.balance - a.balance).map(({ customer_id: _c, ...x }) => x),
  };
}
