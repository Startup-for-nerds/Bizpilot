"use client";

import { useMemo, useState } from "react";
import { Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { amountMatches } from "@/lib/search";
import { useWorkspace } from "@/lib/workspace";
import { IN_USE } from "@/lib/errors";
import { money, round2 } from "@/lib/format";
import type { NavFilter } from "@/lib/dashboard";
import type { Product } from "@/lib/types";
import { hasModule } from "@/lib/modules";
import { defaultUnit, isHourly, unitGroups } from "@/lib/unit-options";
import { isTracked, qty, stockOf, stockState } from "@/lib/inventory";
import { UnitSelect, Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";

type FormState = {
  item_type: "product" | "service"; name: string; description: string; categoryId: string; newCategory: string;
  sku: string; unit: string; duration: string; durUnit: "min" | "hr"; selling_price: string; cost_price: string; is_active: boolean; track_stock: boolean; reorder_level: string;
};

const blank: FormState = {
  item_type: "product", name: "", description: "", categoryId: "", newCategory: "",
  sku: "", unit: "pc", duration: "", durUnit: "min", selling_price: "", cost_price: "", is_active: true, track_stock: false, reorder_level: "",
};

/** A stored duration in minutes, shown as hours when it is a whole number of hours. */
const durationFields = (m: number | null | undefined): { duration: string; durUnit: "min" | "hr" } =>
  !m ? { duration: "", durUnit: "min" } : m % 60 === 0 ? { duration: String(m / 60), durUnit: "hr" } : { duration: String(m), durUnit: "min" };

export default function Products({ initial }: { initial?: NavFilter }) {
  const { products, categories, canDelete, notify, business, can } = useWorkspace();
  const costs = can("view_costs"); // without it: no cost prices and no profit per unit
  const inv = hasModule(business, "inventory");
  const [q, setQ] = useState(initial?.q ?? "");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [cat, setCat] = useState("all");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);

  const productCats = categories.rows.filter((c) => c.kind === "product");
  const catName = (id: string | null) => productCats.find((c) => c.id === id)?.name ?? "—";

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products.rows.filter((p) =>
      (type === "all" || p.item_type === type) &&
      (status === "all" || (status === "active") === p.is_active) &&
      (cat === "all" || (cat === "none" ? !p.category_id : p.category_id === cat)) &&
      (!term || [p.name, p.sku, p.description].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, costs ? [p.selling_price, p.cost_price] : [p.selling_price])));
  }, [products.rows, q, type, status, cat]);

  const loading = products.loading || categories.loading;
  const error = products.error || categories.error;

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
        <div><h2 className="font-bold">Products & Services</h2><p className="mt-1 text-xs text-slate-400">{products.rows.length} items in your catalog</p></div>
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add item</button>
      </div>

      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <SearchBox className="sm:col-span-2 lg:col-span-1" value={q} onChange={setQ} placeholder="Search name, SKU, description or price" />
        <select className="field" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All types</option><option value="product">Products</option><option value="service">Services</option></select>
        <select className="field" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option><option value="none">No category</option>{productCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="field" value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">Active & inactive</option><option value="active">Active only</option><option value="inactive">Inactive only</option></select>
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => { products.reload(); categories.reload(); }} /> :
        products.rows.length === 0 ? (
          <EmptyState icon={Package} title="Your catalog is empty" text="Add the products you sell and the services you provide. You will pick them when recording sales."
            action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add your first item</button>} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Search} title="No matches" text="No items match your search or filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                <th className="px-5 py-3">Name</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Category</th><th className="px-5 py-3">SKU</th>
                <th className="px-5 py-3 text-right">Price</th>{costs && <th className="px-5 py-3 text-right">Cost</th>}{inv && <th className="px-5 py-3 text-right">Stock</th>}{costs && <th className="px-5 py-3 text-right">Profit / unit</th>}<th className="px-5 py-3">Status</th><th className="px-5 py-3" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => {
                  const unitProfit = p.cost_price != null ? round2(p.selling_price - p.cost_price) : null;
                  const margin = p.cost_price != null && p.selling_price > 0 ? Math.round(((p.selling_price - p.cost_price) / p.selling_price) * 100) : null;
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-4"><div className="font-semibold">{p.name}</div>{p.description && <div className="mt-0.5 max-w-xs truncate text-xs text-slate-400">{p.description}</div>}</td>
                      <td className="px-5 py-4"><Badge tone={p.item_type === "product" ? "blue" : "amber"}>{p.item_type === "product" ? "Product" : "Service"}</Badge></td>
                      <td className="px-5 py-4 text-slate-500">{catName(p.category_id)}</td>
                      <td className="px-5 py-4 text-slate-500">{p.sku || "—"}</td>
                      <td className="px-5 py-4 text-right font-bold">{money(p.selling_price)}<span className="font-normal text-slate-400"> / {p.unit}</span></td>
                      {costs && <td className="px-5 py-4 text-right text-slate-500">{p.cost_price != null ? money(p.cost_price) : "—"}</td>}
                      {inv && <td className="px-5 py-4 text-right">{isTracked(p) ? <span className={stockState(p) === "ok" ? "font-semibold" : stockState(p) === "low" ? "font-bold text-amber-600" : "font-bold text-rose-600"}>{qty(stockOf(p))}</span> : <span className="text-slate-300">—</span>}</td>}
                      {costs && <td className="px-5 py-4 text-right">{unitProfit != null ? <><span className={`font-bold ${unitProfit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{money(unitProfit)}</span>{margin != null && <span className="text-xs text-slate-400"> ({margin}%)</span>}</> : <span className="text-slate-400">—</span>}</td>}
                      <td className="px-5 py-4"><Badge tone={p.is_active ? "green" : "slate"}>{p.is_active ? "Active" : "Inactive"}</Badge></td>
                      <td className="whitespace-nowrap px-5 py-4 text-right">
                        <button aria-label={`Edit ${p.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(p)}><Pencil size={15} /></button>
                        {canDelete && <button aria-label={`Delete ${p.name}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(p)}><Trash2 size={15} /></button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

      {editing && <ProductForm inventory={inv} product={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && (
        <ConfirmDialog title="Delete item?" message={`"${deleting.name}" will be permanently removed from your catalog. Consider marking it Inactive instead if you may sell it again.`}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => { const r = await products.remove(deleting.id); setDeleting(null); notify(r.error ? (r.error === IN_USE ? "This item is still used, for example as an ingredient in a recipe. Remove it from the recipe first (Menu tab)." : r.error) : "Item deleted."); }} />
      )}
    </section>
  );
}

function ProductForm({ product, inventory, onClose, onSaved }: { product: Product | null; inventory: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const { products, categories, business, unitConversions, conversionsApi, can } = useWorkspace();
  const costs = can("view_costs");
  const menuOn = hasModule(business, "menu");
  const origConvs = product ? unitConversions.rows.filter((c) => c.product_id === product.id).map((c) => ({ unit: c.unit, factor: String(c.factor) })) : [];
  const [convs, setConvs] = useState(origConvs);
  const [f, setF] = useState<FormState>(product ? {
    item_type: product.item_type, name: product.name, description: product.description ?? "", categoryId: product.category_id ?? "", newCategory: "",
    sku: product.sku ?? "", unit: product.unit, ...durationFields(product.default_duration_minutes), selling_price: String(product.selling_price), cost_price: product.cost_price != null ? String(product.cost_price) : "", is_active: product.is_active,
    track_stock: !!product.track_stock, reorder_level: product.reorder_level ? String(product.reorder_level) : "",
  } : blank);
  const [error, setError] = useState("");
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const productCats = categories.rows.filter((c) => c.kind === "product");

  async function save() {
    const name = f.name.trim();
    const price = Number(f.selling_price);
    const cost = f.cost_price.trim() === "" ? null : Number(f.cost_price);
    if (!name) return setError("Name is required.");
    if (f.selling_price.trim() === "" || !Number.isFinite(price) || price < 0) return setError("Enter a selling price of zero or more.");
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return setError("Cost price must be zero or more, or left blank.");

    const reorder = f.reorder_level.trim() === "" ? 0 : Number(f.reorder_level);
    if (inventory && f.track_stock && (!Number.isFinite(reorder) || reorder < 0)) return setError("Reorder level must be zero or more.");

    let categoryId: string | null = f.categoryId && f.categoryId !== "__new" ? f.categoryId : null;
    if (f.categoryId === "__new") {
      const newName = f.newCategory.trim();
      if (!newName) return setError("Enter a name for the new category.");
      const existing = productCats.find((c) => c.name.toLowerCase() === newName.toLowerCase());
      if (existing) categoryId = existing.id;
      else {
        const res = await categories.create({ kind: "product", name: newName });
        if (res.error || !res.row) return setError(res.error ?? "Could not create the category.");
        categoryId = res.row.id;
      }
    }

    const values = {
      item_type: f.item_type, name, description: f.description.trim() || null, category_id: categoryId,
      sku: f.sku.trim() || null, unit: f.unit.trim() || defaultUnit(f.item_type),
      ...(f.item_type === "service" ? { default_duration_minutes: f.duration.trim() ? Math.round(Number(f.duration) * (f.durUnit === "hr" ? 60 : 1)) : null } : {}),
      selling_price: round2(price), is_active: f.is_active,
      // Without "See cost prices and profit": a cost can be typed for a NEW product, and an existing product's cost is left alone.
      ...(costs || !product ? { cost_price: cost === null ? null : round2(cost) } : {}),
      ...(inventory ? { track_stock: f.item_type === "product" && f.track_stock, reorder_level: reorder } : {}),
    };
    const cleaned = convs.map((c) => ({ unit: c.unit.trim(), factor: Number(c.factor) })).filter((c) => c.unit || c.factor);
    if (menuOn && product && cleaned.some((c) => !c.unit || !(c.factor > 0))) return setError("Each unit conversion needs a unit name and an amount above zero.");
    const res = product ? await products.update(product.id, values) : await products.create(values);
    if (res.error) return setError(res.error);
    if (menuOn && product && JSON.stringify(cleaned.map((c) => ({ u: c.unit.toLowerCase(), f: c.factor }))) !== JSON.stringify(origConvs.map((c) => ({ u: c.unit.toLowerCase(), f: Number(c.factor) })))) {
      const cr = await conversionsApi.save(product.id, cleaned);
      if (cr.error) return setError(`Item saved, but the unit conversions were not: ${cr.error}`);
    }
    onSaved(product ? "Item updated." : "Item added.");
  }

  return (
    <Modal title={product ? "Edit item" : "Add product or service"} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={product ? "Save changes" : "Add item"} onCancel={onClose}>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          {(["product", "service"] as const).map((t) => (
            <button type="button" key={t} onClick={() => setF((s) => (s.item_type === t ? s : { ...s, item_type: t, unit: defaultUnit(t) }))} className={`rounded-lg py-2 text-sm font-bold ${f.item_type === t ? "bg-white text-blue-600 shadow-sm" : "text-slate-500"}`}>{t === "product" ? "Physical product" : "Service"}</button>
          ))}
        </div>
        <FormRow label="Name *"><input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} /></FormRow>
        <FormRow label="Description"><textarea className="field" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Category">
            <select className="field" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              <option value="">No category</option>{productCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ New category…</option>
            </select>
          </FormRow>
          {f.categoryId === "__new" && <FormRow label="New category name"><input className="field" value={f.newCategory} onChange={(e) => set("newCategory", e.target.value)} /></FormRow>}
          <FormRow label="SKU / reference code"><input className="field" value={f.sku} onChange={(e) => set("sku", e.target.value)} /></FormRow>
          <FormRow label="Unit" hint={f.item_type === "service" ? (isHourly(f.unit) ? "Priced per hour: an appointment's price is the rate × its length." : "A flat price per unit. Choose “hour” to price by the hour.") : "What you count or measure it in."}>
            <UnitSelect key={f.item_type} value={f.unit} onChange={(v) => set("unit", v)} groups={unitGroups(f.item_type)} />
          </FormRow>
          {f.item_type === "service" && <FormRow label="Usual duration (optional)" hint="Fills in the length when you book this service.">
            <div className="flex gap-2"><input className="field" inputMode="decimal" aria-label="Usual duration" value={f.duration} onChange={(e) => set("duration", e.target.value)} placeholder="e.g. 60" />
              <select className="field w-28" aria-label="Duration unit" value={f.durUnit} onChange={(e) => set("durUnit", e.target.value as "min" | "hr")}><option value="min">minutes</option><option value="hr">hours</option></select></div>
          </FormRow>}
          <FormRow label="Selling price (PHP) *"><input className="field" type="number" min="0" step="0.01" value={f.selling_price} onChange={(e) => set("selling_price", e.target.value)} /></FormRow>
          {(costs || !product) && <FormRow label="Cost price (PHP)" hint={product?.is_dish ? "Calculated from the recipe. Change the recipe in the Menu tab." : costs ? "What it costs you to buy or make one unit. Optional, but needed for profit." : "Optional. You can enter it now, but you will not be able to see it afterwards."}><input className="field" disabled={!!product?.is_dish} type="number" min="0" step="0.01" value={f.cost_price} onChange={(e) => set("cost_price", e.target.value)} /></FormRow>}
          {costs && <div className="rounded-xl bg-slate-50 p-3 text-sm sm:col-span-2">{(() => { const sp = Number(f.selling_price), cp = Number(f.cost_price); if (f.cost_price === "" || f.selling_price === "" || !Number.isFinite(sp) || !Number.isFinite(cp)) return <span className="text-slate-500">Enter a selling price and a cost price to see the profit per unit.</span>; const pr = round2(sp - cp); return <span>Profit per unit: <strong className={pr < 0 ? "text-rose-600" : "text-emerald-700"}>{money(pr)}</strong>{sp > 0 && <span className="text-slate-500"> ({Math.round((pr / sp) * 100)}% margin)</span>}</span>; })()}</div>}
        </div>
        {inventory && f.item_type === "product" && (
          <div className="rounded-xl border border-slate-200 p-4">
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.track_stock} onChange={(e) => set("track_stock", e.target.checked)} /> Track stock for this product</label>
            <p className="mt-1 text-xs text-slate-400">Sales will take units out of stock automatically. Record what you have with &quot;Stock in&quot; on the Inventory page{product?.track_stock ? `. On hand now: ${qty(stockOf(product))} ${product.unit}` : ""}.</p>
            {f.track_stock && <div className="mt-3 sm:w-1/2"><FormRow label="Warn me when stock is at or below" hint="Leave blank for no low-stock warning."><input className="field" type="number" min="0" step="any" value={f.reorder_level} onChange={(e) => set("reorder_level", e.target.value)} /></FormRow></div>}
          </div>
        )}
        {menuOn && product && f.item_type === "product" && !product.is_dish && (
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="text-sm font-semibold">Unit conversions (for recipes)</div>
            <p className="mt-1 text-xs text-slate-400">Stock is counted in {f.unit || product.unit}. Tell BizPilot what other units equal, e.g. 1 cup = 0.12 {f.unit || product.unit}. Units of the same kind (g, kg, ml, L, tsp, tbsp, cup) convert on their own.</p>
            <div className="mt-3 space-y-2">
              {convs.map((c, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span>1</span><input aria-label={`Conversion unit ${i + 1}`} className="field w-32" placeholder="cup, sack…" value={c.unit} onChange={(e) => setConvs((l) => l.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))} />
                  <span>=</span><input aria-label={`Conversion amount ${i + 1}`} className="field w-28" type="number" min="0" step="any" value={c.factor} onChange={(e) => setConvs((l) => l.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)))} />
                  <span>{product.unit}</span>
                  <button type="button" aria-label="Remove conversion" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={() => setConvs((l) => l.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
              <button type="button" className="btn btn-light" onClick={() => setConvs((l) => [...l, { unit: "", factor: "" }])}>Add a conversion</button>
            </div>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Active (available when recording sales)</label>
      </Form>
    </Modal>
  );
}
