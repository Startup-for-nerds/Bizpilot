import type { Category, Expense } from "./types";
import { dayKey } from "./format";

export const EXPENSE_METHODS = ["Cash", "GCash", "Maya", "Bank transfer", "Card", "Other"];
export const RECURRENCE_LABEL = { none: "Does not repeat", weekly: "Weekly", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" } as const;

/** Category name from the shared categories table. The old `category` text column is not read: it used to default
 *  to "General" (until migration 036), so it says nothing about the expense. */
export function expenseCategory(e: Pick<Expense, "category_id" | "category">, cats: Category[]): string {
  if (!e.category_id) return "Uncategorized";
  return cats.find((c) => c.id === e.category_id)?.name ?? ""; // categories still loading: say nothing rather than something wrong
}

/** Next due date for a recurring expense (stored now, used by scheduled jobs later). */
export function nextDue(dateISO: string, recurrence: Expense["recurrence"]): string | null {
  if (recurrence === "none") return null;
  const [y, m, d] = dateISO.split("-").map(Number);
  const base = new Date(y, m - 1, d);
  if (recurrence === "weekly") base.setDate(base.getDate() + 7);
  else if (recurrence === "yearly") base.setFullYear(base.getFullYear() + 1);
  else {
    const step = recurrence === "quarterly" ? 3 : 1;
    const target = new Date(y, m - 1 + step, 1); // first of the target month
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d, lastDay)); // Jan 31 -> Feb 28/29
    return dayKey(target);
  }
  return dayKey(base);
}
