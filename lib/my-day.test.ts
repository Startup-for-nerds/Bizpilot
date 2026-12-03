// The staff home screen's "Today" figures (lib/my-day.ts). Run: npm test
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { summarizeDay } from "./my-day";

test("today: sales, money taken by method (largest first), and open tabs", () => {
  const d = summarizeDay(
    [{ amount: 110 }, { amount: "240.50" }],
    [{ amount: 110, method: "Cash" }, { amount: 100, method: "GCash" }, { amount: 50, method: "Cash" }, { amount: 30, method: "" }],
    [{ amount: 500, amount_paid: 200 }, { amount: "90", amount_paid: "0" }],
  );
  assert.equal(d.count, 2);
  assert.equal(d.total, 350.5);
  assert.equal(d.received, 290);
  assert.deepEqual(d.byMethod, [{ method: "Cash", amount: 160 }, { method: "GCash", amount: 100 }, { method: "Other", amount: 30 }]);
  assert.equal(d.unpaidCount, 2);
  assert.equal(d.unpaidTotal, 390);
});

test("an empty day is all zeros, with no payment methods listed", () => {
  assert.deepEqual(summarizeDay([], [], []), { count: 0, total: 0, received: 0, byMethod: [], unpaidCount: 0, unpaidTotal: 0 });
});
