"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileDown, Printer, ShoppingBag } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import type { SalesReportData } from "@/lib/reports";
import { dateLabel, money, moneyShort } from "@/lib/format";
import { PeriodPicker, usePeriod } from "../PeriodPicker";
import { EmptyState, ErrorState, LoadingState } from "../ui";
import { StatusBadge } from "./Sales";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};
const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

export default function SalesReportView() {
  const { salesReport, business, customers, products } = useWorkspace();
  const period = usePeriod("month");
  const [customerId, setCustomerId] = useState("");
  const [productId, setProductId] = useState("");
  const [status, setStatus] = useState("");
  const [data, setData] = useState<SalesReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const reqId = useRef(0);
  const isDemo = business?.id === "demo";
  const { range, valid } = period;

  async function load() {
    if (!valid) return;
    const id = ++reqId.current;
    setLoading(true); setError("");
    const r = await salesReport(range.from, range.to, { customerId, productId, status });
    if (id !== reqId.current) return;
    if (r.error || !r.data) { setError(r.error ?? "Could not load the sales report."); setData(null); } else setData(r.data);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [range.from, range.to, customerId, productId, status, business?.id]);

  async function exportCSV() {
    setExporting(true);
    const r = await salesReport(range.from, range.to, { customerId, productId, status, limit: 20000 }); // every matching sale, not only the list shown
    setExporting(false);
    if (r.error || !r.data) { setError(r.error ?? "Export failed."); return; }
    const rows: unknown[][] = [
      ["Sales report", `${range.from} to ${range.to}`], [],
      ["Date", "Customer", "Items", "Subtotal (PHP)", "Discount (PHP)", "Total (PHP)", "Received (PHP)", "Balance (PHP)", "Status"],
      ...r.data.rows.map((x) => [x.sale_date, x.customer, x.description, x.subtotal, x.discount_amount, x.amount, x.amount_paid, x.balance, x.payment_status]),
    ];
    const csv = "﻿" + rows.map((x) => x.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-sales-${range.from}-to-${range.to}.csv`;
    a.click(); URL.revokeObjectURL(url);
  }

  async function exportPDF() {
    setExporting(true);
    const r = await salesReport(range.from, range.to, { customerId, productId, status, limit: 20000 });
    setExporting(false);
    if (r.error || !r.data) { setError(r.error ?? "Could not create the PDF."); return; }
    const t = r.data.summary;
    await downloadPdf({
      business: business?.name ?? "BizPilot", title: "Sales report", subtitle: `${dateLabel(range.from)} – ${dateLabel(range.to)}`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-sales-${range.from}-to-${range.to}.pdf`,
      blocks: [
        { kind: "kpis", items: [["Total sales", pdfMoney(t.total), `${t.count} sale${t.count === 1 ? "" : "s"}`], ["Average sale", pdfMoney(t.average)], ["Discounts given", pdfMoney(t.discounts)], ["Received", pdfMoney(t.received)], ["Still owed", pdfMoney(t.balance)]] },
        { kind: "table", title: "Top customers", head: ["Customer", "Sales", "Total"], right: [1, 2], rows: r.data.by_customer.map((c) => [c.name, c.count, pdfMoney(c.total)]) },
        { kind: "table", title: "Best-selling items", head: ["Item", "Qty", "Revenue"], right: [1, 2], rows: r.data.by_item.map((i) => [i.name, i.quantity, pdfMoney(i.revenue)]) },
        { kind: "table", title: "Sales", head: ["Date", "Customer", "Items", "Total", "Received", "Balance", "Status"], right: [3, 4, 5],
          rows: r.data.rows.map((x) => [x.sale_date, x.customer, x.description, pdfMoney(x.amount), pdfMoney(x.amount_paid), pdfMoney(x.balance), x.payment_status]) },
      ],
    });
  }

  const s = data?.summary;
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <PeriodPicker p={period} />
          <label className="block text-xs font-semibold text-slate-500">Customer
            <select className="field mt-1 w-48 text-sm font-normal text-slate-900" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">All customers</option>{customers.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <label className="block text-xs font-semibold text-slate-500">Product / service
            <select className="field mt-1 w-48 text-sm font-normal text-slate-900" value={productId} disabled={isDemo} title={isDemo ? "Not available in preview mode" : undefined} onChange={(e) => setProductId(e.target.value)}>
              <option value="">All items</option>{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          <label className="block text-xs font-semibold text-slate-500">Payment
            <select className="field mt-1 w-44 text-sm font-normal text-slate-900" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option><option value="paid">Paid</option><option value="owing">Has a balance</option><option value="partial">Partially paid</option><option value="unpaid">Unpaid</option>
            </select></label>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-light" onClick={() => window.print()} disabled={!data}><Printer size={15} /> Print</button>
          <button className="btn btn-light" onClick={exportPDF} disabled={!data || exporting}><FileDown size={15} /> Download PDF</button>
          <button className="btn btn-light" onClick={exportCSV} disabled={!data || exporting}><Download size={15} /> {exporting ? "Preparing…" : "Export CSV"}</button>
        </div>
      </div>

      {!valid ? <div className="card"><EmptyState icon={ShoppingBag} title="Choose a valid date range" text="The From date must be on or before the To date." /></div> :
        loading && !data ? <div className="card"><LoadingState /></div> :
        error ? <div className="card"><ErrorState message={error} onRetry={load} /></div> :
        !data || !s ? null : (
        <>
          <p className="text-xs text-slate-500">{dateLabel(range.from)} – {dateLabel(range.to)}{productId && " · totals count each matching sale in full"}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[["Total sales", money(s.total), `${s.count} sale${s.count === 1 ? "" : "s"}`], ["Average sale", money(s.average), s.discounts > 0 ? `${money(s.discounts)} in discounts given` : "No discounts"],
              ["Received", money(s.received), "Payments recorded on these sales"], ["Still owed", money(s.balance), "Balance on these sales"]].map(([l, v, n]) => (
              <div key={l} className="card p-5"><div className="text-sm font-semibold text-slate-500">{l}</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{v}</div><div className="mt-1 text-xs text-slate-400">{n}</div></div>
            ))}
          </div>

          {s.count === 0 ? <div className="card"><EmptyState icon={ShoppingBag} title="No sales match" text="Try a different period or clear a filter." /></div> : (
            <>
              <section className="card p-5 md:p-6 print:break-inside-avoid">
                <h2 className="font-bold">Sales {data.granularity === "month" ? "by month" : "by day"}</h2>
                <div className="mt-4 h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series} margin={{ left: -10, right: 8, top: 10, bottom: 0 }}>
                      <CartesianGrid stroke="#edf1f6" vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={24} tick={{ fill: "#9aa5b5", fontSize: 11 }} dy={10} tickFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 10 }} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <Bar dataKey="sales" name="Sales" fill="#315de8" radius={[6, 6, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="grid gap-5 lg:grid-cols-2 print:break-inside-avoid">
                <Breakdown title="Top customers" rows={data.by_customer.map((c) => ({ name: c.name, total: c.total, note: `${c.count} sale${c.count === 1 ? "" : "s"}` }))} />
                <Breakdown title={productId ? "Selected item" : "Top products & services"} empty={isDemo ? "Item-level data is not available in preview mode." : "No itemised sales."}
                  rows={data.by_item.map((i) => ({ name: i.name, total: i.revenue, note: `×${Number(i.quantity)}` }))} />
              </div>

              <section className="card overflow-hidden">
                <div className="border-b border-slate-100 p-5"><h2 className="font-bold">Sales</h2>
                  {s.count > data.rows.length && <p className="mt-1 text-xs text-slate-400">Showing the latest {data.rows.length} of {s.count}. Export CSV includes all of them.</p>}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                      <th className="px-5 py-3">Date</th><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Items</th><th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Total</th><th className="px-5 py-3 text-right">Balance</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.rows.map((x) => (
                        <tr key={x.id}>
                          <td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateLabel(x.sale_date)}</td>
                          <td className="px-5 py-3 font-semibold">{x.customer}</td>
                          <td className="max-w-xs truncate px-5 py-3 text-slate-500">{x.description}</td>
                          <td className="px-5 py-3"><StatusBadge status={x.payment_status} saleDate={x.sale_date} /></td>
                          <td className="px-5 py-3 text-right font-bold">{money(x.amount)}</td>
                          <td className="px-5 py-3 text-right text-slate-500">{x.balance > 0 ? money(x.balance) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function Breakdown({ title, rows, empty = "Nothing to show.", tone = "bg-blue-500" }: { title: string; rows: { name: string; total: number; note?: string }[]; empty?: string; tone?: string }) {
  const max = Math.max(...rows.map((r) => r.total), 0);
  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-bold">{title}</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm text-slate-400">{empty}</p> : (
        <ul className="mt-4 space-y-3">{rows.map((r) => (
          <li key={r.name} className="text-sm">
            <div className="flex justify-between gap-3"><span className="truncate font-semibold">{r.name}{r.note && <span className="ml-2 text-xs font-normal text-slate-400">{r.note}</span>}</span><strong className="shrink-0">{money(r.total)}</strong></div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${max > 0 ? Math.max(2, (r.total / max) * 100) : 0}%` }} /></div>
          </li>
        ))}</ul>
      )}
    </section>
  );
}
