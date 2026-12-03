// The "Get started" card on the Overview (Stage 4, design 2026-11-20-get-started-card-design.md).
// Pure logic: which steps a person sees and which are done. No React, no database. Run: npm test
import type { Role } from "./types";

export type StepKey = "product" | "sale" | "expense" | "stock" | "dish" | "team";

export type GetStartedStep = { key: StepKey; title: string; text: string; section: string; action: string; done: boolean };

export type GetStartedInput = {
  role: Role | null;
  /** The person's switches (Build D2). */
  canRecordSales: boolean;
  canManageStock: boolean;
  /** "See expenses": without it the database hides every expense, so the step could never tick (review, 23 Nov 2026). */
  canSeeExpenses: boolean;
  /** "See costs": the Menu screen needs it, so without it "Build a dish" would lead nowhere (review, 23 Nov 2026). */
  canSeeCosts: boolean;
  inventoryOn: boolean;
  menuOn: boolean;
  /** What this person can see. `null` = not known yet (still loading). */
  hasProduct: boolean;
  hasSale: boolean | null;
  hasExpense: boolean | null;
  hasStock: boolean;
  hasDish: boolean;
  /** More than one member, or an invite sent. */
  hasTeam: boolean;
};

/** Owner decision 22 Nov 2026 (option A): only owners, admins and managers see the card. */
export function seesCard(role: Role | null): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

/** The card goes away for good once the business has a product and a sale. */
export function setupDone(i: Pick<GetStartedInput, "hasProduct" | "hasSale">): boolean {
  return i.hasProduct && i.hasSale === true;
}

/** The steps this person sees, in order. Empty when the card should not show. */
export function getStartedSteps(i: GetStartedInput): GetStartedStep[] {
  if (!seesCard(i.role) || setupDone(i)) return [];
  const steps: GetStartedStep[] = [
    { key: "product", title: "Add your first product or service", text: "What you sell, with its price.", section: "Products & Services", action: "Add a product", done: i.hasProduct },
  ];
  if (i.canRecordSales) steps.push({ key: "sale", title: "Record your first sale", text: "Who bought what, and whether they paid.", section: "Sales", action: "Record a sale", done: i.hasSale === true });
  if (i.canSeeExpenses) steps.push({ key: "expense", title: "Add an expense", text: "Rent, supplies or anything you pay for.", section: "Expenses", action: "Add an expense", done: i.hasExpense === true });
  if (i.inventoryOn && i.canManageStock) steps.push({ key: "stock", title: "Add stock", text: "How many of each product you have on hand.", section: "Inventory", action: "Add stock", done: i.hasStock });
  if (i.menuOn && i.canSeeCosts) steps.push({ key: "dish", title: "Build a dish", text: "The ingredients in a dish, so BizPilot knows its cost.", section: "Menu", action: "Build a dish", done: i.hasDish });
  if (i.role === "owner" || i.role === "admin") steps.push({ key: "team", title: "Invite your team", text: "Give your staff their own login.", section: "Settings", action: "Invite someone", done: i.hasTeam });
  return steps;
}

/** Per-device "Hide for now" (no database change). */
export const hiddenKey = (businessId: string) => `bp-get-started-hidden:${businessId}`;
