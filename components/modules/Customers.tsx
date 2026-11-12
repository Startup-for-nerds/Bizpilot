"use client";

import { useMemo, useState } from "react";
import { StatusBadge } from "./Sales";
import { dateLabel, money, round2, toNumber } from "@/lib/format";
import { ArrowLeft, Info, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import type { Customer } from "@/lib/types";
import { hasModule } from "@/lib/modules";
import { dayLabel, STATUS_LABEL, STATUS_TONE, timeLabel } from "@/lib/services";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, LoadMore, Modal, SearchBox } from "../ui";
import { usePagedList } from "@/lib/paging";

export default function Customers() {
  const { customers, canDelete, notify, listCustomers, listVersion } = useWorkspace();
  const [viewing, setViewing] = useState<Customer | null>(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [deleting, setDeleting] = useState<Customer | null>(null);
  // One page at a time, with each customer's sales count, total spent and amount owed worked out by the database.
  const list = usePagedList(listCustomers, q, listVersion);
  const rows = list.rows;
  const count = list.totals?.count ?? null;

  if (viewing) {
    const cur = customers.rows.find((c) => c.id === viewing.id) ?? viewing;
    return (
      <>
        <CustomerPage customer={cur} onBack={() => setViewing(null)} onEdit={() => setEditing(cur)} />
        {editing && <CustomerForm customer={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      </>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
        <div><h2 className="font-bold">Customers</h2><p className="mt-1 text-xs text-slate-400">{count == null ? "…" : `${count.toLocaleString("en-PH")} ${q ? "matching" : "customer profiles"}`}</p></div>
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add customer</button>
      </div>
      <div className="border-b border-slate-100 p-4">
        <SearchBox className="max-w-md" value={q} onChange={setQ} placeholder="Search name, phone, email, notes" />
      </div>

      {list.loading && rows.length === 0 ? <LoadingState /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> :
        rows.length === 0 && !q ? (
          <EmptyState icon={Users} title="No customers yet" text="Save customer contact details and notes so you can link them to sales."
            action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add your first customer</button>} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Search} title="No matches" text="No customers match your search." />
        ) : (
          <div className={`overflow-x-auto ${list.loading ? "opacity-60 transition-opacity" : ""}`}>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Name</th><th className="px-5 py-3">Contact</th><th className="px-5 py-3 text-right">Sales</th><th className="px-5 py-3 text-right">Total spent</th><th className="px-5 py-3 text-right">Owes</th><th className="px-5 py-3">Notes</th><th className="px-5 py-3" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-4 font-semibold"><button className="text-left text-blue-700 hover:underline" onClick={() => setViewing(c)}>{c.name}</button></td>
                    <td className="px-5 py-4 text-slate-500"><div>{c.phone || "—"}</div><div className="text-xs">{c.email || ""}</div></td>
                    <td className="px-5 py-4 text-right text-slate-500">{c.sales_count}</td><td className="px-5 py-4 text-right font-bold">{money(toNumber(c.spent))}</td><td className="px-5 py-4 text-right text-amber-700">{toNumber(c.owed) > 0.004 ? money(toNumber(c.owed)) : "—"}</td>
                    <td className="max-w-xs truncate px-5 py-4 text-slate-500">{c.notes || "—"}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <button aria-label={`Edit ${c.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(c)}><Pencil size={15} /></button>
                      {canDelete && <button aria-label={`Delete ${c.name}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(c)}><Trash2 size={15} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <LoadMore shown={rows.length} total={count} hasMore={list.hasMore} loading={list.loadingMore} onMore={list.loadMore} noun="customers" />
          </div>
        )}

      {editing && <CustomerForm customer={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && (
        <ConfirmDialog title="Delete customer?" message={`"${deleting.name}" will be permanently removed.`} onCancel={() => setDeleting(null)}
          onConfirm={async () => { const r = await customers.remove(deleting.id); setDeleting(null); notify(r.error ?? "Customer deleted."); }} />
      )}
    </section>
  );
}

function CustomerForm({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { customers } = useWorkspace();
  const [f, setF] = useState({ name: customer?.name ?? "", phone: customer?.phone ?? "", email: customer?.email ?? "", address: customer?.address ?? "", notes: customer?.notes ?? "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    if (!f.name.trim()) return setError("Name is required.");
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return setError("Enter a valid email address or leave it blank.");
    const values = { name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, address: f.address.trim() || null, notes: f.notes.trim() || null };
    const res = customer ? await customers.update(customer.id, values) : await customers.create(values);
    if (res.error) return setError(res.error);
    onSaved(customer ? "Customer updated." : "Customer added.");
  }

  return (
    <Modal title={customer ? "Edit customer" : "Add customer"} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={customer ? "Save changes" : "Add customer"} onCancel={onClose}>
        <FormRow label="Name *"><input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Phone"><input className="field" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></FormRow>
          <FormRow label="Email"><input className="field" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></FormRow>
        </div>
        <FormRow label="Address"><input className="field" value={f.address} onChange={(e) => set("address", e.target.value)} /></FormRow>
        <FormRow label="Notes"><textarea className="field" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
      </Form>
    </Modal>
  );
}

/** Everything about one customer: totals, appointments (Services module) and every sale. */
function CustomerPage({ customer, onBack, onEdit }: { customer: Customer; onBack: () => void; onEdit: () => void }) {
  const { appointments, staff, business, listSales, listVersion } = useWorkspace();
  const servicesOn = hasModule(business, "services");
  // Every sale of this customer, a page at a time, with totals from the database (only the sales you may see).
  const hist = usePagedList(listSales, { q: "", status: "all", from: "", to: "", customerId: customer.id }, listVersion);
  const mine = hist.rows;
  const appts = useMemo(() => appointments.rows.filter((a) => a.customer_id === customer.id), [appointments.rows, customer.id]);
  const salesCount = hist.totals?.count ?? mine.length;
  const spent = toNumber(hist.totals?.amount ?? 0);
  const owed = toNumber(hist.totals?.balance ?? 0);
  const last = mine[0]?.sale_date;
  const upcoming = appts.filter((a) => a.status === "booked" || a.status === "in_progress").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = appts.filter((a) => a.status === "done" || a.status === "cancelled").sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const who = (id: string | null) => staff.rows.find((m) => m.id === id)?.name ?? null;
  const stat = (l: string, v: string) => <div className="rounded-xl bg-slate-50 p-3 text-center"><div className="text-xs text-slate-400">{l}</div><div className="mt-1 font-extrabold">{v}</div></div>;
  const apptRow = (a: (typeof appts)[number]) => (
    <li key={a.id} className="flex items-center justify-between gap-3 py-3">
      <div><div className="flex flex-wrap items-center gap-2 font-semibold">{a.service_name}<Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge></div>
        <div className="mt-1 text-xs text-slate-400">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)} · {a.duration_minutes} min{who(a.staff_id) ? ` · ${who(a.staff_id)}` : ""}</div></div>
      <strong>{money(toNumber(a.price))}</strong>
    </li>
  );
  return (
    <div className="space-y-6">
      <button className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:underline" onClick={onBack}><ArrowLeft size={15} /> Back to customers</button>
      <section className="card p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div><h2 className="text-xl font-extrabold">{customer.name}</h2>
            <p className="mt-1 text-sm text-slate-500">{[customer.phone, customer.email, customer.address].filter(Boolean).join(" · ") || "No contact details"}</p>
            <p className="mt-1 text-xs text-slate-400">Customer since {dateLabel(customer.created_at.slice(0, 10))}</p></div>
          <button className="btn btn-light" onClick={onEdit}><Pencil size={14} /> Edit customer</button>
        </div>
        {customer.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{customer.notes}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stat("Sales", String(salesCount))}{stat("Total spent", money(spent))}{stat("Outstanding", money(owed))}
          {stat("Average sale", salesCount ? money(round2(spent / salesCount)) : "—")}{stat("Last purchase", last ? dateLabel(last) : "—")}
        </div>
      </section>
      {servicesOn && (
        <section className="card p-5">
          <h3 className="font-bold">Appointments</h3>
          {appts.length === 0 ? <p className="mt-2 text-sm text-slate-400">No appointments for this customer yet.</p> : (
            <>
              {upcoming.length > 0 && <><div className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-400">Upcoming</div><ul className="divide-y divide-slate-100 text-sm">{upcoming.map(apptRow)}</ul></>}
              {past.length > 0 && <><div className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-400">Past</div><ul className="divide-y divide-slate-100 text-sm">{past.map(apptRow)}</ul></>}
            </>
          )}
        </section>
      )}
      <section className="card p-5">
        <h3 className="font-bold">Sales</h3>
        {hist.loading && mine.length === 0 ? <LoadingState /> : hist.error ? <ErrorState message={hist.error} onRetry={hist.reload} /> : mine.length === 0 ? <p className="mt-2 text-sm text-slate-400">No sales linked to this customer yet.</p> : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {mine.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-3">
                <div><div className="font-semibold">{x.description}</div><div className="mt-1 text-xs text-slate-400">{dateLabel(x.sale_date)}{who(x.staff_id ?? null) ? ` · by ${who(x.staff_id ?? null)}` : ""}</div></div>
                <div className="flex items-center gap-3"><StatusBadge status={x.payment_status} saleDate={x.sale_date} /><strong>{money(toNumber(x.amount))}</strong></div>
              </li>
            ))}
          </ul>
        )}
        <LoadMore shown={mine.length} total={hist.totals?.count ?? null} hasMore={hist.hasMore} loading={hist.loadingMore} onMore={hist.loadMore} noun="sales" />
      </section>
    </div>
  );
}
