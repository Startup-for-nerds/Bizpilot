import type { Business } from "./types";

/**
 * Optional modules (Phase 0.5). Each business switches modules on or off in Settings.
 * The dashboard and the navigation adapt to what is switched on, so a retail shop sees stock
 * tiles and a services business does not. Add new modules here as later industries are built.
 */
export type ModuleKey = "inventory";
export const MODULES: { key: ModuleKey; label: string; description: string; industries: string[] }[] = [
  { key: "inventory", label: "Inventory & suppliers", industries: ["Retail", "Distribution & Wholesale"],
    description: "Track stock for products, record stock coming in, deduct stock automatically when you sell, get low-stock warnings, see the value of your stock, and keep a supplier list." },
];

export const hasModule = (b: Business | null | undefined, key: ModuleKey) => !!b?.modules?.[key];
