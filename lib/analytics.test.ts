import { strict as assert } from "node:assert";
import { test } from "node:test";
import { accuracyLabel, basedOnLabel, basisLabel, classifyMover, demoForecast, demoMovers, demoStockRunout, forecastWait, hasProjection, listOr, manilaToday, simpleCaveat, stockTiming, trimQty, weekdayName, type Forecast, type StockItem } from "./analytics";
import { moneyShort, qtyUnit } from "./format";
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

/** Same as the one inside analytics.ts: 1 = Monday .. 7 = Sunday. */
const isoDow = (d: Date) => ((d.getDay() + 6) % 7) + 1;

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

/* ---------------- a median of zero is never a figure (migration 040) ---------------- */

test("one sale in nine days gets no daily figure, however many calendar days have passed", () => {
  // The live shape that found this: "Calibrated", 9 days old, one sale of PHP 351.
  const f = demoForecast([sale("only", daysBefore(NOW, 9), 351)], 7, NOW);
  assert.equal(f.mode, "none", "a median of zero must never be shown as PHP 0.00 per day");
  assert.equal(f.reason, "too_few_selling_days");
  assert.equal(f.days_traded, 1);
  assert.equal(f.so_far?.total, 351, "but what was actually taken is still reported");
  assert.match(forecastWait(f).detail, /sold on 1 of the last 9 days/);
});

test("'too early' and 'barely sold' are different sentences, because the advice differs", () => {
  const young = demoForecast(steady(1000, 3), 7, NOW);
  const thin = demoForecast([sale("only", daysBefore(NOW, 9), 351)], 7, NOW);
  assert.equal(young.reason, "not_enough_history");
  assert.equal(thin.reason, "too_few_selling_days");
  assert.match(forecastWait(young).detail, /more day/, "a young shop is told to wait");
  assert.doesNotMatch(forecastWait(thin).detail, /more day/,
    "a sporadic shop must NOT be told to wait - waiting is not what fixes it");
});

test("counting trading days is not enough: the figure itself has to clear zero", () => {
  // This is the case that broke the first draft of 040, which set a floor of 3 trading days.
  // 9 calendar days, so the middle day is the 5th: 4 trading days is still zero, 5 is not.
  // Days 9, 3, 2 and 1 before today: the day-9 sale sets the window to 9 days, so this is 4 trading days in 9.
  const four = [9, 3, 2, 1].map((n) => sale(`s${n}`, daysBefore(NOW, n), 400));
  assert.equal(demoForecast(four, 7, NOW).mode, "none", "4 of 9 days still leaves the middle day empty");
  const five = [...four, sale("s4", daysBefore(NOW, 4), 400)];
  assert.equal(demoForecast(five, 7, NOW).mode, "simple", "5 of 9 puts a real figure in the middle");
  assert.ok((demoForecast(five, 7, NOW).simple_daily ?? 0) > 0);
});

test("a sporadic shop's quiet weekdays are not called closed", () => {
  // 15 sales spread over 50 days, the live "test business" shape. No weekday is established, so nothing may be
  // asserted about any of them - least of all "never sells on this day".
  const rows: Sale[] = [];
  for (let n = 1; n <= 50; n += 4) rows.push(sale(`o${n}`, daysBefore(NOW, n), 1200));
  const f = demoForecast(rows, 7, NOW);
  assert.equal(f.mode, "none");
  assert.equal(f.reason, "too_few_selling_days");
  assert.equal(f.days.filter((d) => d.basis === "closed").length, 0);
});

test("a genuinely closed Sunday keeps its confident zero", () => {
  // The case 040 must not break: six established weekdays make the silent Sunday real knowledge.
  const rows: Sale[] = [];
  for (let n = 1; n <= 70; n++) {
    const d = daysBefore(NOW, n);
    if (isoDow(new Date(d)) !== 7) rows.push(sale(`d${n}`, d, 1000));
  }
  const f = demoForecast(rows, 7, NOW);
  assert.equal(f.mode, "weekday");
  const sunday = f.days.find((d) => d.weekday === 7);
  assert.equal(sunday?.basis, "closed");
  assert.equal(sunday?.projected, 0);
  assert.ok(f.days.filter((d) => d.basis === "ok").length >= 6);
});

/* ---------------- the daily history beside the forecast (migration 041) ---------------- */

test("the history is capped at the window the figures were drawn from", () => {
  const f = demoForecast(steady(1000, 100), 7, NOW);
  assert.equal(f.history?.length, 56, "100 days of trading, but only the 8 weeks the forecast looks at");
  assert.equal(f.history?.[f.history.length - 1].date, f.to, "the newest day is the last complete one");
});

test("a quiet day comes back as zero, never missing", () => {
  // A gap in a bar chart reads as "no data" when the truth is "we were closed".
  const rows: Sale[] = [];
  for (let n = 1; n <= 20; n++) if (n % 3 !== 0) rows.push(sale(`d${n}`, daysBefore(NOW, n), 1000));
  const f = demoForecast(rows, 7, NOW);
  assert.equal(f.history?.length, 20, "every calendar day is present");
  assert.ok((f.history ?? []).some((h) => h.total === 0), "the quiet days are zeros, not holes");
  assert.equal((f.history ?? []).reduce((a, h) => a + h.total, 0),
    rows.reduce((a, s) => a + Number(s.amount), 0), "and the totals are the real takings");
});

test("every mode returns a history, including the ones that refuse to project", () => {
  // A shop too young for a figure is exactly the shop that most needs to see its own sales drawn.
  assert.deepEqual(demoForecast([], 7, NOW).history, [], "no sales is an empty list, never undefined");
  assert.equal(demoForecast(steady(1000, 3), 7, NOW).history?.length, 3);
  assert.equal(demoForecast(steady(1000, 20), 7, NOW).history?.length, 20);
  assert.equal(demoForecast(steady(1000, 40), 7, NOW).history?.length, 40);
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

/* ---------------- review fixes, 21 Nov 2026 (migration 042, first written as 040) ---------------- */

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
  // A whole amount keeps no decimal. Without minimumFractionDigits: 0 the currency style's own minimum (2 for
  // PHP) is clamped to the maximum of 1 and Node's ICU forces a decimal, which is what made this test fail.
  // Chromium never did, so no user saw "₱0.0" - this pins the two to the same answer.
  assert.equal(moneyShort(0), "₱0");
  assert.equal(moneyShort(999), "₱999");
  assert.equal(moneyShort(1500000), "₱1.5M");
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
  // Two one-off sales 38 days apart: no weekday has sold often enough to give a figure.
  // Since Kirk's migration 040 (D-19) this goes further: no weekday is established, so it is not even weekday mode.
  const f = demoForecast([sale("a", daysBefore(NOW, 40), 500), sale("b", daysBefore(NOW, 2), 500)], 7, NOW);
  assert.equal(f.mode, "none");
  assert.equal(f.reason, "too_few_selling_days");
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

/* ---------------- fast and slow movers (migration 045) ---------------- */

const mover = (o: Partial<Parameters<typeof classifyMover>[0]>) => classifyMover({
  recentQty: 60, priorQty: 30, recentDays: 3, priorDays: 3, recentBiggest: 20, priorBiggest: 10, ...o,
});

test("a real move is called a move, in both directions", () => {
  assert.equal(mover({}), "rising");                                        // 30 -> 60
  assert.equal(mover({ recentQty: 32, priorQty: 80, recentDays: 4, priorDays: 4,
                       recentBiggest: 8, priorBiggest: 20 }), "falling");   // 80 -> 32
});

test("a small change is steady, because the wording must not outrun the arithmetic", () => {
  // 20 -> 23 is noise. The bar is 25%.
  assert.equal(mover({ recentQty: 23, priorQty: 20, recentBiggest: 8, priorBiggest: 7 }), "steady");
  assert.equal(mover({ recentQty: 24, priorQty: 20, recentBiggest: 8, priorBiggest: 7 }), "steady");
  assert.equal(mover({ recentQty: 25, priorQty: 20, recentBiggest: 9, priorBiggest: 7 }), "rising");
});

test("one catering order cannot make an item look like it is selling faster", () => {
  // THE case this feature exists to get right. 5 a week before, 5 a week since, plus one order of 100.
  // Raw arithmetic says 15 -> 115, a 666% rise. Nothing about the shop changed.
  assert.equal(mover({ recentQty: 115, priorQty: 15, recentDays: 4, priorDays: 3,
                       recentBiggest: 100, priorBiggest: 5 }), "one_off");
});

test("...but a shop that really does sell in bulk is judged normally", () => {
  // Every order is large; no single one is half the window. This is ordinary trade, not one order.
  assert.equal(mover({ recentQty: 300, priorQty: 300, recentDays: 3, priorDays: 3,
                       recentBiggest: 100, priorBiggest: 100 }), "steady");
  assert.equal(mover({ recentQty: 600, priorQty: 300, recentDays: 6, priorDays: 3,
                       recentBiggest: 100, priorBiggest: 100 }), "rising");
});

test("a dominant order in the EARLIER window is caught too", () => {
  // Otherwise last month's one big order makes an ordinary month look like a collapse.
  assert.equal(mover({ recentQty: 15, priorQty: 115, recentDays: 3, priorDays: 4,
                       recentBiggest: 5, priorBiggest: 100 }), "one_off");
});

test("three selling days in each window, or no trend at all", () => {
  assert.equal(mover({ priorDays: 2 }), "too_few_sales");
  assert.equal(mover({ recentDays: 2 }), "too_few_sales");
  assert.equal(mover({ recentDays: 3, priorDays: 3 }), "rising");
});

test("nothing to compare against is said plainly, not guessed at", () => {
  assert.equal(mover({ priorQty: 0, priorDays: 0, priorBiggest: 0 }), "new");
  assert.equal(mover({ recentQty: 0, recentDays: 0, recentBiggest: 0 }), "stopped");
});

test("a percentage appears only where a trend was actually claimed", () => {
  const m = demoMovers([
    { id: "a", name: "A", unit: "pc", selling_price: 10, is_active: true },
    { id: "b", name: "B", unit: "pc", selling_price: 10, is_active: true },
    { id: "c", name: "C", unit: "pc", selling_price: 10, is_active: true },
    { id: "d", name: "D", unit: "pc", selling_price: 10, is_active: true },
    { id: "e", name: "E", unit: "pc", selling_price: 10, is_active: true },
  ] as unknown as Parameters<typeof demoMovers>[0], NOW);
  for (const i of m.items) {
    const claimed = i.status === "rising" || i.status === "falling" || i.status === "steady";
    assert.equal(i.change_percent != null, claimed,
      `${i.status} should ${claimed ? "" : "not "}carry a percentage`);
  }
  assert.ok(m.items.some((i) => i.status === "one_off"), "the demo must show the one-order case");
});

/* ---------------- units read the way a person writes them ---------------- */

test("a countable unit is pluralised, a measure never is", () => {
  assert.equal(qtyUnit(3, "cup"), "3 cups");
  assert.equal(qtyUnit(1, "cup"), "1 cup");
  assert.equal(qtyUnit(162, "slot"), "162 slots");
  assert.equal(qtyUnit(2, "box"), "2 boxes");
  assert.equal(qtyUnit(2, "pc"), "2 pcs");
  // A measure is already plural-agnostic. "5 kgs" is wrong in a way "5 cup" is not.
  assert.equal(qtyUnit(5, "kg"), "5 kg");
  assert.equal(qtyUnit(12, "L"), "12 L");
  assert.equal(qtyUnit(90, "min"), "90 min");
});

test("a unit the app does not know is left exactly as the owner typed it", () => {
  // Davao shops type their own words. Bolting an "s" onto one is worse than leaving it alone.
  assert.equal(qtyUnit(5, "piraso"), "5 piraso");
  assert.equal(qtyUnit(3, "sako"), "3 sako");
  assert.equal(qtyUnit(2, "kaha"), "2 kaha");
});

test("the owner's capitalisation survives", () => {
  assert.equal(qtyUnit(2, "Cup"), "2 Cups");
  assert.equal(qtyUnit(2, "PC"), "2 PCS");
});

test("no unit, or a fractional quantity, still reads properly", () => {
  assert.equal(qtyUnit(4, null), "4");
  assert.equal(qtyUnit(4, ""), "4");
  assert.equal(qtyUnit(0.5, "kg"), "0.5 kg");
  assert.equal(qtyUnit(1.5, "cup"), "1.5 cups");
  assert.equal(qtyUnit(0, "cup"), "0 cups");
});
