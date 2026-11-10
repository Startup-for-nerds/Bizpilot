"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileDown, Printer, Wallet } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import { BUCKETS, BUCKET_LABEL, type Receivables } from "@/lib/receivables";
import type { NavFilter } from "@/lib/dashboard";
import { dateLabel, money } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "../ui";
import { StatusBadge } from "./Sales";

const BUCKET_TONE: Record<string, string> = { d0_30: "bg-emerald-50 text-emerald-700", d31_60: "bg-amber-50 text-amber-700", d61_90: "bg-orange-50 text-orange-700", d90_plus: "bg-rose-50 text-rose-700" };
const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

export default function ReceivablesView({ goTo }: { goTo?: (section: string, filter?: NavFilter) => void }) {
  const { receivables, business, sales, customers } = useWorkspace();
  const [data, setData] = useState<Receivables | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reqId = useRef(0);
  const demoVersion = business?.id === "demo" ? `${sales.rows.map((s) => s.amount_paid).join(",")}-${sales.rows.length}-${customers.rows.length}` : "";

  async function load() {
    const id = ++reqId.current;
    setLoading(true); setError("");
    const r = await receivables();
    if (id !== reqId.current) return;
    if (r.error || !r.data) { setError(r.error ?? "Could not load receivables."); setData(null); } else setData(r.data);
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [business?.id, demoVersion]);

  function exportCSV() {
    if (!data) return;
    const rows: unknown[][] = [
      ["Accounts receivable aging", `as of ${data.as_of}`], [],
      ["Customer", "Sale date", "Items", "Total (PHP)", "Received (PHP)", "Balance (PHP)", "Days outstanding", "Age group", "Status"],
      ...data.sales.map((x) => [x.customer, x.sale_date, x.description, x.amount, x.amount_paid, x.balance, x.days, BUCKET_LABEL[x.bucket], x.payment_status]),
    ];
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-receivables-${data.as_of}.csv`;
    a.click(); URL.revokeObjectURL(url);
  }

  async function exportPDF() {
    if (!data) return;
    await downloadPdf({
      business: business?.name ?? "BizPilot", title: "Who owes you", subtitle: `Unpaid and partly paid sales as of ${dateLabel(data.as_of)} (age counted from the sale date)`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-receivables-${data.as_of}.pdf`,
      blocks: [
        { kind: "kpis", items: [["Total owed", pdfMoney(data.total), `${data.count} sale${data.count === 1 ? "" : "s"}`], ...BUCKETS.map((b): [string, string, string] => [BUCKET_LABEL[b], pdfMoney(data.buckets[b].total), `${data.buckets[b].count} sale${data.buckets[b].count === 1 ? "" : "s"}`])] },
        { kind: "table", title: "By customer", head: ["Customer", "Sales", "Owed", "Oldest (days)"], right: [1, 2, 3], rows: data.customers.map((c) => [c.name, c.count, pdfMoney(c.total), c.oldest_days]) },
        { kind: "table", title: "Unpaid sales", head: ["Customer", "Sale date", "Total", "Received", "Balance", "Days", "Age group"], right: [2, 3, 4, 5],
          rows: data.sales.map((x) => [x.customer, x.sale_date, pdfMoney(x.amount), pdfMoney(x.amount_paid), pdfMoney(x.balance), x.days, BUCKET_LABEL[x.bucket]]) },
      ],
    });
  }

  if (loading && !data) return <div className="card"><LoadingState /></div>;
  if (error) return <div className="card"><ErrorState message={error} onRetry={load} /></div>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-semibold text-slate-500">Total owed to you, as of {dateLabel(data.as_of)}</div>
          <div className="mt-1 text-3xl font-extrabold tracking-tight">{money(data.total)}</div>
          <div className="mt-1 text-xs text-slate-400">{data.count} unpaid or partly paid sale{data.count === 1 ? "" : "s"}. Age is counted from the sale date.</div>
        </div>
        <div className="flex gap-2 print:hidden">
          <button className="btn btn-light" onClick={() => window.print()}><Printer size={15} /> Print</button>
          <button className="btn btn-light" onClick={exportPDF} disabled={data.count === 0}><FileDown size={15} /> Download PDF</button>
          <button className="btn btn-light" onClick={exportCSV} disabled={data.count === 0}><Download size={15} /> Export CSV</button>
        </div>
      </div>

      {data.count === 0 ? (
        <div className="card"><EmptyState icon={Wallet} title="Nobody owes you anything" text="Sales that are not fully paid will appear here, grouped by how long they have been waiting." /></div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BUCKETS.map((b) => (
              <button key={b} type="button" disabled={!goTo || data.buckets[b].count === 0}
                onClick={() => goTo?.("Sales", { status: "owing" })} title="Open sales with a balance"
                className="card p-5 text-left transition enabled:hover:-translate-y-0.5 enabled:hover:shadow-md disabled:cursor-default">
                <span className={`rounded-lg px-2 py-1 text-xs font-bold ${BUCKET_TONE[b]}`}>{BUCKET_LABEL[b]}</span>
                <div className="mt-3 text-2xl font-extrabold tracking-tight">{money(data.buckets[b].total)}</div>
                <div className="mt-1 text-xs text-slate-400">{data.buckets[b].count} sale{data.buckets[b].count === 1 ? "" : "s"}</div>
              </button>
            ))}
          </div>

          <section className="card overflow-hidden print:break-inside-avoid">
            <div className="border-b border-slate-100 p-5"><h2 className="font-bold">By customer</h2><p className="mt-1 text-xs text-slate-400">Largest balance first. Click a customer to see their unpaid sales.</p></div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                  <th className="px-5 py-3">Customer</th>{BUCKETS.map((b) => <th key={b} className="px-5 py-3 text-right">{BUCKET_LABEL[b]}</th>)}<th className="px-5 py-3 text-right">Total owed</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.customers.map((c) => (
                    <tr key={c.customer_id ?? "walkin"} className={goTo ? "cursor-pointer hover:bg-slate-50" : ""}
                      onClick={() => goTo?.("Sales", { status: "owing", q: c.customer_id ? c.name : "" })}>
                      <td className="px-5 py-3"><div className="font-semibold">{c.name}</div><div className="text-xs text-slate-400">{c.count} sale{c.count === 1 ? "" : "s"} · oldest {c.oldest_days} day{c.oldest_days === 1 ? "" : "s"}</div></td>
                      {BUCKETS.map((b) => <td key={b} className="px-5 py-3 text-right text-slate-600">{c[b] != null ? money(c[b] as number) : "—"}</td>)}
                      <td className="px-5 py-3 text-right font-bold">{money(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-slate-100 p-5"><h2 className="font-bold">Unpaid sales, oldest first</h2>
              {data.count > data.sales.length && <p className="mt-1 text-xs text-slate-400">Showing the oldest {data.sales.length} of {data.count}.</p>}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                  <th className="px-5 py-3">Sale date</th><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Items</th><th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Total</th><th className="px-5 py-3 text-right">Balance</th><th className="px-5 py-3 text-right">Days</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.sales.map((x) => (
                    <tr key={x.id}>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateLabel(x.sale_date)}</td>
                      <td className="px-5 py-3 font-semibold">{x.customer}</td>
                      <td className="max-w-xs truncate px-5 py-3 text-slate-500">{x.description}</td>
                      <td className="px-5 py-3"><StatusBadge status={x.payment_status} /></td>
                      <td className="px-5 py-3 text-right text-slate-500">{money(x.amount)}</td>
                      <td className="px-5 py-3 text-right font-bold">{money(x.balance)}</td>
                      <td className="px-5 py-3 text-right"><span className={`rounded-lg px-2 py-1 text-xs font-bold ${BUCKET_TONE[x.bucket]}`}>{x.days}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
