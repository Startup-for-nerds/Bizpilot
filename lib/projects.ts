import type { Customer, Expense, Project, ProjectStatus, Sale } from "./types";

export const PROJECT_STATUS: Record<ProjectStatus, string> = { planned: "Planned", active: "Active", on_hold: "On hold", completed: "Completed", cancelled: "Cancelled" };
export const PROJECT_TONE: Record<ProjectStatus, "blue" | "green" | "amber" | "slate" | "rose"> = { planned: "slate", active: "blue", on_hold: "amber", completed: "green", cancelled: "rose" };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type ProjectStats = { billed: number; collected: number; outstanding: number; expenses: number; profit: number; margin: number | null; budgetUsed: number | null; salesCount: number };

/** Billed = sale amounts on the project; profit = billed minus the project's expenses (same basis as the Profit report). */
export function projectStats(p: Project, sales: Sale[], expenses: Expense[]): ProjectStats {
  const ss = sales.filter((s) => s.project_id === p.id), es = expenses.filter((e) => e.project_id === p.id);
  return statsFromTotals(p, {
    billed: ss.reduce((t, s) => t + Number(s.amount), 0), collected: ss.reduce((t, s) => t + Math.min(Number(s.amount_paid), Number(s.amount)), 0),
    expenses: es.reduce((t, e) => t + Number(e.amount), 0), salesCount: ss.length,
  });
}

/** The same figures from totals the database already added up (search_projects, migration 024). */
export function statsFromTotals(p: Project, t: { billed: number; collected: number; expenses: number; salesCount: number }): ProjectStats {
  const billed = r2(Number(t.billed)), collected = r2(Number(t.collected)), exp = r2(Number(t.expenses)), profit = r2(billed - exp);
  return { billed, collected, outstanding: r2(billed - collected), expenses: exp, profit, margin: billed > 0 ? Math.round((profit / billed) * 1000) / 10 : null,
    budgetUsed: Number(p.budget) > 0 ? Math.round((billed / Number(p.budget)) * 1000) / 10 : null, salesCount: Number(t.salesCount) };
}

export type ClientRow = { customer_id: string | null; name: string; projects: number; billed: number; collected: number; outstanding: number; expenses: number; profit: number };
/** Totals per client across their projects. Projects without a client are grouped as "No client". */
export function clientProfitability(projects: Project[], sales: Sale[], expenses: Expense[], customers: Customer[]): ClientRow[] {
  const by = new Map<string | null, ClientRow>();
  for (const p of projects) {
    const st = projectStats(p, sales, expenses), key = p.customer_id ?? null;
    const row = by.get(key) ?? { customer_id: key, name: key ? customers.find((c) => c.id === key)?.name ?? "Unknown client" : "No client", projects: 0, billed: 0, collected: 0, outstanding: 0, expenses: 0, profit: 0 };
    row.projects += 1; row.billed = r2(row.billed + st.billed); row.collected = r2(row.collected + st.collected); row.outstanding = r2(row.outstanding + st.outstanding);
    row.expenses = r2(row.expenses + st.expenses); row.profit = r2(row.profit + st.profit);
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.profit - a.profit);
}
