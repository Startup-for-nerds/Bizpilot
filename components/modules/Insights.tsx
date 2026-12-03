"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Boxes, CalendarX, Info, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { DEMO_MOVERS, DEMO_SALE_LINES, DEMO_STOCK } from "@/lib/demo-data";
import { useInsight } from "@/lib/insights";
import {
  accuracyLabel, basedOnLabel, basisLabel, demoForecast, demoMovers, demoStockRunout, fetchForecast, fetchMovers,
  fetchStockRunout, forecastWait, hasProjection, listOr, moverDetail, MOVER_WORDS, simpleCaveat, trimQty,
  weekdayName, type Forecast, type Movers, type SoFar, type StockRunout,
} from "@/lib/analytics";
import { dateLabel, money, moneyShort, qtyUnit } from "@/lib/format";
import { hasModule } from "@/lib/modules";
import { tooltipStyle, useThemeColors } from "@/lib/useThemeColors";
import { Badge, ErrorState, NotEnoughYet, SkeletonStats, StatList, type Stat } from "../ui";
import { StockRow } from "../StockRow";

/**
 * Insights — Stage 2 analytics (migrations 033, 034, 037 and 039 to 042).
 *
 * Two rules run through every line of this screen:
 *
 *  1. A number never looks more certain than it is. Every figure says what it is based on, and where the database
 *     declines to answer, the screen says why in plain words instead of leaving a blank - or showing ₱0.00, which
 *     reads as "you will sell nothing" (UI review, 21 Nov 2026).
 *  2. "No number" has several meanings and they are never shown alike. A shop that is closed on Sundays takes
 *     nothing on Sundays — that is knowledge, and it reads differently from "only sold on one of six Wednesdays",
 *     which is a warning, and from "this item is new", which will fix itself with time.
 *
 * Layout follows Design_System.md §4.3: one headline amount, then the other figures as a StatList - never a grid of
 * boxes, which also overlapped at tablet width once amounts reached the millions.
 *
 * Simple mode (under 4 weeks) says "Roughly" in the headline label, puts its caveat directly under the figure, and
 * draws no chart: fourteen identical bars would imply day-by-day detail that does not exist yet.
 */
export default function Insights({ goTo }: { goTo: (section: string) => void }) {
  const { business, sales, products, recipeLines, isDemo, can } = useWorkspace();
  const chart = useThemeColors();
  const tip = tooltipStyle(chart);
  const businessId = business?.id ?? "";
  const inventoryOn = hasModule(business, "inventory");

  // The forecast covers the whole business, so the database asks for both permissions (migration 037). Checking here
  // too means the screen shows a calm explanation instead of an error the person cannot act on.
  const canForecast = can("view_reports") && can("view_all_sales");

  const forecast = useInsight<Forecast>({
    enabled: !!businessId && canForecast,
    isDemo,
    demo: () => demoForecast(sales.rows, 14),
    load: () => fetchForecast(businessId, 14),
    deps: [businessId, canForecast],
  });

  const movers = useInsight<Movers>({
    enabled: !!businessId && canForecast,
    isDemo,
    // The Backstage persona computes its own from its timetable; everything else uses the generic twin.
    demo: () => DEMO_MOVERS ?? demoMovers(products.rows),
    load: () => fetchMovers(businessId, 50),
    deps: [businessId, canForecast],
  });

  const stock = useInsight<StockRunout>({
    enabled: !!businessId && inventoryOn,
    isDemo,
    demo: () => DEMO_STOCK ?? demoStockRunout(products.rows, sales.rows, undefined, DEMO_SALE_LINES, recipeLines.rows),
    load: () => fetchStockRunout(businessId, 50),
    deps: [businessId, inventoryOn],
  });

  return (
    <div className="space-y-6">
      {/* AppShell already prints the section name as the page heading, so this screen only adds the one line of
          context under it. A second <h1> would be wrong for a screen reader as well as for the eye. */}
      <p className="-mt-2 text-base text-slate-500">What your own sales suggest is coming next.</p>

      <ForecastSection data={forecast} canForecast={canForecast} chart={chart} tip={tip} goTo={goTo} />
      <MoversSection data={movers} canSee={canForecast} />
      {inventoryOn && <StockSection data={stock} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

type Loaded<T> = { data: T | null; loading: boolean; error: string | null; reload: () => void };

function ForecastSection({ data, canForecast, chart, tip, goTo }: {
  data: Loaded<Forecast>; canForecast: boolean;
  chart: ReturnType<typeof useThemeColors>; tip: ReturnType<typeof tooltipStyle>;
  goTo: (section: string) => void;
}) {
  const f = data.data;

  // Only the days that carry a number go on the chart. A refused day is listed underneath with its reason, rather
  // than drawn as a zero bar, which would read as "we expect to take nothing".
  /**
   * One timeline: the real days on the left, the projected ones on the right (migration 041). A projection with
   * nothing beside it can only be taken on faith or ignored, and in practice it gets ignored.
   *
   * Three decisions worth keeping:
   *  - on a wide screen, as many past days as projected days. Symmetry makes "last two weeks, next two weeks" the
   *    obvious reading. On a phone that would be 28 bars about 8px wide, so the past window halves: the comparison
   *    still works at a glance, and the bars stay thick enough to read.
   *  - the real days are drawn solid and the projected ones faded, in the SAME colour. "Solid is what happened,
   *    faded is a guess" needs no legend and survives both themes; two different colours would need decoding.
   *  - the history is NOT drawn in the tiers that refuse to project. There the so-far figures carry it, and a lone
   *    block of past bars under a refusal would read as though something had been forecast after all.
   */
  const wide = useMedia("(min-width: 640px)");
  const projectedDays = useMemo(() => (f?.days ?? []).filter((d) => d.projected !== null), [f]);
  const pastCount = Math.min((f?.history ?? []).length,
    wide ? projectedDays.length : Math.ceil(projectedDays.length / 2));
  const bars = useMemo(() => [
    ...(pastCount > 0 ? (f?.history ?? []).slice(-pastCount) : []).map((h) => ({
      label: dateLabel(h.date).replace(/,.*$/, ""), date: h.date, weekday: 0, value: h.total, basis: "actual" as const })),
    ...projectedDays.map((d) => ({
      label: dateLabel(d.date).replace(/,.*$/, ""), date: d.date, weekday: d.weekday, value: Number(d.projected), basis: d.basis })),
  ], [f, projectedDays, pastCount]);
  // The "today" marker sits on today's own bar (audit 23 Nov 2026: it used to sit on yesterday's, the last real day).
  const todayLabel = bars.find((b) => b.date === f?.as_of)?.label ?? bars[pastCount - 1]?.label;
  const withoutNumber = (f?.days ?? []).filter((d) => d.projected === null);
  // A day the shop never opens is projected at zero, which draws as a bar of no height. That gap is correct but
  // silent, and a reader could just as easily take it for missing data, so it is named underneath the chart.
  // Named from the weekday number the database sends, not re-parsed from the date, so the time zone cannot shift it.
  const closedDayNames = [...new Set((f?.days ?? []).filter((d) => d.basis === "closed").map((d) => weekdayName(d.weekday)))];
  const basedOn = f ? basedOnLabel(f, dateLabel) : null;

  const monthActual: Stat = { label: "This month so far", value: money(f?.month_actual_so_far ?? 0), note: "Actual sales, today included" };

  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><TrendingUp size={19} strokeWidth={1.75} aria-hidden />Projected sales</h2>
        {basedOn && <p className="text-xs text-slate-500">{basedOn}</p>}
      </div>

      {!canForecast ? (
        <NotEnoughYet
          title="You do not have access to this"
          detail={'A sales forecast covers the whole business, so it needs both "See reports" and "See all sales". Ask an owner or admin to turn these on.'}
        />
      ) : data.loading ? <SkeletonStats rows={3} label="Loading the forecast" />
        : data.error ? <ErrorState message={data.error} onRetry={data.reload} />
        : !f ? null
        : f.mode === "none" ? (
          // Under a week of trading: no forward figure, but what the shop HAS taken, which is what an owner can
          // actually use on day three.
          <>
            <NotEnoughYet
              {...forecastWait(f)}
              action={f.reason === "no_sales"
                ? <button className="btn btn-primary btn-sm" onClick={() => goTo("Sales")}>Go to Sales</button>
                : undefined}
            />
            {f.so_far && f.so_far.days_traded > 0 && <SoFarList so={f.so_far} className="mt-5" />}
          </>
        ) : f.mode === "simple" ? (
          <>
            <Headline label="Roughly, per day" value={money(f.simple_daily ?? 0)} note={simpleCaveat(f, money)} />
            <StatList className="mt-5" items={[
              { label: `Next ${f.days_asked ?? 14} days`, value: money(f.total ?? 0), note: "At the same rough daily figure" },
              monthActual,
              { label: "Month, rough total", value: money(f.month_total ?? 0),
                note: `Plus about ${money(f.month_projected_rest ?? 0)} still to come` },
            ]} />
            {f.so_far && <SoFarList so={f.so_far} hideMiddle className="mt-5" />}
          </>
        ) : !hasProjection(f) ? (
          // Weekday mode, but not one coming day has enough selling history. The total would be ₱0.00 (closed days
          // only), which reads as "you will take nothing". Say what is true instead.
          <>
            <NotEnoughYet
              title="Not enough to project yet"
              detail={`None of the next ${f.days_asked ?? 14} days has sold often enough on its weekday to give a figure. The reasons are listed below.`}
            />
            <StatList className="mt-5" items={[monthActual]} />
            <NoFigureList days={withoutNumber} />
          </>
        ) : (
        <>
          <Headline
            label={`Projected, next ${f.days_asked ?? 14} days`}
            value={money(f.total ?? 0)}
            note={f.days_counted === f.days_asked
              ? "Every day has a figure"
              : `${f.days_counted} of ${f.days_asked} days have a figure, so the real total will be higher`}
          />
          <StatList className="mt-5" items={[
            monthActual,
            { label: "Month, projected total", value: money(f.month_total ?? 0),
              note: `Plus ${money(f.month_projected_rest ?? 0)} still to come` },
          ]} />

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <TrendBadge trend={f.trend} />
            {f.usually_within_percent != null ? (
              <Badge tone="slate">{accuracyLabel(f.usually_within_percent)}</Badge>
            ) : (
              <span className="text-xs text-slate-500">Not enough past weeks yet to say how accurate this has been.</span>
            )}
          </div>

          {bars.length > 0 && (
            <>
              <div className="mt-5 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {/* top: 20 leaves room for the "today" label above the plot, which 8 clipped. */}
                  <BarChart data={bars} margin={{ top: 20, right: 8, left: 4, bottom: 0 }} accessibilityLayer
                            title="Sales by day: what you actually took, then what is projected. Use the arrow keys to move between days.">
                    <CartesianGrid stroke={chart.grid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 13, fill: chart.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                    <YAxis tickFormatter={moneyShort} tick={{ fontSize: 13, fill: chart.tick }} tickLine={false} axisLine={false} width={64} />
                    <Tooltip {...tip} formatter={(v: number, _n, p) => [
                      money(v), p?.payload?.basis === "actual" ? "Actually took" : "Projected"]} />
                    {pastCount > 0 && (
                      // Sits between the last real day and the first projected one, so the eye can see at a glance
                      // where fact stops and estimate starts.
                      <ReferenceLine x={todayLabel} stroke={chart.border} strokeDasharray="4 4"
                        label={{ value: "today", position: "top", fontSize: 13, fill: chart.tick }} />
                    )}
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={44}>
                      {/* A day the shop never sells on is drawn flat and grey, not as a missing bar. */}
                      {bars.map((b, i) => (
                        <Cell key={i} fill={b.basis === "closed" ? chart.grid : chart.moneyIn}
                              fillOpacity={b.basis === "actual" ? 1 : 0.45} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {/* The chart is the only place the day-by-day figures appear, so the same figures are here as text for
                  screen readers (Design_System.md §6), actual days first, then projected ones. */}
              <ul className="sr-only" aria-label="Sales by day, actual then projected">
                {bars.map((b) => (
                  <li key={b.date}>
                    {b.weekday ? `${weekdayName(b.weekday)}, ` : ""}{dateLabel(b.date)}: {b.basis === "actual" ? `took ${money(b.value)}`
                      : b.basis === "closed" ? "closed, no sales expected" : `projected ${money(b.value)}`}
                  </li>
                ))}
              </ul>
            </>
          )}

          {closedDayNames.length > 0 && (
            <Note icon={CalendarX}>
              No bar on {listOr(closedDayNames)}: your sales show you do not open {closedDayNames.length === 1 ? "that day" : "those days"}.
              That is a figure of zero, not a gap in the data.
            </Note>
          )}

          <NoFigureList days={withoutNumber} />
        </>
      )}
    </section>
  );
}

/** The coming days that carry no figure, each with its weekday and the reason. */
function NoFigureList({ days }: { days: Forecast["days"] }) {
  if (!days.length) return null;
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <p className="mb-2 text-sm font-semibold text-slate-500">
        No figure for {days.length} {days.length === 1 ? "day" : "days"}
      </p>
      <ul className="space-y-1.5">
        {days.map((d) => (
          <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="text-ink">{weekdayName(d.weekday)}, {dateLabel(d.date)}</span>
            <span className="text-slate-500">{basisLabel(d)}</span>
          </li>
        ))}
      </ul>
      <Note icon={Info}>
        These are left blank on purpose. A figure from one or two days of selling would look certain without being so.
      </Note>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Fast and slow movers (migration 043). A list, not a chart: the owner's question is "which of my things changed",
 * and nine product names down a page answers that faster than nine bars they have to decode.
 *
 * The ordering is the feature as much as the arithmetic. What moved comes first, loudest change at the top, then
 * what has stopped - money sitting on a shelf. The two "we cannot say" groups go last, and they are shown rather
 * than hidden, because an owner who cannot find an item on this screen will assume the screen is broken.
 */
function MoversSection({ data, canSee }: { data: Loaded<Movers>; canSee: boolean }) {
  const m = data.data;
  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ArrowUpRight size={19} strokeWidth={1.75} aria-hidden />Fast and slow movers
        </h2>
        {m && m.items.length > 0 && (
          <p className="text-xs text-slate-500">
            The {m.window_days} days to {dateLabel(m.counted_to)}, against the {m.window_days} before
          </p>
        )}
      </div>

      {!canSee ? (
        <NotEnoughYet
          title="You do not have access to this"
          detail={'This reads every sale in the business, so it needs both "See reports" and "See all sales". Ask an owner or admin to turn these on.'}
        />
      ) : data.loading ? <SkeletonStats rows={4} label="Loading movers" />
        : data.error ? <ErrorState message={data.error} onRetry={data.reload} />
        : !m ? null
        : m.items.length === 0 ? (
          <NotEnoughYet
            title="No product sales yet"
            detail={`Once products have sold over a few weeks, this shows which are speeding up and which are dying. It compares the last ${m.window_days} days with the ${m.window_days} before.`}
          />
        ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {m.rising > 0 && <Badge tone="green">{m.rising} selling faster</Badge>}
            {m.falling > 0 && <Badge tone="amber">{m.falling} slowing down</Badge>}
            {m.stopped > 0 && <Badge tone="rose">{m.stopped} stopped</Badge>}
            {m.new_items > 0 && <Badge tone="slate">{m.new_items} new</Badge>}
            {m.steady > 0 && <Badge tone="slate">{m.steady} steady</Badge>}
          </div>

          <ul className="list">
            {m.items.map((i) => {
              const w = MOVER_WORDS[i.status];
              // Only the three directional verdicts get an arrow. A Minus in front of "New" or "Steady" reads as a
              // stray dash rather than as an icon, which is worse than no icon at all.
              const Icon = i.status === "rising" ? ArrowUpRight
                : i.status === "falling" || i.status === "stopped" ? ArrowDownRight : null;
              return (
                <li key={i.product_id} className="row">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-ink [overflow-wrap:anywhere]">{i.name}</span>
                      <Badge tone={w.tone === "pos" ? "green" : w.tone === "warn" ? "amber"
                                 : w.tone === "neg" ? "rose" : "slate"}>
                        {Icon && <Icon size={13} strokeWidth={2} aria-hidden className="mr-0.5 inline-block" />}
                        {w.label}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-500">{moverDetail(i, m, trimQty, dateLabel)}</p>
                  </div>
                  {/* The percentage sits apart from the sentence so a glance down the right-hand edge reads as a
                      column of changes. It is absent wherever no trend was claimed, which is the point. */}
                  {i.change_percent != null && i.status !== "steady" && (
                    <span className={`tabular text-sm font-semibold ${i.change_percent > 0 ? "text-emerald-600" : "text-amber-600"}`}>
                      {i.change_percent > 0 ? "+" : "−"}{Math.abs(Math.round(i.change_percent))}%
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function StockSection({ data }: { data: Loaded<StockRunout> }) {
  const s = data.data;
  // Dead stock and brand-new stock both have no run-out date, but they are opposite problems and are listed apart.
  const soon = (s?.items ?? []).filter((i) => i.status === "ok" || i.status === "out_now");
  const idle = (s?.items ?? []).filter((i) => i.status === "not_selling");
  const gathering = (s?.items ?? []).filter((i) => i.status === "not_enough_data");

  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Boxes size={19} strokeWidth={1.75} aria-hidden />Days of stock left</h2>
        {s && <p className="text-xs text-slate-500">From the 4 weeks to {dateLabel(s.counted_to)}</p>}
      </div>

      {data.loading ? <SkeletonStats rows={4} label="Loading stock" />
        : data.error ? <ErrorState message={data.error} onRetry={data.reload} />
        : !s ? null
        : s.items.length === 0 ? (
          <NotEnoughYet title="No items are tracking stock" detail="Turn on stock tracking for a product and this will start filling in." />
        ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {s.out_of_stock > 0 && <Badge tone="rose">{s.out_of_stock} out of stock</Badge>}
            {s.counted > 0 && <Badge tone="slate">{s.counted} with a run-out date</Badge>}
            {s.not_selling > 0 && <Badge tone="slate">{s.not_selling} not selling</Badge>}
            {s.still_gathering > 0 && <Badge tone="slate">{s.still_gathering} gathering history</Badge>}
          </div>

          {soon.length > 0 ? (
            <div className="list">
              {soon.map((i) => <StockRow key={i.product_id} item={i} />)}
            </div>
          ) : (
            <NotEnoughYet
              title="No run-out dates yet"
              detail={`An item needs ${s.needs_days} days of selling before its run-out date means anything.`}
              compact
            />
          )}

          <ItemList
            title={`Not selling: sold before, but nothing in ${s.window_days} days`}
            items={idle.map((i) => ({ id: i.product_id, name: i.name,
                                      detail: `${qtyUnit(Number(i.stock_qty), i.unit)} on the shelf` }))}
          />
          <ItemList
            title={`Gathering history: under ${s.needs_days} days of selling`}
            items={gathering.map((i) => ({ id: i.product_id, name: i.name,
                                           detail: `Stock: ${qtyUnit(Number(i.stock_qty), i.unit)}` }))}
          />
        </>
      )}
    </section>
  );
}

function ItemList({ title, items }: { title: string; items: { id: string; name: string; detail: string }[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <p className="mb-2 text-sm font-semibold text-slate-500">{title}</p>
      <ul className="space-y-1.5">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="min-w-0 text-ink [overflow-wrap:anywhere]">{i.name}</span>
            <span className="text-slate-500 tabular">{i.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** The one headline amount on the card (Design_System.md §4.3): label above, one line of context under it. */
function Headline({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 font-bold tabular [overflow-wrap:anywhere] ${headlineSize(value)}`}>{value}</p>
      <p className="mt-1 max-w-prose text-sm text-slate-500">{note}</p>
    </div>
  );
}

/** Same one-liner DatePicker uses. Local on purpose: two call sites do not yet justify a shared module. */
function useMedia(q: string) {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const u = () => setM(mq.matches);
    u();
    mq.addEventListener("change", u);
    return () => mq.removeEventListener("change", u);
  }, [q]);
  return m;
}

/**
 * The headline is text-4xl, but on a phone a long amount would wrap in the middle of the number ("₱1,401,382, /
 * 716.02"). It steps down by length below 640 px so it always fits on one line; wider screens keep the full size.
 */
function headlineSize(value: string): string {
  if (value.length <= 11) return "text-4xl";
  if (value.length <= 13) return "text-3xl sm:text-4xl";
  if (value.length <= 15) return "text-2xl sm:text-4xl";
  return "text-xl sm:text-4xl";
}

/** A note under a figure: an icon plus a sentence (Design_System.md §5.3). */
function Note({ icon: Icon, children }: { icon: typeof Info; children: React.ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
      <Icon size={16} strokeWidth={1.75} className="mt-px shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/**
 * What the shop has actually taken. The only part of the screen that makes no claim about the future, which is why
 * it can be shown from the first sale onwards. Every label is past tense on purpose: "so far", "best day".
 */
function SoFarList({ so, className = "", hideMiddle = false }: {
  so: SoFar; className?: string;
  /** In simple mode the middle day IS the headline figure, so repeating it here reads as a bug, not as detail. */
  hideMiddle?: boolean;
}) {
  const quiet = so.days_counted - so.days_traded;
  const items: Stat[] = [
    { label: "Taken so far", value: money(so.total),
      note: quiet > 0 && so.typical_day > 0 ? `Over ${so.days_counted} days, ${quiet} with no sales`
                      : `Over ${so.days_counted} ${so.days_counted === 1 ? "day" : "days"}` },
    // D-19 (migration 040): if the middle day is zero, a big PHP 0.00 here would undo the refusal above it. How often
    // the shop sells is the useful figure instead.
    ...(hideMiddle ? [] : [so.typical_day > 0
      ? { label: "Middle day", value: money(so.typical_day), note: "Half your days were above this" }
      : { label: "Days with sales", value: `${so.days_traded} of ${so.days_counted}`, note: "The rest of your days took nothing" }]),
    { label: "Best day", value: money(so.best_amount), note: so.best_date ? dateLabel(so.best_date) : undefined },
  ];
  return (
    <div className={className}>
      <p className="mb-2 text-sm font-semibold text-slate-500">What you have taken so far</p>
      <StatList items={items} />
    </div>
  );
}

/** The trend factor in words, with its icon (Design_System.md §3: "Trend icon + Up 12%"). Null means no trend yet. */
function TrendBadge({ trend }: { trend?: number | null }) {
  if (trend == null) return null;
  const pct = Math.round((trend - 1) * 100);
  const [tone, Icon, words] = Math.abs(pct) < 5 ? ["slate", Minus, "Steady against last month"] as const
    : pct > 0 ? ["green", TrendingUp, `Up about ${pct}% on last month`] as const
    : ["amber", TrendingDown, `Down about ${Math.abs(pct)}% on last month`] as const;
  return <Badge tone={tone}><span className="inline-flex items-center gap-1"><Icon size={14} strokeWidth={2} aria-hidden />{words}</span></Badge>;
}
