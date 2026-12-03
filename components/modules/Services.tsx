"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Pencil, Play, Plus, RotateCcw, Search, Trash2, UserRound, X, Check } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { fetchStaffPerformance, useInsight } from "@/lib/insights";
import { money } from "@/lib/format";
import { dayLabel, equalShares, findClash, staffIdsOf, fromLocalInput, localDate, STATUS_LABEL, STATUS_TONE, staffPerformance, timeLabel, toLocalInput } from "@/lib/services";
import type { Appointment } from "@/lib/types";
import { hourlyPrice, isHourly } from "@/lib/unit-options";
import type { CommissionRow } from "@/lib/commissions";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Evaluations from "./Evaluations";
import { Badge, ConfirmDialog, DateRange, EmptyState, ErrorState, Form, FormRow, HeadSlot, ListBody, ListHeader, LoadingState, Modal, SearchBox } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { onServer, searchPage } from "@/lib/search-api";

const TABS = [["appointments", "Appointments"], ["calendar", "Calendar"], ["evaluations", "Evaluations"], ["performance", "Staff performance"], ["commissions", "Commissions"]] as const;
type Tab = (typeof TABS)[number][0];

export default function Services({ initialTab }: { initialTab?: Tab }) {
  const { can } = useWorkspace();
  const canSeePay = can("view_pay");
  const [tab, setTab] = useState<Tab>(initialTab ?? "appointments");
  return (
    <div className="space-y-6">
      <HeadSlot><div role="tablist" aria-label="Services views" className="seg max-w-full overflow-x-auto">
        {TABS.filter(([k]) => canSeePay || (k !== "performance")).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div></HeadSlot>
      {tab === "appointments" && <AppointmentsTab />}
      {tab === "calendar" && <CalendarTab />}
      {tab === "evaluations" && <Evaluations />}
      {tab === "performance" && canSeePay && <PerformanceTab />}
      {tab === "commissions" && (canSeePay ? <CommissionsTab /> : <MyCommissionTab />)}
    </div>
  );
}

/* ---------------------------------------------------------------- Appointments */
type ApptRow = Appointment & { customer_name?: string | null; staff_label?: string };

function AppointmentsTab() {
  const { appointments, appointmentsApi, appointmentStaff, customers, staff, notify, canDelete, business, isDemo } = useWorkspace();
  const [filter, setFilter] = useState("upcoming");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Appointment | "new" | null>(null);
  const [finishing, setFinishing] = useState<Appointment | null>(null);
  const [deleting, setDeleting] = useState<Appointment | null>(null);
  const cust = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "Walk-in";
  const who = (a: Appointment) => {
    const ids = staffIdsOf(a, appointmentStaff.rows);
    const label = (id: string) => { const n = staff.rows.find((s) => s.id === id)?.name ?? "Former employee"; const sh = appointmentStaff.rows.find((l) => l.appointment_id === a.id && l.staff_id === id)?.share_percent; return ids.length > 1 && sh != null ? `${n} ${Number(sh)}%` : n; };
    return ids.length ? ids.map(label).join(", ") : "Unassigned";
  };
  const todayKey = localDate(new Date());

  const remote = !isDemo && !!business && onServer("search_appointments");
  // Demo mode: filter the sample rows in memory, the same way the database function does.
  const demoRows = useMemo(() => {
    if (remote) return [];
    const term = q.trim().toLowerCase();
    return appointments.rows.filter((a) => {
      if (filter === "upcoming" && !(a.status === "booked" || a.status === "in_progress")) return false;
      if (filter === "today" && !(localDate(a.starts_at) === todayKey && a.status !== "cancelled")) return false;
      if (filter === "done" && a.status !== "done") return false;
      if (filter === "cancelled" && a.status !== "cancelled") return false;
      return !term || [a.service_name, cust(a.customer_id), who(a)].some((v) => v.toLowerCase().includes(term));
    }).sort((x, y) => (filter === "done" || filter === "cancelled" ? y.starts_at.localeCompare(x.starts_at) : x.starts_at.localeCompare(y.starts_at)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, appointments.rows, appointmentStaff.rows, customers.rows, staff.rows, filter, q, todayKey]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_filter: filter };
  const list = useServerList<ApptRow>({
    query: JSON.stringify(params), version: appointments.version + appointmentStaff.version, remote, demoRows,
    fetchPage: (after) => searchPage("search_appointments", params, after),
  });
  const upcoming = remote ? Number(list.extra.upcoming ?? 0) : appointments.rows.filter((a) => a.status === "booked" || a.status === "in_progress").length;

  async function act(p: Promise<{ error: string | null }>, ok: string) { const r = await p; notify(r.error ?? ok); }

  return (
    <section>
      <ListHeader summary={list.status === "loading" ? "Loading appointments" : `${upcoming} upcoming`} action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> New appointment</button>} />
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_200px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search service, customer or staff" />
        <select className="field" aria-label="Which appointments" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="upcoming">Upcoming</option><option value="today">Today</option><option value="done">Done</option><option value="cancelled">Cancelled</option><option value="all">All</option>
        </select>
      </div>
      <ListBody list={list} filtered={!!q.trim() || filter !== "upcoming"}
        empty={<EmptyState icon={CalendarClock} title="No appointments coming up" text="Book a customer for a service. When the job is finished, mark it done and BizPilot records the sale for you."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> New appointment</button>} />}
        noMatch={<EmptyState icon={Search} title="Nothing here" text="No appointment matches this search or filter." />}>
        <div className="list">
          {list.rows.map((a) => {
            const open = a.status === "booked" || a.status === "in_progress";
            return (
              <div key={a.id} className="pb-3.5">
                <div className="row pb-2">
                  <span className="row-title">{a.service_name}</span>
                  <span className="row-amount">{money(a.price)}</span>
                  <span className="row-detail">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)}, {a.duration_minutes} min, {a.customer_name ?? cust(a.customer_id)}, {a.staff_label ?? who(a)}{a.notes ? `. ${a.notes}` : ""}</span>
                  <span className="row-state"><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge></span>
                </div>
                <div className="flex flex-wrap items-center gap-2 px-4">
                  {open && <button className="btn btn-primary btn-sm" onClick={() => setFinishing(a)}><Check size={16} /> Mark done</button>}
                  {a.status === "booked" && <button className="btn btn-light btn-sm" onClick={() => act(appointmentsApi.setStatus(a.id, "in_progress"), "Appointment started.")}><Play size={16} /> Start</button>}
                  {open && <button className="btn btn-light btn-sm" onClick={() => setEditing(a)}><Pencil size={16} /> Edit</button>}
                  {open && <button className="btn btn-light btn-sm" onClick={() => act(appointmentsApi.setStatus(a.id, "cancelled"), "Appointment cancelled.")}><X size={16} /> Cancel</button>}
                  {a.status === "cancelled" && <button className="btn btn-light btn-sm" onClick={() => act(appointmentsApi.setStatus(a.id, "booked"), "Appointment re-opened.")}><RotateCcw size={16} /> Re-open</button>}
                  {canDelete && (a.status === "booked" || a.status === "cancelled") && <button className="btn btn-danger-soft btn-sm" onClick={() => setDeleting(a)}><Trash2 size={16} /> Delete</button>}
                </div>
              </div>
            );
          })}
        </div>
      </ListBody>
      {editing && <AppointmentForm appt={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {finishing && <FinishForm appt={finishing} onClose={() => setFinishing(null)} onDone={(m) => { setFinishing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete appointment?" message={`"${deleting.service_name}" on ${dayLabel(deleting.starts_at)} will be removed.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await appointmentsApi.remove(deleting.id); setDeleting(null); notify(r.error ?? "Appointment deleted."); }} />}
    </section>
  );
}

function AppointmentForm({ appt, defaultStart, onClose, onSaved }: { appt: Appointment | null; defaultStart?: string; onClose: () => void; onSaved: (m: string) => void }) {
  const { appointments, appointmentsApi, appointmentStaff, customers, staff, products, role } = useWorkspace();
  const priceLocked = role !== "owner" && role !== "admin"; // migration 035
  const services =products.rows.filter((p) => p.is_active && !p.is_dish && p.item_type === "service");
  const start = new Date(Date.now() + 3600000); start.setMinutes(0, 0, 0);
  const initMin = appt?.duration_minutes ?? 60;
  const [f, setF] = useState({
    customer_id: appt?.customer_id ?? "", product_id: appt?.product_id ?? "", service_name: appt?.service_name ?? "",
    price: appt ? String(appt.price) : "", starts: toLocalInput(appt?.starts_at ?? defaultStart ?? start.toISOString()), notes: appt?.notes ?? "",
    duration: initMin % 60 === 0 ? String(initMin / 60) : String(initMin), durUnit: (initMin % 60 === 0 ? "hr" : "min") as "min" | "hr",
  });
  const [staffIds, setStaffIds] = useState<string[]>(appt ? staffIdsOf(appt, appointmentStaff.rows) : []);
  const [shares, setShares] = useState<Record<string, string>>(() => {
    const ids = appt ? staffIdsOf(appt, appointmentStaff.rows) : [];
    return Object.fromEntries(ids.map((id) => [id, String(Number(appointmentStaff.rows.find((l) => l.appointment_id === appt?.id && l.staff_id === id)?.share_percent ?? 0))]));
  });
  const splitEqually = (ids: string[]) => { const eq = equalShares(ids.length); setShares(Object.fromEntries(ids.map((id, k) => [id, String(eq[k])]))); };
  const toggleStaff = (id: string) => setStaffIds((l) => { const next = l.includes(id) ? l.filter((x) => x !== id) : [...l, id]; splitEqually(next); return next; });
  const shareTotal = Math.round(staffIds.reduce((t, id) => t + (Number(shares[id]) || 0), 0) * 100) / 100;
  const [priceTouched, setPriceTouched] = useState(!!appt);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const minutesOf = (d: string, u: "min" | "hr") => Math.round((Number(d) || 0) * (u === "hr" ? 60 : 1));
  const rate = (id: string) => products.rows.find((x) => x.id === id);
  /** Per-hour services price by length (rate × hours); other units keep the flat catalog price until the owner types one. */
  function autoPrice(productId: string, d: string, u: "min" | "hr") {
    const p = rate(productId); if (!p) return null;
    return String(isHourly(p.unit) ? hourlyPrice(Number(p.selling_price), minutesOf(d, u)) : p.selling_price ?? "");
  }
  function pick(id: string) {
    const p = rate(id);
    setPriceTouched(false);
    setF((s) => {
      const dm = p?.default_duration_minutes ?? null;
      const d = dm ? (dm % 60 === 0 ? String(dm / 60) : String(dm)) : s.duration, u = dm ? (dm % 60 === 0 ? "hr" : "min") as "min" | "hr" : s.durUnit;
      return { ...s, product_id: id, service_name: p ? p.name : s.service_name, duration: d, durUnit: u, price: (id && autoPrice(id, d, u)) || (p ? "" : s.price) };
    });
  }
  function changeDuration(d: string, u: "min" | "hr") {
    setF((s) => ({ ...s, duration: d, durUnit: u, price: !priceTouched && s.product_id && isHourly(rate(s.product_id)?.unit) ? (autoPrice(s.product_id, d, u) ?? s.price) : s.price }));
  }
  const mins = minutesOf(f.duration, f.durUnit);
  const hourlySvc = f.product_id && isHourly(rate(f.product_id)?.unit) ? rate(f.product_id) : null;
  const iso = f.starts ? fromLocalInput(f.starts) : "";
  const clash = iso && mins > 0 ? findClash(appointments.rows, appointmentStaff.rows, staffIds, iso, mins, appt?.id) : null;
  async function save() {
    if (!f.service_name.trim() && !f.product_id) return setError("Choose or type the service.");
    if (!f.starts) return setError("Choose a date and time.");
    if (!(mins > 0) || mins > 1440) return setError("Duration must be between 1 minute and 24 hours.");
    const price = f.price.trim() === "" ? null : Number(f.price);
    if (price != null && (!Number.isFinite(price) || price < 0)) return setError("Price cannot be negative.");
    if (staffIds.length > 1) {
      if (staffIds.some((id) => !(Number(shares[id]) > 0))) return setError("Each employee's share must be more than 0%.");
      if (shareTotal !== 100) return setError(`The shares add up to ${shareTotal}%. They must add up to exactly 100%.`);
    }
    const r = await appointmentsApi.save({ id: appt?.id, customer_id: f.customer_id || null, staff_ids: staffIds, shares: staffIds.length > 1 ? staffIds.map((id) => Math.round(Number(shares[id]) * 100) / 100) : undefined, product_id: f.product_id || null, service_name: f.service_name, price, starts_at: iso, duration_minutes: Math.round(mins), notes: f.notes });
    if (r.error) return setError(r.error);
    onSaved(appt ? "Appointment updated." : "Appointment booked.");
  }
  return (
    <Modal title={appt ? "Edit appointment" : "New appointment"} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={appt ? "Save changes" : "Book appointment"} onCancel={onClose}>
        {services.length > 0 && <FormRow label="Service from your catalog"><select className="field" value={f.product_id} onChange={(e) => pick(e.target.value)}><option value="">Other / type below</option>{services.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></FormRow>}
        <FormRow label="Service *"><input className="field" value={f.service_name} onChange={(e) => set("service_name", e.target.value)} placeholder="e.g. Consultation" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Customer"><select className="field" value={f.customer_id} onChange={(e) => set("customer_id", e.target.value)}><option value="">Walk-in / no customer</option>{customers.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FormRow>
          <FormRow label="Date and time *"><input className="field" type="datetime-local" value={f.starts} onChange={(e) => set("starts", e.target.value)} /></FormRow>
          <FormRow label="Duration">
            <div className="flex gap-2"><input className="field" inputMode="decimal" aria-label="Duration" value={f.duration} onChange={(e) => changeDuration(e.target.value, f.durUnit)} />
              <select className="field w-28" aria-label="Duration unit" value={f.durUnit} onChange={(e) => changeDuration(f.duration, e.target.value as "min" | "hr")}><option value="min">minutes</option><option value="hr">hours</option></select></div>
          </FormRow>
          <FormRow label="Price (PHP)" hint={priceLocked && (f.product_id || appt)
              ? (hourlySvc ? `${money(Number(hourlySvc.selling_price))} per hour × ${Math.round((mins / 60) * 100) / 100} hour(s). Only the owner or an admin can change prices.` : "Only the owner or an admin can change prices.")
              : hourlySvc ? `${money(Number(hourlySvc.selling_price))} per hour × ${Math.round((mins / 60) * 100) / 100} hour(s). You can still change it.` : "Leave empty to use the catalog price."}>
            <input className="field" inputMode="decimal" value={f.price} readOnly={priceLocked && !!(f.product_id || appt)} onChange={(e) => { setPriceTouched(true); set("price", e.target.value); }} /></FormRow>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">Employees</legend>
          {staff.rows.filter((s) => s.active || staffIds.includes(s.id)).length === 0 ? <p className="mt-2 text-xs text-slate-400">Add your people in the Employees tab first.</p> : (
            <div className="mt-2 flex flex-wrap gap-2">
              {staff.rows.filter((s) => s.active || staffIds.includes(s.id)).map((s) => {
                const on = staffIds.includes(s.id);
                return <label key={s.id} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-blue-500 bg-blue-50 font-semibold text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                  <input type="checkbox" checked={on} onChange={() => toggleStaff(s.id)} />{s.name}</label>;
              })}
            </div>
          )}
          <p className="mt-1 text-xs text-slate-400">Tick everyone who works on this. Assigned employees can write evaluations for this appointment.</p>
          {staffIds.length > 1 && (
            <div className="mt-3 rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-600">Share of the sale and commission</span>
                <button type="button" className="link text-sm" onClick={() => splitEqually(staffIds)}>Split equally</button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {staffIds.map((id) => (
                  <label key={id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{staff.rows.find((s) => s.id === id)?.name}</span>
                    <input className="field w-24 py-2 text-right" inputMode="decimal" aria-label={`Share for ${staff.rows.find((s) => s.id === id)?.name}`} value={shares[id] ?? ""} onChange={(e) => setShares((m) => ({ ...m, [id]: e.target.value }))} /><span className="text-slate-500">%</span>
                  </label>
                ))}
              </div>
              <p className={`mt-2 text-xs font-semibold ${shareTotal === 100 ? "text-emerald-700" : "text-rose-600"}`}>Total {shareTotal}%{shareTotal === 100 ? "" : " (must be 100%)"}</p>
            </div>
          )}
        </fieldset>
        {clash && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-700">An assigned employee already has &ldquo;{clash.service_name}&rdquo; at {timeLabel(clash.starts_at)}. You can still save.</p>}
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
      </Form>
    </Modal>
  );
}

function FinishForm({ appt, onClose, onDone }: { appt: Appointment; onClose: () => void; onDone: (m: string) => void }) {
  const { appointmentsApi, role } = useWorkspace();
  const priceLocked = role !== "owner" && role !== "admin"; // migration 035
  const [price, setPrice] = useState(String(appt.price));
  const [paid, setPaid] = useState(String(appt.price));
  const [method, setMethod] = useState("Cash");
  const [date, setDate] = useState(localDate(new Date()));
  const [error, setError] = useState("");
  async function save() {
    const p = Number(price), a = Number(paid || 0);
    if (!(p > 0)) return setError("Enter the final price (greater than zero).");
    if (!Number.isFinite(a) || a < 0 || a > p) return setError("Amount received must be between 0 and the price.");
    const r = await appointmentsApi.complete(appt.id, { amount_paid: a, payment_method: method, sale_date: date, price: p });
    if (r.error) return setError(r.error);
    onDone("Appointment done. The sale was recorded.");
  }
  return (
    <Modal title={`Mark done: ${appt.service_name}`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Mark done and record sale" onCancel={onClose}>
        <p className="text-sm text-slate-500">This records one sale for the customer and staff member on this appointment.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Final price (PHP)" hint={priceLocked ? "Only the owner or an admin can change prices." : undefined}><input className="field" inputMode="decimal" value={price} readOnly={priceLocked} onChange={(e) => { setPrice(e.target.value); if (paid === price) setPaid(e.target.value); }} /></FormRow>
          <FormRow label="Amount received (PHP)" hint="Less than the price leaves a balance to collect."><input className="field" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} /></FormRow>
          <FormRow label="Payment method"><select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{["Cash", "GCash", "Maya", "Bank transfer", "Card", "Other"].map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          <FormRow label="Date"><DatePicker value={date} onChange={(v) => setDate(v)} /></FormRow>
        </div>
      </Form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Staff performance */
function PerformanceTab() {
  const { sales, staff, saleStaff, business, isDemo } = useWorkspace();
  const now = new Date();
  const [from, setFrom] = useState(localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(localDate(now));
  // Worked out in the database over every sale in the period (migration 032); demo mode uses the sample rows.
  const perf = useInsight({
    enabled: !!business, isDemo, deps: [business?.id, from, to, sales.version, staff.version],
    load: () => fetchStaffPerformance(business!.id, from, to, staff.rows),
    demo: () => staffPerformance(sales.rows, staff.rows, from, to, saleStaff.rows),
  });
  const rows = perf.data ?? [];
  const total = rows.reduce((t, r) => t + r.revenue, 0);
  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[auto_1fr] sm:items-end">
        <DateRange className="sm:w-[22rem]" from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <p className="text-xs text-slate-400 sm:text-right">Revenue is the sale total for sales that name the staff member. Pick the staff member when you record a sale, or finish an appointment.</p>
      </div>
      {perf.loading || staff.loading ? <LoadingState /> : perf.error ? <ErrorState message={perf.error} onRetry={perf.reload} /> : rows.length === 0 ? <EmptyState icon={UserRound} title="No staff activity yet" text="Add your people in the Employees tab, then assign them to sales and appointments to see how much each one brings in." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-sm font-semibold text-slate-500"><tr><th className="px-5 py-3">Staff</th><th className="px-5 py-3 text-right">Jobs</th><th className="px-5 py-3 text-right">Revenue</th><th className="px-5 py-3 text-right">Collected</th><th className="px-5 py-3 text-right">Average / job</th><th className="px-5 py-3 text-right">Share</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.staff?.id ?? "none"}>
                  <td className="px-5 py-4"><div className="font-semibold">{r.staff?.name ?? "Not assigned to anyone"}</div>{r.staff?.title && <div className="text-xs text-slate-400">{r.staff.title}</div>}</td>
                  <td className="px-5 py-4 text-right">{r.jobs}</td><td className="px-5 py-4 text-right font-semibold">{money(r.revenue)}</td>
                  <td className="px-5 py-4 text-right">{money(r.collected)}</td><td className="px-5 py-4 text-right">{r.jobs ? money(r.average) : "—"}</td>
                  <td className="px-5 py-4 text-right text-slate-500">{total > 0 ? `${Math.round((r.revenue / total) * 100)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- My commission (people without "See others' commissions and pay") */
function MyCommissionTab() {
  const { myCommissions } = useWorkspace();
  const now = new Date();
  const [from, setFrom] = useState(localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(localDate(now));
  const [d, setD] = useState<{ linked: boolean; rate: number; row: CommissionRow | null } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true; setD(null); setError("");
    myCommissions(from, to).then((r) => { if (!live) return; if (r.error) setError(r.error); else setD({ linked: !!r.linked, rate: r.rate ?? 0, row: r.rows?.[0] ?? null }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-5 md:flex-row md:items-end md:justify-between">
        <div><h2 className="font-bold">My commission</h2><p className="mt-1 text-xs text-slate-400">Your share of each sale you are credited for, at your rate. Earned follows what customers have paid.</p></div>
        <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
      </div>
      {error ? <ErrorState message={error} /> : d === null ? <LoadingState /> : !d.linked ? <EmptyState icon={UserRound} title="Your login is not linked to an employee record" text="Ask the owner or an admin to link it in Employees, then your commission appears here." /> : (
        <dl className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
          {[["Rate", `${d.rate}%`], ["Jobs", String(d.row?.jobs ?? 0)], ["My share of sales", money(d.row?.revenue ?? 0)], ["Earned", money(d.row?.earned ?? 0)], ["Pending", money(d.row?.pending ?? 0)]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-slate-50 p-4"><dt className="text-xs font-semibold text-slate-500">{l}</dt><dd className="mt-1 text-xl font-extrabold">{v}</dd></div>))}
        </dl>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- Calendar (week view) */
const ROW = 60; // px per hour
const startOfWeek = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return x; }; // Monday
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const BLOCK: Record<string, string> = { booked: "border border-slate-500 bg-slate-100 text-ink hover:bg-slate-200", in_progress: "border border-amber-500 bg-amber-50 text-ink hover:bg-amber-100", done: "border border-emerald-700 bg-emerald-50 text-ink", cancelled: "" };

function CalendarTab() {
  const { appointments, appointmentStaff, staff, customers, notify } = useWorkspace();
  const [week, setWeek] = useState(startOfWeek(new Date()));
  const [emp, setEmp] = useState("all");
  const [editing, setEditing] = useState<Appointment | "new" | null>(null);
  const [slot, setSlot] = useState<string | undefined>();
  const [hover, setHover] = useState<{ day: number; mins: number } | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const keys = days.map((d) => localDate(d));
  const todayKey = localDate(new Date());
  const inWeek = useMemo(() => appointments.rows.filter((a) => a.status !== "cancelled" && keys.includes(localDate(a.starts_at)) && (emp === "all" || (emp === "none" ? staffIdsOf(a, appointmentStaff.rows).length === 0 : staffIdsOf(a, appointmentStaff.rows).includes(emp)))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appointments.rows, appointmentStaff.rows, week, emp]);
  const minuteOf = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
  const lo = Math.max(0, Math.min(8, ...inWeek.map((a) => Math.floor(minuteOf(a.starts_at) / 60))));
  const hi = Math.min(24, Math.max(18, ...inWeek.map((a) => Math.ceil((minuteOf(a.starts_at) + a.duration_minutes) / 60))));
  const hours = Array.from({ length: hi - lo }, (_, i) => lo + i);
  const nameOf = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "Walk-in";
  const staffOf = (a: Appointment) => { const n = staffIdsOf(a, appointmentStaff.rows).map((id) => staff.rows.find((s) => s.id === id)?.name).filter(Boolean); return n.length ? n.join(", ") : "Unassigned"; };
  const label = `${week.toLocaleDateString("en-PH", { month: "short", day: "numeric" })} – ${addDays(week, 6).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}`;

  /** Side-by-side lanes for overlapping appointments within a day. */
  function lanes(list: Appointment[]) {
    const sorted = [...list].sort((a, b) => a.starts_at.localeCompare(b.starts_at)); const ends: number[] = []; const out = new Map<string, number>();
    for (const a of sorted) { const st = minuteOf(a.starts_at); let i = ends.findIndex((e) => e <= st); if (i < 0) { i = ends.length; ends.push(0); } ends[i] = st + a.duration_minutes; out.set(a.id, i); }
    return { out, count: Math.max(1, ends.length) };
  }
  const slotMins = (e: React.MouseEvent<HTMLDivElement>) => lo * 60 + Math.floor(((e.clientY - e.currentTarget.getBoundingClientRect().top) / ROW) * 2) * 30;
  const clock = (mins: number) => new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  function newAt(day: Date, e: React.MouseEvent<HTMLDivElement>) {
    const mins = slotMins(e);
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(mins / 60), mins % 60);
    setSlot(d.toISOString()); setEditing("new");
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button aria-label="Previous week" className="btn btn-light !px-2.5" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={16} /></button>
          <button className="btn btn-light" onClick={() => setWeek(startOfWeek(new Date()))}>This week</button>
          <button aria-label="Next week" className="btn btn-light !px-2.5" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={16} /></button>
          <span className="ml-1 text-sm font-bold">{label}</span>
        </div>
        <div className="flex items-center gap-2">
          <select className="field" aria-label="Calendar employee filter" value={emp} onChange={(e) => setEmp(e.target.value)}>
            <option value="all">All employees</option><option value="none">Unassigned</option>{staff.rows.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="btn btn-primary" onClick={() => { setSlot(undefined); setEditing("new"); }}><Plus size={17} /> New</button>
        </div>
      </div>
      <p className="border-b border-slate-100 px-4 py-2.5 text-sm text-slate-600">Tap any empty time to book it, or tap an appointment to edit it.</p>
      <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 px-4 py-2 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-slate-500 bg-slate-100" /> Booked</span>
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-amber-500 bg-amber-50" /> In progress</span>
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-emerald-700 bg-emerald-50" /> Done</span>
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-dashed border-slate-400 bg-white" /> Free time (click to book)</span>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-[64px_repeat(7,1fr)] border-b-2 border-slate-300 bg-slate-50 text-center text-sm font-bold text-slate-600">
            <div />{days.map((d, i) => <div key={i} className={`border-l border-slate-300 py-2.5 ${keys[i] === todayKey ? "text-ink" : ""}`}>{d.toLocaleDateString("en-PH", { weekday: "short" })} <span className={keys[i] === todayKey ? "rounded-full bg-ink px-1.5 py-0.5 text-white" : ""}>{d.getDate()}</span></div>)}
          </div>
          <div className="grid grid-cols-[64px_repeat(7,1fr)]">
            <div>{hours.map((h) => <div key={h} style={{ height: ROW }} className="relative pr-2 text-right text-xs font-semibold text-slate-500"><span className="absolute -top-2 right-2 bg-white px-0.5">{new Date(2000, 0, 1, h).toLocaleTimeString("en-PH", { hour: "numeric" })}</span></div>)}</div>
            {days.map((d, i) => {
              const list = inWeek.filter((a) => localDate(a.starts_at) === keys[i]); const { out, count } = lanes(list);
              return (
                <div key={i} role="gridcell" aria-label={`Free time on ${d.toDateString()}`} className={`relative cursor-pointer border-l border-slate-300 ${keys[i] === todayKey ? "bg-emerald-50/40" : d.getDay() === 0 || d.getDay() === 6 ? "bg-slate-50" : "bg-white"}`} style={{ height: hours.length * ROW, backgroundImage: `linear-gradient(to bottom, rgb(var(--slate-300)) 0, rgb(var(--slate-300)) 1px, transparent 1px), repeating-linear-gradient(to bottom, transparent 0, transparent ${ROW / 2 - 1}px, rgb(var(--slate-100)) ${ROW / 2 - 1}px, rgb(var(--slate-100)) ${ROW / 2}px)`, backgroundSize: `100% ${ROW}px, 100% ${ROW}px` }} onClick={(e) => newAt(d, e)} onMouseMove={(e) => setHover({ day: i, mins: slotMins(e) })} onMouseLeave={() => setHover(null)}>
                  {hover?.day === i && <div aria-hidden className="pointer-events-none absolute inset-x-0.5 z-0 flex items-center rounded border border-dashed border-slate-500 bg-surface/90 px-1.5 text-xs font-semibold text-ink" style={{ top: ((hover.mins - lo * 60) / 60) * ROW, height: ROW / 2 }}>+ {clock(hover.mins)}</div>}
                  {list.map((a) => {
                    const top = ((minuteOf(a.starts_at) - lo * 60) / 60) * ROW + 1, height = Math.max(26, (a.duration_minutes / 60) * ROW - 3), lane = out.get(a.id) ?? 0;
                    const editable = a.status === "booked" || a.status === "in_progress";
                    return (
                      <button key={a.id} type="button" title={`${a.service_name} · ${nameOf(a.customer_id)} · ${staffOf(a)} · ${timeLabel(a.starts_at)} (${a.duration_minutes} min)`}
                        onClick={(e) => { e.stopPropagation(); if (editable) { setSlot(undefined); setEditing(a); } else notify("This appointment is done. Open Appointments → Done to review it."); }}
                        className={`absolute z-10 overflow-hidden rounded-md px-2 py-1 text-left text-xs leading-tight ${BLOCK[a.status]}`}
                        style={{ top, height, left: `calc(${(lane / count) * 100}% + 2px)`, width: `calc(${100 / count}% - 4px)` }}>
                        <div className="truncate font-bold">{a.service_name}</div><div className="truncate">{timeLabel(a.starts_at)} · {nameOf(a.customer_id)}</div>{height > 48 && <div className="truncate opacity-75">{staffOf(a)}</div>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {editing && <AppointmentForm key={slot ?? (editing === "new" ? "new" : editing.id)} appt={editing === "new" ? null : editing} defaultStart={slot} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
    </section>
  );
}

/* ---------------------------------------------------------------- Commissions (managers only) */
function CommissionsTab() {
  const { commissions, sales, staff, employeeDetails, serviceCommissions, products, notify } = useWorkspace();
  const now = new Date();
  const [from, setFrom] = useState(localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(localDate(now));
  const [rows, setRows] = useState<CommissionRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    commissions(from, to).then((r) => { if (!live) return; setError(r.error ?? ""); setRows(r.data ?? []); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, sales.version, employeeDetails.rows, serviceCommissions.rows]);
  const rate = (id: string) => Number(employeeDetails.rows.find((d) => d.staff_id === id)?.commission_rate ?? 0);
  const nameOf = (id: string) => staff.rows.find((s) => s.id === id)?.name ?? "Former employee";
  const list = (rows ?? []);
  const tot = list.reduce((t, r) => ({ earned: t.earned + r.earned, pending: t.pending + r.pending, commission: t.commission + r.commission }), { earned: 0, pending: 0, commission: 0 });
  const services = products.rows.filter((p) => p.item_type === "service" && p.is_active);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const current = (pid: string) => { const c = serviceCommissions.rows.find((x) => x.product_id === pid); return c ? String(c.commission_rate) : ""; };
  const shown = (pid: string) => draft[pid] ?? current(pid);
  const dirty = services.filter((p) => draft[p.id] !== undefined && draft[p.id].trim() !== current(p.id));
  async function saveRates() {
    for (const p of dirty) {
      const v = draft[p.id].trim(), ex = serviceCommissions.rows.find((x) => x.product_id === p.id);
      if (v === "") { if (ex) { const r = await serviceCommissions.remove(ex.id); if (r.error) return notify(r.error); } continue; }
      const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 100) return notify(`${p.name}: enter a percentage between 0 and 100.`);
      const r = ex ? await serviceCommissions.update(ex.id, { commission_rate: n }) : await serviceCommissions.create({ product_id: p.id, commission_rate: n });
      if (r.error) return notify(r.error);
    }
    setDraft({}); notify("Service commission rates saved.");
  }
  return (
    <div className="space-y-6">
      <section className="card overflow-hidden">
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[auto_1fr] sm:items-end">
          <DateRange className="sm:w-[22rem]" from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <p className="text-xs text-slate-400 sm:text-right">Commission = rate × the sale amount after discounts. <strong>Earned</strong> follows what customers have paid; <strong>Pending</strong> becomes earned as balances are collected.</p>
        </div>
        {rows === null ? <LoadingState /> : error ? <ErrorState message={error} /> : list.length === 0 ? <EmptyState icon={UserRound} title="No commissions yet" text="Set a commission % on each employee (Employees tab), then assign them to sales and appointments." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-sm font-semibold text-slate-500"><tr><th className="px-5 py-3">Employee</th><th className="px-5 py-3 text-right">Rate</th><th className="px-5 py-3 text-right">Jobs</th><th className="px-5 py-3 text-right">Revenue</th><th className="px-5 py-3 text-right">Earned</th><th className="px-5 py-3 text-right">Pending</th><th className="px-5 py-3 text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((r) => (
                  <tr key={r.staff_id}><td className="px-5 py-4 font-semibold">{nameOf(r.staff_id)}</td><td className="px-5 py-4 text-right text-slate-500">{rate(r.staff_id)}%</td><td className="px-5 py-4 text-right">{r.jobs}</td>
                    <td className="px-5 py-4 text-right">{money(r.revenue)}</td><td className="px-5 py-4 text-right font-bold">{money(r.earned)}</td><td className="px-5 py-4 text-right text-slate-600">{money(r.pending)}</td><td className="px-5 py-4 text-right font-semibold">{money(r.commission)}</td></tr>
                ))}
                <tr className="bg-slate-50 font-bold"><td className="px-5 py-3" colSpan={4}>Total</td><td className="px-5 py-3 text-right">{money(tot.earned)}</td><td className="px-5 py-3 text-right text-slate-600">{money(tot.pending)}</td><td className="px-5 py-3 text-right">{money(tot.commission)}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 p-5"><h2 className="font-bold">Service commission rates (optional)</h2><p className="mt-1 text-xs text-slate-400">Leave a service blank to use each employee&apos;s own rate. Fill it in to pay a different percentage whenever that service is sold.</p></div>
        {services.length === 0 ? <p className="p-5 text-sm text-slate-400">Add services in Products &amp; Services first.</p> : (
          <>
            <ul className="divide-y divide-slate-100">
              {services.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span className="font-semibold">{p.name}</span>
                  <label className="flex items-center gap-2 text-slate-500"><input className="field w-24 text-right" inputMode="decimal" aria-label={`Commission for ${p.name}`} placeholder="Employee rate" value={shown(p.id)} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))} />%</label></li>
              ))}
            </ul>
            <div className="border-t border-slate-100 p-4 text-right"><button className="btn btn-primary" disabled={dirty.length === 0} onClick={saveRates}>Save rates</button></div>
          </>
        )}
      </section>
    </div>
  );
}
