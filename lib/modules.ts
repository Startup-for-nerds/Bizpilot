import type { Business } from "./types";

/**
 * Optional modules (Phase 0.5). Each business switches modules on or off in Settings.
 * The dashboard and the navigation adapt to what is switched on, so a retail shop sees stock
 * tiles and a services business does not. Add new modules here as later industries are built.
 */
export type ModuleKey = "inventory" | "menu" | "services" | "projects";
export const MODULES: { key: ModuleKey; label: string; description: string; industries: string[] }[] = [
  { key: "inventory", label: "Inventory & suppliers", industries: ["Retail", "Distribution & Wholesale"],
    description: "Track stock for products, record stock coming in, deduct stock automatically when you sell, get low-stock warnings, see the value of your stock, and keep a supplier list." },
  { key: "menu", label: "Menu & recipes", industries: ["Restaurant & Cafe"],
    description: "Build dishes from ingredients, see the cost of one serving and your food cost percentage, and spot dishes that earn too little. Works best together with Inventory for the ingredients." },
  { key: "services", label: "Services, jobs & staff", industries: ["Professional Services"],
    description: "Book appointments and jobs, mark them done to record the sale, assign employees to the work, and see how much each one earned for the business. Employees themselves are kept in the Employees tab, which every business has." },
  { key: "projects", label: "Projects & client billing", industries: ["Professional Services"],
    description: "Track client projects with a budget and dates, bill clients per project, link expenses to a project, and see the profit of each project and each client." },
];

export const hasModule = (b: Business | null | undefined, key: ModuleKey) => !!b?.modules?.[key];
