/**
 * A true minus sign (U+2212) in front of a negative figure, as Design_System.md §2 asks: "-₱120.00" set with a
 * hyphen reads as a dash and sits too low (QA 2 Dec 2026, finding 13). For display only: never feed the result
 * back into Number(), and CSV exports keep plain numbers.
 */
export const minus = (s: string) => s.replace(/^-/, "\u2212");

export const money = (n: number) =>
  minus(new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(n));

/**
 * Chart axes only (Design_System.md §3): compact, so a long amount is never cut off at the axis ("₱120M", "₱2.5K").
 *
 * minimumFractionDigits: 0 is set because the two ICU builds this code runs on disagree without it. `style:
 * "currency"` takes its minimum from the currency, which for PHP is 2; that is then clamped down to the maximum
 * of 1. Node's ICU resolves that to a forced decimal - "₱120.0M", "₱999.0", "₱0.0" - while Chromium does not,
 * so the browser was always correct and only the test runner saw the decimal. Saying so explicitly makes the two
 * agree, which is what the test asserts; it changes nothing a user ever saw.
 */
export const moneyShort = (n: number) =>
  minus(new Intl.NumberFormat("en-PH", {
    style: "currency", currency: "PHP", notation: "compact",
    minimumFractionDigits: 0, maximumFractionDigits: 1,
  }).format(n));

export const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });

/** Safe numeric conversion: Postgres numeric can arrive as number or string. */
export const toNumber = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Rounds to centavos the way the database does (half away from zero). Reading the number back at 15 significant digits first
 * removes binary noise: 0.036 * 136.25 is stored as 4.90499999... and must still round to 4.91, as Postgres does.
 */
export const round2 = (n: number) => {
  const r = Math.round(Number(`${Math.abs(n).toPrecision(15)}e2`));
  return (n < 0 ? -r : r) / 100 + 0; // + 0 turns -0 into 0
};

/** Local-calendar day key (YYYY-MM-DD), so "today" matches the owner's timezone. */
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * A quantity for the screen: whole where it can be, at most 3 decimals, the most BizPilot stores (Agents.md §10).
 * "4.286 a day", never "4.2857"; and 0.001 kg stays 0.001, never "0".
 */
export function trimQty(n: number): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  return minus(v.toLocaleString("en-PH", { maximumFractionDigits: 3 }));
}

/**
 * A quantity with its unit, written the way a person would: "3 cups", "1 cup", "5 kg", "2 pcs".
 *
 * Only for a COUNT of something. A price per unit stays singular ("PHP 550 / pc"), so those call sites do not
 * use this.
 *
 * It is deliberately conservative. A unit is whatever the owner typed into the product form, which in Davao may
 * well be "piraso", "sako" or "kaha", and bolting an "s" onto a word the app does not know produces something
 * worse than the singular it was trying to fix. So there are three cases and no guessing:
 *
 *   a measure (kg, ml, hr)      never changes - "5 kg", not "5 kgs"
 *   a unit we know              takes its known plural - "cup" to "cups", "box" to "boxes"
 *   anything else               is left exactly as typed
 *
 * The list below is the common retail and food-service units, plus the ones a studio or salon would use. Adding
 * to it is cheap; guessing is not.
 */
const MEASURES = new Set([
  "kg", "g", "mg", "lb", "lbs", "oz", "l", "ml", "cl", "gal",
  "m", "cm", "mm", "km", "ft", "in", "sqm", "sqft", "min", "sec", "%",
]);

const PLURALS: Record<string, string> = {
  pc: "pcs", piece: "pieces", unit: "units", item: "items", set: "sets", pair: "pairs",
  box: "boxes", case: "cases", carton: "cartons", pack: "packs", packet: "packets", bag: "bags",
  sack: "sacks", jar: "jars", tub: "tubs", can: "cans", bottle: "bottles", roll: "rolls",
  sheet: "sheets", tray: "trays", stick: "sticks", bar: "bars", slice: "slices", loaf: "loaves",
  cup: "cups", glass: "glasses", plate: "plates", bowl: "bowls", serving: "servings", order: "orders",
  dozen: "dozens", head: "heads", egg: "eggs",
  slot: "slots", session: "sessions", class: "classes", booking: "bookings", seat: "seats",
  ticket: "tickets", hour: "hours", day: "days", night: "nights", week: "weeks", month: "months",
};

/** The unit alone, in the right number. Exported for the rare caller that formats the quantity itself. */
export function unitFor(quantity: number, unit?: string | null): string {
  if (!unit) return "";
  const key = unit.trim().toLowerCase();
  if (!key || MEASURES.has(key)) return unit;
  if (Math.abs(quantity) === 1) return unit;
  const plural = PLURALS[key];
  if (!plural) return unit;                       // not a unit we know: leave the owner's word alone
  // Keep whatever case they typed: "Cup" becomes "Cups", "CUP" becomes "CUPS".
  if (unit === unit.toUpperCase()) return plural.toUpperCase();
  if (unit[0] === unit[0].toUpperCase()) return plural[0].toUpperCase() + plural.slice(1);
  return plural;
}

/** "3 cups". Pass the already-trimmed quantity string if you have one. */
export function qtyUnit(quantity: number, unit?: string | null, shown?: string): string {
  const n = shown ?? trimQty(quantity);
  const u = unitFor(quantity, unit);
  return u ? `${n} ${u}` : n;
}
