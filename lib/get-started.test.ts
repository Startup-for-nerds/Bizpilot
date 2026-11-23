// The Get started card's steps. Run: npm test
import { test } from "node:test";
import { deepStrictEqual as same, strictEqual as eq } from "node:assert";
import { getStartedSteps, setupDone, type GetStartedInput } from "./get-started";

const fresh: GetStartedInput = {
  role: "owner", canRecordSales: true, canManageStock: true, canSeeExpenses: true, canSeeCosts: true,
  inventoryOn: false, menuOn: false,
  hasProduct: false, hasSale: false, hasExpense: false, hasStock: false, hasDish: false, hasTeam: false,
};
const keys = (i: GetStartedInput) => getStartedSteps(i).map((s) => s.key);

test("a new owner sees the basic steps and the invite step", () => {
  same(keys(fresh), ["product", "sale", "expense", "team"]);
  eq(getStartedSteps(fresh).every((s) => !s.done), true);
});

test("stock and dish steps appear only when their module is on", () => {
  same(keys({ ...fresh, inventoryOn: true, menuOn: true }), ["product", "sale", "expense", "stock", "dish", "team"]);
});

test("the stock step needs the Manage stock switch", () => {
  same(keys({ ...fresh, inventoryOn: true, canManageStock: false }), ["product", "sale", "expense", "team"]);
});

test("managers see no invite step; staff see no card at all", () => {
  same(keys({ ...fresh, role: "manager" }), ["product", "sale", "expense"]);
  same(keys({ ...fresh, role: "staff" }), []);
  same(keys({ ...fresh, role: null }), []);
});

test("someone who cannot record sales does not get the sale step", () => {
  same(keys({ ...fresh, role: "manager", canRecordSales: false }), ["product", "expense"]);
});

test("steps tick themselves off", () => {
  const s = getStartedSteps({ ...fresh, hasProduct: true, hasExpense: true });
  same(s.filter((x) => x.done).map((x) => x.key), ["product", "expense"]);
});

test("the card goes away for good after a product and a sale", () => {
  eq(setupDone({ hasProduct: true, hasSale: true }), true);
  eq(setupDone({ hasProduct: true, hasSale: null }), false);
  same(keys({ ...fresh, hasProduct: true, hasSale: true }), []);
});

test("while the sale check is still loading, the sale step is not ticked", () => {
  eq(getStartedSteps({ ...fresh, hasSale: null }).find((s) => s.key === "sale")?.done, false);
});

test("the dish step needs See costs, because the Menu screen does (review, 23 Nov 2026)", () => {
  same(keys({ ...fresh, role: "manager", menuOn: true, canSeeCosts: false }), ["product", "sale", "expense"]);
  same(keys({ ...fresh, role: "manager", menuOn: true }), ["product", "sale", "expense", "dish"]);
});

test("the expense step needs See expenses, or it could never tick (review, 23 Nov 2026)", () => {
  same(keys({ ...fresh, role: "manager", canSeeExpenses: false }), ["product", "sale"]);
});
