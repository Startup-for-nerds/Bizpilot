// One restock rule for the Overview and Inventory, plain-language rates, and the cost-price warning
// (fixes from the live audit, 23 Nov 2026). Run: npm test
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { restockState, restockSummary, RUNNING_OUT_DAYS } from "./inventory";
import { rateLabel, type StockItem } from "./analytics";
import { costCoverageNote } from "./dashboard";
import type { Product } from "./types";

const product = (id: string, qty: number, reorder: number | null, extra: Partial<Product> = {}): Product => ({
  id, name: id, unit: "pc", selling_price: 10, cost_price: 5, item_type: "product", track_stock: true,
  stock_qty: qty, reorder_level: reorder, is_active: true, ...extra,
} as Product);
const run = (id: string, daysLeft: number | null, status: StockItem["status"] = "ok"): StockItem => ({
  product_id: id, name: id, unit: "pc", stock_qty: 10, reorder_level: null, daily_use: 1, days_left: daysLeft,
  runout_date: null, days_of_data: 28, status, below_reorder_level: false,
});

test("each item lands in exactly one restock bucket: out, then low, then running out soon", () => {
  assert.equal(restockState(product("a", 0, 5), run("a", 0, "out_now")), "out");
  assert.equal(restockState(product("b", 3, 5), run("b", 2)), "low", "at the reorder level counts as low even if it also runs out soon");
  assert.equal(restockState(product("c", 50, 5), run("c", RUNNING_OUT_DAYS)), "soon");
  assert.equal(restockState(product("d", 50, 5), run("d", RUNNING_OUT_DAYS + 1)), null);
  assert.equal(restockState(product("e", 50, 5)), null, "no run-out figure yet: only the reorder level decides");
});

test("the summary counts the same items the Overview lists, and skips inactive or untracked ones", () => {
  const items = [
    product("out", 0, 5), product("low", 2, 5), product("soon", 40, 5), product("fine", 40, 5),
    product("off", 0, 5, { is_active: false }), product("untracked", 0, 5, { track_stock: false }),
  ];
  const s = restockSummary(items, [run("soon", 3), run("fine", 30)]);
  assert.deepEqual({ out: s.out, low: s.low, soon: s.soon, total: s.total }, { out: 1, low: 1, soon: 1, total: 3 });
});

test("rates read the way a person says them", () => {
  assert.equal(rateLabel(12.4), "about 12 a day");
  assert.equal(rateLabel(3.2857), "about 3.3 a day");
  assert.equal(rateLabel(1), "about 1 a day");
  assert.equal(rateLabel(0.5), "about 4 a week", "under one a day reads per week");
  assert.equal(rateLabel(0.15), "about 1 a week");
  assert.equal(rateLabel(0.036), "about 1 a month", "the slow seller from the live test");
  assert.equal(rateLabel(0.09), "about 3 a month");
  assert.equal(rateLabel(0.05), "about 2 a month");
  assert.equal(rateLabel(1234.4), "about 1,234 a day");
  assert.equal(rateLabel(0), "none lately");
});

test("the cost-price warning does not tell the owner to fix one-off items they cannot fix", () => {
  const words = costCoverageNote(76.3, 1);
  assert.match(words, /76\.3%/);
  assert.match(words, /1 item line without one/);
  assert.match(words, /one-off items/);
  assert.match(costCoverageNote(50, 1284), /1,284 item lines/);
});
