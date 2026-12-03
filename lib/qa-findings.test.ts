// Live QA break test, 2 Dec 2026, findings 8-21 (docs/reviews/2026-12-02-live-qa-break-test.md). The database side
// of 8, 9 and 10 is migration 048, tested in supabase/tests/22_test_048_qa.sql; these are its TypeScript twins and
// the screen wording. Run: npm test
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { classifyMover, demoStockRunout, moverDetail, rateLabel, type Mover, type Movers } from "./analytics";
import { money, moneyShort, trimQty } from "./format";
import { qty } from "./inventory";
import { marginText } from "./profit";
import type { Product, Sale, SaleItem } from "./types";

const MINUS = "−";

/* ---------------- 8: an item that stopped selling is not running out ---------------- */

test("8: an item last sold more than 14 days ago is 'not selling', with no run-out date", () => {
  const now = new Date("2026-12-02T09:00:00+08:00");
  const cake = { id: "cake", name: "Banana cake", unit: "slice", selling_price: 120, track_stock: true, stock_qty: 30,
    reorder_level: 0, is_active: true, item_type: "product" } as Product;
  const latte = { ...cake, id: "latte", name: "Latte", unit: "cup", stock_qty: 40 } as Product;
  const sales: Sale[] = [];
  const lines: Record<string, SaleItem[]> = {};
  const add = (d: string, productId: string, q: number) => {
    const id = `${productId}-${d}`;
    sales.push({ id, sale_date: d } as Sale);
    lines[id] = [{ product_id: productId, quantity: q } as SaleItem];
  };
  for (let d = new Date("2026-10-07"); d <= new Date("2026-12-01"); d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    if (day <= "2026-11-08") add(day, "cake", 3);
    add(day, "latte", 5);
  }
  const r = demoStockRunout([cake, latte], sales, now, lines);
  const c = r.items.find((i) => i.name === "Banana cake")!;
  assert.equal(c.status, "not_selling");
  assert.equal(c.days_left, null);
  assert.equal(c.last_sold, "2026-11-08");
  assert.equal(r.items.find((i) => i.name === "Latte")!.status, "ok", "an item still selling keeps its run-out date");
});

/* ---------------- 9 and 10: movers ---------------- */

const mover = (o: Partial<Parameters<typeof classifyMover>[0]>) => classifyMover({
  recentQty: 60, priorQty: 30, recentDays: 3, priorDays: 3, recentBiggest: 20, priorBiggest: 10, ...o,
});

test("10: sales that stopped 3 weeks ago read 'stopped', not 'slowing down'", () => {
  assert.equal(mover({ recentQty: 15, priorQty: 84, recentDays: 5, priorDays: 28, recentBiggest: 3, priorBiggest: 3,
                       daysSinceLastSale: 23 }), "stopped");
  assert.equal(mover({ daysSinceLastSale: 13 }), "rising", "13 days is not yet idle");
});

test("9: one catering order of 120 plates (29% of the window) does not make a trend", () => {
  // 9 a day before, 10 a day lately plus one order of 120: +59% raw, +11% without the order.
  assert.equal(mover({ recentQty: 400, priorQty: 252, recentDays: 28, priorDays: 28,
                       recentBiggest: 120, priorBiggest: 9, recentMedian: 10, priorMedian: 9 }), "one_off");
});

test("9: a shop whose every order grew is still 'selling faster' (no outlier: biggest = median)", () => {
  assert.equal(mover({ recentQty: 16, priorQty: 12, recentDays: 4, priorDays: 4,
                       recentBiggest: 4, priorBiggest: 3, recentMedian: 4, priorMedian: 3 }), "rising");
  // and the 045 rice shop still reads steady
  assert.equal(mover({ recentQty: 12, priorQty: 12, recentDays: 4, priorDays: 4,
                       recentBiggest: 3, priorBiggest: 3, recentMedian: 3, priorMedian: 3 }), "steady");
});

test("9: a big order in the EARLIER window cannot fake a fall either", () => {
  assert.equal(mover({ recentQty: 280, priorQty: 400, recentDays: 28, priorDays: 28,
                       recentBiggest: 10, priorBiggest: 120, recentMedian: 10, priorMedian: 10 }), "one_off");
});

test("9 and 10: the sentence says when it last sold, and how big the one order was", () => {
  const movers = { counted_to: "2026-12-01", window_days: 28, needs_days: 3 } as Movers;
  const date = (s: string) => s;
  const stopped = { status: "stopped", unit: "slice", recent_qty: 15, prior_qty: 84, last_sold: "2026-11-08" } as Mover;
  assert.equal(moverDetail(stopped, movers, trimQty, date), "Last sold 2026-11-08, nothing in the 23 days since");
  const big = { status: "one_off", unit: "plate", recent_qty: 400, prior_qty: 252, big_order_qty: 120, big_order_recent: true } as Mover;
  assert.match(moverDetail(big, movers, trimQty, date), /^400 plates in 28 days, but one order of 120 plates accounts for the change/);
});

/* ---------------- 13: true minus sign ---------------- */

test("13: negative money, quantities and margins use a true minus sign", () => {
  assert.equal(money(-120861), `${MINUS}₱120,861.00`);
  assert.equal(money(120861), "₱120,861.00");
  assert.equal(moneyShort(-2500).startsWith(MINUS), true);
  assert.equal(trimQty(-3), `${MINUS}3`);
  assert.equal(qty(-3.5), `${MINUS}3.5`);
  assert.equal(marginText(-12.5), `${MINUS}12.5%`);
  assert.equal(marginText(0), "0%");
});

/* ---------------- 15: rates carry the unit ---------------- */

test("15: a rate says what it counts", () => {
  assert.equal(rateLabel(6 / 7, "kg"), "about 6 kg a week");
  assert.equal(rateLabel(12, "cup"), "about 12 cups a day");
  assert.equal(rateLabel(1, "cup"), "about 1 cup a day");
  assert.equal(rateLabel(0.036, "bottle (500 ml)"), "about 1 bottle (500 ml) a month", "an owner's own unit is left alone");
  assert.equal(rateLabel(3.2857), "about 3.3 a day", "no unit, no change");
});
