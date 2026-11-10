"use client";

import { useEffect, useRef, useState } from "react";
import { Banknote, Download, FileDown, Printer } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import type { CashFlowData } from "@/lib/reports";
import { dateLabel, money, moneyShort } from "@/lib/format";
import { PeriodPicker, usePeriod } from "../PeriodPicker";
import { EmptyState, ErrorState, LoadingState } from "../ui";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};
const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
const tone = (n: number) => (n < 0 ? "text-rose-600" : "text-emerald-700");

export default function CashFlowView() {
  const { cashFlow, business, sales, expenses } = useWorkspace();
  const period = usePeriod("month");
  const { range, valid } = period;
  const [data, setData] = useState<CashFlowData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reqId = useRef(0);
  const demoVersion = business?.id === "demo" ? `${sales.rows.length}-${expenses.rows.length}` : "";

  async function load() {
    if (!valid) return;
    const id = ++reqId.current;
    setLoading(true); setError("");
    const r = await cashFlow(range.from, range.to);
    if (id !== reqId.current) return;
    if (r.error || !r.data) { setError(r.error ?? "Could not load the cash flow summary."); setData(null); } else setData(r.data);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [range.from, range.to, business?.id, demoVersion]);

  function exportCSV() {
    if (!data) return;
    const s = data.summary;
    const rows: unknown[][] = [
      ["Cash flow summary", `${range.from} to ${range.to}`], [],
      ["Money in (payments received)", s.cash_in], ["Money out (expenses)", s.cash_out], ["Net cash flow", s.net_cash_flow], [],
      [data.granularity === "month" ? "Month" : "Date", "Money in (PHP)", "Money out (PHP)", "Net (PHP)", "Running net (PHP)"],
      ...data.series.map((x) => [x.day, x.cash_in, x.cash_out, x.net, x.running_net]), [],
      ["Payment method", "Money in (PHP)", "Money out (PHP)"], ...data.by_method.map((m) => [m.method, m.cash_in, m.cash_out]),
    ];
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-cash-flow-${range.from}-to-${range.to}.csv`;
    a.click(); URL.revokeObjectURL(url);
  }

  async function exportPDF() {
    if (!data) return;
    const c = data.summary;
    await downloadPdf({
      business: business?.name ?? "BizPilot", title: "Cash flow", subtitle: `${dateLabel(range.from)} – ${dateLabel(range.to)}`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-cash-flow-${range.from}-to-${range.to}.pdf`,
      blocks: [
        { kind: "kpis", items: [["Money in (payments received)", pdfMoney(c.cash_in)], ["Money out (expenses)", pdfMoney(c.cash_out)], ["Net cash flow", pdfMoney(c.net_cash_flow)]] },
        { kind: "table", title: "By payment method", head: ["Method", "Money in", "Money out"], right: [1, 2], rows: data.by_method.map((m) => [m.method, pdfMoney(m.cash_in), pdfMoney(m.cash_out)]) },
        { kind: "table", title: data.granularity === "month" ? "By month" : "By day", head: ["Date", "In", "Out", "Net", "Running net"], right: [1, 2, 3, 4],
          rows: data.series.map((x) => [x.day, pdfMoney(x.cash_in), pdfMoney(x.cash_out), pdfMoney(x.net), pdfMoney(x.running_net)]) },
      ],
    });
  }

  const s = data?.summary;
  const empty = !!data && data.summary.cash_in === 0 && data.summary.cash_out === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div className="flex flex-wrap items-end gap-3"><PeriodPicker p={period} /></div>
        <div className="flex gap-2">
          <button className="btn btn-light" onClick={() => window.print()} disabled={!data}><Printer size={15} /> Print</button>
          <button className="btn btn-light" onClick={exportPDF} disabled={!data}><FileDown size={15} /> Download PDF</button>
          <button className="btn btn-light" onClick={exportCSV} disabled={!data}><Download size={15} /> Export CSV</button>
        </div>
      </div>

      {!valid ? <div className="card"><EmptyState icon={Banknote} title="Choose a valid date range" text="The From date must be on or before the To date." /></div> :
        loading && !data ? <div className="card"><LoadingState /></div> :
        error ? <div className="card"><ErrorState message={error} onRetry={load} /></div> :
        !data || !s ? null : (
        <>
          <p className="text-xs text-slate-500">{dateLabel(range.from)} – {dateLabel(range.to)}. Money in is counted on the day a payment was received; money out on the expense date.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-5"><div className="text-sm font-semibold text-slate-500">Money in</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{money(s.cash_in)}</div><div className="mt-1 text-xs text-slate-400">{s.payments_count} payment{s.payments_count === 1 ? "" : "s"} received</div></div>
            <div className="card p-5"><div className="text-sm font-semibold text-slate-500">Money out</div><div className="mt-3 text-2xl font-extrabold tracking-tight">{money(s.cash_out)}</div><div className="mt-1 text-xs text-slate-400">{s.expenses_count} expense{s.expenses_count === 1 ? "" : "s"}{!!s.supplier_payments && ` + ${money(s.supplier_payments)} paid to suppliers`}</div></div>
            <div className="card p-5"><div className="text-sm font-semibold text-slate-500">Net cash flow</div><div className={`mt-3 text-2xl font-extrabold tracking-tight ${tone(s.net_cash_flow)}`}>{money(s.net_cash_flow)}</div><div className="mt-1 text-xs text-slate-400">Money in minus money out</div></div>
          </div>
          {!!data.purchases_on_credit && data.purchases_on_credit > 0 && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
              {money(data.purchases_on_credit)} of the supplier purchases made in this period has not been paid yet, so it is not in money out. Supplier payments count on the day you pay.
            </p>
          )}
          {data.sales_on_credit > 0 && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
              {money(data.sales_on_credit)} of the sales made in this period has not been paid yet, so it is not in money in. See &ldquo;Who owes you&rdquo;.
            </p>
          )}

          {empty ? <div className="card"><EmptyState icon={Banknote} title="No money moved in this period" text="Payments received and expenses recorded in this period will appear here." /></div> : (
            <>
              <section className="card p-5 md:p-6 print:break-inside-avoid">
                <h2 className="font-bold">Money in and out {data.granularity === "month" ? "by month" : "by day"}</h2>
                <p className="mb-5 mt-1 text-xs text-slate-400">The line is the running net total since the start of the period</p>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.series} margin={{ left: -10, right: 8, top: 10, bottom: 0 }}>
                      <CartesianGrid stroke="#edf1f6" vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={24} tick={{ fill: "#9aa5b5", fontSize: 11 }} dy={10} tickFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 10 }} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), data.granularity)} />
                      <Legend />
                      <Bar dataKey="cash_in" name="Money in" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={40} />
                      <Bar dataKey="cash_out" name="Money out" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={40} />
                      <Line type="monotone" dataKey="running_net" name="Running net" stroke="#315de8" strokeWidth={2.5} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="card overflow-hidden print:break-inside-avoid">
                <div className="border-b border-slate-100 p-5"><h2 className="font-bold">By payment method</h2><p className="mt-1 text-xs text-slate-400">Where the money came in and went out (cash, GCash, bank, and so on)</p></div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Method</th><th className="px-5 py-3 text-right">Money in</th><th className="px-5 py-3 text-right">Money out</th><th className="px-5 py-3 text-right">Net</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.by_method.map((m) => (
                        <tr key={m.method}><td className="px-5 py-3 font-semibold">{m.method}</td><td className="px-5 py-3 text-right">{money(m.cash_in)}</td><td className="px-5 py-3 text-right text-slate-500">{money(m.cash_out)}</td>
                          <td className={`px-5 py-3 text-right font-bold ${tone(m.cash_in - m.cash_out)}`}>{money(Math.round((m.cash_in - m.cash_out) * 100) / 100)}</td></tr>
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
