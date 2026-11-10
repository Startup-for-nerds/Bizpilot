import { round2 } from "./format";

export type DraftLine = {
  product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  discount: number; // amount in PHP, not a percentage
};

export type SaleTotals = { lineTotals: number[]; subtotal: number; total: number };

/** Same rules as the create_sale() database function. The server recomputes; this is for preview and demo mode. */
export function calcSale(lines: DraftLine[], saleDiscount: number): SaleTotals {
  const lineTotals = lines.map((l) => round2(round2(l.quantity * l.unit_price) - l.discount));
  const subtotal = round2(lineTotals.reduce((s, x) => s + x, 0));
  return { lineTotals, subtotal, total: round2(subtotal - saleDiscount) };
}

export const statusFor = (total: number, paid: number): "unpaid" | "partial" | "paid" =>
  paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partial";
