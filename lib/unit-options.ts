import { round2 } from "./format";

/** Units offered in the Unit dropdown (Products & Services). "Other…" lets the owner type any other unit. */
export type UnitGroup = { label: string; units: string[] };

export const PRODUCT_UNIT_GROUPS: UnitGroup[] = [
  { label: "Count", units: ["pc", "pack", "box", "dozen", "set", "pair", "bottle", "can", "bag", "sack", "roll", "bundle", "tray", "case"] },
  { label: "Weight", units: ["g", "kg", "oz", "lb"] },
  { label: "Volume", units: ["ml", "L", "cup", "tbsp", "tsp", "gal"] },
  { label: "Length / area", units: ["m", "sqm"] },
];

export const SERVICE_UNIT_GROUPS: UnitGroup[] = [
  { label: "Time", units: ["hour", "day", "week", "month", "year"] },
  { label: "Per job", units: ["session", "visit", "appointment", "project", "job", "trip", "service"] },
  { label: "Per amount", units: ["person", "page", "word", "sqm", "km"] },
  { label: "Fixed price", units: ["flat fee", "package"] },
];

export const defaultUnit = (type: "product" | "service") => (type === "service" ? "session" : "pc");
export const unitGroups = (type: "product" | "service") => (type === "service" ? SERVICE_UNIT_GROUPS : PRODUCT_UNIT_GROUPS);

/** A service priced per hour: appointment price = hourly rate x duration. */
export const isHourly = (unit: string | null | undefined) => ["hour", "hours", "hr", "hrs", "h"].includes((unit ?? "").trim().toLowerCase());
// round2 rounds like Postgres, so a cashier's price always matches public.service_price (migration 035).
export const hourlyPrice = (rate: number, minutes: number) => round2((rate * minutes) / 60);
