"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowDownLeft, ArrowDownRight, Check, Info, ShoppingBag, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { DEMO_SALE_LINES, DEMO_STOCK } from "@/lib/demo-data";
import { fetchProjectsOverview, fetchStaffPerformance, useInsight, type ProjectsOverview } from "@/lib/insights";
import { accuracyLabel, hasProjection, rateLabel, RUNNING_OUT_DAYS, demoForecast, demoStockRunout, fetchForecast, fetchStockRunout, forecastWait,
         type Forecast, type StockItem, type StockRunout } from "@/lib/analytics";
import { hasModule } from "@/lib/modules";
import { dishCost, foodCostBand } from "@/lib/menu";
import { isTracked, qty, restockState, restockSummary, stockOf, summarizeStock } from "@/lib/inventory";
import { PRESET_LABEL, costCoverageNote, pctChange, previousRange, rangeFor, type DashboardSummary, type Preset, type NavFilter } from "@/lib/dashboard";
import { dateLabel, dayKey, money, moneyShort, qtyUnit, round2 } from "@/lib/format";
import { EmptyState, ErrorState, Modal, NotEnoughYet, SkeletonRows, SkeletonStats, State, StatList } from "../ui";
import { PayState } from "./Sales";
import { GetStartedCard } from "../GetStartedCard";
import { tooltipStyle, useThemeColors } from "@/lib/useThemeColors";
import { dayLabel, localDate, staffPerformance, timeLabel } from "@/lib/services";
import { projectStats, PROJECT_STATUS } from "@/lib/projects";

const fmtDay = (k: string, gran: "day" | "month") => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", gran === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
};

export default function Dashboard({ goTo }: { goTo: (section: string, filter?: NavFilter) => void }) {
  const { dashboard, business, sales, expenses, categories, products, recipeLines, appointments, staff, projects, saleStaff, can, isDemo } = useWorkspace();
  // Without "See cost prices and profit" (migration 027): no profit rows, no food cost, no stock value. The database also leaves those figures empty.
  const costs = can("view_costs");
  const projectsOn = hasModule(business, "projects");
  // Open projects, what is owed on them and the top 4: worked out in the database (migration 032); demo mode uses the sample rows.
  const prjQ = useInsight<ProjectsOverview>({
    enabled: projectsOn && !!business, isDemo, deps: [business?.id, projects.version, sales.version, expenses.version],
    load: () => fetchProjectsOverview(business!.id),
    demo: () => {
      const open = projects.rows.filter((p) => p.status === "active" || p.status === "planned" || p.status === "on_hold").map((p) => ({ p, s: projectStats(p, sales.rows, expenses.rows) }));
      return { openCount: open.length, owed: open.reduce((t, x) => t + x.s.outstanding, 0), top: [...open].sort((a, b) => b.s.profit - a.s.profit).slice(0, 4) };
    },
  });
  const prj = prjQ.data ?? { openCount: 0, owed: 0, top: [] };
  const servicesOn = hasModule(business, "services");
  const monthFrom = localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), todayKey = localDate(new Date());
  // Top staff this month: database total (migration 032); demo mode uses the sample rows.
  const perf = useInsight({
    enabled: servicesOn && !!business, isDemo, deps: [business?.id, monthFrom, todayKey, sales.version, staff.version],
    load: () => fetchStaffPerformance(business!.id, monthFrom, todayKey, staff.rows),
    demo: () => staffPerformance(sales.rows, staff.rows, monthFrom, todayKey, saleStaff.rows),
  });
  const svc = useMemo(() => {
    const now = new Date(), key = localDate(now);
    const open = appointments.rows.filter((a) => a.status === "booked" || a.status === "in_progress").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const month = (perf.data ?? []).filter((r) => r.staff && r.jobs > 0);
    return { today: open.filter((a) => localDate(a.starts_at) === key).length, next: open.filter((a) => new Date(a.starts_at).getTime() >= now.getTime() - 3600000).slice(0, 4), top: month[0] ?? null };
  }, [appointments.rows, perf.data]);
  const dishes = useMemo(() => products.rows.filter((p) => p.is_dish && p.is_active).map((p) => ({ p, c: dishCost(p, recipeLines.rows, products.rows) })), [products.rows, recipeLines.rows]);
  const menuOn = hasModule(business, "menu") && dishes.length > 0;
  const withPct = dishes.filter((d) => d.c.foodCostPct != null);
  const avgFood = withPct.length ? Math.round((withPct.reduce((t, d) => t + (d.c.foodCostPct ?? 0), 0) / withPct.length) * 10) / 10 : null;
  const reviewDishes = [...withPct].filter((d) => foodCostBand(d.c.foodCostPct) !== "healthy").sort((a, b) => (b.c.foodCostPct ?? 0) - (a.c.foodCostPct ?? 0)).slice(0, 4);
  const stockSum = useMemo(() => summarizeStock(products.rows), [products.rows]);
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
  // Projected sales for the Overview (decision D-05: forecasts appear here AND on the Insights tab). This Overview is
  // already behind "See all sales"; the forecast also needs "See reports", so a person without it simply sees no card
  // rather than an error.
  const canForecast = can("view_reports") && can("view_all_sales");
  const forecast = useInsight<Forecast>({
    enabled: !!business?.id && canForecast,
    isDemo,
    demo: () => demoForecast(sales.rows, 7),
    load: () => fetchForecast(business!.id, 7),
    deps: [business?.id, canForecast],
  });

  // Run-out figures for the Stock card (brief step 2). Quantities are not a report, so this needs no "See reports" - only the
  // inventory module, matching what the database asks for in migration 037.
  const stockOn = hasModule(business, "inventory");
  const stockSoon = useInsight<StockRunout>({
    enabled: !!business?.id && stockOn,
    isDemo,
    // Same source as the Insights card, so the two can never disagree about an item.
    demo: () => DEMO_STOCK ?? demoStockRunout(products.rows, sales.rows, undefined, DEMO_SALE_LINES, recipeLines.rows),
    load: () => fetchStockRunout(business!.id, 50),
    deps: [business?.id, stockOn],
  });

  // One Stock card (UI review, 21 Nov 2026): items that are out, under their reorder level, OR run out within a week
  // by the run-out figures. Before, a second "Running out soon" card could call the same item "Running out" while
  // this one called it "Running low", or warn about an item this card said was fine.
  // The same rule as the Inventory screen (restockState in lib/inventory.ts), so both show the same count.
  const restock = useMemo(() => {
    const { byId } = restockSummary(products.rows, stockSoon.data?.items);
    const days = (run?: StockItem) => (run?.status === "ok" && run.days_left != null ? run.days_left : Infinity);
    return products.rows.filter((p) => isTracked(p) && p.is_active)
      .map((p) => ({ p, run: byId.get(p.id), state: restockState(p, byId.get(p.id)) }))
      .filter((x) => x.state !== null)
      .sort((a, b) => Number(b.state === "out") - Number(a.state === "out") || days(a.run) - days(b.run)
        || stockOf(a.p) - stockOf(b.p) || a.p.name.localeCompare(b.p.name));
  }, [products.rows, stockSoon.data]);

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

  const chart = useThemeColors();
  const tip = tooltipStyle(chart);
  const tick = { fill: chart.tick, fontSize: 13 };

  return (
    <>
      <GetStartedCard goTo={(section) => goTo(section)} />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm font-semibold">Period
            <select className="field mt-1.5 w-52 font-normal" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label className="block text-sm font-semibold">From<DatePicker value={customFrom} onChange={(v) => setCustomFrom(v)} max={customTo || undefined} label="From date" className="mt-1.5" /></label>
              <label className="block text-sm font-semibold">To<DatePicker value={customTo} onChange={(v) => setCustomTo(v)} min={customFrom || undefined} label="To date" className="mt-1.5" /></label>
            </>
          )}
        </div>
        {rangeValid && prev && <p className="text-sm text-slate-500">{dateLabel(range.from)} to {dateLabel(range.to)}, compared with {dateLabel(prev.from)} to {dateLabel(prev.to)}</p>}
      </div>

      {!rangeValid ? (
        <div className="card"><EmptyState icon={Activity} title="Choose a date range" text="Pick both a start and an end date for your custom range." /></div>
      ) : loading && !data ? (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" role="status" aria-label="Loading your overview">
          <SkeletonStats rows={5} label="Loading your overview" />
          <div className="space-y-8">
            <div><span className="skel mb-3 h-6 w-32" /><SkeletonRows rows={3} /></div>
            <div><span className="skel mb-3 h-6 w-40" /><SkeletonRows rows={3} /></div>
          </div>
        </div>
      ) : error ? (
        <div className="card"><ErrorState message={error} onRetry={load} /></div>
      ) : cur && pv ? (
        <div className={`grid gap-x-8 gap-y-8 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] ${loading ? "opacity-60 transition-opacity" : ""}`}>
          <div className="min-w-0 space-y-8">
            {/* The one headline amount, then every other balance in one list. */}
            <section aria-labelledby="ov-sales">
              <button type="button" onClick={() => goTo("Sales", { from: range.from, to: range.to })} className="group block text-left" title="Open sales for this period">
                <h2 id="ov-sales" className="text-base text-slate-500">Sales in this period</h2>
                <div className="mt-1 text-4xl font-bold tabular group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">{money(cur.sales.total)}</div>
              </button>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 [&>span:empty]:hidden">
                <Change value={pctChange(cur.sales.total, pv.sales.total)} />
                <span className="text-sm text-slate-500">{cur.sales.count} sale{cur.sales.count === 1 ? "" : "s"}</span>
              </div>
              <div className="list mt-5">
                <BalanceRow title="Cash received" amount={money(cur.cash_received)} detail="Payments collected in this period" onOpen={() => goTo("Sales", { from: range.from, to: range.to })}
                  state={<Change value={pctChange(cur.cash_received, pv.cash_received)} />} />
                <BalanceRow title="Customers owe you" amount={money(cur.outstanding.total)} detail={cur.outstanding.count ? `${cur.outstanding.count} sale${cur.outstanding.count === 1 ? "" : "s"} with a balance, as of today` : "Nothing owed as of today"} onOpen={() => goTo("Reports", { tab: "receivables" })}
                  state={cur.outstanding.total > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>Coming in</State> : <State tone="muted" icon={Check}>All paid</State>} />
                <BalanceRow title="Expenses" amount={money(cur.expenses.total)} detail={`${cur.expenses.count} expense${cur.expenses.count === 1 ? "" : "s"} in this period`} onOpen={() => goTo("Expenses", { from: range.from, to: range.to })}
                  state={<Change value={pctChange(cur.expenses.total, pv.expenses.total)} lowerIsBetter />} />
                {costs && !cur.costs_hidden && <>
                <BalanceRow title="Gross profit" amount={money(cur.gross_profit.profit)} detail={`Sales minus cost of goods (${money(cur.gross_profit.cogs)})`} onOpen={() => goTo("Reports", { tab: "profit", ...range })}
                  state={<Change value={pctChange(cur.gross_profit.profit, pv.gross_profit.profit)} />} />
                <BalanceRow title="Net profit (estimate)" amount={money(cur.net_profit)} detail="Gross profit minus expenses" onOpen={() => goTo("Reports", { tab: "profit", ...range })}
                  state={<Change value={pctChange(cur.net_profit, pv.net_profit)} />} />
                </>}
              </div>
              {costs && !cur.costs_hidden && cur.gross_profit.coverage_pct != null && (cur.gross_profit.coverage_pct < 99.95 || cur.gross_profit.missing_cost_items > 0) && (
                <p className="mt-3 flex items-start gap-2 text-sm text-slate-600"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                  <span>{costCoverageNote(cur.gross_profit.coverage_pct, cur.gross_profit.missing_cost_items)}</span>
                </p>
              )}
            </section>

            {!hasAnyData && (
              <div className="card"><EmptyState icon={TrendingUp} title="Nothing recorded in this period" text="Record a sale or an expense, or choose a different period." action={<button className="btn btn-primary" onClick={() => goTo("Sales")}>Go to Sales</button>} /></div>
            )}

            <Section title={`Sales and expenses ${cur.granularity === "month" ? "by month" : "by day"}`} note={`Tap a point to see that ${cur.granularity === "month" ? "month" : "day"} in detail.`}>
              <div className="card p-4 sm:p-5">
                <div className="mb-3 flex gap-5 text-sm text-slate-600">
                  <span className="flex items-center gap-2"><i aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: chart.moneyIn }} />Sales</span>
                  <span className="flex items-center gap-2"><i aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: chart.moneyOut }} />Expenses</span>
                </div>
                <div className="h-[260px] w-full">
                  {cur.series.length <= 1 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -6, right: 4, top: 8, bottom: 0 }} barCategoryGap="30%">
                        <CartesianGrid stroke={chart.grid} vertical={false} />
                        <XAxis dataKey="day" axisLine={false} tickLine={false} tick={tick} dy={8} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                        <YAxis axisLine={false} tickLine={false} tick={tick} width={64} tickFormatter={(v) => moneyShort(Number(v))} />
                        <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                        <Bar dataKey="sales" fill={chart.moneyIn} radius={[6, 6, 0, 0]} name="Sales" maxBarSize={72} />
                        <Bar dataKey="expenses" fill={chart.moneyOut} radius={[6, 6, 0, 0]} name="Expenses" maxBarSize={72} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -6, right: 4, top: 8, bottom: 0 }}>
                        <CartesianGrid stroke={chart.grid} vertical={false} />
                        <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={28} tick={tick} dy={8} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                        <YAxis axisLine={false} tickLine={false} tick={tick} width={64} tickFormatter={(v) => moneyShort(Number(v))} />
                        <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                        <Area type="monotone" dataKey="sales" stroke={chart.moneyIn} strokeWidth={2.5} fill={chart.moneyIn} fillOpacity={0.08} name="Sales" />
                        <Area type="monotone" dataKey="expenses" stroke={chart.moneyOut} strokeWidth={2} fill="transparent" name="Expenses" />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </Section>
            {picked && cur && (() => {
              const pt = cur.series.find((x) => x.day === picked);
              const r = pickedRange(picked);
              const label = fmtDay(picked, cur.granularity);
              return (
                <Modal title={label} subtitle={cur.granularity === "month" ? "Totals for the month" : "Totals for the day"} onClose={() => setPicked(null)}>
                  <div className="list">
                    <div className="row"><span className="row-title">Sales</span><span className="row-amount text-xl">{money(pt?.sales ?? 0)}</span></div>
                    <div className="row"><span className="row-title">Expenses</span><span className="row-amount text-xl">{money(pt?.expenses ?? 0)}</span></div>
                  </div>
                  <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                    <button className="btn btn-primary flex-1" onClick={() => { setPicked(null); goTo("Sales", r); }}>View sales</button>
                    <button className="btn btn-light flex-1" onClick={() => { setPicked(null); goTo("Expenses", r); }}>View expenses</button>
                  </div>
                </Modal>
              );
            })()}

            {canForecast && (() => {
              const f = forecast.data;
              // Migration 039: a shop under 4 weeks old gets a figure too, but a weaker one. The Overview is a glance
              // surface, so the warning is in the labels themselves - nobody reads a footnote here.
              const rough = f?.mode === "simple";
              return (
              <Section title="What is coming" note="From your own sales, not a guess at your industry"
                       action={<button className="link" onClick={() => goTo("Insights")}>View all</button>}>
                {forecast.loading ? <div className="card p-4 sm:p-5"><SkeletonStats rows={2} label="Loading the forecast" /></div>
                  : forecast.error ? null /* the Insights tab explains it properly; the Overview stays quiet */
                  : !f ? null
                  : f.mode === "none" ? (
                    <div className="card p-4 sm:p-5">
                      <NotEnoughYet {...forecastWait(f)} compact />
                      {/* Day three of a new shop: this one line is the only thing here it can actually use. */}
                      {f.so_far && f.so_far.days_traded > 0 && (
                        <p className="mt-3 text-sm text-slate-500">
                          So far: <span className="font-semibold text-ink tabular">{money(f.so_far.total)}</span> over{" "}
                          {f.so_far.days_counted} {f.so_far.days_counted === 1 ? "day" : "days"}.
                        </p>
                      )}
                    </div>
                  ) : !hasProjection(f) ? (
                    // No coming day has a real figure: PHP 0.00 here would read as "you will sell nothing" (UI review).
                    <>
                      <div className="card p-4 sm:p-5">
                        <NotEnoughYet compact title="Not enough to project yet"
                          detail="None of the next 7 days has sold often enough on its weekday to give a figure." />
                      </div>
                      <StatList className="mt-3" items={[{ label: "This month so far", value: money(f.month_actual_so_far ?? 0), note: "Actual sales, today included" }]} />
                    </>
                  ) : (
                    <>
                      <StatList items={[
                        { label: rough ? "Roughly, next 7 days" : "Projected, next 7 days", value: money(f.total ?? 0),
                          note: rough ? `A rough figure from ${f.history_days} days of sales`
                            : f.days_counted === f.days_asked ? "Every day has a figure"
                            : `${f.days_counted} of ${f.days_asked} days have a figure` },
                        { label: rough ? "This month, rough" : "This month", value: money(f.month_total ?? 0),
                          note: `${money(f.month_actual_so_far ?? 0)} so far, ${money(f.month_projected_rest ?? 0)} still to come` },
                      ]} />
                      {rough && (f.weekday_in_days ?? 0) > 0 && (
                        <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
                          <Info size={16} strokeWidth={1.75} className="mt-px shrink-0" aria-hidden />
                          <span>Every day is treated the same for now. Day-by-day patterns start in about{" "}
                          {f.weekday_in_days} {f.weekday_in_days === 1 ? "day" : "days"}.</span>
                        </p>
                      )}
                      {f.usually_within_percent != null && (
                        <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
                          <Info size={16} strokeWidth={1.75} className="mt-px shrink-0" aria-hidden />
                          <span>Checked against the last 4 weeks: {accuracyLabel(f.usually_within_percent).toLowerCase()}.</span>
                        </p>
                      )}
                    </>
                  )}
              </Section>
              );
            })()}

            <Section title="Recent sales" action={<button className="link" onClick={() => goTo("Sales")}>View all</button>}>
              {cur.recent_sales.length === 0 ? <div className="card"><EmptyState icon={ShoppingBag} title="No sales yet" text="Sales you record will appear here." /></div> : (
                <div className="list">{cur.recent_sales.map((s) => (
                  <div key={s.id} className="row"><span className="row-title line-clamp-2" title={s.description}>{s.description}</span><span className="row-amount">{money(Number(s.amount))}</span>
                    <span className="row-detail">{dateLabel(s.sale_date)}</span><PayState status={s.payment_status} saleDate={s.sale_date} /></div>
                ))}</div>
              )}
            </Section>

            <Section title="Recent expenses" action={<button className="link" onClick={() => goTo("Expenses")}>View all</button>}>
              {cur.recent_expenses.length === 0 ? <div className="card"><EmptyState icon={Wallet} title="No expenses yet" text="Expenses you record will appear here." /></div> : (
                <div className="list">{cur.recent_expenses.map((e) => (
                  <div key={e.id} className="row"><span className="row-title line-clamp-2" title={e.description}>{e.description}</span><span className="row-amount">{money(Number(e.amount))}</span>
                    <span className="row-detail">{dateLabel(e.expense_date)}, {e.category}</span><span /></div>
                ))}</div>
              )}
            </Section>
          </div>

          <div className="min-w-0 space-y-8">
            {projectsOn && (
              <Section title="Projects" action={<button className="link" onClick={() => goTo("Projects")}>View all</button>}>
                {prjQ.loading ? <SkeletonRows rows={3} /> : prjQ.error ? <ErrorState message={prjQ.error} onRetry={prjQ.reload} /> :
                <div className="list">
                  <BalanceRow title="Owed on projects" amount={money(prj.owed)} detail={`${prj.openCount} open project${prj.openCount === 1 ? "" : "s"}, billed but not yet paid`} onOpen={() => goTo("Projects")}
                    state={prj.owed > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>Coming in</State> : <State tone="muted" icon={Check}>All paid</State>} />
                  {prj.top.map(({ p, s }) => (
                    <div key={p.id} className="row"><span className="row-title line-clamp-2" title={p.name}>{p.name}</span><span className="row-amount">{money(s.profit)}</span>
                      <span className="row-detail">{PROJECT_STATUS[p.status]}, profit so far</span>{s.profit < 0 ? <State tone="neg" icon={ArrowDownRight}>Losing money</State> : <span />}</div>
                  ))}
                  {prj.top.length === 0 && <p className="px-4 py-3.5 text-base text-slate-500">No open projects. Create one in Projects.</p>}
                </div>}
              </Section>
            )}

            {servicesOn && (
              <Section title="Appointments" action={<button className="link" onClick={() => goTo("Services")}>View all</button>}>
                <div className="list">
                  <BalanceRow title="Today" amount={String(svc.today)} detail="Booked or in progress" onOpen={() => goTo("Services")} />
                  <BalanceRow title="Top staff this month" amount={perf.loading ? "…" : perf.error ? "Could not load" : svc.top?.staff?.name ?? "None yet"} detail={svc.top ? `${money(svc.top.revenue)} from ${svc.top.jobs} job${svc.top.jobs === 1 ? "" : "s"}` : "Assign staff to sales or appointments to see this"} onOpen={() => goTo("Services", { tab: "performance" })} />
                  {svc.next.map((a) => (
                    <div key={a.id} className="row"><span className="row-title line-clamp-2" title={a.service_name}>{a.service_name}</span><span className="row-amount font-normal text-slate-600">{timeLabel(a.starts_at)}</span>
                      <span className="row-detail">{dayLabel(a.starts_at)}</span><span /></div>
                  ))}
                  {svc.next.length === 0 && <p className="px-4 py-3.5 text-base text-slate-500">Nothing booked. Book a customer from Services.</p>}
                </div>
              </Section>
            )}

            {menuOn && costs && (
              <Section title="Menu" action={<button className="link" onClick={() => goTo("Menu")}>View menu</button>}>
                <div className="list">
                  <BalanceRow title="Average food cost" amount={avgFood != null ? `${avgFood}%` : "Not set"} detail={`${dishes.length} dish${dishes.length === 1 ? "" : "es"}. About 30% or less is healthy.`} onOpen={() => goTo("Menu")}
                    state={avgFood == null ? undefined : avgFood > 40 ? <State tone="warn" icon={AlertTriangle}>High</State> : <State tone="pos" icon={Check}>Healthy</State>} />
                  {reviewDishes.map(({ p, c }) => (
                    <div key={p.id} className="row"><span className="row-title line-clamp-2" title={p.name}>{p.name}</span><span className="row-amount">{c.foodCostPct}%</span>
                      <span className="row-detail">Food cost</span>{foodCostBand(c.foodCostPct) === "high" ? <State tone="neg" icon={AlertTriangle}>Too high</State> : <State tone="warn" icon={AlertTriangle}>Watch</State>}</div>
                  ))}
                  {reviewDishes.length === 0 && <p className="px-4 py-3.5 text-base text-slate-500">Every dish has a healthy food cost.</p>}
                </div>
              </Section>
            )}

            {inventoryOn && (
              <Section title="Stock" action={<button className="link" onClick={() => goTo("Inventory", { status: "attention" })}>View all</button>}>
                <div className="list">
                  <BalanceRow title={costs ? "Stock value" : "Units in stock"} amount={costs ? money(stockSum.costValue) : qty(stockSum.units)} detail={costs ? `${qty(stockSum.units)} units at cost, ${money(stockSum.retailValue)} at selling price` : "Products you track"} onOpen={() => goTo("Inventory")}
                    state={restock.length > 0 ? <State tone="warn" icon={AlertTriangle}>{restock.length} to restock</State> : <State tone="pos" icon={Check}>All stocked</State>} />
                  {restock.slice(0, 5).map(({ p, run, state }) => {
                    const out = state === "out";
                    const reorder = Number(p.reorder_level ?? 0) > 0 ? `reorder at ${qty(Number(p.reorder_level))}` : null;
                    const known = !out && run?.status === "ok" && run.days_left != null && run.days_left <= RUNNING_OUT_DAYS;
                    const when = known && run?.days_left != null
                      ? (run.days_left === 0 ? "runs out today" : `runs out in ${run.days_left} ${run.days_left === 1 ? "day" : "days"}`)
                      : out && run?.daily_use ? `was selling ${rateLabel(run.daily_use, p.unit)}` : null;
                    const detail = [when, reorder].filter(Boolean).join(", ");
                    return (
                      <div key={p.id} className="row"><span className="row-title line-clamp-2" title={p.name}>{p.name}</span><span className="row-amount">{qtyUnit(stockOf(p), p.unit)}</span>
                        <span className="row-detail">{detail ? detail.charAt(0).toUpperCase() + detail.slice(1) : "Tracked item"}</span>
                        {out ? <State tone="neg" icon={AlertTriangle}>Out of stock</State>
                          : state === "soon" ? <State tone="warn" icon={AlertTriangle}>Running out</State>
                          : <State tone="warn" icon={AlertTriangle}>Running low</State>}</div>
                    );
                  })}
                  {restock.length > 5 && (
                    <button type="button" className="row" onClick={() => goTo("Inventory", { status: "attention" })}>
                      <span className="row-title text-slate-500">and {restock.length - 5} more to restock</span><span /><span /><span />
                    </button>
                  )}
                </div>
              </Section>
            )}

            <Section title="Top sellers" note="Highest revenue items in this period">
              {cur.top_items.length === 0 ? <p className="text-base text-slate-500">No itemised sales in this period.</p> : (
                <div className="list">{cur.top_items.map((t) => (
                  <button key={t.name} type="button" className="row" onClick={() => goTo("Products & Services", { q: t.name })}>
                    <span className="row-title line-clamp-2" title={t.name}>{t.name}</span><span className="row-amount">{money(t.revenue)}</span>
                    <span className="row-detail">{Number(t.quantity)} sold</span><span />
                  </button>
                ))}</div>
              )}
            </Section>

            <Section title="Biggest expense categories" note="Share of expenses in this period">
              {cur.top_expense_categories.length === 0 ? <p className="text-base text-slate-500">No expenses in this period.</p> : (
                <div className="list">{cur.top_expense_categories.map((c) => {
                  const share = cur.expenses.total > 0 ? Math.round((c.total / cur.expenses.total) * 100) : 0;
                  return (
                    <button key={c.name} type="button" className="row" onClick={() => goTo("Expenses", { ...range, cat: catId(c.name) })}>
                      <span className="row-title line-clamp-2" title={c.name}>{c.name}</span><span className="row-amount">{money(c.total)}</span>
                      <span className="col-span-2 mt-1.5 flex items-center gap-3">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-500" style={{ width: `${share}%` }} /></span>
                        <span className="w-10 text-right text-sm text-slate-500 tabular">{share}%</span>
                      </span>
                    </button>
                  );
                })}</div>
              )}
            </Section>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Section({ title, note, action, children }: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0"><h2 className="text-lg font-semibold">{title}</h2>{note && <p className="mt-0.5 text-sm text-slate-500">{note}</p>}</div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** One balance: a plain-words title, the amount, a detail line and a state. The whole row opens the list behind the number. */
function BalanceRow({ title, amount, detail, state, onOpen }: { title: string; amount: string; detail: string; state?: React.ReactNode; onOpen?: () => void }) {
  const body = <><span className="row-title">{title}</span><span className="row-amount text-xl font-bold">{amount}</span><span className="row-detail">{detail}</span>{state ?? <span />}</>;
  return onOpen ? <button type="button" className="row" onClick={onOpen}>{body}</button> : <div className="row">{body}</div>;
}

/** Change versus the previous period, in words. */
function Change({ value, lowerIsBetter }: { value: number | null | undefined; lowerIsBetter?: boolean }) {
  if (value == null) return <span />; // nothing to compare with
  if (value === 0) return <State tone="muted">Same as before</State>;
  const good = lowerIsBetter ? value < 0 : value > 0;
  return <State tone={good ? "pos" : "neg"} icon={value > 0 ? TrendingUp : TrendingDown}>{`${value > 0 ? "Up" : "Down"} ${Math.abs(value)}%`}</State>;
}
