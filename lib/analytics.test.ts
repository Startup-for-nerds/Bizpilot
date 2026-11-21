import { strict as assert } from "node:assert";
import { test } from "node:test";
import { accuracyLabel, basedOnLabel, basisLabel, demoForecast, demoStockRunout, forecastWait, hasProjection, listOr, manilaToday, simpleCaveat, stockTiming, trimQty, weekdayName, type Forecast, type StockItem } from "./analytics";
import { moneyShort } from "./format";
import type { Product, Sale } from "./types";

/**
 * The demo twins have to follow the same rules as migrations 033, 034, 037 and 039, because demo mode is what a
 * shop owner is shown first. A twin that quietly disagrees with the database would demonstrate a product that does
 * not exist. These tests pin the rules that matter most: when a figure is withheld, which tier it comes from, and
 * that one freak sale cannot move it.
 *
 * The tier boundaries are tested from both sides on purpose. They are the whole safety argument for migration 039,
 * so a boundary that silently moves by a day must fail here rather than in a shop.
 */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysBefore = (now: Date, n: number) => iso(new Date(now.getTime() - n * 86400000));

const sale = (id: string, date: string, amount: number): Sale => ({
  id, description: "test", amount, subtotal: amount, discount_amount: 0, amount_paid: amount,
  payment_status: "paid", customer_id: null, sale_date: date, created_at: `${date}T02:00:00.000Z`,
  payment_method: "Cash",
} as Sale);

const NOW = new Date("2026-11-21T08:00:00+08:00");

/** `days` of history ending yesterday, every day selling `amount`. */
function steady(amount: number, days: number, now = NOW): Sale[] {
  const out: Sale[] = [];
  for (let n = 1; n <= days; n++) out.push(sale(`s${n}`, daysBefore(now, n), amount));
  return out;
}

test("no sales at all is said plainly, not shown as a zero forecast", () => {
  const f = demoForecast([], 7, NOW);
  assert.equal(f.enough_data, false);
  assert.equal(f.reason, "no_sales");
  assert.deepEqual(f.days, []);
  assert.match(forecastWait(f).title, /No sales/i);
});

/* ---------------- the three tiers (migration 039) ---------------- */

test("under 7 days: no forward figure at all, but what was taken is still reported", () => {
  const f = demoForecast(steady(1000, 4), 7, NOW);
  assert.equal(f.mode, "none");
  assert.equal(f.enough_data, false);
  assert.equal(f.reason, "not_enough_history");
  assert.equal(f.history_days, 4);
  assert.equal(f.days_to_go, 3, "3 more days until a daily figure");
  assert.equal(f.weekday_in_days, 24, "24 more until the weekday forecast");
  assert.deepEqual(f.days, [], "no day may carry a number this early");
  assert.equal(f.so_far?.total, 4000, "the past is still described");
  assert.equal(f.so_far?.days_traded, 4);
  assert.match(forecastWait(f).detail, /3 more days/);
});

test("the 7-day boundary is exactly where the daily figure starts", () => {
  assert.equal(demoForecast(steady(1000, 6), 7, NOW).mode, "none");
  assert.equal(demoForecast(steady(1000, 7), 7, NOW).mode, "simple");
});

test("the 28-day boundary is exactly where the weekday forecast starts", () => {
  assert.equal(demoForecast(steady(1000, 27), 7, NOW).mode, "simple");
  assert.equal(demoForecast(steady(1000, 28), 7, NOW).mode, "weekday");
});

test("simple mode gives one figure a day and claims nothing about weekdays", () => {
  const f = demoForecast(steady(1000, 20), 7, NOW);
  assert.equal(f.mode, "simple");
  assert.equal(f.enough_data, true);
  assert.equal(f.history_days, 20);
  assert.equal(f.weekday_in_days, 8);
  assert.equal(f.simple_daily, 1000);
  assert.equal(f.days.length, 7);
  for (const d of f.days) {
    assert.equal(d.basis, "simple");
    assert.equal(d.projected, 1000);
    assert.equal(d.weeks_seen, null, "simple mode must not imply a weekday pattern");
    assert.equal(d.days_with_sales, null);
    assert.equal(basisLabel(d), null, "the caveat belongs under the section, not on every day");
  }
  assert.equal(f.trend, null, "there is nothing to compare against yet");
  assert.equal(f.usually_within_percent, null);
});

test("simple mode uses the middle day, so one freak order cannot move it", () => {
  // Ten days: nine ordinary, one PHP 50,000 catering order. The average would be PHP 5,900.
  const rows = steady(1000, 10);
  rows[0] = sale("freak", daysBefore(NOW, 1), 50000);
  const f = demoForecast(rows, 7, NOW);
  assert.equal(f.mode, "simple");
  assert.equal(f.simple_daily, 1000, "the freak order must not become the new normal");
  assert.equal(f.so_far?.best_amount, 50000, "...but it is still visible as the best day so far");
  assert.equal(f.so_far?.total, 59000);
});

test("the caveat under a simple figure says what it rests on and when the real one arrives", () => {
  const f = demoForecast(steady(1000, 20), 7, NOW);
  const words = simpleCaveat(f, (n) => `PHP ${n}`);
  assert.match(words, /20 days/, "it must say how thin the history is");
  assert.match(words, /8 days/, "it must say when day-by-day patterns start");
});

test("every mode reports what has been taken so far", () => {
  for (const days of [3, 20, 40]) {
    const f = demoForecast(steady(1000, days), 7, NOW);
    assert.equal(f.so_far?.days_traded, days, `mode ${f.mode} lost its so-far figures`);
    assert.equal(f.so_far?.typical_day, 1000);
  }
});

test("40 days of steady trading projects that steady figure", () => {
  const f = demoForecast(steady(1000, 40), 7, NOW);
  assert.equal(f.enough_data, true);
  assert.equal(f.days.length, 7);
  for (const d of f.days) {
    assert.equal(d.basis, "ok");
    assert.equal(d.projected, 1000);
  }
  assert.equal(f.total, 7000);
});

test("the window ends yesterday: a part-day today does not drag the figure down", () => {
  const rows = steady(1000, 40);
  rows.push(sale("today", iso(NOW), 50));        // barely started
  const f = demoForecast(rows, 7, NOW);
  assert.equal(f.to, daysBefore(NOW, 1), "history must stop at yesterday");
  assert.equal(f.days[0].projected, 1000, "today's part-day must not enter the average");
  assert.ok((f.month_actual_so_far ?? 0) >= 50, "but today still counts as actual sales");
});

test("one freak sale cannot move a weekday the median covers", () => {
  const rows = steady(1000, 70, NOW);
  // find a Wednesday in the window and put a huge order on it
  const wed = rows.find((r) => new Date(r.sale_date + "T00:00:00Z").getUTCDay() === 3)!;
  rows.push(sale("freak", wed.sale_date, 60_000_000));
  const f = demoForecast(rows, 7, NOW);
  const wednesday = f.days.find((d) => d.weekday === 3)!;
  assert.equal(wednesday.basis, "ok");
  assert.ok(wednesday.projected! < 100_000,
    `the median must ignore the freak sale, got ${wednesday.projected}`);
  assert.ok(wednesday.high! > 1_000_000, "but the usual range should still show it happened");
});

test("a weekday the shop never sells on is a meaningful zero, not missing data", () => {
  // 70 days, but nothing is ever sold on a Sunday
  const rows = steady(1000, 70).filter((r) => new Date(r.sale_date + "T00:00:00Z").getUTCDay() !== 0);
  const f = demoForecast(rows, 7, NOW);
  const sunday = f.days.find((d) => d.weekday === 7)!;
  assert.equal(sunday.basis, "closed");
  assert.equal(sunday.projected, 0);
  assert.equal(sunday.days_with_sales, 0);
  assert.match(basisLabel(sunday)!, /never sells/i);
});

test("a weekday seen often but sold on once or twice gets no figure", () => {
  const rows = steady(1000, 70).filter((r) => new Date(r.sale_date + "T00:00:00Z").getUTCDay() !== 2);
  // one single Tuesday sells
  const tue = iso(new Date(NOW.getTime() - 14 * 86400000));
  const tuesday = new Date(tue + "T00:00:00Z").getUTCDay() === 2 ? tue : daysBefore(NOW, 21);
  rows.push(sale("one-tue", tuesday, 5000));
  const f = demoForecast(rows, 14, NOW);
  // days_with_sales is null in simple mode (migration 039); this fixture has 10 weeks, so it is a number here.
  const thin = f.days.find((d) => (d.days_with_sales ?? 0) > 0 && (d.days_with_sales ?? 0) < 3);
  if (thin) {
    assert.equal(thin.basis, "too_few_selling_days");
    assert.equal(thin.projected, null, "a figure from one or two selling days must be withheld");
    assert.match(basisLabel(thin)!, /Only sold on/);
  }
});

test("the total counts only the days that carry a figure", () => {
  const rows = steady(1000, 70).filter((r) => new Date(r.sale_date + "T00:00:00Z").getUTCDay() !== 0);
  const f = demoForecast(rows, 7, NOW);
  const withNumber = f.days.filter((d) => d.projected !== null);
  const sum = withNumber.reduce((n, d) => n + (d.projected ?? 0), 0);
  assert.equal(f.total, Math.round(sum * 100) / 100);
  assert.equal(f.days_counted, withNumber.length);
});

/* ---------------- stock ---------------- */

const product = (id: string, name: string, qty: number, track = true): Product => ({
  id, name, unit: "pc", selling_price: 10, cost_price: 5, track_stock: track,
  stock_qty: qty, reorder_level: 5, is_active: true,
} as Product);

test("an item with no stock reads as out of stock, never as a date in the past", () => {
  const r = demoStockRunout([product("p1", "Empty", 0)], steady(1000, 40), NOW);
  const item = r.items[0];
  assert.equal(item.status, "out_now");
  assert.equal(item.days_left, 0);
  assert.equal(item.runout_date, null, "an item already out must not be given a run-out date");
});

test("items that do not track stock are left out entirely", () => {
  const r = demoStockRunout([product("p1", "Tracked", 10), product("p2", "Untracked", 10, false)], steady(1000, 40), NOW);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].name, "Tracked");
});

test("the four counts describe every tracked item", () => {
  const r = demoStockRunout(
    [product("p1", "A", 100), product("p2", "B", 0), product("p3", "C", 50)],
    steady(1000, 40), NOW,
  );
  assert.equal(r.counted + r.out_of_stock + r.not_selling + r.still_gathering, r.items.length);
});

/* ---------------- review fixes, 21 Nov 2026 (migration 040) ---------------- */

test("an empty shelf comes first, so it never falls off a long list", () => {
  const items = [product("p1", "Plenty", 500), product("p2", "Empty", 0), product("p3", "Some", 50)];
  const r = demoStockRunout(items, steady(1000, 40), NOW);
  assert.equal(r.items[0].status, "out_now");
  assert.equal(r.items[0].name, "Empty");
});

test("'today' is Manila's date, even before 8am when UTC is still on yesterday", () => {
  const early = new Date("2026-11-21T06:00:00+08:00");      // 20 Nov 22:00 UTC
  assert.equal(manilaToday(early), "2026-11-21");
  const f = demoForecast(steady(1000, 40, early), 7, early);
  assert.equal(f.as_of, "2026-11-21");
  assert.equal(f.to, "2026-11-20", "the window still ends on Manila's yesterday");
});

test("the month total includes the rest of today, without counting today twice", () => {
  // 40 steady days of 1,000; 300 taken so far this morning.
  const rows = steady(1000, 40);
  rows.push(sale("am", iso(NOW), 300));
  const f = demoForecast(rows, 7, NOW);
  // 21 Nov: 9 more days after today (22-30) at 1,000, plus 700 still expected today.
  assert.equal(f.month_projected_rest, 9000 + 700);
  assert.equal(f.month_total, (f.month_actual_so_far ?? 0) + 9700);
  // A big morning is not taken back off the month.
  rows.push(sale("big", iso(NOW), 5000));
  assert.equal(demoForecast(rows, 7, NOW).month_projected_rest, 9000);
});

test("a shop whose only sales are today is on its first day, not 'no sales'", () => {
  const f = demoForecast([sale("t1", iso(NOW), 500)], 7, NOW);
  assert.equal(f.reason, "first_day");
  assert.equal(f.mode, "none");
  assert.match(forecastWait(f).title, /first day/i);
  assert.doesNotMatch(forecastWait(f).title, /No sales/i);
});

test("weekday names come from the number, whatever the time zone", () => {
  assert.equal(weekdayName(1), "Monday");
  assert.equal(weekdayName(7), "Sunday");
});

test("quantities never show four decimals, and accuracy is worded as an average miss", () => {
  assert.equal(trimQty(4.2857), "4.286");
  assert.equal(trimQty(3), "3");
  assert.match(accuracyLabel(12), /on average/);
  assert.doesNotMatch(accuracyLabel(12), /usually within/i);
});


/* ---------------- UI review, 21 Nov 2026 ---------------- */

const item = (over: Partial<StockItem>): StockItem => ({
  product_id: "p", name: "Item", unit: "pc", stock_qty: 10, reorder_level: null, daily_use: 1, days_left: 10,
  runout_date: "2026-12-01", days_of_data: 28, status: "ok", below_reorder_level: false, ...over,
});

test("stock timing: today, a year and more, ordinary days, and the warning threshold", () => {
  assert.deepEqual(stockTiming(item({ days_left: 0 })), { amount: "Today", unit: "", when: "runs out today", urgent: true });
  const far = stockTiming(item({ days_left: 333333, runout_date: "2939-07-11" }));
  assert.equal(far.amount, "1 year+");
  assert.doesNotMatch(far.when ?? "", /2939/, "no run-out date centuries away");
  assert.equal(stockTiming(item({ days_left: 1234 })).amount, "1 year+");
  assert.equal(stockTiming(item({ days_left: 365 })).amount, "365");
  assert.equal(stockTiming(item({ days_left: 7 })).urgent, true);
  assert.equal(stockTiming(item({ days_left: 8 })).urgent, false, "8 days is not 'running out'");
  assert.equal(stockTiming(item({ days_left: 1 })).unit, "day");
  assert.equal(stockTiming(item({ status: "out_now", days_left: 0, runout_date: null })).urgent, true);
});

test("a tiny quantity is never shown as zero", () => {
  assert.equal(trimQty(0.001), "0.001");
  assert.equal(trimQty(1000000), "1,000,000");
});

test("chart axes use compact amounts, so a long one is never cut off", () => {
  assert.equal(moneyShort(120000000), "₱120M");
  assert.equal(moneyShort(2500), "₱2.5K");
});

test("closed days are listed the way a person writes them", () => {
  assert.equal(listOr(["Sunday"]), "Sunday");
  assert.equal(listOr(["Saturday", "Sunday", "Monday", "Tuesday"]), "Saturday, Sunday, Monday or Tuesday");
});

test("a weekday with too little selling names the weekday", () => {
  const d = { date: "2026-11-25", weekday: 3, projected: null, low: null, high: null,
              basis: "too_few_selling_days" as const, weeks_seen: 8, days_with_sales: 1 };
  assert.equal(basisLabel(d), "Only sold on 1 of 8 Wednesdays");
  assert.equal(basisLabel({ ...d, basis: "too_few_weeks", weeks_seen: 1 }), "Only 1 Wednesday so far, needs 3");
});

test("closed days alone are not a projection, so the screen does not show PHP 0.00 as a forecast", () => {
  // Two one-off sales 38 days apart: weekday mode, but no weekday has sold often enough to give a figure.
  const f = demoForecast([sale("a", daysBefore(NOW, 40), 500), sale("b", daysBefore(NOW, 2), 500)], 7, NOW);
  assert.equal(f.mode, "weekday");
  assert.ok(f.days.every((d) => d.basis !== "ok"));
  assert.equal(hasProjection(f), false);
  assert.equal(hasProjection(demoForecast(steady(1000, 40), 7, NOW)), true);
});

test("no trend is claimed without an earlier 4 weeks, and the heading says what the figure rests on", () => {
  const f = demoForecast(steady(1000, 40), 7, NOW);
  assert.equal(f.mode, "weekday");
  assert.equal(f.trend, null, "40 days: nothing to compare 'last month' with");
  assert.equal(basedOnLabel(f, (s) => s), `Based on 5 weeks to ${f.to}`);
  const full = demoForecast(steady(1000, 70), 7, NOW);
  assert.equal(full.trend, 1);
  assert.equal(basedOnLabel(full, (s) => s), `Based on 8 weeks to ${full.to}`);
});
