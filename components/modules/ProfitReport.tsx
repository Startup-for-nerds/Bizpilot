"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Coins, Download, FileDown, Printer, TrendingDown } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { tooltipStyle, useThemeColors } from "@/lib/useThemeColors";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import { PRESET_LABEL, rangeFor, type NavFilter, type Preset, costCoverageNote } from "@/lib/dashboard";
import type { ProfitReport } from "@/lib/profit";
import { marginText } from "@/lib/profit";
import { dateLabel, dayKey, money, moneyShort } from "@/lib/format";
import { Badge, EmptyState, ErrorState, LoadingState, Pager, SkeletonStats, StatList, State } from "../ui";
import { downloadCsv } from "@/lib/csv";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};
const tone = (n: number) => (n < 0 ? "text-rose-600" : "");

/** Today, this week (Monday to today) and this month, so owners can see profit at a glance. */
function quickRanges() {
  const now = new Date();
  const dow = (now.getDay() + 6) % 7; // Monday = 0
  return {
    today: { from: dayKey(now), to: dayKey(now) },
    week: { from: dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow)), to: dayKey(now) },
    month: { from: dayKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: dayKey(now) },
  };
}

export default function ProfitReportView({ initial }: { initial?: NavFilter }) {
  const chart = useThemeColors();
  const tip = tooltipStyle(chart);
  const tick = { fill: chart.tick, fontSize: 13 };
  const { profitReport, business, sales, expenses, categories } = useWorkspace();
  const [preset, setPreset] = useState<Preset>(initial?.from && initial?.to ? "custom" : "month");
  const [customFrom, setCustomFrom] = useState(initial?.from ?? "");
  const [customTo, setCustomTo] = useState(initial?.to ?? "");
  const range = useMemo(() => rangeFor(preset, customFrom, customTo), [preset, customFrom, customTo]);
  const valid = !!range.from && !!range.to && range.from <= range.to;

  const [report, setReport] = useState<ProfitReport | null>(null);
  const [quick, setQuick] = useState<Record<"today" | "week" | "month", ProfitReport["summary"]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reqId = useRef(0);
  const demoVersion = business?.id === "demo" ? `${sales.rows.length}-${expenses.rows.length}-${categories.rows.length}` : "";

  async function load() {
    if (!valid) return;
    const id = ++reqId.current;
    setLoading(true); setError("");
    const q = quickRanges();
    const [main, t, w, m] = await Promise.all([
      profitReport(range.from, range.to, true), profitReport(q.today.from, q.today.to, false),
      profitReport(q.week.from, q.week.to, false), profitReport(q.month.from, q.month.to, false),
    ]);
    if (id !== reqId.current) return;
    const err = main.error ?? t.error ?? w.error ?? m.error;
    if (err || !main.data || !t.data || !w.data || !m.data) { setError(err ?? "Could not load the profit report."); setReport(null); setQuick(null); }
    else { setReport(main.data); setQuick({ today: t.data.summary, week: w.data.summary, month: m.data.summary }); }
    setLoading(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [range.from, range.to, business?.id, demoVersion]);

  function exportCSV() {
    if (!report) return;
    const s = report.summary;
    const rows: unknown[][] = [
      ["Profit report", `${range.from} to ${range.to}`], [],
      ["Sales", s.sales], ["Cost of goods sold", s.cogs], ["Gross profit", s.gross_profit], ["Expenses", s.expenses], ["Net profit (estimate)", s.net_profit], [],
      ["Item", "Type", "Quantity", "Revenue (PHP)", "Cost (PHP)", "Profit (PHP)", "Margin %", "Lines without cost price"],
      ...(report.items ?? []).map((i) => [i.name, i.item_type, i.quantity, i.revenue, i.cogs, i.profit, i.margin_pct ?? "", i.missing_cost_lines]),
    ];
    downloadCsv(rows, `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-profit-${range.from}-to-${range.to}.csv`);
  }

  async function exportPDF() {
    if (!report) return;
    const r = report.summary;
    await downloadPdf({
      business: business?.name ?? "BizPilot", title: "Profit & loss", subtitle: `${dateLabel(range.from)} – ${dateLabel(range.to)}`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-profit-${range.from}-to-${range.to}.pdf`,
      blocks: [
        { kind: "kpis", items: [["Sales", pdfMoney(r.sales)], ["Cost of goods sold", pdfMoney(r.cogs)], ["Gross profit", pdfMoney(r.gross_profit)], ["Expenses", pdfMoney(r.expenses)], ["Net profit (estimate)", pdfMoney(r.net_profit)]] },
        { kind: "table", title: "Profit by item", head: ["Item", "Type", "Qty", "Revenue", "Cost", "Profit", "Margin %"], right: [2, 3, 4, 5, 6],
          rows: (report.items ?? []).map((i) => [i.name, i.item_type, i.quantity, pdfMoney(i.revenue), pdfMoney(i.cogs), pdfMoney(i.profit), i.margin_pct ?? ""]) },
        { kind: "note", text: "Net profit = sales - cost of goods sold - expenses. Items without a cost price count as zero cost, so profit may be overstated." },
      ],
    });
  }

  const s = report?.summary;
  const series = report?.series ?? [];
  const items = report?.items ?? [];
  // 10 items a page on screen (UI overhaul, 3 Dec 2026); printing and the CSV still carry every item.
  const ITEMS_PAGE = 10;
  const [itemPage, setItemPage] = useState(1);
  useEffect(() => { setItemPage(1); }, [report]);
  const itemPages = Math.max(1, Math.ceil(items.length / ITEMS_PAGE));
  const onItemPage = (n: number) => Math.floor(n / ITEMS_PAGE) + 1 === Math.min(itemPage, itemPages);
  const cats = report?.expense_categories ?? [];

  return (
    <div className="space-y-6">
      {/* Period + actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-semibold text-slate-500">Period
            <select className="field mt-1 w-48 font-normal" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label className="block text-xs font-semibold text-slate-500">From<DatePicker value={customFrom} onChange={(v) => setCustomFrom(v)} max={customTo || undefined} className="mt-1" /></label>
              <label className="block text-xs font-semibold text-slate-500">To<DatePicker value={customTo} onChange={(v) => setCustomTo(v)} min={customFrom || undefined} className="mt-1" /></label>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-light" onClick={() => window.print()} disabled={!report}><Printer size={16} /> Print</button>
          <button className="btn btn-light" onClick={exportPDF} disabled={!report}><FileDown size={16} /> Download PDF</button>
          <button className="btn btn-light" onClick={exportCSV} disabled={!report}><Download size={16} /> Export CSV</button>
        </div>
      </div>

      {/* Today / week / month */}
      <section>
        <h2 className="mb-3 text-lg font-semibold">Net profit at a glance</h2>
        <StatList items={([["today", "Today"], ["week", "This week (Monday to today)"], ["month", "This month"]] as const).map(([k, label]) => ({
          label, value: quick ? money(quick[k].net_profit) : "…",
          note: quick ? `Gross profit ${money(quick[k].gross_profit)}` : "Loading",
          state: quick && quick[k].net_profit < 0 ? <State tone="neg" icon={TrendingDown}>Loss</State> : undefined,
        }))} />
      </section>

      {!valid ? <div className="card"><EmptyState icon={Coins} title="Choose a valid date range" text="The From date must be on or before the To date." /></div> :
        loading && !report ? <SkeletonStats /> :
        error ? <div className="card"><ErrorState message={error} onRetry={load} /></div> :
        !report || !s ? null : (
        <>
          <p className="text-sm text-slate-500">Report for {dateLabel(range.from)} to {dateLabel(range.to)}</p>

          {s.coverage_pct != null && (s.coverage_pct < 99.95 || s.missing_cost_items > 0) && (
            <p className="flex items-start gap-2 text-sm text-slate-600"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /><span>{costCoverageNote(s.coverage_pct, s.missing_cost_items)}</span>
            </p>
          )}

          {/* Profit and loss */}
          <section className="card p-5 md:p-6">
            <h2 className="font-bold">Profit &amp; loss</h2>
            <p className="mb-4 mt-1 text-xs text-slate-400">Sales by sale date, costs from the cost price saved on each sold item, expenses by expense date</p>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                <tr><td className="py-2.5">Sales{s.discounts > 0 && <span className="ml-2 text-xs text-slate-400">after {money(s.discounts)} discounts</span>}</td><td className="py-2.5 text-right font-semibold">{money(s.sales)}</td></tr>
                <tr><td className="py-2.5 text-slate-600">− Cost of goods sold</td><td className="py-2.5 text-right">{money(s.cogs)}</td></tr>
                <tr className="bg-slate-50 font-bold"><td className="px-2 py-2.5">Gross profit <span className="font-normal text-slate-400">({marginText(s.gross_margin_pct, " of sales")})</span></td><td className={`px-2 py-2.5 text-right ${tone(s.gross_profit)}`}>{money(s.gross_profit)}</td></tr>
                <tr><td className="py-2.5 text-slate-600">− Expenses</td><td className="py-2.5 text-right">{money(s.expenses)}</td></tr>
                <tr className="bg-slate-50 text-base font-extrabold"><td className="px-2 py-3">Net profit (estimate) <span className="text-sm font-normal text-slate-400">({marginText(s.net_margin_pct, " of sales")})</span></td><td className={`px-2 py-3 text-right ${tone(s.net_profit)}`}>{money(s.net_profit)}</td></tr>
              </tbody>
            </table>
            {cats.length > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="mb-2 text-sm font-semibold text-slate-500">Expenses by category</h3>
                <ul className="space-y-1.5 text-sm">{cats.map((c) => <li key={c.name} className="flex justify-between"><span className="text-slate-600">{c.name}</span><strong>{money(c.total)}</strong></li>)}</ul>
              </div>
            )}
          </section>

          {/* Trend */}
          <section className="card p-5 md:p-6 print:break-inside-avoid">
            <h2 className="font-bold">Profit trend {report.granularity === "month" ? "by month" : "by day"}</h2>
            <p className="mb-5 mt-1 text-xs text-slate-400">Gross profit before expenses, and net profit after expenses</p>
            {series.every((x) => x.sales === 0 && x.expenses === 0) ? <p className="text-sm text-slate-400">Nothing recorded in this period.</p> : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {series.length <= 1 ? (
                    <BarChart data={series} margin={{ left: -10, right: 8, top: 10, bottom: 0 }} barCategoryGap="30%">
                      <CartesianGrid stroke={chart.grid} vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} tick={tick} tickFormatter={(k) => fmtDay(String(k), report.granularity)} />
                      <YAxis axisLine={false} tickLine={false} width={64} tick={tick} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), report.granularity)} />
                      <Legend wrapperStyle={{ fontSize: 15, color: chart.ink }} />
                      <Bar dataKey="gross" name="Gross profit" fill={chart.profit} radius={[6, 6, 0, 0]} maxBarSize={80} />
                      <Bar dataKey="net" name="Net profit" fill={chart.moneyIn} radius={[6, 6, 0, 0]} maxBarSize={80} />
                    </BarChart>
                  ) : (
                    <LineChart data={series} margin={{ left: -10, right: 8, top: 10, bottom: 0 }}>
                      <CartesianGrid stroke={chart.grid} vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={24} tick={tick} dy={10} tickFormatter={(k) => fmtDay(String(k), report.granularity)} />
                      <YAxis axisLine={false} tickLine={false} width={64} tick={tick} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), report.granularity)} />
                      <Legend wrapperStyle={{ fontSize: 15, color: chart.ink }} />
                      <Line type="monotone" dataKey="gross" name="Gross profit" stroke={chart.profit} strokeWidth={2.5} dot={false} />
                      <Line type="monotone" dataKey="net" name="Net profit" stroke={chart.moneyIn} strokeWidth={2.5} dot={false} />
                    </LineChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Per item */}
          <section className="card overflow-hidden print:break-inside-avoid">
            <div className="border-b border-slate-100 p-5"><h2 className="font-bold">Profit per product or service</h2>
              <p className="mt-1 text-xs text-slate-400">Revenue after the sale discount, minus the cost price saved when sold. Most profitable first.</p></div>
            {items.length === 0 ? <EmptyState icon={Coins} title="No itemised sales" text="Record sales with items in this period to see profit per product or service." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-sm font-semibold text-slate-500"><tr>
                    <th className="px-5 py-3">Item</th><th className="px-5 py-3 text-right">Qty</th><th className="px-5 py-3 text-right">Revenue</th>
                    <th className="px-5 py-3 text-right">Cost</th><th className="px-5 py-3 text-right">Profit</th><th className="px-5 py-3 text-right">Margin</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((i, n) => (
                      <tr key={`${i.name}-${i.item_type}`} className={onItemPage(n) ? "" : "hidden print:table-row"}>
                        <td className="px-5 py-3"><span className="font-semibold">{i.name}</span>{" "}
                          <Badge tone={i.item_type === "product" ? "blue" : "amber"}>{i.item_type === "product" ? "Product" : i.item_type === "service" ? "Service" : "Custom"}</Badge>
                          {i.missing_cost_lines > 0 && <span className="ml-2 text-xs font-semibold text-amber-600">no cost price</span>}</td>
                        <td className="px-5 py-3 text-right text-slate-500">{Number(i.quantity)}</td>
                        <td className="px-5 py-3 text-right">{money(i.revenue)}</td>
                        <td className="px-5 py-3 text-right text-slate-500">{money(i.cogs)}</td>
                        <td className={`px-5 py-3 text-right font-bold ${tone(i.profit)}`}>{money(i.profit)}</td>
                        <td className="px-5 py-3 text-right text-slate-500">{marginText(i.margin_pct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {items.length > ITEMS_PAGE && <div className="border-t border-slate-100 px-5 pb-4 print:hidden">
                  <Pager page={Math.min(itemPage, itemPages)} pageCount={itemPages} total={items.length} pageSize={ITEMS_PAGE}
                    canPrev={itemPage > 1} canNext={itemPage < itemPages} onPrev={() => setItemPage((x) => x - 1)} onNext={() => setItemPage((x) => x + 1)} />
                </div>}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
