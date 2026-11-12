"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Boxes, CalendarClock, ChefHat, FolderKanban, UserRound, AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, Coins, CreditCard, Package, ShoppingBag, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { hasModule } from "@/lib/modules";
import { dishCost, foodCostBand } from "@/lib/menu";
import { isTracked, qty, stockOf, stockState, summarizeStock } from "@/lib/inventory";
import { PRESET_LABEL, pctChange, previousRange, rangeFor, type DashboardSummary, type Preset, type NavFilter } from "@/lib/dashboard";
import { dateLabel, dayKey, money, moneyShort, round2 } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState, Modal } from "../ui";
import { StatusBadge } from "./Sales";
import { dayLabel, localDate, staffPerformance, timeLabel } from "@/lib/services";
import { projectStats, PROJECT_STATUS } from "@/lib/projects";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};

export default function Dashboard({ goTo }: { goTo: (section: string, filter?: NavFilter) => void }) {
  const { dashboard, business, sales, expenses, categories, products, recipeLines, appointments, staff, projects, saleStaff, can } = useWorkspace();
  // Without "See cost prices and profit" (migration 027): no profit tiles, no food cost, no stock value. The database also leaves those figures empty.
  const costs = can("view_costs");
  const projectsOn = hasModule(business, "projects");
  const prj = useMemo(() => {
    const open = projects.rows.filter((p) => p.status === "active" || p.status === "planned" || p.status === "on_hold").map((p) => ({ p, s: projectStats(p, sales.rows, expenses.rows) }));
    return { open, owed: open.reduce((t, x) => t + x.s.outstanding, 0), top: [...open].sort((a, b) => b.s.profit - a.s.profit).slice(0, 4) };
  }, [projects.rows, sales.rows, expenses.rows]);
  const servicesOn = hasModule(business, "services");
  const svc = useMemo(() => {
    const now = new Date(), key = localDate(now);
    const open = appointments.rows.filter((a) => a.status === "booked" || a.status === "in_progress").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const month = staffPerformance(sales.rows, staff.rows, localDate(new Date(now.getFullYear(), now.getMonth(), 1)), key, saleStaff.rows).filter((r) => r.staff && r.jobs > 0);
    return { today: open.filter((a) => localDate(a.starts_at) === key).length, next: open.filter((a) => new Date(a.starts_at).getTime() >= now.getTime() - 3600000).slice(0, 4), top: month[0] ?? null };
  }, [appointments.rows, sales.rows, staff.rows, saleStaff.rows]);
  const dishes = useMemo(() => products.rows.filter((p) => p.is_dish && p.is_active).map((p) => ({ p, c: dishCost(p, recipeLines.rows, products.rows) })), [products.rows, recipeLines.rows]);
  const menuOn = hasModule(business, "menu") && dishes.length > 0;
  const withPct = dishes.filter((d) => d.c.foodCostPct != null);
  const avgFood = withPct.length ? Math.round((withPct.reduce((t, d) => t + (d.c.foodCostPct ?? 0), 0) / withPct.length) * 10) / 10 : null;
  const reviewDishes = [...withPct].filter((d) => foodCostBand(d.c.foodCostPct) !== "healthy").sort((a, b) => (b.c.foodCostPct ?? 0) - (a.c.foodCostPct ?? 0)).slice(0, 4);
  const stockSum = useMemo(() => summarizeStock(products.rows), [products.rows]);
  const lowItems = useMemo(() => products.rows.filter((p) => isTracked(p) && p.is_active && stockState(p) !== "ok").sort((a, b) => stockOf(a) - stockOf(b)).slice(0, 5), [products.rows]);
  const inventoryOn = hasModule(business, "inventory") && stockSum.tracked > 0;
  const [preset, setPreset] = useState<Preset>("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [data, setData] = useState<{ cur: DashboardSummary; prev: DashboardSummary } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reqId = useRef(0);

  const range = useMemo(() => rangeFor(preset, customFrom, customTo), [preset, customFrom, customTo]);
  const rangeValid = !!range.from && !!range.to && range.from <= range.to;
  const prev = useMemo(() => (rangeValid ? previousRange(range.from, range.to) : null), [range, rangeValid]);

  // Demo rows change when the user adds records; connected mode only refetches on range/business change.
  const demoVersion = business?.id === "demo" ? `${sales.rows.length}-${expenses.rows.length}` : "";

  const catId = (name: string) => (name === "Uncategorized" ? "none" : categories.rows.find((c) => c.kind === "expense" && c.name === name)?.id ?? "all");
  /** Chart click: choose between that day's (or month's) sales and expenses. */
  const [picked, setPicked] = useState<string | null>(null);
  const pickedRange = (k: string) => {
    if (cur?.granularity === "month") { const [y, m] = k.split("-").map(Number); return { from: k.slice(0, 7) + "-01", to: dayKey(new Date(y, m, 0)) }; }
    return { from: k, to: k };
  };
  const openDay = (label: unknown) => { if (typeof label === "string" && label) setPicked(label); };

  async function load() {
    if (!rangeValid || !prev) return;
    const id = ++reqId.current;
    setLoading(true); setError("");
    const [cur, before] = await Promise.all([dashboard(range.from, range.to), dashboard(prev.from, prev.to)]);
    if (id !== reqId.current) return; // a newer request replaced this one
    if (cur.error || before.error || !cur.data || !before.data) { setError(cur.error ?? before.error ?? "Could not load the dashboard."); setData(null); }
    else setData({ cur: cur.data, prev: before.data });
    setLoading(false);
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range.from, range.to, business?.id, demoVersion]);

  const cur = data?.cur, pv = data?.prev;
  const hasAnyData = !!cur && (cur.sales.count > 0 || cur.expenses.count > 0); // activity inside the selected period

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-semibold text-slate-500">Period
            <select className="field mt-1 w-48 text-sm font-normal text-slate-900" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label className="block text-xs font-semibold text-slate-500">From<input aria-label="From date" type="date" className="field mt-1 text-sm font-normal text-slate-900" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} /></label>
              <label className="block text-xs font-semibold text-slate-500">To<input aria-label="To date" type="date" className="field mt-1 text-sm font-normal text-slate-900" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} /></label>
            </>
          )}
        </div>
        {rangeValid && prev && <p className="text-xs text-slate-400">{dateLabel(range.from)} – {dateLabel(range.to)} · compared with {dateLabel(prev.from)} – {dateLabel(prev.to)}</p>}
      </div>

      {!rangeValid ? (
        <div className="card"><EmptyState icon={Activity} title="Choose a date range" text="Pick both a start and an end date for your custom range." /></div>
      ) : loading && !data ? <LoadingState /> : error ? (
        <div className="card"><ErrorState message={error} onRetry={load} /></div>
      ) : cur && pv ? (
        <div className={loading ? "opacity-60 transition-opacity" : ""}>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi label="Sales (revenue)" onOpen={() => goTo("Sales", { from: range.from, to: range.to })} openLabel="Open sales for this period" value={money(cur.sales.total)} icon={ArrowUpRight} tone="emerald" change={pctChange(cur.sales.total, pv.sales.total)} note={`${cur.sales.count} sale${cur.sales.count === 1 ? "" : "s"} in this period`} />
            <Kpi label="Cash received" onOpen={() => goTo("Sales", { from: range.from, to: range.to })} openLabel="Open sales for this period" value={money(cur.cash_received)} icon={CreditCard} tone="violet" change={pctChange(cur.cash_received, pv.cash_received)} note="Payments collected in this period" />
            <Kpi label="Outstanding payments" onOpen={() => goTo("Reports", { tab: "receivables" })} openLabel="See who owes you, by age" value={money(cur.outstanding.total)} icon={Bell} tone="amber" note={cur.outstanding.count ? `${cur.outstanding.count} sale${cur.outstanding.count === 1 ? "" : "s"} with a balance, as of today` : "Nothing owed as of today"} />
            <Kpi label="Expenses" onOpen={() => goTo("Expenses", { from: range.from, to: range.to })} openLabel="Open expenses for this period" value={money(cur.expenses.total)} icon={ArrowDownRight} tone="rose" change={pctChange(cur.expenses.total, pv.expenses.total)} lowerIsBetter note={`${cur.expenses.count} expense${cur.expenses.count === 1 ? "" : "s"} in this period`} />
            {costs && !cur.costs_hidden && <>
            <Kpi label="Gross profit" onOpen={() => goTo("Reports", { tab: "profit", ...range })} openLabel="Open the profit report for this period" value={money(cur.gross_profit.profit)} icon={Coins} tone="blue"
              change={pctChange(cur.gross_profit.profit, pv.gross_profit.profit)}
              note={`Sales minus cost of goods (${money(cur.gross_profit.cogs)})`} />
            <Kpi label="Net profit (estimate)" onOpen={() => goTo("Reports", { tab: "profit", ...range })} openLabel="Open the profit report for this period" value={money(cur.net_profit)} icon={Activity} tone="blue"
              change={pctChange(cur.net_profit, pv.net_profit)}
              note="Gross profit minus expenses" />
            </>}
          </div>

          {projectsOn && (
            <div className={`mb-6 grid gap-4 ${costs ? "lg:grid-cols-[1fr_1fr_1.4fr]" : "lg:grid-cols-[1fr_2fr]"}`}>
              <Kpi label="Open projects" onOpen={() => goTo("Projects")} openLabel="Open projects" value={String(prj.open.length)} icon={FolderKanban} tone="blue" note="Planned, active or on hold" />
              <Kpi label="Owed on projects" onOpen={() => goTo("Projects")} openLabel="Open projects" value={money(prj.owed)} icon={Coins} tone={prj.owed > 0 ? "amber" : "emerald"} note="Billed to clients but not yet paid" />
              <section className="card p-5">
                <div className="flex items-center justify-between"><h2 className="text-sm font-bold">Open projects by profit</h2><button className="text-xs font-bold text-blue-600" onClick={() => goTo("Projects")}>View all</button></div>
                {prj.top.length === 0 ? <p className="mt-3 text-sm text-slate-400">No open projects. Create one in Projects.</p> : (
                  <ul className="mt-3 space-y-2 text-sm">{prj.top.map(({ p, s }) => (
                    <li key={p.id} className="flex justify-between gap-3"><span className="truncate">{p.name} <span className="text-xs text-slate-400">{PROJECT_STATUS[p.status]}</span></span><span className={`shrink-0 font-bold ${s.profit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{money(s.profit)}</span></li>
                  ))}</ul>
                )}
              </section>
            </div>
          )}

          {servicesOn && (
            <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_1fr_1.4fr]">
              <Kpi label="Appointments today" onOpen={() => goTo("Services")} openLabel="Open appointments" value={String(svc.today)} icon={CalendarClock} tone="blue" note="Booked or in progress for today" />
              <Kpi label="Top staff this month" onOpen={() => goTo("Services", { tab: "performance" })} openLabel="Open staff performance" value={svc.top?.staff?.name ?? "—"} icon={UserRound} tone="violet" note={svc.top ? `${money(svc.top.revenue)} from ${svc.top.jobs} job${svc.top.jobs === 1 ? "" : "s"}` : "Assign staff to sales or appointments to see this"} />
              <section className="card p-5">
                <div className="flex items-center justify-between"><h2 className="text-sm font-bold">Next appointments</h2><button className="text-xs font-bold text-blue-600" onClick={() => goTo("Services")}>View all</button></div>
                {svc.next.length === 0 ? <p className="mt-3 text-sm text-slate-400">Nothing booked. Book a customer from Services.</p> : (
                  <ul className="mt-3 space-y-2 text-sm">{svc.next.map((a) => (
                    <li key={a.id} className="flex justify-between gap-3"><span className="truncate">{a.service_name}</span><span className="shrink-0 text-slate-500">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)}</span></li>
                  ))}</ul>
                )}
              </section>
            </div>
          )}

          {menuOn && costs && (
            <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_2fr]">
              <Kpi label="Average food cost" onOpen={() => goTo("Menu")} openLabel="Open the menu" value={avgFood != null ? `${avgFood}%` : "—"} icon={ChefHat} tone={avgFood != null && avgFood > 40 ? "amber" : "emerald"} note={`${dishes.length} dish${dishes.length === 1 ? "" : "es"} on the menu · about 30% or less is healthy`} />
              <section className="card p-5">
                <div className="flex items-center justify-between"><h2 className="text-sm font-bold">Dishes to review</h2><button className="text-xs font-bold text-blue-600" onClick={() => goTo("Menu")}>View menu</button></div>
                {reviewDishes.length === 0 ? <p className="mt-3 text-sm text-slate-400">Every dish has a healthy food cost.</p> : (
                  <ul className="mt-3 space-y-2 text-sm">{reviewDishes.map(({ p, c }) => (
                    <li key={p.id} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className={`shrink-0 font-bold ${foodCostBand(c.foodCostPct) === "high" ? "text-rose-600" : "text-amber-600"}`}>{c.foodCostPct}% food cost</span></li>
                  ))}</ul>
                )}
              </section>
            </div>
          )}

          {inventoryOn && (
            <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_1fr_1.4fr]">
              {costs && <Kpi label="Stock value (at cost)" onOpen={() => goTo("Inventory")} openLabel="Open inventory" value={money(stockSum.costValue)} icon={Boxes} tone="violet" note={`${qty(stockSum.units)} units on hand · ${money(stockSum.retailValue)} at selling price`} />}
              <Kpi label="Needs restocking" onOpen={() => goTo("Inventory", { status: "attention" })} openLabel="See products that are low or out of stock" value={String(stockSum.low + stockSum.out)} icon={AlertTriangle} tone={stockSum.low + stockSum.out > 0 ? "amber" : "emerald"} note={stockSum.low + stockSum.out > 0 ? `${stockSum.low} low · ${stockSum.out} out of stock` : "Everything is above its reorder level"} />
              <section className="card p-5">
                <div className="flex items-center justify-between"><h2 className="text-sm font-bold">Restock soon</h2><button className="text-xs font-bold text-blue-600" onClick={() => goTo("Inventory", { status: "attention" })}>View all</button></div>
                {lowItems.length === 0 ? <p className="mt-3 text-sm text-slate-400">No product is running low.</p> : (
                  <ul className="mt-3 space-y-2 text-sm">{lowItems.map((p) => (
                    <li key={p.id} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className={`shrink-0 font-bold ${stockState(p) === "out" ? "text-rose-600" : "text-amber-600"}`}>{qty(stockOf(p))} {p.unit}</span></li>
                  ))}</ul>
                )}
              </section>
            </div>
          )}

          {costs && !cur.costs_hidden && cur.gross_profit.coverage_pct != null && (cur.gross_profit.coverage_pct < 99.95 || cur.gross_profit.missing_cost_items > 0) && (
            <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Only {cur.gross_profit.coverage_pct}% of product sales in this period have a cost price ({cur.gross_profit.missing_cost_items} item line{cur.gross_profit.missing_cost_items === 1 ? "" : "s"} without one).
              Profit is overstated until you add cost prices in Products &amp; Services.
            </p>
          )}

          {!hasAnyData && (
            <div className="card mb-6"><EmptyState icon={TrendingUp} title="Nothing recorded in this period" text="Record a sale or an expense, or choose a different period." action={<button className="btn btn-primary" onClick={() => goTo("Sales")}>Go to Sales</button>} /></div>
          )}

          <div className="mb-6 grid gap-5 xl:grid-cols-[1.7fr_1fr]">
            <section className="card p-5 md:p-6">
              <h2 className="font-bold text-slate-900">Sales & expenses {cur.granularity === "month" ? "by month" : "by day"}</h2>
              <p className="mb-5 mt-1 text-xs text-slate-400">Sales by sale date, expenses by expense date. Click a point to see that {cur.granularity === "month" ? "month" : "day"} in detail.</p>
              <div className="h-[270px] w-full">
                {cur.series.length <= 1 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -10, right: 8, top: 10, bottom: 0 }} barCategoryGap="30%">
                      <CartesianGrid stroke="#edf1f6" vertical={false} />
                      <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 11 }} dy={10} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 10 }} tickFormatter={(v) => moneyShort(Number(v))} />
                      <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                      <Bar dataKey="sales" fill="#315de8" radius={[6, 6, 0, 0]} name="Sales" maxBarSize={80} />
                      <Bar dataKey="expenses" fill="#f59e0b" radius={[6, 6, 0, 0]} name="Expenses" maxBarSize={80} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -10, right: 8, top: 10, bottom: 0 }}>
                    <defs><linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#315de8" stopOpacity={0.2} /><stop offset="95%" stopColor="#315de8" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid stroke="#edf1f6" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={24} tick={{ fill: "#9aa5b5", fontSize: 11 }} dy={10} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9aa5b5", fontSize: 10 }} tickFormatter={(v) => moneyShort(Number(v))} />
                    <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                    <Area type="monotone" dataKey="sales" stroke="#315de8" strokeWidth={2.5} fill="url(#rev)" name="Sales" />
                    <Area type="monotone" dataKey="expenses" stroke="#f59e0b" strokeWidth={2} fill="transparent" name="Expenses" />
                  </AreaChart>
                </ResponsiveContainer>
                )}
              </div>
              <div className="mt-3 flex gap-5 text-xs text-slate-500">
                <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-blue-600" />Sales</span>
                <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-amber-500" />Expenses</span>
              </div>
            </section>
            {picked && cur && (() => {
              const pt = cur.series.find((x) => x.day === picked);
              const r = pickedRange(picked);
              const label = fmtDay(picked, cur.granularity);
              return (
                <Modal title={label} subtitle={cur.granularity === "month" ? "Totals for the month" : "Totals for the day"} onClose={() => setPicked(null)}>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-blue-50 p-4"><div className="text-xs font-semibold text-blue-700">Sales</div><div className="mt-1 text-xl font-extrabold">{money(pt?.sales ?? 0)}</div></div>
                    <div className="rounded-xl bg-amber-50 p-4"><div className="text-xs font-semibold text-amber-700">Expenses</div><div className="mt-1 text-xl font-extrabold">{money(pt?.expenses ?? 0)}</div></div>
                  </div>
                  <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                    <button className="btn btn-primary flex-1" onClick={() => { setPicked(null); goTo("Sales", r); }}>View sales</button>
                    <button className="btn btn-light flex-1" onClick={() => { setPicked(null); goTo("Expenses", r); }}>View expenses</button>
                  </div>
                </Modal>
              );
            })()}

            <section className="card p-5 md:p-6">
              <h2 className="font-bold">Top sellers</h2>
              <p className="mb-3 mt-1 text-xs text-slate-400">Highest revenue items in this period</p>
              {cur.top_items.length === 0 ? <p className="text-sm text-slate-400">{business?.id === "demo" ? "Item-level data is not available in preview mode." : "No itemised sales in this period."}</p> : (
                <ul className="space-y-3">{cur.top_items.map((t) => (
                  <li key={t.name}><button type="button" title="Open in Products & Services" onClick={() => goTo("Products & Services", { q: t.name })} className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-sm hover:bg-slate-50"><span className="flex items-center gap-2 font-semibold"><Package size={14} className="text-slate-400" />{t.name}<span className="text-xs font-normal text-slate-400">×{Number(t.quantity)}</span></span><strong>{money(t.revenue)}</strong></button></li>
                ))}</ul>
              )}
              <h2 className="mt-6 font-bold">Biggest expense categories</h2>
              <p className="mb-3 mt-1 text-xs text-slate-400">Share of expenses in this period</p>
              {cur.top_expense_categories.length === 0 ? <p className="text-sm text-slate-400">No expenses in this period.</p> : (
                <ul className="space-y-3">{cur.top_expense_categories.map((c) => {
                  const share = cur.expenses.total > 0 ? Math.round((c.total / cur.expenses.total) * 100) : 0;
                  return (
                    <li key={c.name}><button type="button" title="Open these expenses" onClick={() => goTo("Expenses", { ...range, cat: catId(c.name) })} className="block w-full rounded-lg px-2 py-1 text-left text-sm hover:bg-slate-50"><div className="flex justify-between"><span className="font-semibold">{c.name}</span><span><strong>{money(c.total)}</strong> <span className="text-xs text-slate-400">{share}%</span></span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-amber-400" style={{ width: `${share}%` }} /></div></button></li>
                  );
                })}</ul>
              )}
            </section>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Recent title="Recent sales" sub="Latest recorded sales" tone="blue" icon={ShoppingBag} onAll={() => goTo("Sales")}
              rows={cur.recent_sales.map((s) => ({ id: s.id, title: s.description, meta: dateLabel(s.sale_date), amount: Number(s.amount), badge: <StatusBadge status={s.payment_status} saleDate={s.sale_date} /> }))} />
            <Recent title="Recent expenses" sub="Latest recorded costs" tone="rose" icon={Wallet} onAll={() => goTo("Expenses")}
              rows={cur.recent_expenses.map((e) => ({ id: e.id, title: e.description, meta: `${dateLabel(e.expense_date)} · ${e.category}`, amount: Number(e.amount) }))} />
          </div>
        </div>
      ) : null}
    </>
  );
}

const TONES = {
  emerald: ["bg-emerald-50", "text-emerald-600"], violet: ["bg-violet-50", "text-violet-600"], amber: ["bg-amber-50", "text-amber-600"],
  rose: ["bg-rose-50", "text-rose-600"], blue: ["bg-blue-50", "text-blue-600"],
} as const;

function Kpi({ label, value, note, icon: Icon, tone, change, lowerIsBetter, onOpen, openLabel }: {
  onOpen?: () => void; openLabel?: string;
  label: string; value: string; note: string; icon: LucideIcon; tone: keyof typeof TONES; change?: number | null; lowerIsBetter?: boolean;
}) {
  const [bg, fg] = TONES[tone];
  const good = change == null ? null : lowerIsBetter ? change <= 0 : change >= 0;
  const body = (
    <>
      <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-500">{label}</span><span className={`rounded-xl p-2 ${bg} ${fg}`}><Icon size={18} /></span></div>
      <div className="mt-4 flex items-baseline gap-2">
        <span className="text-2xl font-extrabold tracking-tight">{value}</span>
        {change != null && <span className={`text-xs font-bold ${good ? "text-emerald-600" : "text-rose-600"}`} title="Change versus the previous period">{change > 0 ? "+" : ""}{change}%</span>}
      </div>
      <div className="mt-2 text-xs text-slate-400">{note}</div>
    </>
  );
  return onOpen
    ? <button type="button" onClick={onOpen} aria-label={`${label}: ${openLabel}`} title={openLabel} className="card block w-full p-5 text-left transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-400">{body}</button>
    : <div className="card p-5">{body}</div>;
}

function Recent({ title, sub, tone, icon: Icon, rows, onAll }: {
  title: string; sub: string; tone: "blue" | "rose"; icon: LucideIcon; onAll: () => void;
  rows: { id: string; title: string; meta: string; amount: number; badge?: React.ReactNode }[];
}) {
  const cls = tone === "blue" ? "bg-blue-50 text-blue-600" : "bg-rose-50 text-rose-600";
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 p-5">
        <div><h2 className="font-bold">{title}</h2><p className="mt-1 text-xs text-slate-400">{sub}</p></div>
        <button className="text-xs font-bold text-blue-600" onClick={onAll}>View all</button>
      </div>
      {rows.length === 0 ? <EmptyState icon={Icon} title="Nothing recorded yet" text="Entries you add will appear here." /> : (
        <div className="divide-y divide-slate-100">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3"><div className={`rounded-xl p-2.5 ${cls}`}><Icon size={16} /></div>
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{r.title}</p><p className="mt-1 text-xs text-slate-400">{r.meta}</p></div></div>
              <div className="flex shrink-0 items-center gap-3">{r.badge}<span className="text-sm font-bold text-slate-800">{money(r.amount)}</span></div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
