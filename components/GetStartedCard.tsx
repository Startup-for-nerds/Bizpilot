"use client";

// The "Get started" card at the top of the Overview (Stage 4; design docs/superpowers/specs/2026-11-20-get-started-card-design.md).
// Steps tick themselves off from the business's own data. No database change: products, recipes and the team are already
// loaded; sales and expenses need one tiny "is there at least one?" read each, which stops once the card is gone.
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Circle } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/lib/supabase";
import { hasModule } from "@/lib/modules";
import { isTracked, stockOf } from "@/lib/inventory";
import { getStartedSteps, hiddenKey, seesCard, setupDone } from "@/lib/get-started";

/** Is there at least one row this person may see? (The database's access rules decide.) */
async function anyRow(table: "sales" | "expenses", businessId: string): Promise<boolean | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from(table).select("id").eq("business_id", businessId).limit(1);
  return error ? null : (data ?? []).length > 0;
}

export function GetStartedCard({ goTo }: { goTo: (section: string) => void }) {
  const { business, role, isDemo, products, sales, expenses, recipeLines, team, can, permsLoaded } = useWorkspace();
  const businessId = business?.id ?? null;

  // "Hide for now": this device only. Read after mount so the server and browser render the same thing.
  const [hidden, setHidden] = useState<boolean | null>(null);
  useEffect(() => {
    if (!businessId) return;
    try { setHidden(window.localStorage.getItem(hiddenKey(businessId)) === "1"); } catch { setHidden(false); }
  }, [businessId]);
  const hide = () => {
    setHidden(true);
    try { if (businessId) window.localStorage.setItem(hiddenKey(businessId), "1"); } catch { /* no storage: hidden until reload */ }
  };

  const productsReady = isDemo || products.version > 0;
  const hasProduct = products.rows.length > 0;
  const eligible = seesCard(role) && (isDemo || permsLoaded) && hidden === false && !!businessId;

  // Sales and expenses are not downloaded at sign-in (migrations 030–032): ask once, and again after a save.
  const [seen, setSeen] = useState<{ sale: boolean | null; expense: boolean | null }>({ sale: null, expense: null });
  const done = setupDone({ hasProduct, hasSale: isDemo ? sales.rows.length > 0 : seen.sale });
  useEffect(() => {
    if (isDemo || !eligible || !businessId || done) return;
    let stale = false;
    Promise.all([anyRow("sales", businessId), anyRow("expenses", businessId)]).then(([sale, expense]) => {
      if (!stale) setSeen({ sale, expense });
    });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, eligible, businessId, sales.version, expenses.version]);

  const hasSale = isDemo ? sales.rows.length > 0 : seen.sale;
  const hasExpense = isDemo ? expenses.rows.length > 0 : seen.expense;
  const steps = useMemo(() => getStartedSteps({
    role, canRecordSales: can("record_sales"), canManageStock: can("manage_stock"),
    canSeeExpenses: can("view_expenses"), canSeeCosts: can("view_costs"),
    inventoryOn: hasModule(business, "inventory"), menuOn: hasModule(business, "menu"),
    hasProduct, hasSale, hasExpense,
    hasStock: products.rows.some((p) => isTracked(p) && stockOf(p) > 0),
    hasDish: recipeLines.rows.length > 0,
    hasTeam: team.members.length > 1 || team.invites.length > 0,
  }), [role, can, business, hasProduct, hasSale, hasExpense, products.rows, recipeLines.rows, team.members, team.invites]);

  // Wait until we know: an established business must never see the card flash up and vanish.
  if (!eligible || !productsReady || steps.length === 0) return null;
  if (hasProduct && hasSale === null) return null;

  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section className="mb-8" aria-labelledby="get-started-title">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h2 id="get-started-title" className="text-lg font-semibold">Get started</h2>
          <p className="mt-0.5 text-sm text-slate-500">{doneCount} of {steps.length} done. Each step ticks itself off when you do it.</p>
        </div>
        <button type="button" className="link shrink-0 text-sm" onClick={hide}>Hide for now</button>
      </div>
      <div className="list">
        {steps.map((s) => (
          <button key={s.key} type="button" className="row w-full text-left" onClick={() => goTo(s.section)}
            aria-label={`${s.title}${s.done ? ", done" : ""}. Opens ${s.section}.`}>
            <span className="row-title flex min-w-0 items-center gap-3">
              {s.done
                ? <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-on-brand" aria-hidden><Check size={15} strokeWidth={2.5} /></span>
                : <Circle size={24} strokeWidth={1.5} className="shrink-0 text-slate-400" aria-hidden />}
              <span className={s.done ? "text-slate-500" : ""}>{s.title}</span>
            </span>
            <span className="row-amount">
              {s.done
                ? <span className="text-sm font-semibold text-emerald-700">Done</span>
                : <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700"><span className="hidden sm:inline">{s.action}</span><ChevronRight size={18} aria-hidden /></span>}
            </span>
            <span className="row-detail col-span-2 pl-9">{s.text}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
