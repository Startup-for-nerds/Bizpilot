"use client";

import { supabase } from "./supabase";
import { explain } from "./errors";
import { round2 } from "./format";

/**
 * The staff home screen's "Today" and "To do" figures (plan 2026-12-04, Part A). No database function: these are
 * plain reads of rows the database already limits to the signed-in person (sales they recorded or are credited for,
 * and the payments on those sales), so a cashier can never see anyone else's money here.
 */
export type MyDay = {
  count: number;                                  // my sales dated today
  total: number;                                  // their amounts
  received: number;                               // money taken today, on any of my sales (an old tab paid today counts)
  byMethod: { method: string; amount: number }[]; // that money by payment method, largest first: for counting the drawer
  unpaidCount: number;                            // my sales with a balance, any date
  unpaidTotal: number;
};

type SaleBit = { amount: number | string; amount_paid?: number | string };
type PaymentBit = { amount: number | string; method?: string | null };

/** The figures from the rows. Kept apart from the fetching so it can be tested. */
export function summarizeDay(today: SaleBit[], payments: PaymentBit[], unpaid: SaleBit[]): MyDay {
  const methods = new Map<string, number>();
  for (const p of payments) {
    const m = (p.method ?? "").trim() || "Other";
    methods.set(m, (methods.get(m) ?? 0) + Number(p.amount));
  }
  const byMethod = [...methods].map(([method, amount]) => ({ method, amount: round2(amount) }))
    .filter((x) => x.amount !== 0)
    .sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method));
  return {
    count: today.length,
    total: round2(today.reduce((t, s) => t + Number(s.amount), 0)),
    received: round2(payments.reduce((t, p) => t + Number(p.amount), 0)),
    byMethod,
    unpaidCount: unpaid.length,
    unpaidTotal: round2(unpaid.reduce((t, s) => t + Number(s.amount) - Number(s.amount_paid ?? 0), 0)),
  };
}

/** Up to 500 open tabs are counted; a shop with more has a bigger problem than this tile. */
const UNPAID_CAP = 500;

export async function fetchMyDay(businessId: string, today: string): Promise<{ data?: MyDay; error?: string }> {
  if (!supabase) return { error: "Not connected." };
  const [s, p, u] = await Promise.all([
    supabase.from("sales").select("amount").eq("business_id", businessId).eq("sale_date", today),
    supabase.from("sale_payments").select("amount, method").eq("business_id", businessId).eq("paid_at", today),
    supabase.from("sales").select("amount, amount_paid").eq("business_id", businessId).neq("payment_status", "paid").limit(UNPAID_CAP),
  ]);
  const err = s.error ?? p.error ?? u.error;
  if (err) return { error: explain(err) };
  return { data: summarizeDay(s.data ?? [], p.data ?? [], u.data ?? []) };
}
