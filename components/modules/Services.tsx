"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Pencil, Play, Plus, RotateCcw, Search, Trash2, UserRound, X, Check } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { money } from "@/lib/format";
import { dayLabel, findClash, fromLocalInput, localDate, STATUS_LABEL, STATUS_TONE, staffPerformance, timeLabel, toLocalInput } from "@/lib/services";
import type { Appointment, StaffMember } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";

const TABS = [["appointments", "Appointments"], ["performance", "Staff performance"], ["staff", "Staff"]] as const;
type Tab = (typeof TABS)[number][0];

export default function Services({ initialTab }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "appointments");
  return (
    <div className="space-y-6">
      <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 transition ${tab === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}>{l}</button>)}
      </div>
      {tab === "appointments" && <AppointmentsTab />}
      {tab === "performance" && <PerformanceTab />}
      {tab === "staff" && <StaffTab />}
    </div>
  );
}

/* ---------------------------------------------------------------- Appointments */
function AppointmentsTab() {
  const { appointments, appointmentsApi, customers, staff, notify, canDelete } = useWorkspace();
  const [filter, setFilter] = useState("upcoming");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Appointment | "new" | null>(null);
  const [finishing, setFinishing] = useState<Appointment | null>(null);
  const [deleting, setDeleting] = useState<Appointment | null>(null);
  const cust = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "Walk-in";
  const who = (id: string | null) => staff.rows.find((s) => s.id === id)?.name ?? "Unassigned";
  const todayKey = localDate(new Date());

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return appointments.rows.filter((a) => {
      if (filter === "upcoming" && !(a.status === "booked" || a.status === "in_progress")) return false;
      if (filter === "today" && !(localDate(a.starts_at) === todayKey && a.status !== "cancelled")) return false;
      if (filter === "done" && a.status !== "done") return false;
      if (filter === "cancelled" && a.status !== "cancelled") return false;
      return !term || [a.service_name, cust(a.customer_id), who(a.staff_id)].some((v) => v.toLowerCase().includes(term));
    }).sort((x, y) => (filter === "done" || filter === "cancelled" ? y.starts_at.localeCompare(x.starts_at) : x.starts_at.localeCompare(y.starts_at)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointments.rows, customers.rows, staff.rows, filter, q, todayKey]);

  async function act(p: Promise<{ error: string | null }>, ok: string) { const r = await p; notify(r.error ?? ok); }

  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[1fr_190px_auto]">
        <SearchBox value={q} onChange={setQ} placeholder="Search service, customer or staff" />
        <select className="field" aria-label="Appointment filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="upcoming">Upcoming</option><option value="today">Today</option><option value="done">Done</option><option value="cancelled">Cancelled</option><option value="all">All</option>
        </select>
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> New appointment</button>
      </div>
      {appointments.loading ? <LoadingState /> : appointments.error ? <ErrorState message={appointments.error} onRetry={appointments.reload} /> : appointments.rows.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No appointments yet" text="Book a customer for a service. When the job is finished, mark it done and BizPilot records the sale for you."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Book your first appointment</button>} />
      ) : rows.length === 0 ? <EmptyState icon={Search} title="Nothing here" text="No appointment matches this filter." /> : (
        <ul className="divide-y divide-slate-100">
          {rows.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 p-5 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{a.service_name}</span><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge></div>
                <div className="mt-1 text-xs text-slate-500">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)} · {a.duration_minutes} min · {cust(a.customer_id)} · {who(a.staff_id)} · {money(a.price)}</div>
                {a.notes && <div className="mt-1 text-xs text-slate-400">{a.notes}</div>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                {a.status === "booked" && <button className="btn btn-secondary" onClick={() => act(appointmentsApi.setStatus(a.id, "in_progress"), "Appointment started.")}><Play size={14} /> Start</button>}
                {(a.status === "booked" || a.status === "in_progress") && <button className="btn btn-primary" onClick={() => setFinishing(a)}><Check size={14} /> Mark done</button>}
                {(a.status === "booked" || a.status === "in_progress") && <button aria-label={`Edit ${a.service_name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(a)}><Pencil size={15} /></button>}
                {(a.status === "booked" || a.status === "in_progress") && <button aria-label={`Cancel ${a.service_name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => act(appointmentsApi.setStatus(a.id, "cancelled"), "Appointment cancelled.")}><X size={15} /></button>}
                {a.status === "cancelled" && <button className="btn btn-secondary" onClick={() => act(appointmentsApi.setStatus(a.id, "booked"), "Appointment re-opened.")}><RotateCcw size={14} /> Re-open</button>}
                {canDelete && (a.status === "booked" || a.status === "cancelled") && <button aria-label={`Delete ${a.service_name}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(a)}><Trash2 size={15} /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <AppointmentForm appt={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {finishing && <FinishForm appt={finishing} onClose={() => setFinishing(null)} onDone={(m) => { setFinishing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete appointment?" message={`"${deleting.service_name}" on ${dayLabel(deleting.starts_at)} will be removed.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await appointmentsApi.remove(deleting.id); setDeleting(null); notify(r.error ?? "Appointment deleted."); }} />}
    </section>
  );
}

function AppointmentForm({ appt, onClose, onSaved }: { appt: Appointment | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { appointments, appointmentsApi, customers, staff, products } = useWorkspace();
  const services = products.rows.filter((p) => p.is_active && !p.is_dish && p.item_type === "service");
  const start = new Date(Date.now() + 3600000); start.setMinutes(0, 0, 0);
  const [f, setF] = useState({
    customer_id: appt?.customer_id ?? "", staff_id: appt?.staff_id ?? "", product_id: appt?.product_id ?? "", service_name: appt?.service_name ?? "",
    price: appt ? String(appt.price) : "", starts: toLocalInput(appt?.starts_at ?? start.toISOString()), duration: String(appt?.duration_minutes ?? 60), notes: appt?.notes ?? "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  function pick(id: string) {
    const p = products.rows.find((x) => x.id === id);
    setF((s) => ({ ...s, product_id: id, service_name: p ? p.name : s.service_name, price: p ? String(p.selling_price ?? "") : s.price }));
  }
  const mins = Number(f.duration) || 0;
  const iso = f.starts ? fromLocalInput(f.starts) : "";
  const clash = iso && mins > 0 ? findClash(appointments.rows, f.staff_id || null, iso, mins, appt?.id) : null;
  async function save() {
    if (!f.service_name.trim() && !f.product_id) return setError("Choose or type the service.");
    if (!f.starts) return setError("Choose a date and time.");
    if (!(mins > 0) || mins > 1440) return setError("Duration must be between 1 minute and 24 hours.");
    const price = f.price.trim() === "" ? null : Number(f.price);
    if (price != null && (!Number.isFinite(price) || price < 0)) return setError("Price cannot be negative.");
    const r = await appointmentsApi.save({ id: appt?.id, customer_id: f.customer_id || null, staff_id: f.staff_id || null, product_id: f.product_id || null, service_name: f.service_name, price, starts_at: iso, duration_minutes: Math.round(mins), notes: f.notes });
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
          <FormRow label="Staff"><select className="field" value={f.staff_id} onChange={(e) => set("staff_id", e.target.value)}><option value="">Unassigned</option>{staff.rows.filter((s) => s.active || s.id === f.staff_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormRow>
          <FormRow label="Date and time *"><input className="field" type="datetime-local" value={f.starts} onChange={(e) => set("starts", e.target.value)} /></FormRow>
          <FormRow label="Duration (minutes)"><input className="field" inputMode="numeric" value={f.duration} onChange={(e) => set("duration", e.target.value)} /></FormRow>
          <FormRow label="Price (PHP)" hint="Leave empty to use the catalog price."><input className="field" inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value)} /></FormRow>
        </div>
        {clash && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">This staff member already has &ldquo;{clash.service_name}&rdquo; at {timeLabel(clash.starts_at)}. You can still save.</p>}
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
      </Form>
    </Modal>
  );
}

function FinishForm({ appt, onClose, onDone }: { appt: Appointment; onClose: () => void; onDone: (m: string) => void }) {
  const { appointmentsApi } = useWorkspace();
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
          <FormRow label="Final price (PHP)"><input className="field" inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); if (paid === price) setPaid(e.target.value); }} /></FormRow>
          <FormRow label="Amount received (PHP)" hint="Less than the price leaves a balance to collect."><input className="field" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} /></FormRow>
          <FormRow label="Payment method"><select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{["Cash", "GCash", "Maya", "Bank transfer", "Card", "Other"].map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          <FormRow label="Date"><input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormRow>
        </div>
      </Form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Staff performance */
function PerformanceTab() {
  const { sales, staff } = useWorkspace();
  const now = new Date();
  const [from, setFrom] = useState(localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(localDate(now));
  const rows = useMemo(() => staffPerformance(sales.rows, staff.rows, from, to), [sales.rows, staff.rows, from, to]);
  const total = rows.reduce((t, r) => t + r.revenue, 0);
  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[auto_auto_1fr] sm:items-end">
        <FormRow label="From"><input className="field" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></FormRow>
        <FormRow label="To"><input className="field" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></FormRow>
        <p className="text-xs text-slate-400 sm:text-right">Revenue is the sale total for sales that name the staff member. Pick the staff member when you record a sale, or finish an appointment.</p>
      </div>
      {sales.loading || staff.loading ? <LoadingState /> : rows.length === 0 ? <EmptyState icon={UserRound} title="No staff activity yet" text="Add your staff, then assign them to sales and appointments to see how much each one brings in." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Staff</th><th className="px-5 py-3 text-right">Jobs</th><th className="px-5 py-3 text-right">Revenue</th><th className="px-5 py-3 text-right">Collected</th><th className="px-5 py-3 text-right">Average / job</th><th className="px-5 py-3 text-right">Share</th></tr></thead>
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

/* ---------------------------------------------------------------- Staff */
function StaffTab() {
  const { staff, role, isDemo, notify } = useWorkspace();
  const canManage = isDemo || role === "owner" || role === "admin" || role === "manager";
  const [editing, setEditing] = useState<StaffMember | "new" | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <p className="text-sm text-slate-500">Your staff or service providers. They do not need a BizPilot login.</p>
        {canManage && <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add staff</button>}
      </div>
      {staff.loading ? <LoadingState /> : staff.error ? <ErrorState message={staff.error} onRetry={staff.reload} /> : staff.rows.length === 0 ? (
        <EmptyState icon={UserRound} title="No staff yet" text={canManage ? "Add the people who do the work, so you can assign them to sales and appointments." : "A manager or the owner can add staff."}
          action={canManage ? <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add your first staff member</button> : undefined} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {staff.rows.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 p-5">
              <div><div className="flex items-center gap-2"><span className="font-semibold">{s.name}</span>{!s.active && <Badge tone="slate">Inactive</Badge>}</div>
                <div className="mt-1 text-xs text-slate-500">{[s.title, s.phone].filter(Boolean).join(" · ") || "No details"}</div></div>
              {canManage && <div className="shrink-0">
                <button aria-label={`Edit ${s.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(s)}><Pencil size={15} /></button>
                <button aria-label={`Delete ${s.name}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(s)}><Trash2 size={15} /></button>
              </div>}
            </li>
          ))}
        </ul>
      )}
      {editing && <StaffForm member={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete staff member?" message={`"${deleting.name}" will be removed. If they already have sales or appointments, deleting is blocked. Mark them Inactive instead.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => {
          const r = await staff.remove(deleting.id); setDeleting(null);
          notify(r.error ? (/foreign key|violates|referenced/i.test(r.error) ? "This person has sales or appointments, so they cannot be deleted. Edit them and turn off Active instead." : r.error) : "Staff member deleted.");
        }} />}
    </section>
  );
}

function StaffForm({ member, onClose, onSaved }: { member: StaffMember | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { staff } = useWorkspace();
  const [f, setF] = useState({ name: member?.name ?? "", title: member?.title ?? "", phone: member?.phone ?? "", active: member?.active ?? true });
  const [error, setError] = useState("");
  async function save() {
    if (!f.name.trim()) return setError("Name is required.");
    const v = { name: f.name.trim(), title: f.title.trim() || null, phone: f.phone.trim() || null, active: f.active };
    const r = member ? await staff.update(member.id, v) : await staff.create(v);
    if (r.error) return setError(r.error);
    onSaved(member ? "Staff member updated." : "Staff member added.");
  }
  return (
    <Modal title={member ? "Edit staff member" : "Add staff member"} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={member ? "Save changes" : "Add staff member"} onCancel={onClose}>
        <FormRow label="Name *"><input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Role / title"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Stylist" /></FormRow>
          <FormRow label="Phone"><input className="field" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></FormRow>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (can be assigned to new work)</label>
      </Form>
    </Modal>
  );
}
