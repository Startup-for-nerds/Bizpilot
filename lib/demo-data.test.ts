// The sample data the demo runs on has to hold together, because every screen is judged on it. Run: npm test
import { test } from "node:test";
import assert from "node:assert";
import { DEMO_PRODUCTS, DEMO_RECIPE_LINES, DEMO_SALES, DEMO_SALE_LINES } from "./demo-data";
import { demoStockRunout } from "./analytics";
import { demoSummary } from "./dashboard";
import { demoSalesReport } from "./reports";

test("every sale's lines come to its amount", () => {
  for (const s of DEMO_SALES) {
    const items = DEMO_SALE_LINES[s.id];
    assert.ok(items && items.length, `sale ${s.id} has no lines`);
    const sum = Math.round(items.reduce((n, i) => n + i.line_total, 0) * 100) / 100;
    assert.equal(sum, s.subtotal, `sale ${s.id}: lines come to ${sum}, the sale says ${s.subtotal}`);
  }
});

test("the four fixed amounts the owner's checklist looks for are unchanged", () => {
  const by = (id: string) => DEMO_SALES.find((s) => s.id === id)!.amount;
  assert.equal(by("s1"), 12800);
  assert.equal(by("s2"), 6450);
  assert.equal(by("s3"), 9200);
  assert.equal(by("s4"), 3850);   // docs/TEST_CHECKLIST.md searches for "3850"
});

test("every line names a product that exists, at that product's price", () => {
  for (const items of Object.values(DEMO_SALE_LINES))
    for (const i of items) {
      if (!i.product_id) continue;                       // the catering order is a custom line, on purpose
      const p = DEMO_PRODUCTS.find((p) => p.id === i.product_id);
      assert.ok(p, `line names ${i.product_id}, which is not in the catalogue`);
      assert.equal(i.item_name, p.name);
      assert.equal(i.unit_price, p.selling_price, `${p.name} is sold at a price it is not listed at`);
    }
});

test("stock run-out is computed from the lines, not shared out evenly", () => {
  const r = demoStockRunout(DEMO_PRODUCTS, DEMO_SALES, new Date(), DEMO_SALE_LINES, DEMO_RECIPE_LINES);
  const rate = (id: string) => r.items.find((i) => i.product_id === id)?.daily_use ?? null;
  // The old even share gave every tracked item the same whole number. Real lines cannot.
  const rates = r.items.map((i) => i.daily_use).filter((n): n is number => n !== null);
  assert.ok(new Set(rates).size > 1, "every item still shows the same rate, so usage is still being shared out");

  // A latte is not stocked itself; it draws down beans and milk through its recipe, as recipe_use does for real.
  assert.ok((rate("p6") ?? 0) > 0, "fresh milk is used by the latte and must show a rate");
  assert.ok((rate("p5") ?? 0) > 0, "coffee beans are used by the latte and must show a rate");
  assert.ok((rate("p6") ?? 0) > (rate("p5") ?? 0), "a latte takes 0.25 L of milk and 0.018 kg of beans");
});

test("sales without lines still get a rate, so the QA variants keep working", () => {
  const r = demoStockRunout(DEMO_PRODUCTS, DEMO_SALES, new Date(), {}, DEMO_RECIPE_LINES);
  assert.ok(r.items.some((i) => i.status === "ok"), "no lines at all must fall back, not empty the card");
});

test("the demo twins read the lines instead of reporting zero", () => {
  const from = DEMO_SALES.map((s) => s.sale_date).sort()[0];
  const to = DEMO_SALES.map((s) => s.sale_date).sort().at(-1)!;
  const d = demoSummary(DEMO_SALES, [], [], from, to, DEMO_SALE_LINES);
  assert.ok(d.gross_profit.cogs > 0, "cost of goods was hard-coded to 0 before the sales had items");
  assert.equal(d.gross_profit.profit, Math.round((d.sales.total - d.gross_profit.cogs) * 100) / 100);
  // Every product line carries its catalogue cost, so coverage is complete; the consultation is a service and is
  // left out of the measure entirely, exactly as migration 005 leaves it out.
  assert.equal(d.gross_profit.coverage_pct, 100);
  assert.equal(d.gross_profit.missing_cost_items, 0);
  assert.ok(d.top_items.length > 0, "best sellers can be worked out now");
  assert.equal(d.top_items[0].name, "Iced Coffee 16oz", "the staple should lead the best sellers");

  const r = demoSalesReport(DEMO_SALES, [], from, to, {}, DEMO_SALE_LINES);
  assert.ok(r.by_item.length > 0);
  // A product filter keeps only the sales that contain it (migration 008).
  const coffee = demoSalesReport(DEMO_SALES, [], from, to, { productId: "p3" }, DEMO_SALE_LINES);
  assert.ok(coffee.summary.count < r.summary.count, "the product filter must narrow the report");
  assert.deepEqual(coffee.by_item.map((i) => i.name), ["Business Consultation (1 hr)"]);
});
