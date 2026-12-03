"use client";

import { useMemo, useState } from "react";
import { PayState } from "./Sales";
import { dateLabel, money, round2, toNumber } from "@/lib/format";
import { ArrowDownLeft, ArrowUpRight, Check, Info, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import type { Customer, Sale } from "@/lib/types";
import { hasModule } from "@/lib/modules";
import { dayLabel, STATUS_LABEL, STATUS_TONE, timeLabel } from "@/lib/services";
import { BackButton, Badge, ConfirmDialog, EmptyState, Form, FormRow, IconButton, ListBody, ListHeader, Modal, SearchBox, State } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { opt, searchPage } from "@/lib/search-api";

type CustomerRow = Customer & { sales_count?: number; spent?: number; owed?: number };

export default function Customers() {
  const { customers, sales, canDelete, notify, business, isDemo } = useWorkspace();
  const [viewing, setViewing] = useState<Customer | null>(null);
  const stats = useMemo(() => {
    const m = new Map<string, { count: number; spent: number; owed: number }>();
    sales.rows.forEach((x) => {
      if (!x.customer_id) return;
      const e = m.get(x.customer_id) ?? { count: 0, spent: 0, owed: 0 };
      e.count += 1; e.spent += toNumber(x.amount); e.owed += toNumber(x.amount) - toNumber(x.amount_paid);
      m.set(x.customer_id, e);
    });
    return m;
  }, [sales.rows]);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [deleting, setDeleting] = useState<Customer | null>(null);

  // Demo mode: filter the sample rows in memory and add the same figures the database function returns.
  const demoRows = useMemo(() => {
    if (!isDemo) return [];
    const term = q.trim().toLowerCase();
    return customers.rows.filter((c) => !term || [c.name, c.email, c.phone, c.address, c.notes].some((v) => v?.toLowerCase().includes(term)))
      .map((c) => ({ ...c, sales_count: stats.get(c.id)?.count ?? 0, spent: stats.get(c.id)?.spent ?? 0, owed: stats.get(c.id)?.owed ?? 0 }));
  }, [isDemo, customers.rows, stats, q]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null };
  const list = useServerList<CustomerRow>({
    query: JSON.stringify(params), version: customers.version + sales.version, remote: !isDemo && !!business, demoRows,
    fetchPage: (after) => searchPage("search_customers", params, after),
  });
  const count = list.total ?? list.rows.length;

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
    <section>
      <ListHeader top summary={list.status === "loading" ? "Loading customers" : q.trim() ? `${count} ${count === 1 ? "match" : "matches"}` : `${count} customer${count === 1 ? "" : "s"}`} action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add customer</button>} />
      <SearchBox className="mb-4" value={q} onChange={setQ} placeholder="Search name, phone, email or notes" />

      <ListBody list={list} filtered={!!q.trim()}
        empty={<EmptyState icon={Users} title="No customers yet" text="Save customer contact details and notes so you can link them to sales."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add your first customer</button>} />}
        noMatch={<EmptyState icon={Search} title="No matches" text="No customers match your search." action={<button className="btn btn-light" onClick={() => setQ("")}>Clear search</button>} />}>
        <div className="list">
          {list.rows.map((c) => {
            const owed = Number(c.owed ?? 0);
            return (
              <div key={c.id} className="flex items-center pr-2">
                <button type="button" className="row flex-1" onClick={() => setViewing(c)}>
                  <span className="row-title">{c.name}</span>
                  <span className="row-amount">{money(round2(Number(c.spent ?? 0)))}</span>
                  <span className="row-detail">{[c.phone, c.email].filter(Boolean).join(", ") || "No contact details"}{`, ${c.sales_count ?? 0} sale${Number(c.sales_count) === 1 ? "" : "s"}`}</span>
                  {owed > 0.004 ? <State tone="neg" icon={ArrowUpRight}>{`Owes ${money(round2(owed))}`}</State> : <span />}
                </button>
                {canDelete && <IconButton label={`Delete ${c.name}`} tone="danger" onClick={() => setDeleting(c)}><Trash2 size={18} /></IconButton>}
              </div>
            );
          })}
        </div>
      </ListBody>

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
  const { sales, appointments, staff, business, isDemo } = useWorkspace();
  const servicesOn = hasModule(business, "services");
  // Every sale of this customer, a page at a time, with count, total and balance from the database (list_sales, migration
  // 030), so a customer's history is complete however many sales the business has. Demo mode pages the sample rows.
  const demoSales = useMemo(() => (isDemo ? sales.rows.filter((x) => x.customer_id === customer.id).sort((a, b) => b.sale_date.localeCompare(a.sale_date)) : []), [isDemo, sales.rows, customer.id]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_customer_id: customer.id };
  const hist = useServerList<Sale>({ query: JSON.stringify(params), version: sales.version, remote: !isDemo && !!business, demoRows: demoSales,
    fetchPage: (after) => searchPage<Sale>("search_sales", params, after) });
  const mine = hist.rows;
  const appts = useMemo(() => appointments.rows.filter((a) => a.customer_id === customer.id), [appointments.rows, customer.id]);
  const salesCount = isDemo ? demoSales.length : hist.total ?? 0;
  const spent = isDemo ? round2(demoSales.reduce((t, x) => t + toNumber(x.amount), 0)) : toNumber(hist.amount ?? 0);
  const owed = isDemo ? round2(demoSales.reduce((t, x) => t + toNumber(x.amount) - toNumber(x.amount_paid), 0)) : toNumber(hist.extra.balance ?? 0);
  // Newest first, so the first row of page 1 is the last purchase; keep it while other pages are shown.
  const [last, setLast] = useState<string | undefined>(undefined);
  const first = hist.page === 1 ? hist.rows[0]?.sale_date : undefined;
  if (hist.page === 1 && hist.status === "ready" && first !== last) setLast(first);
  const upcoming = appts.filter((a) => a.status === "booked" || a.status === "in_progress").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = appts.filter((a) => a.status === "done" || a.status === "cancelled").sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const who = (id: string | null) => staff.rows.find((m) => m.id === id)?.name ?? null;
  const apptRow = (a: (typeof appts)[number]) => (
    <div key={a.id} className="row">
      <span className="row-title">{a.service_name}</span><span className="row-amount">{money(toNumber(a.price))}</span>
      <span className="row-detail">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)}, {a.duration_minutes} min{who(a.staff_id) ? `, ${who(a.staff_id)}` : ""}</span>
      <span className="row-state"><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge></span>
    </div>
  );
  return (
    <div className="space-y-8">
      <div>
        <BackButton label="Back to customers" onClick={onBack} />
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0"><h2 className="text-2xl font-bold">{customer.name}</h2>
            <p className="mt-1 text-base text-slate-600">{[customer.phone, customer.email, customer.address].filter(Boolean).join(", ") || "No contact details"}</p>
            <p className="mt-0.5 text-sm text-slate-500">Customer since {dateLabel(customer.created_at.slice(0, 10))}</p></div>
          <button className="btn btn-light" onClick={onEdit}><Pencil size={16} /> Edit customer</button>
        </div>
        {customer.notes && <p className="mt-4 max-w-2xl whitespace-pre-line text-base text-slate-600">{customer.notes}</p>}
      </div>
      <section>
        <div className="text-base text-slate-500">Total spent</div>
        <div className="mt-1 text-4xl font-bold tabular">{money(spent)}</div>
        <div className="list mt-5">
          <div className="row"><span className="row-title">Owes you</span><span className="row-amount text-xl font-bold">{money(owed)}</span><span className="row-detail">Unpaid balance across their sales</span>{owed > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>Coming in</State> : <State tone="muted" icon={Check}>All paid</State>}</div>
          <div className="row"><span className="row-title">Sales</span><span className="row-amount text-xl font-bold">{salesCount}</span><span className="row-detail">Average sale {salesCount ? money(round2(spent / salesCount)) : "not yet"}</span><span /></div>
          <div className="row"><span className="row-title">Last purchase</span><span className="row-amount text-xl font-bold">{last ? dateLabel(last) : "None yet"}</span><span className="row-detail" /><span /></div>
        </div>
      </section>
      {servicesOn && (
        <section>
          <h3 className="mb-3 text-lg font-semibold">Appointments</h3>
          {appts.length === 0 ? <p className="text-base text-slate-500">No appointments for this customer yet.</p> : (
            <div className="space-y-4">
              {upcoming.length > 0 && <div><h4 className="mb-2 text-sm font-semibold text-slate-500">Upcoming</h4><div className="list">{upcoming.map(apptRow)}</div></div>}
              {past.length > 0 && <div><h4 className="mb-2 text-sm font-semibold text-slate-500">Past</h4><div className="list">{past.map(apptRow)}</div></div>}
            </div>
          )}
        </section>
      )}
      <section>
        <h3 className="mb-3 text-lg font-semibold">Sales</h3>
        <ListBody list={hist} filtered={false} empty={<p className="p-4 text-base text-slate-500">No sales linked to this customer yet.</p>} noMatch={null}>
          <div className="list">
            {mine.map((x) => (
              <div key={x.id} className="row">
                <span className="row-title">{x.description}</span><span className="row-amount">{money(toNumber(x.amount))}</span>
                <span className="row-detail">{dateLabel(x.sale_date)}{who(x.staff_id ?? null) ? `, by ${who(x.staff_id ?? null)}` : ""}</span>
                <PayState status={x.payment_status} saleDate={x.sale_date} balance={round2(toNumber(x.amount) - toNumber(x.amount_paid))} />
              </div>
            ))}
          </div>
        </ListBody>
      </section>
    </div>
  );
}
