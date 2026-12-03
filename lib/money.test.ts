// Money maths shown on screen must match the database functions to the centavo. Run: npm test
import { test } from "node:test";
import { strictEqual as eq, deepStrictEqual as same } from "node:assert";
import { round2 } from "./format";
import { calcSale, statusFor } from "./sales-calc";
import { computeCommissions } from "./commissions";
import { creditsOf, equalShares } from "./services";
import { projectStats } from "./projects";
import type { Expense, Project, Sale, SaleItem, SaleStaff } from "./types";

test("round2 rounds half-centavos like Postgres, even with binary noise", () => {
  eq(round2(0.036 * 136.25), 4.91); // 4.90499999... in binary
  eq(round2(3 * 1.005), 3.02);
  eq(round2(2.675), 2.68);
  eq(round2(-2.675), -2.68);
  eq(round2(-0.001), 0);
  eq(round2(1234567.894), 1234567.89);
  // Same answer as exact decimal rounding over many quantity x price pairs (quantity in grams, price in centavos).
  for (let qc = 1; qc <= 5000; qc += 13) for (let pc = 1; pc <= 50000; pc += 97) {
    const exact = Number((BigInt(qc) * BigInt(pc) + BigInt(500)) / BigInt(1000)) / 100;
    if (round2((qc / 1000) * (pc / 100)) !== exact) throw new Error(`${qc / 1000} x ${pc / 100}: got ${round2((qc / 1000) * (pc / 100))}, database gives ${exact}`);
  }
});

test("sale totals: line discounts, then the sale discount", () => {
  const t = calcSale([
    { product_id: null, name: "Rice", quantity: 0.036, unit_price: 136.25, discount: 0 },
    { product_id: null, name: "Soap", quantity: 3, unit_price: 19.99, discount: 0.97 },
  ], 4.91);
  same(t, { lineTotals: [4.91, 59], subtotal: 63.91, total: 59 });
  eq(statusFor(59, 0), "unpaid");
  eq(statusFor(59, 20), "partial");
  eq(statusFor(59, 59), "paid");
});

test("equal split gives the rounding remainder to the first person", () => {
  same(equalShares(3), [33.34, 33.33, 33.33]);
  same(equalShares(2), [50, 50]);
  eq(equalShares(7).reduce((a, b) => a + b, 0).toFixed(2), "100.00");
  same(equalShares(0), []);
});

const sale = (over: Partial<Sale>): Sale => ({ id: "s1", amount: 1000, amount_paid: 500, sale_date: "2026-11-10", staff_id: "ana", ...over } as unknown as Sale);
const item = (o: Partial<SaleItem>): SaleItem => ({ id: "i1", sale_id: "s1", product_id: "svc", line_total: 1000, ...o } as unknown as SaleItem);

test("commission split 60/40 matches the database example (checklist section 20)", () => {
  const split: SaleStaff[] = [
    { id: "a", sale_id: "s1", staff_id: "ana", share_percent: 60 } as unknown as SaleStaff,
    { id: "b", sale_id: "s1", staff_id: "ben", share_percent: 40 } as unknown as SaleStaff,
  ];
  const rows = computeCommissions([sale({})], () => [item({})], () => 10, () => null, "", "", (s) => creditsOf(s, split));
  same(rows, [
    { staff_id: "ana", jobs: 1, revenue: 600, collected: 300, commission: 60, earned: 30, pending: 30 },
    { staff_id: "ben", jobs: 1, revenue: 400, collected: 200, commission: 40, earned: 20, pending: 20 },
  ]);
});

test("commission uses the service's own rate when it has one, and only counts sales in the period", () => {
  const rows = computeCommissions(
    [sale({}), sale({ id: "s2", sale_date: "2026-10-01" })],
    (id) => [item({ sale_id: id, product_id: "svc", line_total: 600 }), item({ id: "i2", sale_id: id, product_id: "other", line_total: 400 })],
    () => 10, (p) => (p === "svc" ? 20 : null), "2026-11-01", "2026-11-30",
  );
  // weighted rate = (600 x 20% + 400 x 10%) / 1000 = 16%; half paid
  same(rows, [{ staff_id: "ana", jobs: 1, revenue: 1000, collected: 500, commission: 160, earned: 80, pending: 80 }]);
});

test("one employee on an unsplit sale gets 100%; no employee gets nothing", () => {
  same(creditsOf(sale({}), []), [{ staff_id: "ana", share: 100 }]);
  same(creditsOf(sale({ staff_id: null }), []), []);
});

test("project profit = billed minus the project's expenses (checklist section 18 example)", () => {
  const p = { id: "p1", budget: 50000 } as unknown as Project;
  const st = projectStats(p,
    [sale({ project_id: "p1", amount: 25000, amount_paid: 10000 } as Partial<Sale>), sale({ id: "other", project_id: null, amount: 999 } as Partial<Sale>)],
    [{ id: "e1", project_id: "p1", amount: 8000 } as unknown as Expense]);
  same(st, { billed: 25000, collected: 10000, outstanding: 15000, expenses: 8000, profit: 17000, margin: 68, budgetUsed: 50, salesCount: 1 });
});

test("uid works without crypto.randomUUID (page opened over plain http on the network)", async () => {
  const { uid } = await import("./uid");
  const real = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  try {
    const ids = new Set(Array.from({ length: 1000 }, uid));
    eq(ids.size, 1000);
    for (const id of ids) if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new Error("not a UUID v4: " + id);
  } finally { Object.defineProperty(crypto, "randomUUID", { value: real, configurable: true }); }
});
