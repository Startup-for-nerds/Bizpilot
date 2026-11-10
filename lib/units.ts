/**
 * Unit conversion for recipes (mirrors std_unit / unit_factor in migration 015 — keep the two in step).
 * Same-kind units convert automatically; a cup of flour to kg needs a per-ingredient conversion.
 */
type Fam = "mass" | "volume" | "count";
const STD: Record<string, [Fam, number]> = {
  mg: ["mass", 0.001], g: ["mass", 1], gram: ["mass", 1], grams: ["mass", 1], kg: ["mass", 1000], kilo: ["mass", 1000], kilos: ["mass", 1000],
  kilogram: ["mass", 1000], kilograms: ["mass", 1000], oz: ["mass", 28.3495], ounce: ["mass", 28.3495], ounces: ["mass", 28.3495],
  lb: ["mass", 453.592], lbs: ["mass", 453.592], pound: ["mass", 453.592], pounds: ["mass", 453.592],
  ml: ["volume", 1], milliliter: ["volume", 1], milliliters: ["volume", 1], l: ["volume", 1000], liter: ["volume", 1000], liters: ["volume", 1000],
  litre: ["volume", 1000], litres: ["volume", 1000], tsp: ["volume", 5], teaspoon: ["volume", 5], teaspoons: ["volume", 5],
  tbsp: ["volume", 15], tablespoon: ["volume", 15], tablespoons: ["volume", 15], cup: ["volume", 240], cups: ["volume", 240],
  pc: ["count", 1], pcs: ["count", 1], piece: ["count", 1], pieces: ["count", 1], each: ["count", 1],
};
export type Conversion = { unit: string; factor: number };
export const normUnit = (u: string) => u.trim().toLowerCase();

/** How many STOCK units one <entered> unit is; null when unknown (the user must set a conversion). */
export function unitFactor(stockUnit: string, entered: string, custom: Conversion[] = []): number | null {
  const s = normUnit(stockUnit), u = normUnit(entered);
  if (!u || u === s) return 1;
  const c = custom.find((x) => normUnit(x.unit) === u);
  if (c) return Number(c.factor);
  const a = STD[s], b = STD[u];
  return a && b && a[0] === b[0] ? b[1] / a[1] : null;
}

const FAMILY_OPTIONS: Record<Fam, string[]> = {
  mass: ["g", "kg", "mg", "oz", "lb"], volume: ["ml", "L", "tsp", "tbsp", "cup"], count: ["pc"],
};
/** Units offered for an ingredient: its stock unit, its own conversions, then the automatic ones of the same kind. */
export function unitOptions(stockUnit: string, custom: Conversion[] = []): string[] {
  const out = [stockUnit]; const seen = new Set([normUnit(stockUnit)]);
  const add = (u: string) => { if (!seen.has(normUnit(u))) { seen.add(normUnit(u)); out.push(u); } };
  custom.forEach((c) => add(c.unit));
  const fam = STD[normUnit(stockUnit)]?.[0];
  if (fam) FAMILY_OPTIONS[fam].forEach(add);
  // kitchen measures are always offered: for weighed ingredients (a cup of flour) BizPilot asks for the conversion once
  if (fam === "mass") ["cup", "tbsp", "tsp"].forEach(add);
  return out;
}
