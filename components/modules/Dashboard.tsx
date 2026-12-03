"use client";

import { DatePicker } from "../DatePicker";
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowDownLeft, ArrowDownRight, Check, TrendingDown, TrendingUp } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { DEMO_SALE_LINES, DEMO_STOCK } from "@/lib/demo-data";
import { fetchProjectsOverview, fetchStaffPerformance, useInsight, type ProjectsOverview } from "@/lib/insights";
import { accuracyLabel, hasProjection, RUNNING_OUT_DAYS, demoForecast, demoStockRunout, fetchForecast, fetchStockRunout, forecastWait,
         type Forecast, type StockItem, type StockRunout } from "@/lib/analytics";
import { hasModule } from "@/lib/modules";
import { dishCost, foodCostBand } from "@/lib/menu";
import { isTracked, qty, restockState, restockSummary, stockOf, summarizeStock } from "@/lib/inventory";
import { PRESET_LABEL, costCoverageNote, pctChange, previousRange, rangeFor, type DashboardSummary, type Preset, type NavFilter } from "@/lib/dashboard";
import { dateLabel, dayKey, money, moneyShort, qtyUnit, round2 } from "@/lib/format";
import { EmptyState, ErrorState, Modal, SkeletonRows, State } from "../ui";
import { BarRow, Card, CategoryShare, Headline, MiniRow, Quiet, Rows, Tile } from "../overview/OverviewParts";
import { PayState } from "./Sales";
import { GetStartedCard } from "../GetStartedCard";
import { tooltipStyle, useThemeColors } from "@/lib/useThemeColors";
import { dayLabel, localDate, staffPerformance, timeLabel } from "@/lib/services";
import { projectStats, PROJECT_STATUS } from "@/lib/projects";

/** "Nov 30": recent rows are narrow, and the year is always this one or last. */
const shortDay = (k: string) => fmtDay(k, "day");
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

  // Small cards under the Sales row. Module cards first (they carry something to act on), then the three every business has.
  const smallCards = [inventoryOn && "stock", menuOn && costs && "menu", servicesOn && "appointments", projectsOn && "projects", "sellers", "categories", "recent"].filter(Boolean) as string[];
  // Up to five sit in one row; more wrap into two even rows rather than leaving one card alone on the last.
  const cardCols = smallCards.length <= 5 ? smallCards.length : Math.ceil(smallCards.length / 2);
  // Recent activity is always last; it stretches over any empty slots in its row instead of leaving a hole.
  const lastSpan = cardCols - ((smallCards.length - 1) % cardCols);

  return (
    <>
      <GetStartedCard goTo={(section) => goTo(section)} />
      {/* One slim row: the page title, the period being shown, and the picker. The greeting moved out (owner, 2 Dec 2026). */}
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-3xl font-bold text-ink">Overview</h1>
        {rangeValid && prev && <p className="order-last basis-full text-sm text-slate-500 lg:order-none lg:basis-auto">{dateLabel(range.from)} to {dateLabel(range.to)}, compared with {dateLabel(prev.from)} to {dateLabel(prev.to)}</p>}
        <div className="flex flex-wrap items-center gap-3 lg:ml-auto">
          <label className="flex items-center gap-2 text-sm font-semibold">Period
            <select className="field w-44 font-normal" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label className="flex items-center gap-2 text-sm font-semibold">From<DatePicker value={customFrom} onChange={(v) => setCustomFrom(v)} max={customTo || undefined} label="From date" /></label>
              <label className="flex items-center gap-2 text-sm font-semibold">To<DatePicker value={customTo} onChange={(v) => setCustomTo(v)} min={customFrom || undefined} label="To date" /></label>
            </>
          )}
        </div>
      </div>

      {!rangeValid ? (
        <div className="card"><EmptyState icon={Activity} title="Choose a date range" text="Pick both a start and an end date for your custom range." /></div>
      ) : loading && !data ? (
        <div role="status" aria-label="Loading your overview" className="space-y-3">
          <div className="grid gap-3 xl:h-[284px] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <span className="skel h-[284px] rounded-2xl" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-2">{Array.from({ length: 6 }, (_, i) => <span key={i} className="skel h-[80px] rounded-2xl" />)}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <span key={i} className="skel h-[184px] rounded-2xl" />)}</div>
        </div>
      ) : error ? (
        <div className="card"><ErrorState message={error} onRetry={load} /></div>
      ) : cur && pv ? (() => {
        const showProfit = costs && !cur.costs_hidden;
        const partialCosts = showProfit && cur.gross_profit.coverage_pct != null && (cur.gross_profit.coverage_pct < 99.95 || cur.gross_profit.missing_cost_items > 0);
        const f = forecast.data;
        const tiles: React.ReactNode[] = [
          <Tile key="cash" label="Cash received" amount={money(cur.cash_received)} onOpen={() => goTo("Sales", { from: range.from, to: range.to })} hint="Payments collected in this period">
            <Change value={pctChange(cur.cash_received, pv.cash_received)} fallback="Payments collected" />
          </Tile>,
          <Tile key="owed" label="Customers owe you" amount={money(cur.outstanding.total)} onOpen={() => goTo("Reports", { tab: "receivables" })} hint="Balances as of today, whatever the period">
            {cur.outstanding.total > 0.004
              ? <State tone="pos" icon={ArrowDownLeft}>{`${cur.outstanding.count.toLocaleString("en-PH")} unpaid sale${cur.outstanding.count === 1 ? "" : "s"}`}</State>
              : <State tone="muted" icon={Check}>All paid</State>}
          </Tile>,
          <Tile key="exp" label="Expenses" amount={money(cur.expenses.total)} onOpen={() => goTo("Expenses", { from: range.from, to: range.to })} hint={`${cur.expenses.count.toLocaleString("en-PH")} expense${cur.expenses.count === 1 ? "" : "s"} in this period`}>
            <Change value={pctChange(cur.expenses.total, pv.expenses.total)} lowerIsBetter fallback={`${cur.expenses.count.toLocaleString("en-PH")} expense${cur.expenses.count === 1 ? "" : "s"}`} />
          </Tile>,
        ];
        if (showProfit) tiles.push(
          <Tile key="gross" label="Gross profit" amount={money(cur.gross_profit.profit)} onOpen={() => goTo("Reports", { tab: "profit", ...range })}
                hint={partialCosts ? costCoverageNote(cur.gross_profit.coverage_pct, cur.gross_profit.missing_cost_items) : `Sales minus cost of goods (${money(cur.gross_profit.cogs)})`}>
            {partialCosts ? <State tone="warn" icon={AlertTriangle}>Some costs missing</State> : <Change value={pctChange(cur.gross_profit.profit, pv.gross_profit.profit)} fallback="Sales minus cost of goods" />}
          </Tile>,
          <Tile key="net" label="Net profit (estimate)" amount={money(cur.net_profit)} onOpen={() => goTo("Reports", { tab: "profit", ...range })} hint="Gross profit minus expenses">
            <Change value={pctChange(cur.net_profit, pv.net_profit)} fallback="Gross profit minus expenses" />
          </Tile>,
        );
        // The forecast tile (D-05: forecasts show here and on Insights). Quiet when it cannot say anything; Insights explains why.
        if (canForecast && !forecast.error) {
          const rough = f?.mode === "simple";
          tiles.push(
            <Tile key="coming" label={rough ? "Roughly, next 7 days" : "Projected, next 7 days"} onOpen={() => goTo("Insights")}
                  amount={forecast.loading ? "…" : f && f.mode !== "none" && hasProjection(f) ? money(f.total ?? 0) : "Not yet"}
                  hint={f && f.usually_within_percent != null ? `Checked against the last 4 weeks: ${accuracyLabel(f.usually_within_percent).toLowerCase()}` : "From your own sales, not a guess at your industry"}>
              <span className="text-slate-500">
                {forecast.loading ? "Working it out" : !f ? "" : f.mode === "none" ? forecastWait(f).title
                  : !hasProjection(f) ? "Not enough sales on these weekdays"
                  : rough ? `A rough figure from ${f.history_days} days`
                  : f.days_counted === f.days_asked ? "Every day has a figure" : `${f.days_counted} of ${f.days_asked} days have a figure`}
              </span>
            </Tile>,
          );
        }
        const lastWide = tiles.length % 2 === 1; // an odd tile out spans the row instead of leaving a hole

        const recent = [
          ...cur.recent_sales.map((s) => ({ key: `s${s.id}`, date: s.sale_date, title: s.description, amount: money(Number(s.amount)), detail: `Sale, ${shortDay(s.sale_date)}`,
            state: <PayState status={s.payment_status} saleDate={s.sale_date} />, open: () => goTo("Sales", { q: s.description, from: s.sale_date, to: s.sale_date }) })),
          ...cur.recent_expenses.map((e) => ({ key: `e${e.id}`, date: e.expense_date, title: e.description, amount: money(Number(e.amount)), detail: `Expense, ${shortDay(e.expense_date)}`,
            state: null, open: () => goTo("Expenses", { q: e.description, from: e.expense_date, to: e.expense_date }) })),
        ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
        const topMax = Math.max(0, ...cur.top_items.map((t) => t.revenue));

        return (
          <div className={`space-y-3 ${loading ? "opacity-60 transition-opacity" : ""}`}>
            {/* Band 1: the one big card (sales and its chart), with every other money figure beside it. */}
            <div className="grid gap-3 xl:h-[284px] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
              <section aria-labelledby="ov-sales" className="ov-card flex min-w-0 flex-col p-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <button type="button" onClick={() => goTo("Sales", { from: range.from, to: range.to })} className="ov-text-hit min-w-0 text-left" title="Open sales for this period">
                    <h2 id="ov-sales" className="text-sm font-semibold text-slate-500">Sales in this period</h2>
                    <span className="block text-4xl font-bold tabular">{money(cur.sales.total)}</span>
                  </button>
                  <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-0.5 sm:pt-1 sm:text-right">
                    <Change value={pctChange(cur.sales.total, pv.sales.total)} />
                    <span className="text-sm text-slate-500">{cur.sales.count.toLocaleString("en-PH")} sale{cur.sales.count === 1 ? "" : "s"}</span>
                  </div>
                </div>
                {!hasAnyData ? (
                  <div className="mt-3 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
                    <TrendingUp size={22} strokeWidth={1.75} className="mb-1.5 text-slate-400" aria-hidden />
                    <p className="text-sm font-semibold">Nothing recorded in this period</p>
                    <p className="mt-0.5 text-xs text-slate-500">Record a sale or an expense, or choose a different period.</p>
                    <button className="btn btn-primary btn-sm mt-3" onClick={() => goTo("Sales")}>Go to Sales</button>
                  </div>
                ) : (
                  <>
                    <div className="mt-2 flex items-center gap-4 text-xs text-slate-500">
                      <span className="flex items-center gap-1.5"><i aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: chart.moneyIn }} />Sales</span>
                      <span className="flex items-center gap-1.5"><i aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: chart.moneyOut }} />Expenses</span>
                      <span className="ml-auto hidden sm:inline">Tap a {cur.granularity === "month" ? "month" : "day"} to see it in detail</span>
                    </div>
                    <div className="mt-1 h-[200px] min-h-0 w-full overflow-hidden xl:h-auto xl:flex-1">
                      <ResponsiveContainer width="100%" height="100%">
                        {cur.series.length <= 1 ? (
                          <BarChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -6, right: 4, top: 6, bottom: 0 }} barCategoryGap="30%">
                            <CartesianGrid stroke={chart.grid} vertical={false} />
                            <XAxis dataKey="day" axisLine={false} tickLine={false} tick={tick} dy={6} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                            <YAxis axisLine={false} tickLine={false} tick={tick} width={58} tickFormatter={(v) => moneyShort(Number(v))} />
                            <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                            <Bar dataKey="sales" fill={chart.moneyIn} radius={[6, 6, 0, 0]} name="Sales" maxBarSize={72} />
                            <Bar dataKey="expenses" fill={chart.moneyOut} radius={[6, 6, 0, 0]} name="Expenses" maxBarSize={72} />
                          </BarChart>
                        ) : (
                          <AreaChart data={cur.series} style={{ cursor: "pointer" }} onClick={(st) => openDay(st?.activeLabel)} margin={{ left: -6, right: 4, top: 6, bottom: 0 }}>
                            <CartesianGrid stroke={chart.grid} vertical={false} />
                            <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={28} tick={tick} dy={6} tickFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                            <YAxis axisLine={false} tickLine={false} tick={tick} width={58} tickFormatter={(v) => moneyShort(Number(v))} />
                            <Tooltip {...tip} formatter={(v) => money(Number(v))} labelFormatter={(k) => fmtDay(String(k), cur.granularity)} />
                            <Area type="monotone" dataKey="sales" stroke={chart.moneyIn} strokeWidth={2.5} fill={chart.moneyIn} fillOpacity={0.08} name="Sales" />
                            <Area type="monotone" dataKey="expenses" stroke={chart.moneyOut} strokeWidth={2} fill="transparent" name="Expenses" />
                          </AreaChart>
                        )}
                      </ResponsiveContainer>
                    </div>
                  </>
                )}
              </section>
              <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-2 ${tiles.length > 4 ? "xl:grid-rows-3" : "xl:grid-rows-2"}`}>
                {tiles.map((t, i) => (lastWide && i === tiles.length - 1 ? <div key={i} className="col-span-2 grid sm:col-span-1 xl:col-span-2">{t}</div> : t))}
              </div>
            </div>

            {/* Band 2: the small cards. Each shows its figure and its two most pressing rows; "View all" opens the page. */}
            <div className="grid gap-3 sm:grid-cols-2 xl:auto-rows-[184px] xl:grid-cols-[repeat(var(--ov-cols),minmax(0,1fr))]" style={{ "--ov-cols": cardCols, "--ov-last": lastSpan } as React.CSSProperties}>
              {inventoryOn && (
                <Card id="ov-stock" title="Stock" onOpen={() => goTo("Inventory", { status: "attention" })} openLabel="Stock: open items to restock">
                  <Headline value={costs ? money(stockSum.costValue) : `${qty(stockSum.units)} units`} onOpen={() => goTo("Inventory")}
                    state={restock.length > 0 ? <State tone="warn" icon={AlertTriangle}>{restock.length} to restock</State> : <State tone="pos" icon={Check}>All stocked</State>} />
                  {restock.length === 0 ? <Quiet>Nothing is low or running out.</Quiet> : (
                    <Rows>{restock.slice(0, 2).map(({ p, run, state }) => {
                      const out = state === "out";
                      const known = !out && run?.status === "ok" && run.days_left != null && run.days_left <= RUNNING_OUT_DAYS;
                      const detail = out ? <span className="font-semibold text-rose-600">Out of stock</span>
                        : known && run?.days_left != null ? (run.days_left === 0 ? "Runs out today" : `Runs out in ${run.days_left} ${run.days_left === 1 ? "day" : "days"}`)
                        : Number(p.reorder_level ?? 0) > 0 ? `Reorder at ${qty(Number(p.reorder_level))}` : "Running low";
                      return <MiniRow key={p.id} title={p.name} value={qtyUnit(stockOf(p), p.unit)} detail={detail} onOpen={() => goTo("Inventory", { status: "attention" })} />;
                    })}</Rows>
                  )}
                </Card>
              )}

              {menuOn && costs && (
                <Card id="ov-menu" title="Food cost" onOpen={() => goTo("Menu")} openLabel="Food cost: open the menu">
                  <Headline value={avgFood != null ? `${avgFood}%` : "Not set"} onOpen={() => goTo("Menu")}
                    state={avgFood == null ? undefined : avgFood > 40 ? <State tone="warn" icon={AlertTriangle}>High</State> : <State tone="pos" icon={Check}>Healthy</State>} />
                  {reviewDishes.length === 0 ? <Quiet>{`Every dish is at a healthy food cost (${dishes.length} dish${dishes.length === 1 ? "" : "es"}). About 30% or less is healthy.`}</Quiet> : (
                    <Rows>{reviewDishes.slice(0, 2).map(({ p, c }) => (
                      <MiniRow key={p.id} title={p.name} value={`${c.foodCostPct}%`} detail="Food cost" onOpen={() => goTo("Menu")}
                        state={foodCostBand(c.foodCostPct) === "high" ? <State tone="neg" icon={AlertTriangle}>Too high</State> : <State tone="warn" icon={AlertTriangle}>Watch</State>} />
                    ))}</Rows>
                  )}
                </Card>
              )}

              {servicesOn && (
                <Card id="ov-appts" title="Appointments" onOpen={() => goTo("Services")} openLabel="Appointments: open Services">
                  <Headline value={`${svc.today} today`} onOpen={() => goTo("Services")}
                    state={<button type="button" className="ov-text-hit truncate text-xs text-slate-500" onClick={() => goTo("Services", { tab: "performance" })} title="Top staff this month">
                      {perf.loading ? "…" : svc.top?.staff?.name ? `Top: ${svc.top.staff.name}` : ""}</button>} />
                  {svc.next.length === 0 ? <Quiet>Nothing booked. Book a customer from Services.</Quiet> : (
                    <Rows>{svc.next.slice(0, 2).map((a) => (
                      <MiniRow key={a.id} title={a.service_name} value={<span className="font-normal text-slate-600">{timeLabel(a.starts_at)}</span>} detail={dayLabel(a.starts_at)} onOpen={() => goTo("Services")} />
                    ))}</Rows>
                  )}
                </Card>
              )}

              {projectsOn && (
                <Card id="ov-projects" title="Projects" onOpen={() => goTo("Projects")} openLabel="Projects: open all projects">
                  {prjQ.loading ? <SkeletonRows rows={2} bare /> : prjQ.error ? <ErrorState message={prjQ.error} onRetry={prjQ.reload} /> : <>
                    <Headline value={money(prj.owed)} onOpen={() => goTo("Projects")}
                      state={prj.owed > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>Owed to you</State> : <State tone="muted" icon={Check}>All paid</State>} />
                    {prj.top.length === 0 ? <Quiet>No open projects. Create one in Projects.</Quiet> : (
                      <Rows>{prj.top.slice(0, 2).map(({ p, s }) => (
                        <MiniRow key={p.id} title={p.name} value={money(s.profit)} detail={`${PROJECT_STATUS[p.status]}, profit so far`} onOpen={() => goTo("Projects")}
                          state={s.profit < 0 ? <State tone="neg" icon={ArrowDownRight}>Losing money</State> : undefined} />
                      ))}</Rows>
                    )}
                  </>}
                </Card>
              )}

              <Card id="ov-sellers" title="Top sellers" onOpen={() => goTo("Reports", { tab: "sales", ...range })} openLabel="Top sellers: open the sales report">
                {cur.top_items.length === 0 ? <Quiet>No itemised sales in this period.</Quiet> : (
                  <Rows className="!mt-0">{cur.top_items.slice(0, 3).map((t) => (
                    <BarRow key={t.name} title={t.name} value={money(t.revenue)} share={topMax > 0 ? (t.revenue / topMax) * 100 : 0} color={chart.moneyIn}
                      onOpen={() => goTo("Products & Services", { q: t.name })} />
                  ))}</Rows>
                )}
              </Card>

              <Card id="ov-cats" title="Expenses by category" onOpen={() => goTo("Expenses", { from: range.from, to: range.to })} openLabel="Expenses by category: open expenses for this period">
                {cur.top_expense_categories.length === 0 ? <Quiet>No expenses in this period.</Quiet> : (
                  <CategoryShare items={cur.top_expense_categories} total={cur.expenses.total} color={chart.moneyOut} gap={chart.surface}
                    onOpen={(name) => goTo("Expenses", { ...range, cat: catId(name) })} />
                )}
              </Card>

              <Card id="ov-recent" title="Recent activity" className="xl:[grid-column:span_var(--ov-last)]" onOpen={() => goTo("Sales")} openLabel="Recent activity: open sales">
                {recent.length === 0 ? <Quiet>Sales and expenses you record will appear here.</Quiet> : (
                  <Rows className="!mt-0">{recent.map((r) => <MiniRow key={r.key} title={r.title} value={r.amount} detail={r.detail} state={r.state} onOpen={r.open} />)}</Rows>
                )}
              </Card>
            </div>

            {picked && (() => {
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
          </div>
        );
      })() : null}
    </>
  );
}

/** Change versus the previous period, in words. With nothing to compare against, it says what the figure is instead. */
function Change({ value, lowerIsBetter, fallback }: { value: number | null | undefined; lowerIsBetter?: boolean; fallback?: string }) {
  if (value == null) return fallback ? <span className="text-slate-500">{fallback}</span> : <span />;
  if (value === 0) return <State tone="muted">Same as before</State>;
  const good = lowerIsBetter ? value < 0 : value > 0;
  return <State tone={good ? "pos" : "neg"} icon={value > 0 ? TrendingUp : TrendingDown}>{`${value > 0 ? "Up" : "Down"} ${Math.abs(value)}%`}</State>;
}
