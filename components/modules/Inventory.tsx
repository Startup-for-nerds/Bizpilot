"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Boxes, Pencil, Plus, Search, SlidersHorizontal, Trash2, Truck } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { MOVEMENT_LABEL, isTracked, qty, stockOf, stockState, summarizeStock } from "@/lib/inventory";
import { dateLabel, dayKey, money, round2 } from "@/lib/format";
import { amountMatches } from "@/lib/search";
import type { NavFilter } from "@/lib/dashboard";
import type { Product, StockMovement, Supplier } from "@/lib/types";
import Purchases from "./Purchases";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";

type Tab = "stock" | "history" | "purchases" | "suppliers";

export default function Inventory({ initial, goTo }: { initial?: NavFilter; goTo: (section: string, filter?: NavFilter) => void }) {
  const { products, can } = useWorkspace();
  const buying = can("view_purchases");
  const costs = can("view_costs"); // without it: no stock value, no cost column, no potential profit
  const [tab0, setTab] = useState<Tab>((initial?.tab as Tab) ?? "stock");
  const tab: Tab = !buying && (tab0 === "purchases" || tab0 === "suppliers") ? "stock" : tab0;
  const sum = useMemo(() => summarizeStock(products.rows), [products.rows]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ...(costs ? [["Stock value (at cost)", money(sum.costValue), `${qty(sum.units)} units across ${sum.tracked} tracked product${sum.tracked === 1 ? "" : "s"}`],
                      ["Value at selling price", money(sum.retailValue), `Potential profit ${money(sum.potentialProfit)}`]]
                   : [["Units in stock", qty(sum.units), `Across ${sum.tracked} tracked product${sum.tracked === 1 ? "" : "s"}`]]),
          ["Low stock", String(sum.low), "At or below the reorder level"],
          ["Out of stock", String(sum.out), "Nothing left to sell"],
        ].map(([l, v, n]) => (
          <div key={l} className="card p-5"><div className="text-sm font-semibold text-slate-500">{l}</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{v}</div><div className="mt-1 text-xs text-slate-400">{n}</div></div>
        ))}
      </div>
      {costs && sum.missingCost > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{sum.missingCost} tracked product{sum.missingCost === 1 ? " has" : "s have"} no cost price, so the stock value is understated. Add cost prices in Products &amp; Services, or record stock in with a unit cost.</p>}
      {sum.negative > 0 && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{sum.negative} product{sum.negative === 1 ? " is" : "s are"} below zero because more was sold than recorded as received. Record the missing stock in, or fix it with a stock count.</p>}

      <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold print:hidden">
        {([["stock", "Stock on hand"], ["history", "Stock history"], ["purchases", "Purchases"], ["suppliers", "Suppliers"]] as const).filter(([k]) => buying || (k !== "purchases" && k !== "suppliers")).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 transition ${tab === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}>{l}</button>
        ))}
      </div>

      {tab === "stock" ? <StockTab initial={initial} goTo={goTo} /> : tab === "history" ? <HistoryTab /> : tab === "purchases" ? <Purchases /> : <SuppliersTab />}
    </div>
  );
}

const STATE_BADGE = { out: <Badge tone="rose">Out of stock</Badge>, low: <Badge tone="amber">Low stock</Badge>, ok: <Badge tone="green">In stock</Badge> };

function StockTab({ initial, goTo }: { initial?: NavFilter; goTo: (section: string, filter?: NavFilter) => void }) {
  const { products, canDelete, notify, can } = useWorkspace();
  const costs = can("view_costs");
  const stockOk = can("manage_stock");
  const goToProducts = () => goTo("Products & Services");
  const [q, setQ] = useState(initial?.q ?? "");
  const [filter, setFilter] = useState(initial?.status ?? "all");
  const [acting, setActing] = useState<{ p: Product; mode: "in" | "adjust" } | null>(null);

  const tracked = products.rows.filter((p) => isTracked(p) && p.is_active);
  const untracked = products.rows.filter((p) => p.item_type === "product" && !p.track_stock && p.is_active).length;
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return tracked.filter((p) => (filter === "all" || (filter === "attention" ? stockState(p) !== "ok" : stockState(p) === filter)) &&
      (!term || [p.name, p.sku].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, costs ? [p.selling_price, p.cost_price] : [p.selling_price])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products.rows, q, filter]);

  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_220px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search product, SKU or price" />
        <select className="field" aria-label="Stock filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All tracked products</option><option value="attention">Needs attention (low or out)</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="ok">In stock</option>
        </select>
      </div>
      {products.loading ? <LoadingState /> : tracked.length === 0 ? (
        <EmptyState icon={Boxes} title="No products are tracked yet" text='Open a product in Products & Services and turn on "Track stock". Then record how many you have with "Stock in".'
          action={<button className="btn btn-primary" onClick={goToProducts}>Go to Products &amp; Services</button>} />
      ) : rows.length === 0 ? <EmptyState icon={Search} title="No matches" text="No tracked product matches your search or filter." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
              <th className="px-5 py-3">Product</th><th className="px-5 py-3 text-right">On hand</th><th className="px-5 py-3 text-right">Reorder at</th>
              {costs && <><th className="px-5 py-3 text-right">Cost</th><th className="px-5 py-3 text-right">Value</th></>}<th className="px-5 py-3">Status</th><th className="px-5 py-3" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-4"><div className="font-semibold">{p.name}</div>{p.sku && <div className="text-xs text-slate-400">{p.sku}</div>}</td>
                  <td className={`px-5 py-4 text-right font-bold ${stockOf(p) < 0 ? "text-rose-600" : ""}`}>{qty(stockOf(p))} <span className="font-normal text-slate-400">{p.unit}</span></td>
                  <td className="px-5 py-4 text-right text-slate-500">{Number(p.reorder_level ?? 0) > 0 ? qty(Number(p.reorder_level)) : "—"}</td>
                  {costs && <><td className="px-5 py-4 text-right text-slate-500">{p.cost_price != null ? money(p.cost_price) : "—"}</td>
                  <td className="px-5 py-4 text-right">{money(Math.max(0, stockOf(p)) * (p.cost_price ?? 0))}</td></>}
                  <td className="px-5 py-4">{STATE_BADGE[stockState(p)]}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-right">
                    {stockOk && <button className="btn btn-light !px-3 !py-1.5 text-xs" onClick={() => setActing({ p, mode: "in" })}><ArrowDownToLine size={14} /> Stock in</button>}
                    {canDelete && stockOk && <button className="btn btn-light ml-2 !px-3 !py-1.5 text-xs" onClick={() => setActing({ p, mode: "adjust" })}><SlidersHorizontal size={14} /> Adjust</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {untracked > 0 && tracked.length > 0 && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">{untracked} active product{untracked === 1 ? " is" : "s are"} not tracked, so stock is not counted for {untracked === 1 ? "it" : "them"}. Turn on &quot;Track stock&quot; in Products &amp; Services.</p>}
      {acting?.mode === "in" && <StockInForm product={acting.p} onClose={() => setActing(null)} onDone={(m) => { setActing(null); notify(m); }} />}
      {acting?.mode === "adjust" && <AdjustForm product={acting.p} onClose={() => setActing(null)} onDone={(m) => { setActing(null); notify(m); }} />}
    </section>
  );
}

function StockInForm({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: (m: string) => void }) {
  const { stock, suppliers, can } = useWorkspace();
  const costs = can("view_costs");
  const [n, setN] = useState("");
  const [cost, setCost] = useState(product.cost_price != null ? String(product.cost_price) : "");
  const [sup, setSup] = useState("");
  const [date, setDate] = useState(dayKey(new Date()));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const q = Number(n), c = cost.trim() === "" ? null : Number(cost);

  async function save() {
    if (!(q > 0)) return setError("Enter how many units you received.");
    if (c !== null && (!Number.isFinite(c) || c < 0)) return setError("Cost must be zero or more, or left blank.");
    const r = await stock.record({ product_id: product.id, type: "stock_in", quantity: q, unit_cost: c === null ? null : round2(c), supplier_id: sup || null, note, date });
    if (r.error) return setError(r.error);
    onDone(`Added ${qty(q)} ${product.unit} to ${product.name}.`);
  }
  return (
    <Modal title="Stock in" subtitle={`${product.name} · ${qty(stockOf(product))} ${product.unit} on hand now`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Add stock" onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label={`Quantity received (${product.unit}) *`}><input className="field" type="number" min="0" step="any" value={n} onChange={(e) => setN(e.target.value)} autoFocus /></FormRow>
          <FormRow label="Cost per unit (PHP)" hint={costs ? "Updates the product's average cost." : "Optional. It is saved and updates the product's cost, but you will not be able to see it afterwards."}><input className="field" type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></FormRow>
          <FormRow label="Supplier"><select className="field" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">No supplier</option>{suppliers.rows.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormRow>
          <FormRow label="Date received"><input className="field" type="date" value={date} max={dayKey(new Date())} onChange={(e) => setDate(e.target.value)} /></FormRow>
        </div>
        <FormRow label="Note"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery receipt no., remarks…" /></FormRow>
        {q > 0 && <p className="rounded-xl bg-slate-50 p-3 text-sm">New stock on hand: <strong>{qty(stockOf(product) + q)} {product.unit}</strong></p>}
      </Form>
    </Modal>
  );
}

function AdjustForm({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: (m: string) => void }) {
  const { stock } = useWorkspace();
  const [kind, setKind] = useState<"count" | "damaged">("count");
  const [n, setN] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const cur = stockOf(product), v = Number(n);

  async function save() {
    if (n.trim() === "" || !Number.isFinite(v)) return setError(kind === "count" ? "Enter the quantity you counted." : "Enter how many units were damaged or lost.");
    if (kind === "damaged" && !(v > 0)) return setError("Enter a quantity above zero.");
    if (kind === "count" && v < 0) return setError("A count cannot be negative.");
    if (kind === "count" && v === cur) return setError("That matches the current stock, so nothing needs to change.");
    const r = kind === "count"
      ? await stock.record({ product_id: product.id, type: "adjustment", quantity: v - cur, note: note || "Stock count" })
      : await stock.record({ product_id: product.id, type: "damaged", quantity: v, note });
    if (r.error) return setError(r.error);
    onDone("Stock updated.");
  }
  return (
    <Modal title="Adjust stock" subtitle={`${product.name} · ${qty(cur)} ${product.unit} on hand now`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Save" onCancel={onClose}>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          {([["count", "Stock count"], ["damaged", "Damaged or lost"]] as const).map(([k, l]) => (
            <button type="button" key={k} onClick={() => setKind(k)} className={`rounded-lg py-2 text-sm font-bold ${kind === k ? "bg-white text-blue-600 shadow-sm" : "text-slate-500"}`}>{l}</button>
          ))}
        </div>
        <FormRow label={kind === "count" ? `Quantity you actually counted (${product.unit}) *` : `Quantity damaged or lost (${product.unit}) *`}
          hint={kind === "count" ? "Use this after counting the shelf. The difference is recorded." : "These units are removed from stock."}>
          <input className="field" type="number" min="0" step="any" value={n} onChange={(e) => setN(e.target.value)} autoFocus />
        </FormRow>
        <FormRow label="Reason / note"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Recount, spoiled, broken…" /></FormRow>
        {n.trim() !== "" && Number.isFinite(v) && <p className="rounded-xl bg-slate-50 p-3 text-sm">Stock will become <strong>{qty(kind === "count" ? v : cur - Math.abs(v))} {product.unit}</strong></p>}
      </Form>
    </Modal>
  );
}

function HistoryTab() {
  const { stock, products, suppliers } = useWorkspace();
  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState("");
  const [pid, setPid] = useState("");
  const [type, setType] = useState("all");

  async function load() {
    setError("");
    const r = await stock.movements(pid || undefined, 300);
    if (r.error) { setError(r.error); setRows([]); } else setRows(r.data ?? []);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [pid, products.rows]);

  const shown = (rows ?? []).filter((m) => type === "all" || m.movement_type === type);
  const pname = (id: string) => products.rows.find((p) => p.id === id)?.name ?? "Deleted product";
  const sname = (id: string | null) => suppliers.rows.find((s) => s.id === id)?.name;
  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2">
        <select className="field" aria-label="Product" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">All products</option>{products.rows.filter(isTracked).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select className="field" aria-label="Movement type" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All movements</option>{Object.entries(MOVEMENT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      {rows === null ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : shown.length === 0 ? <EmptyState icon={Boxes} title="No stock movements" text="Stock in, sales of tracked products and adjustments will be listed here." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Date</th><th className="px-5 py-3">Product</th><th className="px-5 py-3">What happened</th><th className="px-5 py-3 text-right">Change</th><th className="px-5 py-3 text-right">Balance</th><th className="px-5 py-3">Details</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateLabel(m.movement_date)}</td>
                  <td className="px-5 py-3 font-semibold">{pname(m.product_id)}</td>
                  <td className="px-5 py-3"><Badge tone={m.quantity > 0 ? "green" : m.movement_type === "sale" ? "blue" : "amber"}>{MOVEMENT_LABEL[m.movement_type]}</Badge></td>
                  <td className={`px-5 py-3 text-right font-bold ${m.quantity > 0 ? "text-emerald-700" : "text-slate-700"}`}>{m.quantity > 0 ? "+" : ""}{qty(m.quantity)}</td>
                  <td className="px-5 py-3 text-right">{qty(m.balance_after)}</td>
                  <td className="px-5 py-3 text-xs text-slate-500">{[m.unit_cost != null ? `${money(m.unit_cost)} each` : "", sname(m.supplier_id) ?? "", m.note ?? ""].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length >= 300 && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400">Showing the latest 300 movements.</p>}
    </section>
  );
}

function SuppliersTab() {
  const { suppliers, canDelete, notify } = useWorkspace();
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const [q, setQ] = useState("");
  const rows = suppliers.rows.filter((s) => !q.trim() || [s.name, s.contact_person, s.phone, s.email].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchBox className="sm:w-80" value={q} onChange={setQ} placeholder="Search suppliers" />
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add supplier</button>
      </div>
      {suppliers.loading ? <LoadingState /> : suppliers.error ? <ErrorState message={suppliers.error} onRetry={suppliers.reload} /> : suppliers.rows.length === 0 ? (
        <EmptyState icon={Truck} title="No suppliers yet" text="Keep the people and companies you buy from, then pick them when you record stock coming in."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add your first supplier</button>} />
      ) : rows.length === 0 ? <EmptyState icon={Search} title="No matches" text="No supplier matches your search." /> : (
        <ul className="divide-y divide-slate-100">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 p-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><span className="font-semibold">{s.name}</span>{!s.is_active && <Badge tone="slate">Inactive</Badge>}</div>
                <div className="mt-1 text-xs text-slate-500">{[s.contact_person, s.phone, s.email, s.address].filter(Boolean).join(" · ") || "No contact details"}</div>
                {s.notes && <div className="mt-1 text-xs text-slate-400">{s.notes}</div>}
              </div>
              <div className="shrink-0">
                <button aria-label={`Edit ${s.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(s)}><Pencil size={15} /></button>
                {canDelete && <button aria-label={`Delete ${s.name}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(s)}><Trash2 size={15} /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <SupplierForm supplier={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete supplier?" message={`"${deleting.name}" will be removed. Past stock records keep their quantities but lose the supplier name. Consider marking it Inactive instead.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await suppliers.remove(deleting.id); setDeleting(null); notify(r.error ?? "Supplier deleted."); }} />}
    </section>
  );
}

function SupplierForm({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { suppliers } = useWorkspace();
  const [f, setF] = useState({ name: supplier?.name ?? "", contact_person: supplier?.contact_person ?? "", phone: supplier?.phone ?? "", email: supplier?.email ?? "", address: supplier?.address ?? "", notes: supplier?.notes ?? "", is_active: supplier?.is_active ?? true });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  async function save() {
    if (!f.name.trim()) return setError("Supplier name is required.");
    const v = { name: f.name.trim(), contact_person: f.contact_person.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, address: f.address.trim() || null, notes: f.notes.trim() || null, is_active: f.is_active };
    const r = supplier ? await suppliers.update(supplier.id, v) : await suppliers.create(v);
    if (r.error) return setError(r.error);
    onSaved(supplier ? "Supplier updated." : "Supplier added.");
  }
  return (
    <Modal title={supplier ? "Edit supplier" : "Add supplier"} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={supplier ? "Save changes" : "Add supplier"} onCancel={onClose}>
        <FormRow label="Supplier name *"><input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Contact person"><input className="field" value={f.contact_person} onChange={(e) => set("contact_person", e.target.value)} /></FormRow>
          <FormRow label="Phone"><input className="field" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></FormRow>
          <FormRow label="Email"><input className="field" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></FormRow>
          <FormRow label="Address"><input className="field" value={f.address} onChange={(e) => set("address", e.target.value)} /></FormRow>
        </div>
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Delivery days, payment terms…" /></FormRow>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Active</label>
      </Form>
    </Modal>
  );
}
