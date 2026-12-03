"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, ChefHat, Plus, Search, Trash2, X } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { dishCost, foodCostBand } from "@/lib/menu";
import { qty } from "@/lib/inventory";
import { normUnit, unitFactor, unitOptions } from "@/lib/units";
import { money, qtyUnit, round2 } from "@/lib/format";
import { amountMatches } from "@/lib/search";
import type { Product } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, IconButton, ListHeader, LoadingState, Modal, SearchBox, StatList, State } from "../ui";

const BAND = { healthy: <Badge tone="green">Healthy</Badge>, watch: <Badge tone="amber">Watch</Badge>, high: <Badge tone="rose">High</Badge>, unknown: <Badge tone="slate">—</Badge> };

export default function Menu() {
  const { products, recipeLines, recipesApi, canDelete, notify } = useWorkspace();
  const [q, setQ] = useState("");
  const [band, setBand] = useState("all");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);

  const dishes = useMemo(() => products.rows.filter((p) => p.is_dish).map((p) => ({ p, c: dishCost(p, recipeLines.rows, products.rows) })), [products.rows, recipeLines.rows]);
  const active = dishes.filter((d) => d.p.is_active);
  const avg = active.filter((d) => d.c.foodCostPct != null);
  const avgPct = avg.length ? Math.round((avg.reduce((t, d) => t + (d.c.foodCostPct ?? 0), 0) / avg.length) * 10) / 10 : null;
  const high = active.filter((d) => foodCostBand(d.c.foodCostPct) === "high").length;
  const rows = dishes.filter(({ p, c }) => (band === "all" || foodCostBand(c.foodCostPct) === band) &&
    (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()) || amountMatches(q, [p.selling_price, c.perServing])))
    .sort((a, b) => (b.c.foodCostPct ?? -1) - (a.c.foodCostPct ?? -1));
  const loading = products.loading || recipeLines.loading;

  return (
    <div className="space-y-6">
      <StatList items={[["Dishes on the menu", String(active.length), "With a recipe"], ["Average food cost", avgPct != null ? `${avgPct}%` : "—", "Cost of ingredients ÷ selling price"], ["Dishes with high food cost", String(high), "Above 40% of the selling price"]].map(([l, v, n]) => ({ label: l, value: v, note: n }))} />

      <section>
        <ListHeader summary={`${dishes.length} dish${dishes.length === 1 ? "" : "es"} with a recipe`} action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> New dish</button>} />
        <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_220px]">
          <SearchBox value={q} onChange={setQ} placeholder="Search dish or price" />
          <select className="field" aria-label="Food cost" value={band} onChange={(e) => setBand(e.target.value)}>
            <option value="all">All dishes</option><option value="high">High food cost</option><option value="watch">Watch</option><option value="healthy">Healthy</option>
          </select>
        </div>
        {loading ? <LoadingState /> : recipeLines.error ? <div className="card"><ErrorState message={recipeLines.error} onRetry={recipeLines.reload} /></div> : dishes.length === 0 ? (
          <div className="card"><EmptyState icon={ChefHat} title="No dishes yet" text="Add your ingredients in Products & Services (with their cost), then build a dish from them. BizPilot works out the cost of one serving."
            action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Create your first dish</button>} /></div>
        ) : rows.length === 0 ? <div className="card"><EmptyState icon={Search} title="No matches" text="No dish matches your search or filter." /></div> : (
          <div className="list">
            {rows.map(({ p, c }) => {
              const band = foodCostBand(c.foodCostPct);
              return (
                <div key={p.id} className={`flex items-center pr-2 ${p.is_active ? "" : "opacity-70"}`}>
                  <button type="button" className="row flex-1" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                    <span className="row-title">{p.name}</span>
                    <span className="row-amount">{money(p.selling_price)}</span>
                    <span className="row-detail">{`cost ${money(c.perServing)} a serving, ${c.profit < 0 ? "loses" : "makes"} ${money(Math.abs(c.profit))}, ${c.lines} ingredient${c.lines === 1 ? "" : "s"}${Number(p.recipe_yield ?? 1) !== 1 ? `, batch makes ${qty(Number(p.recipe_yield))}` : ""}${!p.is_active ? ", inactive" : ""}`}
                      {c.missingCost.length > 0 && <span className="mt-0.5 block text-amber-600">No cost price for {c.missingCost.join(", ")}, so the cost is understated.</span>}</span>
                    {c.foodCostPct == null ? <State tone="muted">No food cost yet</State> : band === "high" ? <State tone="neg" icon={AlertTriangle}>{`${c.foodCostPct}% food cost`}</State> : band === "watch" ? <State tone="warn" icon={AlertTriangle}>{`${c.foodCostPct}% food cost`}</State> : <State tone="pos" icon={Check}>{`${c.foodCostPct}% food cost`}</State>}
                  </button>
                  {canDelete && <IconButton label={`Remove the recipe of ${p.name}`} tone="danger" onClick={() => setDeleting(p)}><Trash2 size={18} /></IconButton>}
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-4 max-w-3xl text-sm text-slate-500">Food cost is a guideline: about 30% or less is healthy for most restaurants and cafes; above 40% usually means the price is too low or the portion too big. Selling a dish takes its ingredients out of stock (for ingredients with Track stock on).</p>
      </section>
      {editing && <RecipeForm dish={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Remove this recipe?" message={`"${deleting.name}" stays in Products & Services as an ordinary item, but it will no longer have a recipe. Its current cost price is kept.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await recipesApi.save(deleting.id, 1, []); setDeleting(null); notify(r.error ?? "Recipe removed."); }} />}
    </div>
  );
}

type Line = { key: number; ingredient: string; qty: string; unit: string; other: string; factor: string };
const OTHER = "__other";

function RecipeForm({ dish, onClose, onSaved }: { dish: Product | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { products, recipeLines, recipesApi, unitConversions, conversionsApi } = useWorkspace();
  const ingredients = products.rows.filter((p) => p.item_type === "product" && !p.is_dish && p.is_active && p.id !== dish?.id);
  const existing = dish ? recipeLines.rows.filter((l) => l.product_id === dish.id) : [];
  const [name, setName] = useState(dish?.name ?? "");
  const [price, setPrice] = useState(dish ? String(dish.selling_price) : "");
  const [servings, setServings] = useState(dish ? String(dish.recipe_yield ?? 1) : "1");
  const [lines, setLines] = useState<Line[]>(existing.length
    ? existing.map((l, i) => ({ key: i + 1, ingredient: l.ingredient_id, qty: String(l.input_quantity ?? l.quantity), unit: l.input_unit ?? "", other: "", factor: "" }))
    : [{ key: 1, ingredient: "", qty: "", unit: "", other: "", factor: "" }]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const convOf = (id: string) => unitConversions.rows.filter((c) => c.product_id === id).map((c) => ({ unit: c.unit, factor: Number(c.factor) }));

  // each line resolved: typed unit (blank = the ingredient's stock unit), factor to stock unit, and whether a new conversion is needed
  const resolved = lines.map((l) => {
    const ing = ingredients.find((p) => p.id === l.ingredient);
    const u = (l.unit === OTHER ? l.other : l.unit).trim();
    const known = ing ? unitFactor(ing.unit, u, convOf(ing.id)) : 1;
    const pending = known === null && Number(l.factor) > 0 ? Number(l.factor) : null;
    return { l, ing, u, factor: known ?? pending, needsConversion: !!ing && known === null };
  });
  const used = resolved.filter((x) => x.l.ingredient);
  const batch = round2(used.reduce((t, x) => t + (Number(x.l.qty) || 0) * (x.factor ?? 0) * (x.ing?.cost_price ?? 0), 0));
  const sv = Number(servings) > 0 ? Number(servings) : 1;
  const per = round2(batch / sv), pr = Number(price) || 0;
  const pct = pr > 0 ? Math.round((per / pr) * 1000) / 10 : null;

  async function save() {
    if (!name.trim()) return setError("Give the dish a name.");
    if (!(pr > 0)) return setError("Enter the selling price.");
    if (!(Number(servings) > 0)) return setError("Servings per batch must be above zero.");
    if (used.length === 0) return setError("Add at least one ingredient.");
    if (used.some((x) => !(Number(x.l.qty) > 0))) return setError("Every ingredient needs a quantity above zero.");
    if (new Set(used.map((x) => x.l.ingredient)).size !== used.length) return setError("An ingredient is listed twice. Combine them into one line.");
    const missing = used.find((x) => x.needsConversion && !(x.factor && x.factor > 0));
    if (missing) return setError(`Tell BizPilot how much ${missing.u || "that unit"} of ${missing.ing?.name} is in ${missing.ing?.unit} (for example 1 ${missing.u} = 0.12 ${missing.ing?.unit}).`);
    setSaving(true);
    // new conversions first, merged with the ingredient's existing ones
    const byIng = new Map<string, { unit: string; factor: number }[]>();
    for (const x of used.filter((y) => y.needsConversion && y.ing)) {
      const list = byIng.get(x.ing!.id) ?? convOf(x.ing!.id);
      byIng.set(x.ing!.id, [...list.filter((c) => normUnit(c.unit) !== normUnit(x.u)), { unit: normUnit(x.u), factor: x.factor! }]);
    }
    for (const [pid, items] of byIng) {
      const c = await conversionsApi.save(pid, items);
      if (c.error) { setSaving(false); return setError(c.error); }
    }
    let id = dish?.id;
    if (dish) {
      if (dish.name !== name.trim() || dish.selling_price !== round2(pr)) {
        const u = await products.update(dish.id, { name: name.trim(), selling_price: round2(pr) });
        if (u.error) { setSaving(false); return setError(u.error); }
      }
    } else {
      const c = await products.create({ item_type: "product", name: name.trim(), unit: "serving", selling_price: round2(pr), cost_price: null, is_active: true, category_id: null, description: null, sku: null });
      if (c.error || !c.row) { setSaving(false); return setError(c.error ?? "Could not create the dish."); }
      id = c.row.id;
    }
    const r = await recipesApi.save(id!, Number(servings), used.map((x) => ({ ingredient_id: x.l.ingredient, quantity: Number(x.l.qty), ...(x.u ? { unit: x.u } : {}) })));
    setSaving(false);
    if (r.error) return setError(dish ? r.error : `The dish was created, but its recipe was not saved: ${r.error}`);
    onSaved(dish ? "Recipe updated." : "Dish created.");
  }

  return (
    <Modal title={dish ? "Edit dish" : "New dish"} subtitle="Use any unit you like. BizPilot converts it to the ingredient's stock unit" onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={saving ? "Saving…" : "Save dish"} onCancel={onClose}>
        {ingredients.length === 0 ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-ink">No ingredients yet. Add them first in Products &amp; Services (type Product, with a cost price and unit such as kg or L), then come back.</p> : (<>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormRow label="Dish name *"><input className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></FormRow>
            <FormRow label="Selling price (PHP) *"><input className="field" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></FormRow>
            <FormRow label="Servings per batch" hint="1 if the quantities below are for one serving."><input className="field" type="number" min="0" step="any" value={servings} onChange={(e) => setServings(e.target.value)} /></FormRow>
          </div>
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-400">Ingredients for one batch</div>
            {resolved.map(({ l, ing, u, factor, needsConversion }, i) => {
              const opts = ing ? unitOptions(ing.unit, convOf(ing.id)) : [];
              return (
                <div key={l.key} className="space-y-2 rounded-xl border border-slate-200 p-3">
                  <div className="grid items-end gap-3 sm:grid-cols-[1fr_100px_130px_auto]">
                    <FormRow label={`Ingredient ${i + 1}`}><select aria-label={`Ingredient ${i + 1}`} className="field" value={l.ingredient} onChange={(e) => setLine(l.key, { ingredient: e.target.value, unit: "", other: "", factor: "" })}>
                      <option value="">Choose an ingredient</option>{ingredients.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.cost_price != null ? `${money(p.cost_price)} / ${p.unit}` : "no cost price"})</option>)}</select></FormRow>
                    <FormRow label="Quantity"><input aria-label={`Ingredient quantity ${i + 1}`} className="field" type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} /></FormRow>
                    <FormRow label="Unit"><select aria-label={`Ingredient unit ${i + 1}`} className="field" disabled={!ing} value={l.unit === "" ? (ing?.unit ?? "") : (opts.find((o) => normUnit(o) === normUnit(l.unit)) ?? l.unit)} onChange={(e) => setLine(l.key, { unit: e.target.value === ing?.unit ? "" : e.target.value, factor: "" })}>
                      {opts.map((o) => <option key={o} value={o}>{o}</option>)}<option value={OTHER}>Other…</option></select></FormRow>
                    <button type="button" aria-label="Remove ingredient" disabled={lines.length === 1} className="mb-1 rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-30" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X size={16} /></button>
                  </div>
                  {l.unit === OTHER && <input aria-label={`Other unit ${i + 1}`} className="field sm:w-56" placeholder="Unit name, e.g. sack, can, scoop" value={l.other} onChange={(e) => setLine(l.key, { other: e.target.value, factor: "" })} />}
                  {ing && needsConversion && u && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-ink">
                      <span>BizPilot needs to know once: 1 {u} of {ing.name} =</span>
                      <input aria-label={`Conversion for ${u}`} className="field w-28" type="number" min="0" step="any" value={l.factor} onChange={(e) => setLine(l.key, { factor: e.target.value })} />
                      <span>{ing.unit}</span>
                    </div>
                  )}
                  {ing && u && !needsConversion && Number(l.qty) > 0 && factor != null && normUnit(u) !== normUnit(ing.unit) && (
                    <p className="text-xs text-slate-500">{l.qty} {u} = {(() => { const t = Math.round(Number(l.qty) * factor * 1e6) / 1e6; return qtyUnit(t, ing.unit, qty(t)); })()} (this is what is taken from stock)</p>
                  )}
                </div>
              );
            })}
            <button type="button" className="btn btn-light" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, ingredient: "", qty: "", unit: "", other: "", factor: "" }])}><Plus size={16} /> Add ingredient</button>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><span>Cost of the batch</span><span>{money(batch)}</span></div>
            <div className="mt-1 flex justify-between font-bold"><span>Cost per serving</span><span>{money(per)}</span></div>
            <div className="mt-1 flex justify-between text-slate-500"><span>Profit per serving</span><span>{money(round2(pr - per))}</span></div>
            <div className="mt-1 flex justify-between text-slate-500"><span>Food cost</span><span>{pct != null ? `${pct}%` : "—"}</span></div>
          </div>
        </>)}
      </Form>
    </Modal>
  );
}
