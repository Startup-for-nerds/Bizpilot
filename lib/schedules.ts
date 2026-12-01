import { demoSummary, type DashboardSummary } from "./dashboard";
import { dayKey } from "./format";
import type { Category, Expense, Sale, SaleItem } from "./types";

export type Frequency = "daily" | "weekly" | "monthly";
export type Section = "sales" | "expenses" | "profit" | "cash" | "receivables";
export const SECTION_LABEL: Record<Section, string> = { sales: "Sales", expenses: "Expenses", profit: "Profit", cash: "Cash received", receivables: "Who owes you" };
export const ALL_SECTIONS = Object.keys(SECTION_LABEL) as Section[];
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]; // day_of_week 1..7

export type ReportSchedule = {
  id: string; business_id: string; name: string; frequency: Frequency; day_of_week: number | null; day_of_month: number | null;
  send_time: string; timezone: string; recipients: string[]; sections: Section[]; enabled: boolean;
  next_run_at: string | null; last_run_at: string | null; created_at: string;
};

export type ReportSummary = {
  from: string; to: string;
  sales: { total: number; count: number; discounts: number };
  cash_received: number;
  outstanding: { total: number; count: number };
  expenses: { total: number; count: number };
  gross_profit: DashboardSummary["gross_profit"];
  net_profit: number;
  top_items: DashboardSummary["top_items"];
  top_expense_categories: DashboardSummary["top_expense_categories"];
  previous: { from: string; to: string; sales: number; expenses: number; net_profit: number; cash_received: number };
};

export type ReportRun = {
  id: string; business_id: string; schedule_id: string | null; schedule_name: string | null; frequency: Frequency | "custom";
  period_from: string; period_to: string; trigger: "manual" | "scheduled";
  status: "generated" | "sending" | "sent" | "failed" | "skipped";
  summary: ReportSummary; sections: Section[]; recipients: string[]; attempts: number; last_error: string | null; sent_at: string | null; created_at: string;
};

export type NotificationPrefs = { id: string; business_id: string; user_id: string; email_reports: boolean; delivery_failure_alerts: boolean; created_at: string };

const hhmm = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
};
const ordinal = (n: number) => { const sfx = ["th", "st", "nd", "rd"], v = n % 100; return n + (sfx[(v - 20) % 10] || sfx[v] || sfx[0]); };

/** "Every Monday at 7:00 AM" */
export function describeSchedule(s: Pick<ReportSchedule, "frequency" | "day_of_week" | "day_of_month" | "send_time">): string {
  const t = hhmm(s.send_time);
  if (s.frequency === "daily") return `Every day at ${t}`;
  if (s.frequency === "weekly") return `Every ${WEEKDAYS[(s.day_of_week ?? 1) - 1]} at ${t}`;
  return s.day_of_month === 31 ? `Last day of every month at ${t}` : `On the ${ordinal(s.day_of_month ?? 1)} of every month at ${t}`;
}

/** What a scheduled report of this type covers: the last completed day, week (Mon–Sun) or month. */
export const FREQUENCY_PERIOD_NOTE: Record<Frequency, string> = {
  daily: "covers the previous day", weekly: "covers the previous week (Monday to Sunday)", monthly: "covers the previous month",
};

const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** Periods offered for "Generate a report now". */
export const MANUAL_PERIODS: { key: string; label: string; frequency: Frequency | "custom"; range: () => { from: string; to: string } }[] = [
  { key: "today", label: "Today so far", frequency: "daily", range: () => ({ from: dayKey(new Date()), to: dayKey(new Date()) }) },
  { key: "yesterday", label: "Yesterday", frequency: "daily", range: () => { const y = dayKey(addDays(new Date(), -1)); return { from: y, to: y }; } },
  { key: "week", label: "This week so far (Mon–today)", frequency: "weekly", range: () => { const n = new Date(); return { from: dayKey(addDays(n, -((n.getDay() + 6) % 7))), to: dayKey(n) }; } },
  { key: "lastweek", label: "Last week (Mon–Sun)", frequency: "weekly", range: () => { const n = new Date(); const mon = addDays(n, -((n.getDay() + 6) % 7) - 7); return { from: dayKey(mon), to: dayKey(addDays(mon, 6)) }; } },
  { key: "month", label: "This month so far", frequency: "monthly", range: () => { const n = new Date(); return { from: dayKey(new Date(n.getFullYear(), n.getMonth(), 1)), to: dayKey(n) }; } },
  { key: "lastmonth", label: "Last month", frequency: "monthly", range: () => { const n = new Date(); return { from: dayKey(new Date(n.getFullYear(), n.getMonth() - 1, 1)), to: dayKey(new Date(n.getFullYear(), n.getMonth(), 0)) }; } },
];

/** Preview mode only: the same snapshot from sample rows. */
export function demoReportSummary(sales: Sale[], expenses: Expense[], categories: Category[], from: string, to: string, lines: Record<string, SaleItem[]> = {}): ReportSummary {
  const cur = demoSummary(sales, expenses, categories, from, to, lines);
  const days = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1;
  const pf = dayKey(addDays(new Date(from + "T00:00:00"), -days)), pt = dayKey(addDays(new Date(from + "T00:00:00"), -1));
  const prv = demoSummary(sales, expenses, categories, pf, pt, lines);
  return {
    from, to, sales: cur.sales, cash_received: cur.cash_received, outstanding: cur.outstanding, expenses: cur.expenses,
    gross_profit: cur.gross_profit, net_profit: cur.net_profit, top_items: cur.top_items, top_expense_categories: cur.top_expense_categories,
    previous: { from: pf, to: pt, sales: prv.sales.total, expenses: prv.expenses.total, net_profit: prv.net_profit, cash_received: prv.cash_received },
  };
}
