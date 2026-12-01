// Dev-only demo persona: BACKSTAGE PH, a dance studio on Emilio Jacinto Street, Davao City.
//
// Built to show the dashboard with a real services business rather than the generic retail sample. Two revenue
// lines, as the studio actually runs them: weekend classes, and the two studios rented out by the hour. Like
// every other `?data=` variant this never runs in a production build.
//
// WHAT IS REAL. The name, the city and the two revenue lines are from backstageph.com. The rates and the
// timetable are from the studio's own posters:
//
//   Classes    PRE-REG PHP 300 | WALK-IN PHP 400
//   Studio A   up to 50-60 for classes. Regular 10AM-6PM PHP 700/hr, peak from 6PM PHP 750/hr
//   Studio B   up to 25-30 for classes. Regular 10AM-6PM PHP 450/hr, peak from 6PM PHP 500/hr
//   Classes    30 people at the most, usually 15 to 25 - from the owner. Note this is lower than Studio A's
//              floor capacity: it is the class that fills, not the room.
//              both inclusive of speakers, air-conditioning and mirrors; student rate is PHP 50 off
//   Timetable  Fri: Open Style 6:15pm (Nicco), Open Style 8pm (Yuwe), both Studio B
//              Sat: Heels 6:15pm (Abby) and Open Style 8pm (Lyod) in Studio A; House 8pm (Albert) in Studio B
//
// WHAT IS INVENTED, because no public source gives it: the student names, how
// often the studios are rented, the merchandise, and every figure that follows from those. The owner should read
// the shapes as right and the volumes as a guess to be corrected.
//
// The trading pattern is what makes this worth looking at. A studio that teaches Friday to Sunday, rents the
// floor through the week and closes on Mondays gives the analytics something real: three busy days, three quiet
// ones, and one that has to read as "closed" rather than as "no data".
import type { Appointment, Customer, Product, Sale, StaffMember } from "./types";
import { classifyMover, type Mover, type Movers, type MoverStatus, type StockItem, type StockRunout } from "./analytics";

const HISTORY_DAYS = 70;              // ten weeks, so the weekday forecast has its full 8-week window
const PRE_REG = 300;
const WALK_IN = 400;
const RATE = { A_REG: 700, A_PEAK: 750, B_REG: 450, B_PEAK: 500 };
const CLASS_MAX = 30;                 // the owner's ceiling; a class usually runs 15 to 25

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const dateOnly = (n: number) => daysAgo(n).slice(0, 10);
/** Deterministic wobble, so two runs of the demo show the same studio. */
const wob = (seed: number, span: number) => ((seed * 37) % span);

export const BACKSTAGE_STAFF: StaffMember[] = [
  { id: "bs-nicco",  name: "Nicco",  title: "Open Style",  created_at: daysAgo(400) },
  { id: "bs-yuwe",   name: "Yuwe",   title: "Open Style",  created_at: daysAgo(380) },
  { id: "bs-abby",   name: "Abby",   title: "Heels",       created_at: daysAgo(330) },
  { id: "bs-lyod",   name: "Lyod",   title: "Open Style",  created_at: daysAgo(300) },
  { id: "bs-albert", name: "Albert", title: "House",       created_at: daysAgo(150) },
].map((s) => ({ ...s, phone: null, active: true, status: "active", end_date: null })) as StaffMember[];

// Classes are listed at the walk-in price, because that is the price on the door; a pre-registered booking is the
// same class taken at PHP 300. Studios are listed at their peak rate for the same reason.
export const BACKSTAGE_PRODUCTS: Product[] = [
  { id: "bp-open",    item_type: "service", name: "Open Style",        unit: "slot", selling_price: WALK_IN,     cost_price: 150, track_stock: false },
  { id: "bp-heels",   item_type: "service", name: "Heels",             unit: "slot", selling_price: WALK_IN,     cost_price: 150, track_stock: false },
  { id: "bp-house",   item_type: "service", name: "House",             unit: "slot", selling_price: WALK_IN,     cost_price: 150, track_stock: false },
  { id: "bp-studioA", item_type: "service", name: "Studio A rental",   unit: "hour", selling_price: RATE.A_PEAK, cost_price: 0,   track_stock: false },
  { id: "bp-studioB", item_type: "service", name: "Studio B rental",   unit: "hour", selling_price: RATE.B_PEAK, cost_price: 0,   track_stock: false },
  { id: "bp-tee",     item_type: "product", name: "Backstage tee",     unit: "pc",   selling_price: 550, cost_price: 320, track_stock: true, stock_qty: 14, reorder_level: 10 },
  { id: "bp-tote",    item_type: "product", name: "Backstage tote",    unit: "pc",   selling_price: 350, cost_price: 190, track_stock: true, stock_qty: 3,  reorder_level: 6 },
].map((p) => ({ ...p, category_id: null, description: null, sku: null, is_active: true,
                created_at: daysAgo(HISTORY_DAYS + 20) })) as Product[];

const FIRST = ["Andrea", "Bea", "Carlo", "Danica", "Elijah", "Faith", "Gab", "Hannah", "Ivan", "Jaz", "Kyla",
  "Lance", "Mika", "Nico", "Oliver", "Patricia", "Quennie", "Rafa", "Sam", "Thea", "Ube", "Vince", "Wendy",
  "Xyrelle", "Yna", "Zeke", "Aya", "Bryan", "Cess", "Dom", "Erin", "Fritz", "Gelo", "Hazel", "Ian", "Joyce"];
const LAST = ["Abad", "Bautista", "Cruz", "Dizon", "Esguerra", "Flores", "Gamboa", "Hizon", "Ilagan", "Javier",
  "Katigbak", "Lazaro", "Magno", "Navarro", "Ocampo"];

/**
 * The roster has to be big enough for the class numbers to make sense. The first version of this had 36 students
 * covering 563 bookings a month, which works out at 15.6 visits each - every student at nearly every class, which
 * is not how a dance studio works. Around 180 on the books puts the average near 3 visits a month, with a core of
 * regulars who come weekly and a long tail who drop in. Checking that ratio is the only way the error showed up.
 */
export const BACKSTAGE_CUSTOMERS: Customer[] = Array.from({ length: 180 }, (_, i) => ({
  id: `bc${i}`,
  name: `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length]}`,
  email: null, phone: null, address: null, notes: null,
  created_at: daysAgo(Math.max(1, HISTORY_DAYS - wob(i, 68))),
})) as Customer[];

/**
 * Who is in the room. A fifth of the roster are regulars who account for about half the bookings; the rest drop
 * in. Deterministic, so the demo is the same studio every time it is opened.
 */
const pickStudent = (seed: number) => {
  const regulars = Math.floor(BACKSTAGE_CUSTOMERS.length / 5);
  return wob(seed, 10) < 5
    ? BACKSTAGE_CUSTOMERS[(seed * 13) % regulars]
    : BACKSTAGE_CUSTOMERS[regulars + ((seed * 29) % (BACKSTAGE_CUSTOMERS.length - regulars))];
};

type Session = { product: string; label: string; staff: string; studio: "A" | "B" };
/** Straight off the weekly schedule posters. Sunday is the owner's "Friday to Sunday", not on those two sheets. */
const TIMETABLE: Record<number, Session[]> = {
  5: [ // Friday — Studio B
    { product: "bp-open",  label: "Open Style 6:15pm", staff: "bs-nicco", studio: "B" },
    { product: "bp-open",  label: "Open Style 8pm",    staff: "bs-yuwe",  studio: "B" },
  ],
  6: [ // Saturday — Studio A and Studio B
    { product: "bp-heels", label: "Heels 6:15pm",      staff: "bs-abby",   studio: "A" },
    { product: "bp-open",  label: "Open Style 8pm",    staff: "bs-lyod",   studio: "A" },
    { product: "bp-house", label: "House 8pm",         staff: "bs-albert", studio: "B" },
  ],
  7: [ // Sunday
    { product: "bp-open",  label: "Open Style 4pm",    staff: "bs-nicco",  studio: "B" },
    { product: "bp-heels", label: "Heels 6:15pm",      staff: "bs-abby",   studio: "A" },
  ],
};

/**
 * Ten weeks of trading. Classes Friday to Sunday, studio rentals through the week, closed Mondays.
 *
 * Two trends are built in deliberately, because they are the kind of thing this dashboard exists to surface.
 * House is catching on - Albert joined five months ago and his Saturday slot is filling - while the late Friday
 * Open Style slot is thinning out, which is the slow slide an owner usually only notices once it has cost them
 * a term's worth of bookings.
 */
type Tally = { recent: number; prior: number; rDays: Set<string>; pDays: Set<string>; rBig: number; pBig: number };
const tallies = new Map<string, Tally>();
/**
 * `d` is days ago. The two windows must be the SAME length or every item looks like it is collapsing: the first
 * version of this counted days 29 to 70 as "prior", 42 days against the recent 28, and duly reported almost
 * everything as down 33% - which is just 28/42. Anything older than 56 days is outside the comparison entirely.
 */
const tally = (id: string, qty: number, date: string, d: number) => {
  if (d > 56) return;
  const t = tallies.get(id) ?? { recent: 0, prior: 0, rDays: new Set(), pDays: new Set(), rBig: 0, pBig: 0 };
  if (d <= 28) { t.recent += qty; t.rDays.add(date); t.rBig = Math.max(t.rBig, qty); }
  else         { t.prior  += qty; t.pDays.add(date); t.pBig = Math.max(t.pBig, qty); }
  tallies.set(id, t);
};

export function backstageSales(): Sale[] {
  const out: Sale[] = [];
  tallies.clear();
  let n = 0;

  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const date = new Date(Date.now() - d * 86400000);
    const dow = ((date.getDay() + 6) % 7) + 1;          // 1 Mon .. 7 Sun
    if (dow === 1) continue;                            // closed Mondays
    const progress = (HISTORY_DAYS - d) / HISTORY_DAYS; // 0 at the start of the window, 1 at today

    for (const s of TIMETABLE[dow] ?? []) {
      // The owner's own figures: a class takes 30 at the most and usually runs 15 to 25. That holds in both
      // rooms - Studio A can physically hold 50 to 60, but it is the class that fills, not the floor.
      let heads = 15 + wob(d + s.label.length, 11);
      if (s.product === "bp-house") heads = Math.round(heads * (0.55 + progress * 0.95));   // catching on
      if (s.label === "Open Style 8pm" && dow === 5) heads = Math.round(heads * (1.3 - progress * 0.75)); // fading
      heads = Math.max(6, Math.min(CLASS_MAX, heads));

      for (let h = 0; h < heads; h++) {
        n++;
        const walkIn = wob(n + h, 10) < 4;              // roughly 4 in 10 pay on the door
        const price = walkIn ? WALK_IN : PRE_REG;
        const student = pickStudent(n * 7 + h);
        out.push({
          id: `bsale-${n}`,
          description: `${s.label} — Studio ${s.studio}${walkIn ? " (walk-in)" : ""}`,
          amount: price, subtotal: price, discount_amount: 0,
          amount_paid: price, payment_status: "paid",
          customer_id: student.id, staff_id: s.staff,
          sale_date: dateOnly(d), created_at: daysAgo(d),
          payment_method: walkIn ? "Cash" : "GCash",
        } as Sale);
        tally(s.product, 1, dateOnly(d), d);
      }
    }

    // Rentals. Crews and photoshoots take Studio B midweek; Studio A goes mostly at weekends for big rehearsals.
    // Peak is from 6pm, and a student booking is PHP 50 an hour off.
    const bookings = dow >= 2 && dow <= 4 ? 1 + (wob(d, 3) === 0 ? 1 : 0) : (wob(d, 3) === 0 ? 1 : 0);
    for (let r = 0; r < bookings; r++) {
      n++;
      const bigRoom = dow >= 5 ? wob(d + r, 3) !== 0 : wob(d + r, 4) === 0;
      const peak = wob(d + r, 10) < 6;                  // most bookings are evening
      const student = wob(d + r, 5) < 2;                // the PHP 50 student rate
      const hours = 2 + wob(d + r, 3);                  // 2 to 4 hours
      const rate = (bigRoom ? (peak ? RATE.A_PEAK : RATE.A_REG) : (peak ? RATE.B_PEAK : RATE.B_REG))
                 - (student ? 50 : 0);
      const amount = hours * rate;
      out.push({
        id: `bsale-${n}`,
        description: `Studio ${bigRoom ? "A" : "B"} rental — ${hours} hrs${peak ? ", peak" : ""}${student ? ", student rate" : ""}`,
        amount, subtotal: amount, discount_amount: 0,
        amount_paid: amount, payment_status: "paid",
        customer_id: pickStudent(n * 3).id,
        staff_id: null,
        sale_date: dateOnly(d), created_at: daysAgo(d),
        payment_method: "GCash",
      } as Sale);
      tally(bigRoom ? "bp-studioA" : "bp-studioB", hours, dateOnly(d), d);
    }

    // A little merchandise on class days.
    if (dow >= 5 && wob(d, 3) === 0) {
      n++;
      const tee = wob(d, 2) === 0;
      out.push({
        id: `bsale-${n}`,
        description: tee ? "Backstage tee" : "Backstage tote",
        amount: tee ? 550 : 350, subtotal: tee ? 550 : 350, discount_amount: 0,
        amount_paid: tee ? 550 : 350, payment_status: "paid",
        customer_id: pickStudent(n * 5).id,
        staff_id: null,
        sale_date: dateOnly(d), created_at: daysAgo(d),
        payment_method: "Cash",
      } as Sale);
      tally(tee ? "bp-tee" : "bp-tote", 1, dateOnly(d), d);
    }
  }
  return out;
}

/**
 * The movers card, worked out from the timetable above rather than from the generic demo profiles.
 *
 * This matters for the simulation to be worth anything. Demo mode carries no product line items, so the ordinary
 * twin hands every product an invented profile - which on a dance studio produced "Backstage tee: 300 pc in 28
 * days" and "House: one large order". Those are not wrong so much as nonsense, and nonsense on screen is how a
 * demo loses an owner's trust in the first thirty seconds. These figures come from the same loop that writes the
 * sales, so the card agrees with the Sales list, and they go through the same classifyMover the database uses.
 */
export function backstageMovers(now = new Date()): Movers {
  if (tallies.size === 0) backstageSales();
  const end = new Date(new Date(now).getTime() - 86400000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const byId = new Map(BACKSTAGE_PRODUCTS.map((p) => [p.id, p]));

  const items: Mover[] = [...tallies.entries()].flatMap(([id, t]) => {
    const p = byId.get(id);
    if (!p) return [];
    const status = classifyMover({
      recentQty: t.recent, priorQty: t.prior,
      recentDays: t.rDays.size, priorDays: t.pDays.size,
      recentBiggest: t.rBig, priorBiggest: t.pBig,
    });
    const change = t.prior > 0 ? ((t.recent - t.prior) / t.prior) * 100 : null;
    return [{
      product_id: id, name: p.name, unit: p.unit ?? null, status,
      recent_qty: t.recent, prior_qty: t.prior,
      recent_revenue: Math.round(t.recent * Number(p.selling_price ?? 0) * 100) / 100,
      recent_days: t.rDays.size, prior_days: t.pDays.size,
      change_percent: status === "rising" || status === "falling" || status === "steady"
        ? Math.round((change ?? 0) * 10) / 10 : null,
    }];
  });

  const order: MoverStatus[] = ["rising", "falling", "stopped", "new", "steady", "one_off", "too_few_sales"];
  items.sort((a, b) =>
    order.indexOf(a.status) - order.indexOf(b.status) ||
    Math.abs(b.change_percent ?? 0) - Math.abs(a.change_percent ?? 0) ||
    b.recent_qty - a.recent_qty || a.name.localeCompare(b.name));

  const c = (s: MoverStatus) => items.filter((i) => i.status === s).length;
  return {
    as_of: iso(now), counted_to: iso(end),
    recent_from: iso(new Date(end.getTime() - 27 * 86400000)),
    prior_from: iso(new Date(end.getTime() - 55 * 86400000)),
    window_days: 28, needs_days: 3, move_percent: 25,
    rising: c("rising"), falling: c("falling"), steady: c("steady"),
    new_items: c("new"), stopped: c("stopped"),
    too_few_sales: c("too_few_sales"), one_off: c("one_off"),
    items,
  };
}

/**
 * Days of stock left, from the same merchandise tally. The generic twin spreads the whole sale count across the
 * tracked products, which on a studio with two thousand class bookings and two tee designs came out as "about 62
 * tees a day". The real pace here is a handful a month, and a demo that says otherwise is not demonstrating
 * anything.
 */
export function backstageStock(now = new Date()): StockRunout {
  if (tallies.size === 0) backstageSales();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const end = new Date(new Date(now).getTime() - 86400000);

  const items = BACKSTAGE_PRODUCTS.filter((p) => p.track_stock).map((p) => {
    const t = tallies.get(p.id);
    const used = t?.recent ?? 0;
    const days = t?.rDays.size ?? 0;
    const perDay = used > 0 ? used / 28 : 0;
    const enough = days >= 7 && perDay > 0;
    const stock = Number(p.stock_qty ?? 0);
    const left = enough ? Math.floor(stock / perDay) : null;
    return {
      product_id: p.id, name: p.name, unit: p.unit ?? null,
      stock_qty: stock, reorder_level: p.reorder_level ?? null,
      daily_use: enough ? Math.round(perDay * 10000) / 10000 : null,
      days_left: left,
      runout_date: left == null ? null : iso(new Date(new Date(now).getTime() + left * 86400000)),
      days_of_data: days,
      status: (stock <= 0 ? "out_now" : enough ? "ok" : "not_enough_data") as StockItem["status"],
      below_reorder_level: p.reorder_level != null && stock <= p.reorder_level,
    } as StockItem;
  });

  return {
    as_of: iso(now), counted_to: iso(end), window_days: 28, needs_days: 7,
    counted: items.filter((i) => i.status === "ok").length,
    out_of_stock: items.filter((i) => i.status === "out_now").length,
    not_selling: 0,
    still_gathering: items.filter((i) => i.status === "not_enough_data").length,
    items,
  };
}

/**
 * What is in the diary. The studio's two kinds of booking map onto appointments differently, and the distinction
 * is the one thing worth getting right when they are set up:
 *
 *   A studio rental IS the booking. One appointment per hire, and completing it turns it into the sale, so the
 *   money and the diary cannot drift apart.
 *
 *   A class is a session that many people pay for. The appointment is the SESSION - one per slot on the weekly
 *   timetable - and each student who pays is a separate sale against it. Twenty students in a Saturday class is
 *   one appointment and twenty sales, not twenty appointments.
 */
const at = (dayOffset: number, hour: number, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
/** Days ahead until the next given weekday (1 Mon .. 7 Sun), 0 if that is today. */
const until = (dow: number) => {
  const today = ((new Date().getDay() + 6) % 7) + 1;
  return (dow - today + 7) % 7;
};

export const BACKSTAGE_APPOINTMENTS: Appointment[] = [
  // Studio hires. Midweek goes to Studio B for crews and shoots; the big room fills at the weekend.
  { id: "bap1", service_name: "Studio B rental", product_id: "bp-studioB", staff_id: null,
    price: 3 * 500, duration_minutes: 180, starts_at: at(until(2), 19),
    notes: "Crew rehearsal — 8 pax", status: "booked" },
  { id: "bap2", service_name: "Studio B rental", product_id: "bp-studioB", staff_id: null,
    price: 2 * 450, duration_minutes: 120, starts_at: at(until(3), 14),
    notes: "Photoshoot, student rate", status: "booked" },
  { id: "bap3", service_name: "Studio A rental", product_id: "bp-studioA", staff_id: null,
    price: 4 * 750, duration_minutes: 240, starts_at: at(until(4), 18, 30),
    notes: "Competition practice — large group", status: "booked" },
  { id: "bap4", service_name: "Studio A rental", product_id: "bp-studioA", staff_id: null,
    price: 3 * 700, duration_minutes: 180, starts_at: at(until(7), 11),
    notes: "Video shoot", status: "booked" },

  // The weekly timetable, as sessions. One per slot — the students who pay are sales against it.
  { id: "bap5", service_name: "Open Style — Nicco", product_id: "bp-open", staff_id: "bs-nicco",
    price: 400, duration_minutes: 90, starts_at: at(until(5), 18, 15), notes: "Studio B", status: "booked" },
  { id: "bap6", service_name: "Open Style — Yuwe", product_id: "bp-open", staff_id: "bs-yuwe",
    price: 400, duration_minutes: 105, starts_at: at(until(5), 20), notes: "Studio B", status: "booked" },
  { id: "bap7", service_name: "Heels — Abby", product_id: "bp-heels", staff_id: "bs-abby",
    price: 400, duration_minutes: 105, starts_at: at(until(6), 18, 15), notes: "Studio A", status: "booked" },
  { id: "bap8", service_name: "House — Albert", product_id: "bp-house", staff_id: "bs-albert",
    price: 400, duration_minutes: 105, starts_at: at(until(6), 20), notes: "Studio B", status: "booked" },
].map((a, i) => ({ ...a, customer_id: a.product_id?.includes("studio") ? BACKSTAGE_CUSTOMERS[i * 11].id : null,
                   sale_id: null, created_at: new Date(Date.now() - 2 * 86400000).toISOString() })) as Appointment[];
