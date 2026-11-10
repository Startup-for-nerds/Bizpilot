"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileDown, Printer, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import { EXPENSE_METHODS } from "@/lib/expenses";
import type { ExpenseReportData } from "@/lib/reports";
import { dateLabel, money, moneyShort } from "@/lib/format";
import { PeriodPicker, usePeriod } from "../PeriodPicker";
import { EmptyState, ErrorState, LoadingState } from "../ui";
import { Breakdown } from "./SalesReport";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};
const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

export default function ExpenseReportView() {
  const { expenseReport, business, categories } = useWorkspace();
  const period = usePeriod("month");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [data, setData] = useState<ExpenseReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const reqId = useRef(0);
  const { range, valid } = period;

  async function load() {
    if (!valid) return;
    const id = ++reqId.current;
    setLoading(true); setError("");
    const r = await expenseReport(range.from, range.to, { category, method });
    if (id !== reqId.current) return;
    if (r.error || !r.data) { setError(r.error ?? "Could not load the expense report."); setData(null); } else setData(r.data);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [range.from, range.to, category, method, business?.id]);

  async function exportCSV() {
    setExporting(true);
    const r = await expenseReport(range.from, range.to, { category, method, limit: 20000 });
    setExporting(false);
    if (r.error || !r.data) { setError(r.error ?? "Export failed."); return; }
    const rows: unknown[][] = [
      ["Expense report", `${range.from} to ${range.to}`], [],
      ["Date", "Description", "Vendor", "Category", "Payment method", "Amount (PHP)"],
      ...r.data.rows.map((x) => [x.expense_date, x.description, x.vendor ?? "", x.category, x.payment_method, x.amount]),
    ];
    const csv = "﻿" + rows.map((x) => x.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-expenses-${range.from}-to-${range.to}.csv`;
    a.click(); URL.revokeObjectURL(url);
  }

  async function exportPDF() {
    setExporting(true);
    const r = await expenseReport(range.from, range.to, { category, method, limit: 20000 });
    setExporting(false);
    if (r.error || !r.data) { setError(r.error ?? "Could not create the PDF."); return; }
    const t = r.data.summary;
    await downloadPdf({
      business: business?.name ?? "BizPilot", title: "Expense report", subtitle: `${dateLabel(range.from)} – ${dateLabel(range.to)}`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-expenses-${range.from}-to-${range.to}.pdf`,
      blocks: [
        { kind: "kpis", items: [["Total expenses", pdfMoney(t.total), `${t.count} expense${t.count === 1 ? "" : "s"}`], ["Average expense", pdfMoney(t.average)], ["Largest expense", pdfMoney(t.largest)]] },
        { kind: "table", title: "By category", head: ["Category", "Entries", "Total"], right: [1, 2], rows: r.data.by_category.map((c) => [c.name, c.count, pdfMoney(c.total)]) },
        { kind: "table", title: "Expenses", head: ["Date", "Description", "Vendor", "Category", "Method", "Amount"], right: [5],
          rows: r.data.rows.map((x) => [x.expense_date, x.description, x.vendor ?? "", x.category, x.payment_method, pdfMoney(x.amount)]) },
      ],
    });
  }

  const s = data?.summary;
  const share = (t: number) => (s && s.total > 0 ? `${Math.round((t / s.total) * 100)}%` : "");
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <PeriodPicker p={period} />
          <label className="block text-xs font-semibold text-slate-500">Category
            <select className="field mt-1 w-48 text-sm font-normal text-slate-900" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option><option value="none">Uncategorized</option>
              {categories.rows.filter((c) => c.kind === "expense").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <label className="block text-xs font-semibold text-slate-500">Payment method
            <select className="field mt-1 w-44 text-sm font-normal text-slate-900" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">All methods</option>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select></label>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-light" onClick={() => window.print()} disabled={!data}><Printer size={15} /> Print</button>
          <button className="btn btn-light" onClick={exportPDF} disabled={!data || exporting}><FileDown size={15} /> Download PDF</button>
          <button className="btn btn-light" onClick={exportCSV} disabled={!data || exporting}><Download size={15} /> {exporting ? "Preparing…" : "Export CSV"}</button>
        </div>
      </div>

      {!valid ? <div className="card"><EmptyState icon={Wallet} title="Choose a valid date range" text="The From date must be on or before the To date." /></div> :
        loading && !data ? <div className="card"><LoadingState /></div> :
        error ? <div className="card"><ErrorState message={error} onRetry={load} /></div> :
        !data || !s ? null : (
        <>
          <p className="text-xs text-slate-500">{dateLabel(range.from)} – {dateLabel(range.to)}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            {[["Total expenses", money(s.total), `${s.count} expense${s.count === 1 ? "" : "s"}`], ["Average expense", money(s.average), "Per recorded expense"], ["Largest expense", money(s.largest), "Single biggest entry"]].map(([l, v, n]) => (
              <div key={l} className="card p-5"><div className="text-sm font-semibold text-slate-500">{l}</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{v}</div><div className="mt-1 text-xs text-slate-400">{n}</div></div>
            ))}
          </div>

          {s.count === 0 ? <div className="card"><EmptyState icon={Wallet} title="No expenses match" text="Try a different period or clear a filter." /></div> : (
            <>
              <section className="card p-5 md:p-6 print:break-inside-avoid">
                <h2 className="font-bold">Expenses {data.granularity === "month" ? "by month" : "by day"}</h2>
                <div className="mt-4 h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series} margin={{ left: -10, right: 8, top: 10, bottom: 0 }}>
                      <CartesianGrid stroke="#edf1f6" vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={24} tick={{ fill: "#9aa5b5", fontSize: 11 }} dy={10} tickFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 10 }} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <Bar dataKey="expenses" name="Expenses" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="grid gap-5 lg:grid-cols-3 print:break-inside-avoid">
                <Breakdown title="By category" tone="bg-amber-400" rows={data.by_category.map((c) => ({ name: c.name, total: c.total, note: share(c.total) }))} />
                <Breakdown title="By payment method" tone="bg-amber-400" rows={data.by_method.map((c) => ({ name: c.name, total: c.total, note: share(c.total) }))} />
                <Breakdown title="Top vendors" tone="bg-amber-400" empty="No vendors recorded." rows={data.by_vendor.map((c) => ({ name: c.name, total: c.total, note: `${c.count}×` }))} />
              </div>

              <section className="card overflow-hidden">
                <div className="border-b border-slate-100 p-5"><h2 className="font-bold">Expenses</h2>
                  {s.count > data.rows.length && <p className="mt-1 text-xs text-slate-400">Showing the latest {data.rows.length} of {s.count}. Export CSV includes all of them.</p>}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                      <th className="px-5 py-3">Date</th><th className="px-5 py-3">Description</th><th className="px-5 py-3">Vendor</th><th className="px-5 py-3">Category</th>
                      <th className="px-5 py-3">Method</th><th className="px-5 py-3 text-right">Amount</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.rows.map((x) => (
                        <tr key={x.id}>
                          <td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateLabel(x.expense_date)}</td>
                          <td className="px-5 py-3 font-semibold">{x.description}</td>
                          <td className="px-5 py-3 text-slate-500">{x.vendor || "—"}</td>
                          <td className="px-5 py-3 text-slate-500">{x.category}</td>
                          <td className="px-5 py-3 text-slate-500">{x.payment_method}</td>
                          <td className="px-5 py-3 text-right font-bold">{money(x.amount)}</td>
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
