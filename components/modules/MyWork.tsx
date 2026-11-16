"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Coins, HandCoins, Receipt, ShoppingBag } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { money } from "@/lib/format";
import { creditsOf, dayLabel, localDate, staffIdsOf, timeLabel } from "@/lib/services";
import { hasModule } from "@/lib/modules";
import type { CommissionRow } from "@/lib/commissions";
import { fetchMySales, useInsight, type MySales } from "@/lib/insights";
import { EmptyState, ErrorState, LoadingState } from "../ui";

/**
 * Overview for people who do not see the whole business (no "See all sales" permission): only their own work.
 * Everything here comes from rows the database already limits to this person.
 */
export default function MyWork({ goTo }: { goTo: (section: string) => void }) {
  const { sales, saleStaff, staff, appointments, appointmentStaff, customers, user, business, myCommissions, can, isDemo } = useWorkspace();
  const now = new Date();
  const from = localDate(new Date(now.getFullYear(), now.getMonth(), 1)), to = localDate(now);
  const mine = useMemo(() => staff.rows.filter((s) => s.user_id && s.user_id === user?.id).map((s) => s.id), [staff.rows, user]);
  const [com, setCom] = useState<{ linked: boolean; rate: number; row: CommissionRow | null } | null>(null);
  useEffect(() => {
    let live = true;
    myCommissions(from, to).then((r) => { if (live) setCom({ linked: !!r.linked, rate: r.rate ?? 0, row: r.rows?.[0] ?? null }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, sales.version]);

  // This month's sales the person can see (only their own, by row-level security), their share and what is owed:
  // worked out in the database (migration 032). Demo mode uses the sample rows.
  const monthQ = useInsight<MySales>({
    enabled: !!business, isDemo, deps: [business?.id, from, to, sales.version],
    load: () => fetchMySales(business!.id, from, to),
    demo: () => {
      const rows = sales.rows.filter((s) => s.sale_date >= from && s.sale_date <= to);
      let myShare = 0, owed = 0;
      for (const s of rows) {
        const c = creditsOf(s, saleStaff.rows).filter((x) => mine.includes(x.staff_id));
        const share = c.reduce((t, x) => t + x.share, 0);
        myShare += (Number(s.amount) * share) / 100;
        owed += Number(s.amount) - Number(s.amount_paid);
      }
      return { count: rows.length, myShare: Math.round(myShare * 100) / 100, owed: Math.round(owed * 100) / 100, recent: [...rows].sort((a, b) => b.sale_date.localeCompare(a.sale_date)).slice(0, 6) };
    },
  });
  const month = monthQ.data ?? { count: 0, myShare: 0, owed: 0, recent: [] };

  const next = useMemo(() => appointments.rows
    .filter((a) => (a.status === "booked" || a.status === "in_progress") && staffIdsOf(a, appointmentStaff.rows).some((id) => mine.includes(id)) && new Date(a.starts_at).getTime() >= now.getTime() - 3600000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 5),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appointments.rows, appointmentStaff.rows, mine]);
  const cust = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "Walk-in";

  const Tile = ({ icon: Icon, label, value, hint }: { icon: typeof Coins; label: string; value: string; hint?: string }) => (
    <div className="card p-5"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><Icon size={15} className="text-blue-600" />{label}</div>
      <div className="mt-2 text-2xl font-extrabold tracking-tight">{value}</div>{hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}</div>
  );

  if (monthQ.loading) return <LoadingState />;
  if (monthQ.error) return <ErrorState message={monthQ.error} onRetry={monthQ.reload} />;
  return (
    <div className="space-y-6">
      <p className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">This is <strong>your own work</strong> this month: sales you recorded or share the credit for. The owner decides what else each person can see.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={ShoppingBag} label="My sales this month" value={String(month.count)} hint="Recorded by you or credited to you" />
        <Tile icon={Coins} label="My share of sales" value={money(month.myShare)} hint={mine.length ? "Your part of each sale you are credited for" : "Your login is not linked to an employee record yet"} />
        <Tile icon={HandCoins} label="Commission earned" value={com ? money(com.row?.earned ?? 0) : "…"} hint={com ? (com.linked ? `${com.rate}% rate · ${money(com.row?.pending ?? 0)} pending until customers pay` : "Ask the owner to link your login to your employee record") : undefined} />
        <Tile icon={Receipt} label="Still owed on my sales" value={money(month.owed)} hint="Customers have not fully paid these yet" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 p-5"><h2 className="font-bold">My recent sales</h2><button className="text-sm font-semibold text-blue-700 hover:underline" onClick={() => goTo("Sales")}>Open Sales</button></div>
          {month.recent.length === 0 ? <EmptyState icon={ShoppingBag} title="No sales yet this month" text={can("record_sales") ? "Sales you record, and sales you are credited for, appear here." : "Sales you are credited for appear here."} /> : (
            <ul className="divide-y divide-slate-100">{month.recent.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 p-4 text-sm"><div className="min-w-0"><div className="truncate font-semibold">{s.description}</div><div className="text-xs text-slate-500">{s.sale_date} · {cust(s.customer_id)}</div></div>
                <div className="text-right"><div className="font-semibold">{money(Number(s.amount))}</div><div className="text-xs text-slate-500">{Number(s.amount_paid) >= Number(s.amount) ? "Paid" : `${money(Number(s.amount) - Number(s.amount_paid))} owed`}</div></div></li>))}</ul>
          )}
        </section>
        {hasModule(business, "services") && (
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-5"><h2 className="font-bold">My next appointments</h2><button className="text-sm font-semibold text-blue-700 hover:underline" onClick={() => goTo("Services")}>Open Services</button></div>
            {next.length === 0 ? <EmptyState icon={CalendarClock} title="Nothing coming up" text="Appointments you are assigned to appear here." /> : (
              <ul className="divide-y divide-slate-100">{next.map((a) => (
                <li key={a.id} className="p-4 text-sm"><div className="font-semibold">{a.service_name}</div><div className="text-xs text-slate-500">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)} · {a.duration_minutes} min · {cust(a.customer_id)}</div></li>))}</ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
