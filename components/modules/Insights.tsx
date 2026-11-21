"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Boxes, TrendingUp } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { useInsight } from "@/lib/insights";
import {
  basisLabel, demoForecast, demoStockRunout, fetchForecast, fetchStockRunout, forecastWait, simpleCaveat,
  STOCK_WORDS, type Forecast, type SoFar, type StockRunout,
} from "@/lib/analytics";
import { money, moneyShort, dateLabel } from "@/lib/format";
import { hasModule } from "@/lib/modules";
import { tooltipStyle, useThemeColors } from "@/lib/useThemeColors";
import { Badge, ErrorState, NotEnoughYet, SkeletonStats, State } from "../ui";

/**
 * Insights — Stage 2 analytics (migrations 033, 034, 037 and 039).
 *
 * Two rules run through every line of this screen:
 *
 *  1. A number never looks more certain than it is. Whole pesos, whole days, and every figure says what it is based
 *     on. Where the database declines to answer, the screen says why in plain words instead of leaving a blank.
 *  2. "No number" has several meanings and they are never shown alike. A shop that is closed on Sundays takes
 *     nothing on Sundays — that is knowledge, and it reads differently from "only sold on one of six Wednesdays",
 *     which is a warning, and from "this item is new", which will fix itself with time.
 *
 * Migration 039 added two weaker tiers below the weekday forecast, and rule 1 is what makes them safe to show. A
 * shop under 4 weeks old now sees a figure, so the whole job of this screen is making sure nobody mistakes which
 * tier they are looking at. Three things do that, and none of them is optional:
 *   - the heading itself says "Roughly" in simple mode, so someone who reads only the big number is still warned
 *   - the caveat sits directly under the figure, not at the foot of the card
 *   - simple mode draws NO chart. Fourteen identical bars would imply day-by-day detail that does not exist yet
 */
export default function Insights() {
  const { business, sales, products, isDemo, can } = useWorkspace();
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

  const stock = useInsight<StockRunout>({
    enabled: !!businessId && inventoryOn,
    isDemo,
    demo: () => demoStockRunout(products.rows, sales.rows),
    load: () => fetchStockRunout(businessId, 50),
    deps: [businessId, inventoryOn],
  });

  return (
    <div className="space-y-6">
      {/* AppShell already prints the section name as the page heading, so this screen only adds the one line of
          context under it. A second <h1> would be wrong for a screen reader as well as for the eye. */}
      <p className="-mt-2 text-base text-slate-500">What your own sales suggest is coming next.</p>

      <ForecastSection data={forecast} canForecast={canForecast} chart={chart} tip={tip} />
      {inventoryOn && <StockSection data={stock} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

type Loaded<T> = { data: T | null; loading: boolean; error: string | null; reload: () => void };

function ForecastSection({ data, canForecast, chart, tip }: {
  data: Loaded<Forecast>; canForecast: boolean;
  chart: ReturnType<typeof useThemeColors>; tip: ReturnType<typeof tooltipStyle>;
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
      label: dateLabel(h.date).replace(/,.*$/, ""), value: h.total, basis: "actual" as const })),
    ...projectedDays.map((d) => ({
      label: dateLabel(d.date).replace(/,.*$/, ""), value: Number(d.projected), basis: d.basis })),
  ], [f, projectedDays, pastCount]);
  const withoutNumber = (f?.days ?? []).filter((d) => d.projected === null);
  // A day the shop never opens is projected at zero, which draws as a bar of no height. That gap is correct but
  // silent, and a reader could just as easily take it for missing data, so it is named underneath the chart.
  const closed = (f?.days ?? []).filter((d) => d.basis === "closed");
  const closedDayNames = [...new Set(closed.map((d) =>
    new Date(d.date).toLocaleDateString("en-PH", { weekday: "long" })))];

  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><TrendingUp size={19} strokeWidth={1.75} aria-hidden />Projected sales</h2>
        {f?.to && (f.mode === "weekday" || f.mode === "simple") && (
          <p className="text-xs text-slate-500">
            {f.mode === "weekday"
              ? `Based on the 8 weeks to ${dateLabel(f.to)}`
              : `Based on ${f.history_days} days to ${dateLabel(f.to)}`}
          </p>
        )}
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
          // Under a week of trading. Before migration 039 this was the end of the screen; now the refusal is
          // followed by what the shop HAS taken, which is the part an owner can actually use on day three.
          <>
            <NotEnoughYet {...forecastWait(f)} />
            {f.so_far && f.so_far.days_traded > 0 && <SoFarStrip so={f.so_far} className="mt-5" />}
          </>
        ) : f.mode === "simple" ? (
          <>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Roughly, per day</p>
              <p className="mt-1 text-3xl font-extrabold tabular">{money(f.simple_daily ?? 0)}</p>
              <p className="mt-1 max-w-prose text-sm text-slate-500">{simpleCaveat(f, money)}</p>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <Figure
                label={`Next ${f.days_asked ?? 14} days`}
                value={money(f.total ?? 0)}
                note="At the same rough daily figure"
              />
              <Figure label="This month so far" value={money(f.month_actual_so_far ?? 0)} note="Actual sales, today included" />
              <Figure
                label="Month, rough total"
                value={money(f.month_total ?? 0)}
                note={`Plus about ${money(f.month_projected_rest ?? 0)} still to come`}
              />
            </div>

            {f.so_far && <SoFarStrip so={f.so_far} hideMiddle className="mt-5 border-t border-slate-100 pt-4" />}
          </>
        ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Figure
              label={`Next ${f.days_asked ?? 14} days`}
              value={money(f.total ?? 0)}
              note={f.days_counted === f.days_asked
                ? "Every day has a figure"
                : `${f.days_counted} of ${f.days_asked} days have a figure`}
            />
            <Figure label="This month so far" value={money(f.month_actual_so_far ?? 0)} note="Actual sales, today included" />
            <Figure
              label="Month, projected total"
              value={money(f.month_total ?? 0)}
              note={`Plus ${money(f.month_projected_rest ?? 0)} still to come`}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <TrendBadge trend={f.trend} />
            {f.usually_within_percent != null ? (
              <Badge tone="slate">Usually within {f.usually_within_percent}%</Badge>
            ) : (
              <span className="text-xs text-slate-500">
                Not enough past weeks yet to say how accurate this has been.
              </span>
            )}
          </div>

          {bars.length > 0 && (
            <div className="mt-5 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {/* top: 20 leaves room for the "today" label above the plot, which 8 clipped. */}
                <BarChart data={bars} margin={{ top: 20, right: 8, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 13, fill: chart.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tickFormatter={moneyShort} tick={{ fontSize: 13, fill: chart.tick }} tickLine={false} axisLine={false} width={64} />
                  <Tooltip {...tip} formatter={(v: number, _n, p) => [
                    money(v), p?.payload?.basis === "actual" ? "Actually took" : "Projected"]} />
                  {pastCount > 0 && (
                    // Sits between the last real day and the first projected one, so the eye can see at a glance
                    // where fact stops and estimate starts.
                    <ReferenceLine x={bars[pastCount - 1]?.label} stroke={chart.border} strokeDasharray="4 4"
                      label={{ value: "today", position: "top", fontSize: 11, fill: chart.tick }} />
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
          )}

          {closedDayNames.length > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              No bar on {closedDayNames.length === 1 ? closedDayNames[0] : closedDayNames.join(" or ")}: your sales
              show you do not open {closedDayNames.length === 1 ? "that day" : "those days"}. That is a figure of zero,
              not a gap in the data.
            </p>
          )}

          {withoutNumber.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                No figure for {withoutNumber.length} {withoutNumber.length === 1 ? "day" : "days"}
              </p>
              <ul className="space-y-1.5">
                {withoutNumber.map((d) => (
                  <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="text-ink">{dateLabel(d.date)}</span>
                    <span className="text-slate-500">{basisLabel(d)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">
                These are left blank on purpose. A figure from one or two days of selling would look certain without being so.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function StockSection({ data }: { data: Loaded<StockRunout> }) {
  const s = data.data;
  // Dead stock and brand-new stock both have no run-out date, but they are opposite problems and are listed apart.
  const soon = (s?.items ?? []).filter((i) => i.status === "ok" || i.status === "out_now");
  const idle = (s?.items ?? []).filter((i) => i.status === "not_selling");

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
            {s.counted > 0 && <Badge tone="amber">{s.counted} with a run-out date</Badge>}
            {s.out_of_stock > 0 && <Badge tone="rose">{s.out_of_stock} out of stock</Badge>}
            {s.not_selling > 0 && <Badge tone="slate">{s.not_selling} not selling</Badge>}
            {s.still_gathering > 0 && <Badge tone="slate">{s.still_gathering} gathering history</Badge>}
          </div>

          {soon.length > 0 ? (
            <div className="list">
              {soon.map((i) => (
                <div key={i.product_id} className="row">
                  <span className="row-title">{i.name}</span>
                  <span className="row-amount text-xl font-bold tabular">
                    {i.status === "out_now" ? "0" : i.days_left}
                    <span className="ml-1 text-sm font-medium text-slate-500">{i.days_left === 1 ? "day" : "days"}</span>
                  </span>
                  <span className="row-detail">
                    {i.status === "out_now"
                      ? i.daily_use
                        ? `Out of stock. You were selling about ${trim(i.daily_use)} a day`
                        : "Out of stock"
                      : `${trim(i.stock_qty)}${i.unit ? ` ${i.unit}` : ""} left, about ${trim(i.daily_use ?? 0)} a day`}
                    {i.runout_date ? `, runs out ${dateLabel(i.runout_date)}` : ""}
                  </span>
                  <State tone={STOCK_WORDS[i.status].tone}>{STOCK_WORDS[i.status].label}</State>
                </div>
              ))}
            </div>
          ) : (
            <NotEnoughYet
              title="No run-out dates yet"
              detail={`An item needs ${s.needs_days} days of selling before its run-out date means anything.`}
              compact
            />
          )}

          {idle.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Not selling — sold before, but nothing in {s.window_days} days
              </p>
              <ul className="space-y-1.5">
                {idle.map((i) => (
                  <li key={i.product_id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="text-ink">{i.name}</span>
                    <span className="text-slate-500 tabular">{trim(i.stock_qty)}{i.unit ? ` ${i.unit}` : ""} sitting on the shelf</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular">{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{note}</p>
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
 * What the shop has actually taken. This is the only part of the screen that makes no claim about the future, which
 * is exactly why it can be shown from the first sale onwards. Every label here is past tense on purpose: "so far",
 * "has sold", "best day". Nothing in this strip should ever be phrased as what the shop will do.
 */
function SoFarStrip({ so, className = "", hideMiddle = false }: {
  so: SoFar; className?: string;
  /** In simple mode the middle day IS the headline figure, so repeating it here reads as a bug, not as detail. */
  hideMiddle?: boolean;
}) {
  const quiet = so.days_counted - so.days_traded;
  return (
    <div className={className}>
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">What you have taken so far</p>
      <div className={`grid gap-4 ${hideMiddle ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        <Figure
          label="Total"
          value={money(so.total)}
          note={quiet > 0 && so.typical_day > 0
            ? `Over ${so.days_counted} days, ${quiet} with no sales`
            : `Over ${so.days_counted} ${so.days_counted === 1 ? "day" : "days"}`}
        />
        {!hideMiddle && (
          // D-19 again, in the one place it was easy to forget: if the middle day is zero, printing a big PHP 0.00
          // here undoes the refusal immediately above it. How often the shop sells is the useful figure instead.
          so.typical_day > 0
            ? <Figure label="Middle day" value={money(so.typical_day)} note="Half your days were above this" />
            : <Figure label="Days with sales" value={`${so.days_traded} of ${so.days_counted}`}
                      note="The rest of your days took nothing" />
        )}
        <Figure
          label="Best day"
          value={money(so.best_amount)}
          note={so.best_date ? dateLabel(so.best_date) : "—"}
        />
      </div>
    </div>
  );
}

/** The trend factor as a sentence. Near 1 is steady, and saying so is more useful than showing "1.02". */
function TrendBadge({ trend }: { trend?: number | null }) {
  if (trend == null) return null;
  const pct = Math.round((trend - 1) * 100);
  if (Math.abs(pct) < 5) return <Badge tone="slate">Steady against last month</Badge>;
  return pct > 0
    ? <Badge tone="green">Up about {pct}% on last month</Badge>
    : <Badge tone="amber">Down about {Math.abs(pct)}% on last month</Badge>;
}

/** Quantities are whole where they can be: "3 a day" reads better than "3.0000 a day". */
function trim(n: number): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  return (Math.round(v * 100) / 100).toLocaleString("en-PH", { maximumFractionDigits: 2 });
}
