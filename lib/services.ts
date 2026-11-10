import type { Appointment, AppointmentStatus, Sale, StaffMember } from "./types";

export const STATUS_LABEL: Record<AppointmentStatus, string> = { booked: "Booked", in_progress: "In progress", done: "Done", cancelled: "Cancelled" };
export const STATUS_TONE: Record<AppointmentStatus, "blue" | "amber" | "green" | "slate"> = { booked: "blue", in_progress: "amber", done: "green", cancelled: "slate" };

/** Local date (YYYY-MM-DD) of a timestamp, so "today" means the owner's today, not UTC's. */
export const localDate = (d: Date | string) => {
  const x = typeof d === "string" ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
/** Value for <input type="datetime-local"> from an ISO timestamp, and back. */
export const toLocalInput = (iso: string) => { const d = new Date(iso); return `${localDate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
export const fromLocalInput = (v: string) => new Date(v).toISOString();

export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });

/** Another active booking for the same staff member that overlaps this slot (a warning, not a block). */
export function findClash(all: Appointment[], staffId: string | null, startsAt: string, minutes: number, ignoreId?: string) {
  if (!staffId) return null;
  const a = new Date(startsAt).getTime(), b = a + minutes * 60000;
  return all.find((x) => x.id !== ignoreId && x.staff_id === staffId && (x.status === "booked" || x.status === "in_progress")
    && new Date(x.starts_at).getTime() < b && new Date(x.starts_at).getTime() + x.duration_minutes * 60000 > a) ?? null;
}

export type StaffPerformance = { staff: StaffMember | null; jobs: number; revenue: number; collected: number; average: number };
/** Revenue per staff member from the sales themselves (so it always matches the Sales report). Unassigned sales get their own row. */
export function staffPerformance(sales: Sale[], staff: StaffMember[], from: string, to: string): StaffPerformance[] {
  const inRange = sales.filter((s) => (!from || s.sale_date >= from) && (!to || s.sale_date <= to));
  const rows = new Map<string | null, StaffPerformance>();
  for (const st of staff) rows.set(st.id, { staff: st, jobs: 0, revenue: 0, collected: 0, average: 0 });
  for (const s of inRange) {
    const key = s.staff_id && rows.has(s.staff_id) ? s.staff_id : null;
    if (!rows.has(key)) rows.set(key, { staff: null, jobs: 0, revenue: 0, collected: 0, average: 0 });
    const r = rows.get(key)!; r.jobs += 1; r.revenue += Number(s.amount); r.collected += Number(s.amount_paid);
  }
  return [...rows.values()].map((r) => ({ ...r, revenue: Math.round(r.revenue * 100) / 100, collected: Math.round(r.collected * 100) / 100, average: r.jobs ? Math.round((r.revenue / r.jobs) * 100) / 100 : 0 }))
    .filter((r) => r.staff || r.jobs > 0).sort((a, b) => b.revenue - a.revenue);
}
