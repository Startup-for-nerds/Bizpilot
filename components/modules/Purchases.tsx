"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Search, ShoppingBag, Trash2, X } from "lucide-react";
import { useWorkspace, type PurchaseDetail } from "@/lib/workspace";
import { isTracked, qty } from "@/lib/inventory";
import { dateLabel, dayKey, money, round2 } from "@/lib/format";
import { amountMatches } from "@/lib/search";
import type { PaymentStatus, Purchase } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";
import { PAYMENT_METHODS, daysSince } from "./Sales";

const STATUS: Record<PaymentStatus, { label: string; tone: "green" | "amber" | "rose" }> = {
  paid: { label: "Paid", tone: "green" }, partial: { label: "Partly paid", tone: "amber" }, unpaid: { label: "Unpaid", tone: "rose" },
};
const PayBadge = ({ p }: { p: Purchase }) => (
  <Badge tone={STATUS[p.payment_status].tone}>{STATUS[p.payment_status].label}{p.payment_status !== "paid" && daysSince(p.purchase_date) > 0 ? ` (${daysSince(p.purchase_date)} days)` : ""}</Badge>
);

export default function Purchases() {
  const { purchases, suppliers, canDelete, notify } = useWorkspace();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const sname = (id: string | null) => suppliers.rows.find((s) => s.id === id)?.name ?? "No supplier";
  const owed = useMemo(() => purchases.rows.reduce((t, p) => t + (p.amount - p.amount_paid), 0), [purchases.rows]);
  const owedCount = purchases.rows.filter((p) => p.amount > p.amount_paid).length;
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return purchases.rows.filter((p) =>
      (status === "all" || p.payment_status === status) && (!from || p.purchase_date >= from) && (!to || p.purchase_date <= to) &&
      (!term || [p.reference, p.description, sname(p.supplier_id)].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, [p.amount, p.amount_paid, p.amount - p.amount_paid])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchases.rows, suppliers.rows, q, status, from, to]);
  const shownTotal = rows.reduce((t, p) => t + p.amount, 0);
  const filtered = q.trim() !== "" || status !== "all" || from !== "" || to !== "";

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card p-5"><div className="text-sm font-semibold text-slate-500">You owe suppliers</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{money(owed)}</div><div className="mt-1 text-xs text-slate-400">{owedCount} purchase{owedCount === 1 ? "" : "s"} not fully paid</div></div>
        <div className="card p-5"><div className="text-sm font-semibold text-slate-500">Purchases recorded</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{purchases.rows.length}</div><div className="mt-1 text-xs text-slate-400">Purchases add stock; they are not expenses. Their cost reaches your profit when you sell the goods.</div></div>
      </div>

      <section className="card overflow-hidden">
        <div className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[1fr_170px_150px_150px_auto]">
          <SearchBox value={q} onChange={setQ} placeholder="Search supplier, reference, item or amount" />
          <select className="field" aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option><option value="unpaid">Unpaid</option><option value="partial">Partly paid</option><option value="paid">Paid</option>
          </select>
          <input className="field" type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="field" type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
          {canDelete && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> New purchase</button>}
        </div>
        {filtered && <div className="flex items-center justify-between bg-slate-50 px-4 py-2 text-xs text-slate-500">
          <span>Showing {rows.length} of {purchases.rows.length} · total of shown {money(shownTotal)}</span>
          <button className="font-bold text-blue-600" onClick={() => { setQ(""); setStatus("all"); setFrom(""); setTo(""); }}>Clear filters</button></div>}
        {purchases.loading ? <LoadingState /> : purchases.error ? <ErrorState message={purchases.error} onRetry={purchases.reload} /> : purchases.rows.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No purchases yet" text={canDelete ? "Record stock you buy from suppliers. Stock goes up automatically and you can track what you still owe." : "Only owners, admins and managers can record purchases."}
            action={canDelete ? <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> Record your first purchase</button> : undefined} />
        ) : rows.length === 0 ? <EmptyState icon={Search} title="No matches" text="No purchase matches your search or filters." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Date</th><th className="px-5 py-3">Supplier</th><th className="px-5 py-3">Items</th><th className="px-5 py-3 text-right">Total</th><th className="px-5 py-3 text-right">Balance</th><th className="px-5 py-3">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(p.id)}>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-500">{dateLabel(p.purchase_date)}</td>
                    <td className="px-5 py-4"><div className="font-semibold">{sname(p.supplier_id)}</div>{p.reference && <div className="text-xs text-slate-400">Ref {p.reference}</div>}</td>
                    <td className="max-w-xs truncate px-5 py-4 text-slate-600">{p.description}</td>
                    <td className="px-5 py-4 text-right font-bold">{money(p.amount)}</td>
                    <td className="px-5 py-4 text-right text-slate-600">{p.amount > p.amount_paid ? money(p.amount - p.amount_paid) : "—"}</td>
                    <td className="px-5 py-4"><PayBadge p={p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {creating && <NewPurchase onClose={() => setCreating(false)} onSaved={() => { setCreating(false); notify("Purchase recorded. Stock updated."); }} />}
      {openId && <PurchaseView id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

type Line = { key: number; productId: string; qty: string; cost: string };

function NewPurchase({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { products, suppliers, purchasesApi } = useWorkspace();
  const tracked = products.rows.filter((p) => isTracked(p) && p.is_active);
  const [supplier, setSupplier] = useState("");
  const [date, setDate] = useState(dayKey(new Date()));
  const [ref, setRef] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, productId: "", qty: "1", cost: "" }]);
  const [paid, setPaid] = useState("0");
  const [method, setMethod] = useState("Cash");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pick = (key: number, productId: string) => {
    const p = tracked.find((x) => x.id === productId);
    setLine(key, { productId, cost: p?.cost_price != null ? String(p.cost_price) : "" });
  };
  const total = round2(lines.reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0));
  const paidNum = Number(paid) || 0;

  async function save() {
    const used = lines.filter((l) => l.productId);
    if (used.length === 0) return setError("Add at least one product.");
    for (const l of used) {
      if (!(Number(l.qty) > 0)) return setError("Every line needs a quantity above zero.");
      if (l.cost.trim() === "" || !(Number(l.cost) >= 0)) return setError("Every line needs a cost per unit.");
    }
    if (total <= 0) return setError("The purchase total must be above zero.");
    if (paidNum < 0 || paidNum > total) return setError("Amount paid must be between 0 and the purchase total.");
    setSaving(true);
    const r = await purchasesApi.create({
      supplier_id: supplier || null, purchase_date: date, reference: ref.trim(), amount_paid: round2(paidNum), payment_method: method, notes: notes.trim(),
      lines: used.map((l) => ({ product_id: l.productId, name: tracked.find((p) => p.id === l.productId)?.name ?? "Item", quantity: Number(l.qty), unit_cost: round2(Number(l.cost)) })),
    });
    setSaving(false);
    if (r.error) return setError(r.error);
    onSaved();
  }

  return (
    <Modal title="New purchase" subtitle="Stock you bought from a supplier" onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={saving ? "Saving…" : "Save purchase"} onCancel={onClose}>
        {tracked.length === 0 ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">No product has &quot;Track stock&quot; turned on yet. Turn it on in Products &amp; Services first.</p> : (<>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormRow label="Supplier"><select className="field" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">No supplier</option>{suppliers.rows.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormRow>
            <FormRow label="Purchase date"><input className="field" type="date" value={date} max={dayKey(new Date())} onChange={(e) => setDate(e.target.value)} /></FormRow>
            <FormRow label="Supplier invoice no."><input className="field" value={ref} onChange={(e) => setRef(e.target.value)} /></FormRow>
          </div>
          <div className="space-y-3">
            {lines.map((l, i) => (
              <div key={l.key} className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_100px_130px_auto]">
                <FormRow label={`Product ${i + 1}`}><select aria-label={`Product ${i + 1}`} className="field" value={l.productId} onChange={(e) => pick(l.key, e.target.value)}><option value="">Choose a product</option>{tracked.map((p) => <option key={p.id} value={p.id}>{p.name} ({qty(Number(p.stock_qty ?? 0))} {p.unit} in stock)</option>)}</select></FormRow>
                <FormRow label="Quantity"><input aria-label={`Purchase quantity ${i + 1}`} className="field" type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} /></FormRow>
                <FormRow label="Cost per unit"><input aria-label={`Cost per unit ${i + 1}`} className="field" type="number" min="0" step="0.01" value={l.cost} onChange={(e) => setLine(l.key, { cost: e.target.value })} /></FormRow>
                <button type="button" aria-label="Remove line" disabled={lines.length === 1} className="mb-1 rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-30" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X size={16} /></button>
              </div>
            ))}
            <button type="button" className="btn btn-light" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, productId: "", qty: "1", cost: "" }])}><Plus size={14} /> Add another product</button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Paid to the supplier now (PHP)" hint="Leave 0 if you will pay later."><input aria-label="Paid now" className="field" type="number" min="0" step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} /></FormRow>
            <FormRow label="Payment method"><select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          </div>
          <FormRow label="Notes"><input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormRow>
          <div className="rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><span>Total</span><strong>{money(total)}</strong></div>
            <div className="mt-1 flex justify-between text-slate-500"><span>Still to pay</span><span>{money(Math.max(0, total - paidNum))}</span></div>
          </div>
        </>)}
      </Form>
    </Modal>
  );
}

function PurchaseView({ id, onClose }: { id: string; onClose: () => void }) {
  const { purchases, purchasesApi, suppliers, canDelete, notify } = useWorkspace();
  const p = purchases.rows.find((x) => x.id === id);
  const [detail, setDetail] = useState<PurchaseDetail | null>(null);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [confirm, setConfirm] = useState(false);

  async function load() {
    const r = await purchasesApi.detail(id);
    if (r.error) setError(r.error); else setDetail(r.data ?? { items: [], payments: [] });
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [id, p?.amount_paid]);
  if (!p) return null;
  const balance = round2(p.amount - p.amount_paid);

  async function pay() {
    const a = Number(amount);
    if (!(a > 0) || a > balance) return setError(`Enter an amount between 0 and ${money(balance)}.`);
    setError("");
    const r = await purchasesApi.addPayment(id, round2(a), method, dayKey(new Date()));
    if (r.error) return setError(r.error);
    setAmount(""); notify("Payment recorded.");
  }

  return (
    <Modal title="Purchase" subtitle={`${dateLabel(p.purchase_date)} · ${suppliers.rows.find((s) => s.id === p.supplier_id)?.name ?? "No supplier"}${p.reference ? ` · Ref ${p.reference}` : ""}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-center justify-between"><PayBadge p={p} /><span className="text-lg font-extrabold">{money(p.amount)}</span></div>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">{error}</p>}
        {!detail ? <LoadingState /> : (<>
          <table className="w-full text-left"><thead className="text-xs uppercase text-slate-400"><tr><th className="py-2">Item</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Cost</th><th className="py-2 text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{detail.items.map((i) => <tr key={i.id}><td className="py-2">{i.item_name}</td><td className="py-2 text-right">{qty(i.quantity)}</td><td className="py-2 text-right">{money(i.unit_cost)}</td><td className="py-2 text-right font-semibold">{money(i.line_total)}</td></tr>)}</tbody></table>
          <div>
            <h3 className="text-xs font-bold uppercase text-slate-400">Payments to supplier</h3>
            {detail.payments.length === 0 ? <p className="mt-2 text-slate-500">Nothing paid yet.</p> : <ul className="mt-2 divide-y divide-slate-100">{detail.payments.map((x) => <li key={x.id} className="flex justify-between py-2"><span>{dateLabel(x.paid_at)} · {x.method}</span><strong>{money(x.amount)}</strong></li>)}</ul>}
          </div>
        </>)}
        {p.notes && <p className="text-slate-500">Notes: {p.notes}</p>}
        {canDelete && balance > 0 && (
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-500">Record a payment · still owed {money(balance)}</div>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_140px_auto]">
              <input aria-label="Payment amount" className="field" type="number" min="0" step="0.01" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <select aria-label="Payment method" className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
              <button className="btn btn-primary" onClick={pay}>Add payment</button>
            </div>
            <button className="mt-2 text-xs font-bold text-blue-600" onClick={() => setAmount(String(balance))}>Pay the full balance</button>
          </div>
        )}
        <div className="flex justify-between pt-2">
          {canDelete ? <button className="btn btn-light text-rose-600" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete purchase</button> : <span />}
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
      {confirm && <ConfirmDialog title="Delete this purchase?" message="The stock it added is taken back out, and its payments are deleted. The product's average cost is not changed back."
        onCancel={() => setConfirm(false)} onConfirm={async () => { const r = await purchasesApi.remove(id); setConfirm(false); if (r.error) setError(r.error); else { notify("Purchase deleted. Stock adjusted."); onClose(); } }} />}
    </Modal>
  );
}
