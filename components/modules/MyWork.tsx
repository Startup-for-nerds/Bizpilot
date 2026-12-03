"use client";

import { useMemo, useEffect, useState } from "react";
import { AlertTriangle, CircleDashed, HandCoins, Plus } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { dateLabel, dayKey, money, qtyUnit } from "@/lib/format";
import { dayLabel, staffIdsOf, timeLabel } from "@/lib/services";
import { hasModule } from "@/lib/modules";
import type { CommissionRow } from "@/lib/commissions";
import type { NavFilter } from "@/lib/dashboard";
import { fetchMySales, useInsight, type MySales } from "@/lib/insights";
import { fetchMyDay, summarizeDay, type MyDay } from "@/lib/my-day";
import { demoStockRunout, fetchStockRunout, type StockItem, type StockRunout } from "@/lib/analytics";
import { isTracked, restockState, restockSummary, stockOf } from "@/lib/inventory";
import { DEMO_SALE_LINES, DEMO_STOCK } from "@/lib/demo-data";
import { ErrorState, HeadSlot, LoadingState, State } from "../ui";
import { Card, Headline, MiniRow, Quiet, Rows } from "../overview/OverviewParts";

/**
 * The home screen for people who do not see the whole business (no "See all sales"): their own work, built around
 * the job rather than around commission (plan 2026-12-04, Part A, after the owner's review as a cashier).
 *   1. the main action in the title row: New sale, and Take a payment when something is owed
 *   2. Today: money taken by payment method, to count the drawer at closing
 *   3. To do: what is waiting for this person, from their own switches (unpaid tabs, stock to restock, appointments)
 *   4. This month: their sales, commission only when their rate is above 0%, and their latest sales
 * Every figure comes from rows the database already limits to this person.
 */
export default function MyWork({ goTo }: { goTo: (section: string, filter?: NavFilter) => void }) {
  const { sales, staff, appointments, appointmentStaff, customers, products, recipeLines, user, business, myCommissions, can, isDemo } = useWorkspace();
  const sells = can("record_sales");
  const stockWork = can("manage_stock") && hasModule(business, "inventory");
  const servicesOn = hasModule(business, "services");

  const now = new Date();
  const today = dayKey(now);
  const from = dayKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const mine = useMemo(() => staff.rows.filter((s) => s.user_id && s.user_id === user?.id).map((s) => s.id), [staff.rows, user]);

  // This month (migration 032), and today (lib/my-day.ts). Demo mode uses the sample rows.
  const monthQ = useInsight<MySales>({
    enabled: !!business, isDemo, deps: [business?.id, from, today, sales.version],
    load: () => fetchMySales(business!.id, from, today),
    demo: () => {
      const rows = sales.rows.filter((s) => s.sale_date >= from && s.sale_date <= today);
      return { count: rows.length, myShare: 0, owed: 0, recent: [...rows].sort((a, b) => b.sale_date.localeCompare(a.sale_date)).slice(0, 6) };
    },
  });
  const dayQ = useInsight<MyDay>({
    enabled: !!business, isDemo, deps: [business?.id, today, sales.version],
    load: () => fetchMyDay(business!.id, today),
    demo: () => summarizeDay(
      sales.rows.filter((s) => s.sale_date === today),
      sales.rows.filter((s) => s.sale_date === today && Number(s.amount_paid) > 0).map((s) => ({ amount: s.amount_paid, method: s.payment_method })),
      sales.rows.filter((s) => s.payment_status !== "paid")),
  });

  // Commission, only to say something when there is a rate to say it about.
  const [com, setCom] = useState<{ linked: boolean; rate: number; row: CommissionRow | null } | null>(null);
  useEffect(() => {
    let live = true;
    myCommissions(from, today).then((r) => { if (live) setCom({ linked: !!r.linked, rate: r.rate ?? 0, row: r.rows?.[0] ?? null }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, today, sales.version]);

  // Stock to restock, with the same rule as the Overview and Inventory (restockState); only for people who manage stock.
  const runs = useInsight<StockRunout>({
    enabled: !!business?.id && stockWork, isDemo, deps: [business?.id, stockWork],
    demo: () => DEMO_STOCK ?? demoStockRunout(products.rows, sales.rows, undefined, DEMO_SALE_LINES, recipeLines.rows),
    load: () => fetchStockRunout(business!.id, 50),
  });
  const restock = useMemo(() => {
    if (!stockWork) return [];
    const { byId } = restockSummary(products.rows, runs.data?.items);
    const days = (run?: StockItem) => (run?.status === "ok" && run.days_left != null ? run.days_left : Infinity);
    return products.rows.filter((p) => isTracked(p) && p.is_active)
      .map((p) => ({ p, run: byId.get(p.id), state: restockState(p, byId.get(p.id)) }))
      .filter((x) => x.state !== null)
      .sort((a, b) => Number(b.state === "out") - Number(a.state === "out") || days(a.run) - days(b.run) || a.p.name.localeCompare(b.p.name));
  }, [stockWork, products.rows, runs.data]);

  const next = useMemo(() => !servicesOn ? [] : appointments.rows
    .filter((a) => (a.status === "booked" || a.status === "in_progress") && staffIdsOf(a, appointmentStaff.rows).some((id) => mine.includes(id)) && new Date(a.starts_at).getTime() >= now.getTime() - 3600000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 3),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [servicesOn, appointments.rows, appointmentStaff.rows, mine]);
  const cust = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "Walk-in";
  const [why, setWhy] = useState(false);

  if (monthQ.loading || (sells && dayQ.loading)) return <LoadingState />;
  if (monthQ.error) return <ErrorState message={monthQ.error} onRetry={monthQ.reload} />;
  const month = monthQ.data ?? { count: 0, myShare: 0, owed: 0, recent: [] };
  const day = dayQ.data;
  const owing = sells && day ? day.unpaidCount : 0;
  const rate = com?.linked ? com.rate : 0;
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-PH")} ${n === 1 ? one : many}`;

  const todo = [
    ...(owing > 0 && day ? [<MiniRow key="owing" title="Unpaid sales" value={money(day.unpaidTotal)}
      detail={`${plural(day.unpaidCount, "sale")} still owe money`} state={<State tone="warn" icon={CircleDashed}>Take payment</State>}
      onOpen={() => goTo("Sales", { status: "owing" })} />] : []),
    ...restock.slice(0, 4).map(({ p, run, state }) => <MiniRow key={p.id} title={p.name} value={qtyUnit(stockOf(p), p.unit)}
      detail={state === "out" ? "Out of stock" : state === "soon" && run?.days_left != null ? (run.days_left === 0 ? "Runs out today" : `Runs out in ${plural(run.days_left, "day")}`) : "Running low"}
      state={<State tone={state === "out" ? "neg" : "warn"} icon={AlertTriangle}>Restock</State>}
      onOpen={() => goTo("Inventory", { status: "attention" })} />),
    ...next.map((a) => <MiniRow key={a.id} title={a.service_name} value={timeLabel(a.starts_at)} detail={`${dayLabel(a.starts_at)} · ${cust(a.customer_id)}`} onOpen={() => goTo("Services")} />),
  ];

  return (
    <div className="space-y-4">
      {sells && (
        <HeadSlot>
          <div className="flex flex-col gap-2 sm:flex-row [&>.btn]:w-full sm:[&>.btn]:w-auto">
            {owing > 0 && <button className="btn btn-light" onClick={() => goTo("Sales", { status: "owing" })}><HandCoins size={18} /> Take a payment</button>}
            <button className="btn btn-primary" onClick={() => goTo("Sales", { new: "sale" })}><Plus size={18} /> New sale</button>
          </div>
        </HeadSlot>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {sells && (
          <Card id="mw-today" title="Today" onOpen={() => goTo("Sales", { from: today, to: today })} openLabel="Today: open today's sales">
            {dayQ.error ? <ErrorState message={dayQ.error} onRetry={dayQ.reload} /> : day && (
              <>
                <Headline value={`${money(day.received)} taken`} state={<span className="text-slate-500">{day.count === 0 ? "No sales yet today" : `${plural(day.count, "sale")} today, worth ${money(day.total)}`}</span>} />
                {day.byMethod.length === 0 ? <Quiet>Money you take today is counted here by payment method, so you can check the drawer.</Quiet> : (
                  <Rows>{day.byMethod.map((m) => <MiniRow key={m.method} title={m.method} value={money(m.amount)} onOpen={() => goTo("Sales", { from: today, to: today })} />)}</Rows>
                )}
              </>
            )}
          </Card>
        )}

        <Card id="mw-todo" title="To do">
          {todo.length === 0 ? <Quiet>Nothing waiting. Have a good shift.</Quiet> : <Rows>{todo}</Rows>}
        </Card>

        <Card id="mw-month" title="This month" onOpen={() => goTo("Sales")} openLabel="This month: open my sales" className={sells ? "lg:col-span-2" : ""}>
          <Headline value={plural(month.count, "sale")}
            state={<span className="text-slate-500">{rate > 0 && com
              ? `${money(com.row?.earned ?? 0)} commission at ${rate}%${(com.row?.pending ?? 0) > 0 ? `, ${money(com.row?.pending ?? 0)} waits until customers pay` : ""}`
              : "Recorded by you or credited to you"}</span>} />
          {month.recent.length === 0
            ? <Quiet>{sells ? "Sales you record, and sales you are credited for, show here." : "Sales you are credited for show here."}</Quiet>
            : <Rows>{month.recent.map((s) => (
                <MiniRow key={s.id} title={s.description} value={money(Number(s.amount))}
                  detail={`${dateLabel(s.sale_date)} · ${cust(s.customer_id)}`}
                  state={Number(s.amount_paid) >= Number(s.amount) ? undefined : <State tone="warn" icon={CircleDashed}>{`${money(Number(s.amount) - Number(s.amount_paid))} owed`}</State>}
                  onOpen={() => goTo("Sales", { q: s.description, from: s.sale_date, to: s.sale_date })} />
              ))}</Rows>}
        </Card>
      </div>

      <div className="text-sm text-slate-500">
        <button type="button" className="link" aria-expanded={why} onClick={() => setWhy((v) => !v)}>Why can&apos;t I see more?</button>
        {why && <p className="mt-1 max-w-prose">This page shows your own work: sales you recorded or are credited for, and what is waiting for you. The owner chooses what else each person can see and do{mine.length ? "" : ", and can link your login to your employee record so your commission shows here"}.</p>}
      </div>
    </div>
  );
}
