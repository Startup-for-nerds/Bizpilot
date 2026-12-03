"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Boxes, Plus, Search, SlidersHorizontal, Trash2, Truck } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { MOVEMENT_LABEL, isTracked, qty, restockState, restockSummary, RUNNING_OUT_DAYS, stockOf, summarizeStock } from "@/lib/inventory";
import { demoStockRunout, fetchStockRunout, type StockItem, type StockRunout } from "@/lib/analytics";
import { useInsight } from "@/lib/insights";
import { dateLabel, dayKey, money, qtyUnit, round2, unitFor } from "@/lib/format";
import { amountMatches } from "@/lib/search";
import type { NavFilter } from "@/lib/dashboard";
import type { Product, StockMovement, Supplier } from "@/lib/types";
import Purchases from "./Purchases";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, IconButton, ListBody, ListHeader, LoadingState, Modal, SearchBox, State } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { onServer, opt, searchPage } from "@/lib/search-api";

type Tab = "stock" | "history" | "purchases" | "suppliers";

export default function Inventory({ initial, goTo }: { initial?: NavFilter; goTo: (section: string, filter?: NavFilter) => void }) {
  const { products, sales, can, business, isDemo } = useWorkspace();
  const buying = can("view_purchases");
  const costs = can("view_costs"); // without it: no stock value, no cost column, no potential profit
  const [tab0, setTab] = useState<Tab>((initial?.tab as Tab) ?? "stock");
  const tab: Tab = !buying && (tab0 === "purchases" || tab0 === "suppliers") ? "stock" : tab0;
  const sum = useMemo(() => summarizeStock(products.rows), [products.rows]);
  // Run-out days, so this screen counts what needs restocking by the same rule as the Overview (restockState).
  const runout = useInsight<StockRunout>({
    enabled: !!business?.id,
    isDemo,
    demo: () => demoStockRunout(products.rows, sales.rows),
    load: () => fetchStockRunout(business!.id, 200),
    deps: [business?.id, products.version],
  });
  const restock = useMemo(() => restockSummary(products.rows, runout.data?.items), [products.rows, runout.data]);

  return (
    <div className="space-y-6">
      <section>
        <div className="text-base text-slate-500">{costs ? "Stock value at cost" : "Units in stock"}</div>
        <div className="mt-1 text-4xl font-bold tabular">{costs ? money(sum.costValue) : qty(sum.units)}</div>
        <p className="mt-2 text-sm text-slate-500">{qty(sum.units)} units across {sum.tracked} tracked product{sum.tracked === 1 ? "" : "s"}</p>
        <div className="list mt-5">
          {costs && <div className="row"><span className="row-title">Value at selling price</span><span className="row-amount text-xl font-bold">{money(sum.retailValue)}</span><span className="row-detail">Potential profit {money(sum.potentialProfit)}</span><span /></div>}
          <div className="row"><span className="row-title">Running low</span><span className="row-amount text-xl font-bold">{sum.low}</span><span className="row-detail">At or below the reorder level</span>{sum.low > 0 ? <State tone="warn" icon={AlertTriangle}>Restock soon</State> : <span />}</div>
          <div className="row"><span className="row-title">Out of stock</span><span className="row-amount text-xl font-bold">{sum.out}</span><span className="row-detail">Nothing left to sell</span>{sum.out > 0 ? <State tone="neg" icon={AlertTriangle}>Restock now</State> : <span />}</div>
          <div className="row"><span className="row-title">Runs out within a week</span><span className="row-amount text-xl font-bold">{restock.soon}</span><span className="row-detail">Above the reorder level, but selling fast enough to run out in {RUNNING_OUT_DAYS} days or less</span>{restock.soon > 0 ? <State tone="warn" icon={AlertTriangle}>Restock soon</State> : <span />}</div>
        </div>
        {costs && sum.missingCost > 0 && <p className="mt-3 flex items-start gap-2 text-sm text-slate-600"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /><span>{sum.missingCost} tracked product{sum.missingCost === 1 ? " has" : "s have"} no cost price, so the stock value is understated. Add cost prices in Products &amp; Services, or record stock in with a unit cost.</span></p>}
        {sum.negative > 0 && <p className="mt-3 flex items-start gap-2 text-sm text-slate-600"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" /><span>{sum.negative} product{sum.negative === 1 ? " is" : "s are"} below zero because more was sold than recorded as received. Record the missing stock in, or fix it with a stock count.</span></p>}
      </section>

      <div role="tablist" aria-label="Inventory views" className="seg max-w-full overflow-x-auto print:hidden">
        {([["stock", "Stock on hand"], ["history", "Stock history"], ["purchases", "Purchases"], ["suppliers", "Suppliers"]] as const).filter(([k]) => buying || (k !== "purchases" && k !== "suppliers")).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "stock" ? <StockTab initial={initial} goTo={goTo} runs={restock.byId} /> : tab === "history" ? <HistoryTab /> : tab === "purchases" ? <Purchases /> : <SuppliersTab />}
    </div>
  );
}

const STATE_LINE = { out: <State tone="neg" icon={AlertTriangle}>Out of stock</State>, low: <State tone="warn" icon={AlertTriangle}>Running low</State>, soon: <State tone="warn" icon={AlertTriangle}>Running out</State>, ok: <State tone="muted">In stock</State> };

function StockTab({ initial, goTo, runs }: { initial?: NavFilter; goTo: (section: string, filter?: NavFilter) => void; runs: Map<string, StockItem> }) {
  const { products, productCost, canDelete, notify, business, isDemo, can } = useWorkspace();
  const costs = can("view_costs");
  const stockOk = can("manage_stock");
  const goToProducts = () => goTo("Products & Services");
  const [q, setQ] = useState(initial?.q ?? "");
  const [filter, setFilter] = useState(initial?.status ?? "all");
  const [acting, setActing] = useState<{ p: Product; mode: "in" | "adjust" } | null>(null);

  const tracked = products.rows.filter((p) => isTracked(p) && p.is_active);
  const untracked = products.rows.filter((p) => p.item_type === "product" && !p.track_stock && p.is_active).length;
  // "Runs out soon" (and "Needs attention", which includes it) needs the run-out days, which the server's product
  // search does not know, so those two filters work on the products already loaded. The others stay on the server.
  const state = (p: Product) => restockState(p, runs.get(p.id)) ?? "ok";
  const local = filter === "soon" || filter === "attention";
  const remote = !isDemo && !!business && onServer("search_products") && !local;
  const demoRows = useMemo(() => {
    if (remote) return [];
    const term = q.trim().toLowerCase();
    return tracked.filter((p) => (filter === "all" || (filter === "attention" ? state(p) !== "ok" : state(p) === filter)) &&
      (!term || [p.name, p.sku].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, costs ? [p.selling_price, p.cost_price] : [p.selling_price])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products.rows, q, filter, remote, costs, runs]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_tracked: true, p_stock: opt(filter) };
  const list = useServerList<Product>({ query: JSON.stringify(params), version: products.version, remote, demoRows,
    fetchPage: (after) => searchPage<Product>("search_products", params, after) });
  // Database pages never carry cost prices (migration 031); add them for people allowed to see costs.
  const rows = useMemo(() => (remote ? list.rows.map((p) => ({ ...p, cost_price: productCost(p.id) })) : list.rows), [remote, list.rows, productCost]);

  return (
    <section>
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_260px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search product, SKU or price" />
        <select className="field" aria-label="Stock filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All tracked products</option><option value="attention">Needs attention (low, out or running out)</option><option value="low">Running low</option><option value="soon">Runs out within a week</option><option value="out">Out of stock</option><option value="ok">In stock</option>
        </select>
      </div>
      <ListBody list={list} filtered={!!q.trim() || filter !== "all"}
        empty={<div className="card"><EmptyState icon={Boxes} title="No products are tracked yet" text='Open a product in Products & Services and turn on "Track stock". Then record how many you have with "Stock in".'
          action={<button className="btn btn-primary" onClick={goToProducts}>Go to Products &amp; Services</button>} /></div>}
        noMatch={<div className="card"><EmptyState icon={Search} title="No matches" text="No tracked product matches your search or filter." /></div>}>
        <div className="list">
          {rows.map((p) => (
            <div key={p.id} className="flex flex-col sm:flex-row sm:items-center">
              <div className="row flex-1">
                <span className="row-title">{p.name}</span>
                <span className="row-amount">{qty(stockOf(p))} <span className="font-normal text-slate-500">{unitFor(stockOf(p), p.unit)}</span></span>
                <span className="row-detail">{[p.sku ? `SKU ${p.sku}` : null, costs ? `worth ${money(Math.max(0, stockOf(p)) * (p.cost_price ?? 0))}` : null, costs ? (p.cost_price != null ? `${money(p.cost_price)} each` : "no cost price") : null, Number(p.reorder_level ?? 0) > 0 ? `reorder at ${qty(Number(p.reorder_level))}` : null].filter(Boolean).join(", ")}</span>
                {STATE_LINE[state(p)]}
              </div>
              <div className="flex gap-2 px-4 pb-3.5 sm:px-0 sm:pb-0 sm:pr-4">
                {stockOk && <button className="btn btn-light btn-sm flex-1 sm:flex-none" onClick={() => setActing({ p, mode: "in" })}><ArrowDownToLine size={16} /> Stock in</button>}
                {canDelete && stockOk && <button className="btn btn-light btn-sm flex-1 sm:flex-none" onClick={() => setActing({ p, mode: "adjust" })}><SlidersHorizontal size={16} /> Adjust</button>}
              </div>
            </div>
          ))}
        </div>
      </ListBody>
      {untracked > 0 && tracked.length > 0 && <p className="mt-4 text-sm text-slate-500">{untracked} active product{untracked === 1 ? " is" : "s are"} not tracked, so stock is not counted for {untracked === 1 ? "it" : "them"}. Turn on &quot;Track stock&quot; in Products &amp; Services.</p>}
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
    onDone(`Added ${qtyUnit(q, product.unit, qty(q))} to ${product.name}.`);
  }
  return (
    <Modal title="Stock in" subtitle={`${product.name} · ${qtyUnit(stockOf(product), product.unit, qty(stockOf(product)))} on hand now`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Add stock" onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label={`Quantity received (${product.unit}) *`}><input className="field" type="number" min="0" step="any" value={n} onChange={(e) => setN(e.target.value)} autoFocus /></FormRow>
          <FormRow label="Cost per unit (PHP)" hint={costs ? "Updates the product's average cost." : "Optional. It is saved and updates the product's cost, but you will not be able to see it afterwards."}><input className="field" type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></FormRow>
          <FormRow label="Supplier"><select className="field" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">No supplier</option>{suppliers.rows.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormRow>
          <FormRow label="Date received"><DatePicker value={date} onChange={(v) => setDate(v)} max={dayKey(new Date())} /></FormRow>
        </div>
        <FormRow label="Note"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery receipt no., remarks…" /></FormRow>
        {q > 0 && <p className="rounded-xl bg-slate-50 p-3 text-sm">New stock on hand: <strong>{qtyUnit(stockOf(product) + q, product.unit, qty(stockOf(product) + q))}</strong></p>}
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
    <Modal title="Adjust stock" subtitle={`${product.name} · ${qtyUnit(cur, product.unit, qty(cur))} on hand now`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Save" onCancel={onClose}>
        <div role="tablist" aria-label="Kind of adjustment" className="seg grid w-full grid-cols-2">
          {([["count", "Stock count"], ["damaged", "Damaged or lost"]] as const).map(([k, l]) => (
            <button type="button" key={k} onClick={() => setKind(k)} role="tab" aria-selected={kind === k}>{l}</button>
          ))}
        </div>
        <FormRow label={kind === "count" ? `Quantity you actually counted (${product.unit}) *` : `Quantity damaged or lost (${product.unit}) *`}
          hint={kind === "count" ? "Use this after counting the shelf. The difference is recorded." : "These units are removed from stock."}>
          <input className="field" type="number" min="0" step="any" value={n} onChange={(e) => setN(e.target.value)} autoFocus />
        </FormRow>
        <FormRow label="Reason / note"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Recount, spoiled, broken…" /></FormRow>
        {n.trim() !== "" && Number.isFinite(v) && <p className="rounded-xl bg-slate-50 p-3 text-sm">Stock will become <strong>{(() => { const after = kind === "count" ? v : cur - Math.abs(v); return qtyUnit(after, product.unit, qty(after)); })()}</strong></p>}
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
    <section>
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-2">
        <select className="field" aria-label="Product" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">All products</option>{products.rows.filter(isTracked).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select className="field" aria-label="Movement type" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All movements</option>{Object.entries(MOVEMENT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      {rows === null ? <LoadingState /> : error ? <div className="card"><ErrorState message={error} onRetry={load} /></div> : shown.length === 0 ? <div className="card"><EmptyState icon={Boxes} title="No stock movements" text="Stock in, sales of tracked products and adjustments will be listed here." /></div> : (
        <div className="list">
          {shown.map((m) => (
            <div key={m.id} className="row">
              <span className="row-title">{pname(m.product_id)}</span>
              <span className="row-amount">{m.quantity > 0 ? "+" : ""}{qty(m.quantity)}</span>
              <span className="row-detail">{[dateLabel(m.movement_date), MOVEMENT_LABEL[m.movement_type], m.unit_cost != null ? `${money(m.unit_cost)} each` : "", sname(m.supplier_id) ?? "", m.note ?? ""].filter(Boolean).join(", ")}</span>
              <State tone={m.quantity > 0 ? "pos" : "muted"} icon={m.quantity > 0 ? ArrowDownToLine : undefined}>{`${qty(m.balance_after)} left`}</State>
            </div>
          ))}
        </div>
      )}
      {rows && rows.length >= 300 && <p className="mt-3 text-sm text-slate-500">Showing the latest 300 movements.</p>}
    </section>
  );
}

function SuppliersTab() {
  const { suppliers, canDelete, notify, business, isDemo } = useWorkspace();
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const [q, setQ] = useState("");
  const remote = !isDemo && !!business && onServer("search_suppliers");
  const demoRows = useMemo(() => remote ? [] : suppliers.rows.filter((s) => !q.trim() || [s.name, s.contact_person, s.phone, s.email].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))), [suppliers.rows, q, remote]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null };
  const list = useServerList<Supplier>({ query: JSON.stringify(params), version: suppliers.version, remote, demoRows,
    fetchPage: (after) => searchPage<Supplier>("search_suppliers", params, after) });
  const count = list.total ?? suppliers.rows.length;
  return (
    <section>
      <ListHeader summary={`${count} supplier${count === 1 ? "" : "s"}${q.trim() ? " found" : ""}`} action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add supplier</button>} />
      <SearchBox className="mb-4" value={q} onChange={setQ} placeholder="Search suppliers" />
      <ListBody list={list} filtered={!!q.trim()}
        empty={<div className="card"><EmptyState icon={Truck} title="No suppliers yet" text="Keep the people and companies you buy from, then pick them when you record stock coming in."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add your first supplier</button>} /></div>}
        noMatch={<div className="card"><EmptyState icon={Search} title="No matches" text="No supplier matches your search." /></div>}>
        <div className="list">
          {list.rows.map((s) => (
            <div key={s.id} className={`flex items-center pr-2 ${s.is_active ? "" : "opacity-75"}`}>
              <button type="button" className="row flex-1" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}>
                <span className="row-title">{s.name}</span>
                <span className="row-amount">{!s.is_active && <Badge tone="slate">Inactive</Badge>}</span>
                <span className="row-detail">{[s.contact_person, s.phone, s.email, s.address].filter(Boolean).join(", ") || "No contact details"}{s.notes ? `. ${s.notes}` : ""}</span><span />
              </button>
              {canDelete && <IconButton label={`Delete ${s.name}`} tone="danger" onClick={() => setDeleting(s)}><Trash2 size={18} /></IconButton>}
            </div>
          ))}
        </div>
      </ListBody>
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
