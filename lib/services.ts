import type { Appointment, AppointmentStaff, AppointmentStatus, Sale, SaleStaff, StaffMember } from "./types";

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

/** Everyone on an appointment, lead first. Falls back to the lead column when the link rows are not loaded. */
export function staffIdsOf(a: Appointment, links: AppointmentStaff[]): string[] {
  const ids = links.filter((l) => l.appointment_id === a.id).map((l) => l.staff_id);
  if (a.staff_id && !ids.includes(a.staff_id)) ids.unshift(a.staff_id);
  return a.staff_id ? [a.staff_id, ...ids.filter((x) => x !== a.staff_id)] : ids;
}

/** Another active booking that shares any employee with this slot and overlaps it (a warning, not a block). */
export function findClash(all: Appointment[], links: AppointmentStaff[], staffIds: string[], startsAt: string, minutes: number, ignoreId?: string) {
  if (staffIds.length === 0) return null;
  const a = new Date(startsAt).getTime(), b = a + minutes * 60000;
  return all.find((x) => x.id !== ignoreId && (x.status === "booked" || x.status === "in_progress")
    && staffIdsOf(x, links).some((id) => staffIds.includes(id))
    && new Date(x.starts_at).getTime() < b && new Date(x.starts_at).getTime() + x.duration_minutes * 60000 > a) ?? null;
}

/** Who gets credit for a sale and how much (%): the copied split, or the one employee on the sale at 100%. */
export function creditsOf(sale: Sale, saleStaff: SaleStaff[]): { staff_id: string; share: number }[] {
  const rows = saleStaff.filter((r) => r.sale_id === sale.id);
  if (rows.length) return rows.map((r) => ({ staff_id: r.staff_id, share: Number(r.share_percent) }));
  return sale.staff_id ? [{ staff_id: sale.staff_id, share: 100 }] : [];
}

/** Equal split with 2 decimals; the first person takes the rounding remainder (e.g. 33.34 / 33.33 / 33.33). */
export function equalShares(n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(10000 / n) / 100;
  return Array.from({ length: n }, (_, i) => (i === 0 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base));
}

export type StaffPerformance = { staff: StaffMember | null; jobs: number; revenue: number; collected: number; average: number };
/** Revenue per staff member from the sales themselves (so it always matches the Sales report). Unassigned sales get their own row. */
export function staffPerformance(sales: Sale[], staff: StaffMember[], from: string, to: string, saleStaff: SaleStaff[] = []): StaffPerformance[] {
  const inRange = sales.filter((s) => (!from || s.sale_date >= from) && (!to || s.sale_date <= to));
  const rows = new Map<string | null, StaffPerformance>();
  for (const st of staff) rows.set(st.id, { staff: st, jobs: 0, revenue: 0, collected: 0, average: 0 });
  for (const s of inRange) {
    const credits = creditsOf(s, saleStaff);
    for (const c of credits.length ? credits : [{ staff_id: null as string | null, share: 100 }]) {
      const key = c.staff_id && rows.has(c.staff_id) ? c.staff_id : null;
      if (!rows.has(key)) rows.set(key, { staff: null, jobs: 0, revenue: 0, collected: 0, average: 0 });
      const r = rows.get(key)!; r.jobs += 1; r.revenue += (Number(s.amount) * c.share) / 100; r.collected += (Number(s.amount_paid) * c.share) / 100;
    }
  }
  return [...rows.values()].map((r) => ({ ...r, revenue: Math.round(r.revenue * 100) / 100, collected: Math.round(r.collected * 100) / 100, average: r.jobs ? Math.round((r.revenue / r.jobs) * 100) / 100 : 0 }))
    .filter((r) => r.staff || r.jobs > 0).sort((a, b) => b.revenue - a.revenue);
}
