import { round2 } from "./format";
import type { Product, StockMovementType } from "./types";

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

export const qty = (n: number) => new Intl.NumberFormat("en-PH", { maximumFractionDigits: 4 }).format(n);
