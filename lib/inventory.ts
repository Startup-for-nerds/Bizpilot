import { minus, round2 } from "./format";
import type { Product, StockMovementType } from "./types";
import type { StockItem } from "./analytics";

export type StockState = "out" | "low" | "ok";
export const isTracked = (p: Product) => p.item_type === "product" && !!p.track_stock;
export const stockOf = (p: Product) => Number(p.stock_qty ?? 0);

/** out = nothing (or less) on hand; low = at or below the reorder level you set. */
export function stockState(p: Product): StockState {
  const q = stockOf(p), r = Number(p.reorder_level ?? 0);
  if (q <= 0) return "out";
  return r > 0 && q <= r ? "low" : "ok";
}

export type StockSummary = {
  tracked: number; units: number; costValue: number; retailValue: number; potentialProfit: number;
  out: number; low: number; negative: number; missingCost: number;
};

/** Valuation uses the product's current (average) cost price. Negative stock counts as zero value. */
export function summarizeStock(products: Product[]): StockSummary {
  const t = products.filter((p) => isTracked(p) && p.is_active);
  let units = 0, cost = 0, retail = 0, out = 0, low = 0, negative = 0, missing = 0;
  for (const p of t) {
    const q = Math.max(0, stockOf(p));
    units += q; cost += q * (p.cost_price ?? 0); retail += q * p.selling_price;
    const st = stockState(p);
    if (st === "out") out++; else if (st === "low") low++;
    if (stockOf(p) < 0) negative++;
    if (p.cost_price == null) missing++;
  }
  return { tracked: t.length, units: round2(units), costValue: round2(cost), retailValue: round2(retail), potentialProfit: round2(retail - cost), out, low, negative, missingCost: missing };
}

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  stock_in: "Stock in", sale: "Sold", sale_return: "Sale deleted (returned)", adjustment: "Adjustment", damaged: "Damaged / lost", recipe_use: "Used in a dish",
};

export const qty = (n: number) => minus(new Intl.NumberFormat("en-PH", { maximumFractionDigits: 4 }).format(n));

/**
 * What needs restocking, one rule for every screen (audit 23 Nov 2026: the Overview said "10 to restock" while
 * Inventory said "6 running low, 1 out", because only the Overview looked at run-out days).
 *   out   nothing on hand
 *   low   at or below the reorder level you set
 *   soon  above the reorder level, but the sales rate says it runs out within RUNNING_OUT_DAYS
 * Each item lands in exactly one bucket, so the counts add up the same everywhere.
 */
export const RUNNING_OUT_DAYS = 7;
export type Restock = "out" | "low" | "soon" | null;

export function restockState(p: Product, run?: StockItem): Restock {
  const st = stockState(p);
  if (st === "out") return "out";
  if (st === "low") return "low";
  if (run?.status === "ok" && run.days_left != null && run.days_left <= RUNNING_OUT_DAYS) return "soon";
  return null;
}

/** Counts for the active tracked products, using the run-out figures where they are known. */
export function restockSummary(products: Product[], runs: StockItem[] = []) {
  const byId = new Map(runs.map((r) => [r.product_id, r]));
  let out = 0, low = 0, soon = 0;
  for (const p of products) {
    if (!isTracked(p) || !p.is_active) continue;
    const s = restockState(p, byId.get(p.id));
    if (s === "out") out++; else if (s === "low") low++; else if (s === "soon") soon++;
  }
  return { out, low, soon, total: out + low + soon, byId };
}
