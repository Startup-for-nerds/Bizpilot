"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, CircleDashed, Plus, Search, ShoppingBag, Trash2, X } from "lucide-react";
import { amountMatches } from "@/lib/search";
import { useWorkspace, type SaleDetail } from "@/lib/workspace";
import { uid } from "@/lib/uid";
import { calcSale, statusFor, type DraftLine } from "@/lib/sales-calc";
import { isTracked, qty, stockOf } from "@/lib/inventory";
import { dateLabel, dayKey, money, qtyUnit, round2, toNumber } from "@/lib/format";
import type { PaymentStatus, Sale } from "@/lib/types";
import type { NavFilter } from "@/lib/dashboard";
import { PendingFiles, ReceiptBadge, ReceiptList } from "../Receipts";
import { Badge, ConfirmDialog, DateRange, EmptyState, ErrorState, FilterSelect, FilterSummary, Form, FormRow, ListBody, ListHeader, LoadingState, Modal, SearchBox, State } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { opt, searchPage } from "@/lib/search-api";

export const PAYMENT_METHODS = ["Cash", "GCash", "Maya", "Bank transfer", "Card", "Other"];
const STATUS_LABEL: Record<PaymentStatus, string> = { paid: "Paid", partial: "Partially paid", unpaid: "Unpaid" };
const STATUS_TONE: Record<PaymentStatus, "green" | "amber" | "slate"> = { paid: "green", partial: "amber", unpaid: "slate" };
/** Whole days from the sale date to today (0 for today or a future date). */
export function daysSince(saleDate: string): number {
  const [y, m, d] = saleDate.split("-").map(Number);
  const now = new Date();
  return Math.max(0, Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(y, m - 1, d).getTime()) / 86400000));
}

/**
 * Payment status. Pass `saleDate` to also show how long an unpaid or partly paid sale has been waiting.
 * BizPilot has no payment terms or due dates yet, so "overdue" counts from the sale date.
 */
export const StatusBadge = ({ status, saleDate }: { status: PaymentStatus; saleDate?: string }) => {
  const days = saleDate && status !== "paid" ? daysSince(saleDate) : 0;
  return (
    <Badge tone={STATUS_TONE[status]}>
      <span title={days > 0 ? "Days since the sale date. BizPilot has no payment terms yet." : undefined}>
        {STATUS_LABEL[status]}{days > 0 && ` (${days} ${days === 1 ? "day" : "days"})`}
      </span>
    </Badge>
  );
};

/** Payment status as a state line for list rows: an icon and words, coloured by meaning. Shows the balance when given. */
export function PayState({ status, balance }: { status: PaymentStatus; saleDate?: string; balance?: number }) {
  if (status === "paid") return <State tone="pos" icon={Check}>Paid</State>;
  const owed = balance != null && balance > 0.004 ? money(balance) : "";
  return status === "partial"
    ? <State tone="warn" icon={CircleDashed}>{owed ? `Owes ${owed}` : "Part paid"}</State>
    : <State tone="neg" icon={ArrowUpRight}>{`Unpaid${owed ? ` ${owed}` : ""}`}</State>;
}

/** "2 days unpaid" for a sale that still has a balance. BizPilot has no due dates, so age counts from the sale date. */
export const unpaidAge = (status: PaymentStatus, saleDate: string) => {
  const d = status === "paid" ? 0 : daysSince(saleDate);
  return d > 0 ? `${d} ${d === 1 ? "day" : "days"} unpaid` : "";
};

type SaleRow = Sale & { customer_name?: string | null };

export default function Sales({ initial }: { initial?: NavFilter }) {
  const { sales, customers, staff, business, isDemo, can } = useWorkspace();
  const [q, setQ] = useState(initial?.q ?? "");
  const [status, setStatus] = useState(initial?.status ?? "all");
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const [creating, setCreating] = useState(initial?.new === "sale");
  const [viewing, setViewing] = useState<SaleRow | null>(null);

  const customerName = (s: SaleRow) => s.customer_name ?? customers.rows.find((c) => c.id === s.customer_id)?.name ?? null;
  const staffName = (id: string | null | undefined) => staff.rows.find((m) => m.id === id)?.name ?? null;
  // Demo mode: filter the sample rows in memory, the same way the database function does.
  const demoRows = useMemo(() => {
    if (!isDemo) return [];
    const term = q.trim().toLowerCase();
    return sales.rows.filter((s) =>
      (status === "all" || (status === "owing" ? s.payment_status !== "paid" : s.payment_status === status)) &&
      (!from || s.sale_date >= from) && (!to || s.sale_date <= to) &&
      (!term || s.description.toLowerCase().includes(term) || (customerName(s) ?? "").toLowerCase().includes(term) || amountMatches(term, [s.amount, s.amount_paid, round2(toNumber(s.amount) - toNumber(s.amount_paid))])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, sales.rows, customers.rows, q, status, from, to]);

  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_status: opt(status), p_from: from || null, p_to: to || null };
  const list = useServerList<SaleRow>({
    query: JSON.stringify(params), version: sales.version, remote: !isDemo && !!business, demoRows,
    fetchPage: (after) => searchPage<SaleRow>("search_sales", params, after),
  });

  const filtered = !!(q.trim() || status !== "all" || from || to);
  const count = list.total ?? list.rows.length;
  const clear = () => { setQ(""); setStatus("all"); setFrom(""); setTo(""); };
  return (
    <section>
      <ListHeader top summary={list.status === "loading" ? "Loading sales" : filtered ? "Filtered sales" : `${count.toLocaleString("en-PH")} sale${count === 1 ? "" : "s"} recorded${can("view_all_sales") ? "" : " (yours only)"}`} action={can("record_sales") ? <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} /> New sale</button> : undefined} />
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_220px_auto]">
        <SearchBox value={q} onChange={setQ} placeholder="Search item, customer or amount" />
        <select className="field" aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All payment statuses</option>{status === "owing" && <option value="owing">Unpaid and part paid</option>}<option value="paid">Paid</option><option value="partial">Part paid</option><option value="unpaid">Unpaid</option>
        </select>
        <DateRange className="sm:col-span-2 lg:col-span-1 lg:w-[22rem]" from={from} to={to} onFrom={setFrom} onTo={setTo} />
      </div>
      {filtered && list.status === "ready" && (
        <FilterSummary shown={count} total={isDemo ? sales.rows.length : null} amount={money(list.amount ?? round2(list.rows.reduce((t, x) => t + toNumber(x.amount), 0)))} onClear={clear} />
      )}

      <ListBody list={list} filtered={filtered}
        empty={<EmptyState icon={ShoppingBag} title="No sales yet" text="Record a sale with one or more items, an optional customer and how much was paid."
          action={can("record_sales") ? <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} /> Record your first sale</button> : undefined} />}
        noMatch={<EmptyState icon={Search} title="No matches" text="No sales match your search or filter." action={<button className="btn btn-light" onClick={clear}>Clear filters</button>} />}>
        <div className="list">
          {list.rows.map((s) => {
            const balance = round2(toNumber(s.amount) - toNumber(s.amount_paid));
            const who = [customerName(s) ?? "Walk-in", s.staff_id && staffName(s.staff_id) ? `by ${staffName(s.staff_id)}` : ""].filter(Boolean).join(" ");
            return (
              <button key={s.id} type="button" className="row" onClick={() => setViewing(s)}>
                <span className="row-title">{s.description}<ReceiptBadge kind="sale" recordId={s.id} /></span>
                <span className="row-amount">{money(toNumber(s.amount))}</span>
                <span className="row-detail">{[dateLabel(s.sale_date), who, unpaidAge(s.payment_status, s.sale_date)].filter(Boolean).join(", ")}</span>
                <PayState status={s.payment_status} saleDate={s.sale_date} balance={balance} />
              </button>
            );
          })}
        </div>
      </ListBody>

      {creating && <NewSale onClose={() => setCreating(false)} />}
      {viewing && <SaleDetailModal saleId={viewing.id} fallback={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}

/* ------------------------------------------------------------------ New sale */

type Line = { key: string; productId: string; name: string; qty: string; price: string; disc: string };
const newLine = (): Line => ({ key: uid(), productId: "", name: "", qty: "1", price: "", disc: "0" });
const num = (v: string) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const today = () => dayKey(new Date());

function NewSale({ onClose }: { onClose: () => void }) {
  const { products, recipeLines, customers, salesApi, receipts, notify, staff, business, projects, can, role } = useWorkspace();
  const priceLocked = role !== "owner" && role !== "admin"; // migration 035: only owners and admins change a listed item's price
  const projectsOn = !!business?.modules?.projects && can("view_projects");
  const [projectId, setProjectId] = useState("");
  const servicesOn = !!business?.modules?.services;
  const [staffId, setStaffId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [date, setDate] = useState(today());
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [discount, setDiscount] = useState("0");
  const [pay, setPay] = useState<PaymentStatus>("paid");
  const [paidStr, setPaidStr] = useState("");
  const [method, setMethod] = useState("Cash");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  // QA 2 Dec 2026, finding 17: an ingredient with no selling price (coffee beans, paper cups) is not something you
  // sell, so it is left out of the item picker. One already on a line stays, so an edit never loses its choice.
  const usedAsIngredient = new Set(recipeLines.rows.map((r) => r.ingredient_id));
  const active = products.rows.filter((p) => p.is_active
    && (!(usedAsIngredient.has(p.id) && !(Number(p.selling_price) > 0)) || lines.some((l) => l.productId === p.id)));
  const draft: DraftLine[] = lines.map((l) => ({ product_id: l.productId && l.productId !== "__custom" ? l.productId : null, name: l.name.trim(), quantity: num(l.qty), unit_price: num(l.price), discount: 0 }));
  const totals = calcSale(draft, num(discount));
  const paid = pay === "paid" ? totals.total : pay === "unpaid" ? 0 : round2(num(paidStr));

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  function pickProduct(key: string, id: string) {
    const p = products.rows.find((x) => x.id === id);
    setLine(key, p ? { productId: id, name: p.name, price: String(p.selling_price) } : { productId: id, name: "", price: "" });
  }

  async function save() {
    for (const [i, l] of lines.entries()) {
      const d = draft[i];
      if (!l.productId) return setError(`Line ${i + 1}: choose a product/service or "Custom item".`);
      if (l.productId === "__custom" && !d.name) return setError(`Line ${i + 1}: enter a name for the custom item.`);
      if (!(d.quantity > 0)) return setError(`Line ${i + 1}: quantity must be greater than zero.`);
      // Findings 16 and 20: the same limits as create_sale, said before the database has to refuse them.
      if (d.quantity > 1_000_000) return setError(`Line ${i + 1}: a quantity can be at most 1,000,000. Check for a typing mistake.`);
      if (Math.round(d.quantity * 1000) / 1000 !== d.quantity) return setError(`Line ${i + 1}: a quantity can have at most 3 decimal places, for example 0.125.`);
      if (l.price.trim() === "" || d.unit_price < 0) return setError(`Line ${i + 1}: enter a price of zero or more.`);
    }
    if (num(discount) < 0 || num(discount) > totals.subtotal) return setError("Sale discount cannot exceed the subtotal.");
    if (!(totals.total > 0)) return setError("The sale total must be greater than zero.");
    if (pay === "partial" && !(paid > 0 && paid < totals.total)) return setError("For a partial payment, enter an amount above 0 and below the total.");
    if (!date) return setError("Choose the sale date.");

    const res = await salesApi.create({ customer_id: customerId || null, sale_date: date, payment_method: method, amount_paid: paid, discount: num(discount), notes: notes.trim(), lines: draft, staff_id: servicesOn ? staffId || null : null, project_id: projectsOn ? projectId || null : null });
    if (res.error) return setError(res.error);
    let message = "Sale recorded.";
    if (files.length && res.id) {
      const problems = await receipts.uploadMany("sale", res.id, files);
      if (problems.length) message = `Sale recorded, but ${problems.length} receipt(s) could not be uploaded: ${problems[0]} You can add them from the sale details.`;
    }
    notify(message);
    onClose();
  }

  return (
    <Modal title="New sale" subtitle="Add items, apply a discount if any, and record payment." onClose={onClose} wide>
      <Form onSubmit={save} error={error} submitLabel="Save sale" onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Sale date"><DatePicker value={date} onChange={(v) => setDate(v)} max={today()} /></FormRow>
          <FormRow label="Customer (optional)">
            <FilterSelect value={customerId} onChange={setCustomerId} options={customers.rows} searchLabel="Search customers"
              before={<option value="">Walk-in / no customer</option>} />
          </FormRow>
          {projectsOn && <FormRow label="Project (optional)" hint="Counts this sale toward the project's billing and profit."><select className="field" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Not on a project</option>{projects.rows.filter((p) => p.status !== "cancelled" && p.status !== "completed" || p.id === projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></FormRow>}
          {servicesOn && <FormRow label="Done by (optional)" hint="Used for staff performance."><select className="field" value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Not assigned</option>{staff.rows.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></FormRow>}
        </div>

        <div>
          <div className="mb-2 text-sm font-semibold">Items</div>
          <div className="space-y-3">
            {lines.map((l, i) => (
              <div key={l.key} className="rounded-xl border border-slate-200 p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_96px_140px_auto]">
                  <div>
                    <span className="mb-1 block text-xs font-semibold text-slate-500">Product / service</span>
                    <FilterSelect label={`Item ${i + 1}`} value={l.productId} onChange={(v) => pickProduct(l.key, v)} options={active} searchLabel={`Search items for line ${i + 1}`}
                      before={<option value="">Select product / service…</option>} after={<option value="__custom">Custom item…</option>} />
                    {l.productId === "__custom" && <input className="field mt-2" placeholder="Item name" value={l.name} onChange={(e) => setLine(l.key, { name: e.target.value })} />}
                    {(() => {
                      const p = products.rows.find((x) => x.id === l.productId);
                      if (p?.is_dish && !p.track_stock) {
                        const want = lines.filter((x) => x.productId === p.id).reduce((t, x) => t + num(x.qty), 0);
                        const short = recipeLines.rows.filter((r) => r.product_id === p.id).map((r) => ({ r, ing: products.rows.find((x) => x.id === r.ingredient_id) }))
                          .filter(({ r, ing }) => ing?.track_stock && stockOf(ing) < (want * r.quantity) / Number(p.recipe_yield ?? 1));
                        return short.length ? <p className="mt-1 text-xs font-semibold text-rose-600">Not enough in stock for {short.map(({ ing }) => ing!.name).join(", ")}. The sale will still save and stock will go below zero.</p>
                          : <p className="mt-1 text-xs text-slate-400">Ingredients will be taken out of stock.</p>;
                      }
                      if (!p || !isTracked(p)) return null;
                      const want = lines.filter((x) => x.productId === p.id).reduce((t, x) => t + num(x.qty), 0);
                      const left = stockOf(p) - want;
                      return <p className={`mt-1 text-xs ${left < 0 ? "font-semibold text-rose-600" : stockOf(p) <= Number(p.reorder_level ?? 0) ? "text-amber-600" : "text-slate-400"}`}>
                        {qtyUnit(stockOf(p), p.unit)} in stock{left < 0 ? ` — selling ${qtyUnit(want, p.unit, qty(want))} will leave stock at ${qtyUnit(left, p.unit, qty(left))}` : ""}</p>;
                    })()}
                  </div>
                  <label className="block text-xs font-semibold text-slate-500">Quantity<input aria-label="Quantity" className="field mt-1 font-normal" type="number" min="0" max="1000000" step="0.001" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} /></label>
                  <label className="block text-xs font-semibold text-slate-500">Unit price (₱)<input aria-label="Unit price" className="field mt-1 font-normal" type="number" min="0" step="0.01" value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} placeholder="0.00"
                    readOnly={priceLocked && !!l.productId && l.productId !== "__custom"} title={priceLocked && !!l.productId && l.productId !== "__custom" ? "Only the owner or an admin can change prices" : undefined} /></label>
                  <button type="button" aria-label="Remove line" disabled={lines.length === 1} className="justify-self-end self-end rounded-lg p-3 text-slate-400 hover:bg-slate-100 disabled:opacity-30" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X size={16} /></button>
                </div>
                <div className="mt-2 text-right text-xs text-slate-500">Line total: <strong>{money(totals.lineTotals[i] ?? 0)}</strong></div>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-light mt-3" onClick={() => setLines((ls) => [...ls, newLine()])}><Plus size={16} /> Add line</button>
          {active.length === 0 && <p className="mt-2 text-xs text-slate-400">Tip: add products or services in the catalog to pick them here. You can still use custom items.</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Sale discount (₱)" hint="Taken off the whole sale total."><input className="field" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></FormRow>
          <div className="rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span>{money(totals.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Sale discount</span><span>− {money(num(discount))}</span></div>
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold"><span>Total</span><span>{money(totals.total)}</span></div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Payment">
            <select className="field" value={pay} onChange={(e) => setPay(e.target.value as PaymentStatus)}>
              <option value="paid">Paid in full</option><option value="partial">Partially paid</option><option value="unpaid">Unpaid (pay later)</option>
            </select>
          </FormRow>
          {pay === "partial" && <FormRow label="Amount received (₱)"><input className="field" type="number" min="0" step="0.01" value={paidStr} onChange={(e) => setPaidStr(e.target.value)} /></FormRow>}
        </div>
        {pay !== "unpaid" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Payment method"><select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          </div>
        )}
        {totals.total > 0 && <p className="text-xs text-slate-500">Status: <strong>{STATUS_LABEL[statusFor(totals.total, paid)]}</strong>{pay !== "paid" && <> · Balance due: <strong>{money(round2(totals.total - paid))}</strong></>}</p>}
        <FormRow label="Notes (optional)"><textarea className="field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormRow>
        <PendingFiles files={files} onChange={setFiles} />
      </Form>
    </Modal>
  );
}

/* --------------------------------------------------------------- Sale detail */

function SaleDetailModal({ saleId, fallback, onClose }: { saleId: string; fallback?: Sale & { customer_name?: string | null }; onClose: () => void }) {
  const { sales, customers, salesApi, receipts, canDelete, notify, products, isDemo, can } = useWorkspace();
  // Older sales may not be among the rows kept on the device; the row the list showed fills in until it is refreshed.
  const [deleted, setDeleted] = useState(false);
  const sale = deleted ? undefined : ((sales.rows.find((s) => s.id === saleId) as Sale | undefined) ?? fallback);
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [paidAt, setPaidAt] = useState(today());
  const [payError, setPayError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    salesApi.detail(saleId).then((r) => { if (!alive) return; if (r.error) setLoadError(r.error); else setDetail(r.data ?? null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleId, version]);

  if (!sale) return null; // deleted
  // Received comes from the payments just loaded, so it is current after a payment even though the list row it opened
  // from is not (sales are no longer kept on the device, migration 032).
  const received = detail ? round2(detail.payments.reduce((t, x) => t + toNumber(x.amount), 0)) : toNumber(sale.amount_paid);
  const balance = round2(toNumber(sale.amount) - received);
  const customer = customers.rows.find((c) => c.id === sale.customer_id)?.name ?? fallback?.customer_name ?? "Walk-in";

  async function addPayment() {
    const value = round2(Number(amount));
    if (!(value > 0)) return setPayError("Enter a payment amount above zero.");
    if (value > balance) return setPayError(`Payment cannot exceed the balance (${money(balance)}).`);
    const r = await salesApi.addPayment(saleId, value, method, paidAt);
    if (r.error) return setPayError(r.error);
    setAmount(""); setPayError(""); setVersion((v) => v + 1); notify("Payment recorded.");
  }

  return (
    <Modal title="Sale details" subtitle={`${dateLabel(sale.sale_date)} · ${customer}`} onClose={onClose} wide>
      <div className="mb-4"><StatusBadge status={detail ? statusFor(toNumber(sale.amount), received) : sale.payment_status} saleDate={sale.sale_date} /></div>
      {loadError ? <ErrorState message={loadError} /> : !detail ? <LoadingState /> : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-sm font-semibold text-slate-500"><tr><th className="px-4 py-2">Item</th><th className="px-4 py-2 text-right">Qty</th><th className="px-4 py-2 text-right">Price</th>{detail.items.some((i) => toNumber(i.discount_amount) > 0) && <th className="px-4 py-2 text-right">Disc.</th>}<th className="px-4 py-2 text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {detail.items.map((i) => <tr key={i.id}><td className="px-4 py-2 font-semibold">{i.item_name}</td><td className="px-4 py-2 text-right">{toNumber(i.quantity)}</td><td className="px-4 py-2 text-right">{money(toNumber(i.unit_price))}</td>{detail.items.some((x) => toNumber(x.discount_amount) > 0) && <td className="px-4 py-2 text-right text-slate-500">{toNumber(i.discount_amount) ? money(toNumber(i.discount_amount)) : "—"}</td>}<td className="px-4 py-2 text-right font-bold">{money(toNumber(i.line_total))}</td></tr>)}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
            <Row k="Subtotal" v={money(toNumber(sale.subtotal))} />
            {toNumber(sale.discount_amount) > 0 && <Row k="Sale discount" v={`− ${money(toNumber(sale.discount_amount))}`} />}
            <Row k="Total" v={money(toNumber(sale.amount))} strong />
            <Row k="Received" v={money(received)} />
            <Row k="Balance due" v={money(balance)} strong={balance > 0} />
          </dl>
          {sale.notes && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{sale.notes}</p>}

          <div className="mt-6"><ReceiptList kind="sale" recordId={saleId} /></div>

          <h3 className="mb-2 mt-6 text-sm font-bold">Payments</h3>
          {detail.payments.length === 0 ? <p className="text-sm text-slate-400">No payments recorded.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {detail.payments.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{dateLabel(p.paid_at)} · {p.method}</span><strong>{money(toNumber(p.amount))}</strong></li>)}
            </ul>
          )}

          {balance > 0 && can("record_sales") && (
            <form className="mt-4 rounded-xl border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); addPayment(); }}>
              <div className="mb-2 text-sm font-bold">Record a payment</div>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <input aria-label="Payment amount" className="field" type="number" min="0" step="0.01" placeholder={`Up to ${balance}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
                <select aria-label="Payment method" className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
                <DatePicker value={paidAt} onChange={(v) => setPaidAt(v)} max={today()} label="Payment date" />
                <button className="btn btn-primary">Add payment</button>
              </div>
              <button type="button" className="mt-2 link text-sm" onClick={() => setAmount(String(balance))}>Pay full balance</button>
              {payError && <p className="mt-2 text-sm text-rose-600">{payError}</p>}
            </form>
          )}
        </>
      )}
      <div className="mt-6 flex justify-between">
        {canDelete ? <button className="btn btn-danger-soft" onClick={() => setConfirmDelete(true)}><Trash2 size={16} /> Delete sale</button> : <span />}
        <button className="btn btn-light" onClick={onClose}>Close</button>
      </div>
      {confirmDelete && (
        <ConfirmDialog title="Delete this sale?" message="The sale, its items, payments and receipt photos will be permanently removed and totals will change. Only do this to correct a mistake."
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => { const cleared = await receipts.removeAllFor("sale", saleId); if (cleared.error) { setConfirmDelete(false); notify(cleared.error); return; } const r = await sales.remove(saleId); setConfirmDelete(false); if (r.error) notify(r.error); else { setDeleted(true); if (!isDemo) products.reload(); /* stock is put back by the database */ notify("Sale deleted."); onClose(); } }} />
      )}
    </Modal>
  );
}

const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className={`flex justify-between ${strong ? "font-extrabold" : ""}`}><dt className="text-slate-500">{k}</dt><dd>{v}</dd></div>
);
