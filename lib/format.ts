export const money = (n: number) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(n);

/** Chart axes only (Design_System.md §3): compact, so a long amount is never cut off at the axis ("₱120M", "₱2.5K"). */
export const moneyShort = (n: number) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 }).format(n);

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
