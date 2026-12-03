"use client";

import { DatePicker } from "../DatePicker";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownLeft, FolderKanban, Pencil, Plus, Receipt, Search, Trash2, TrendingDown } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { dateLabel, dayKey, money, round2, toNumber } from "@/lib/format";
import { EXPENSE_METHODS } from "@/lib/expenses";
import { clientProfitability, PROJECT_STATUS, PROJECT_TONE, projectStats, statsFromTotals } from "@/lib/projects";
import type { Project, ProjectStatus } from "@/lib/types";
import { BackButton, Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, HeadSlot, ListBody, ListHeader, LoadingState, Modal, SearchBox, State } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { onServer, searchPage } from "@/lib/search-api";
import { PayState } from "./Sales";
import { fetchClientProfit, fetchProjectActivity, useInsight, type ProjectActivity } from "@/lib/insights";

const today = () => dayKey(new Date());
const profitTone = (n: number) => (n < 0 ? "text-rose-600" : "text-ink");

export default function Projects() {
  const [tab, setTab] = useState<"projects" | "clients">("projects");
  // The clicked row travels with the id: a project paged in from the database may be older than the copy kept in memory.
  const [viewing, setViewing] = useState<{ id: string; fallback?: Project } | null>(null);
  if (viewing) return <ProjectPage id={viewing.id} fallback={viewing.fallback} onBack={() => setViewing(null)} />;
  return (
    <div className="space-y-6">
      <HeadSlot><div role="tablist" aria-label="Projects views" className="seg max-w-full overflow-x-auto">
        {([["projects", "Projects"], ["clients", "Profit by client"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div></HeadSlot>
      {tab === "projects" ? <ProjectList onOpen={(id, fallback) => setViewing({ id, fallback })} /> : <ClientProfit />}
    </div>
  );
}

type ProjectRow = Project & { customer_name?: string | null; billed?: number; collected?: number; expenses?: number; sales_count?: number };

function ProjectList({ onOpen }: { onOpen: (id: string, fallback?: Project) => void }) {
  const { projects, sales, expenses, customers, notify, business, isDemo } = useWorkspace();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("open");
  const [editing, setEditing] = useState(false);
  const client = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "No client";
  const remote = !isDemo && !!business && onServer("search_projects");
  // Demo mode: filter the sample rows in memory, the same way the database function does.
  const demoRows = useMemo(() => {
    if (remote) return [];
    const term = q.trim().toLowerCase();
    return projects.rows.filter((p) => (status === "all" ? true : status === "open" ? ["planned", "active", "on_hold"].includes(p.status) : p.status === status) &&
      (!term || p.name.toLowerCase().includes(term) || client(p.customer_id).toLowerCase().includes(term))) as ProjectRow[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, projects.rows, customers.rows, q, status]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_status: status };
  const list = useServerList<ProjectRow>({
    query: JSON.stringify(params), version: projects.version + sales.version + expenses.version, remote, demoRows,
    fetchPage: (after) => searchPage("search_projects", params, after),
  });
  const allCount = remote ? Number(list.extra.all_count ?? 0) : projects.rows.length;
  return (
    <section>
      <ListHeader summary={list.status === "loading" ? "Loading projects" : `${allCount} project${allCount === 1 ? "" : "s"}`} action={<button className="btn btn-primary" onClick={() => setEditing(true)}><Plus size={18} /> New project</button>} />
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_220px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search project or client" />
        <select className="field" aria-label="Project status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Open projects</option><option value="all">All projects</option>{(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((s) => <option key={s} value={s}>{PROJECT_STATUS[s]}</option>)}
        </select>
      </div>
      <ListBody list={list} filtered={!!q.trim() || status !== "open"}
        empty={<EmptyState icon={FolderKanban} title={status === "open" && allCount > 0 ? "No open projects" : "No projects yet"} text={status === "open" && allCount > 0 ? "Every project is completed or cancelled. Choose All projects to see them." : "Create a project for each client job. Bill the client from it, add its expenses, and see its profit."}
          action={<button className="btn btn-primary" onClick={() => setEditing(true)}><Plus size={18} /> New project</button>} />}
        noMatch={<EmptyState icon={Search} title="No matches" text="No project matches your search or filter." action={<button className="btn btn-light" onClick={() => { setQ(""); setStatus("open"); }}>Clear filters</button>} />}>
        <div className="list">
          {list.rows.map((row) => {
            const p = row, s = remote ? statsFromTotals(p, { billed: row.billed ?? 0, collected: row.collected ?? 0, expenses: row.expenses ?? 0, salesCount: row.sales_count ?? 0 }) : projectStats(p, sales.rows, expenses.rows);
            return (
              <button key={p.id} type="button" className="row" onClick={() => onOpen(p.id, p)}>
                <span className="row-title">{p.name}</span>
                <span className="row-amount">{money(s.profit)}<span className="font-normal text-slate-500"> profit</span></span>
                <span className="row-detail">{[PROJECT_STATUS[p.status], row.customer_name ?? client(p.customer_id), `billed ${money(s.billed)}${s.budgetUsed != null ? ` (${s.budgetUsed}% of budget)` : ""}`, p.due_date ? `due ${dateLabel(p.due_date)}` : null].filter(Boolean).join(", ")}</span>
                {s.profit < 0 ? <State tone="neg" icon={TrendingDown}>Losing money</State> : s.outstanding > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>{`${money(s.outstanding)} to collect`}</State> : <span />}
              </button>
            );
          })}
        </div>
      </ListBody>
      {editing && <ProjectForm project={null} onClose={() => setEditing(false)} onSaved={(m, id) => { setEditing(false); notify(m); if (id) onOpen(id); }} />}
    </section>
  );
}

function ClientProfit() {
  const { projects, sales, expenses, customers, business, isDemo } = useWorkspace();
  // Worked out in the database over every project, sale and expense (migration 032); demo mode uses the sample rows.
  const q = useInsight({
    enabled: !!business, isDemo, deps: [business?.id, projects.version, sales.version, expenses.version, customers.version],
    load: () => fetchClientProfit(business!.id),
    demo: () => clientProfitability(projects.rows, sales.rows, expenses.rows, customers.rows),
  });
  const rows = q.data ?? [];
  if (q.loading) return <LoadingState />;
  if (q.error) return <div className="card"><ErrorState message={q.error} onRetry={q.reload} /></div>;
  return (
    <section>
      <p className="mb-4 max-w-3xl text-base text-slate-600">Totals across each client&apos;s projects. Profit is what you billed minus the expenses linked to those projects. Sales that are not on a project are not included.</p>
      {rows.length === 0 ? <div className="card"><EmptyState icon={FolderKanban} title="Nothing to show yet" text="Create projects for your clients and bill them to see which clients make you the most." /></div> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-sm font-semibold text-slate-500"><tr><th className="px-5 py-3">Client</th><th className="px-5 py-3 text-right">Projects</th><th className="px-5 py-3 text-right">Billed</th><th className="px-5 py-3 text-right">Collected</th><th className="px-5 py-3 text-right">Still owed</th><th className="px-5 py-3 text-right">Expenses</th><th className="px-5 py-3 text-right">Profit</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.customer_id ?? "none"}><td className="px-5 py-4 font-semibold">{r.name}</td><td className="px-5 py-4 text-right">{r.projects}</td><td className="px-5 py-4 text-right">{money(r.billed)}</td><td className="px-5 py-4 text-right">{money(r.collected)}</td>
                  <td className="px-5 py-4 text-right text-slate-600">{money(r.outstanding)}</td><td className="px-5 py-4 text-right">{money(r.expenses)}</td><td className={`px-5 py-4 text-right font-bold ${profitTone(r.profit)}`}>{money(r.profit)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- One project */
function ProjectPage({ id, fallback, onBack }: { id: string; fallback?: Project; onBack: () => void }) {
  const { projects, sales, expenses, customers, projectsApi, canDelete, notify, isDemo } = useWorkspace();
  const known = projects.rows.find((x) => x.id === id) ?? fallback;
  // Totals, the project's sales and expenses, and sales that can be linked: from the database (migration 032), so nothing
  // depends on every sale being downloaded. Demo mode works from the sample rows.
  const act = useInsight<ProjectActivity | null>({
    enabled: true, isDemo, deps: [id, projects.version, sales.version, expenses.version],
    load: () => fetchProjectActivity(id),
    demo: () => {
      if (!known) return null;
      const ss = sales.rows.filter((x) => x.project_id === known.id).sort((a, b) => b.sale_date.localeCompare(a.sale_date));
      const es = expenses.rows.filter((x) => x.project_id === known.id).sort((a, b) => b.expense_date.localeCompare(a.expense_date));
      return { project: known, stats: projectStats(known, sales.rows, expenses.rows), sales: ss, expenses: es, salesCount: ss.length, expensesCount: es.length,
        linkable: sales.rows.filter((x) => !x.project_id && (!known.customer_id || x.customer_id === known.customer_id)).slice(0, 50) };
    },
  });
  const [editing, setEditing] = useState(false);
  const [billing, setBilling] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [link, setLink] = useState("");
  if (act.loading) return <div className="space-y-4"><BackButton label="Back to projects" onClick={onBack} /><LoadingState /></div>;
  if (act.error) return <div className="space-y-4"><BackButton label="Back to projects" onClick={onBack} /><div className="card"><ErrorState message={act.error} onRetry={act.reload} /></div></div>;
  const p = act.data?.project ?? null;
  if (!p || !act.data) return <div className="space-y-4"><BackButton label="Back to projects" onClick={onBack} /><EmptyState icon={FolderKanban} title="Project not found" text="It may have been deleted." /></div>;
  const s = act.data.stats;
  const mySales = act.data.sales;
  const myExpenses = act.data.expenses;
  const client = customers.rows.find((c) => c.id === p.customer_id)?.name;
  const linkable = act.data.linkable;
  return (
    <div className="space-y-8">
      <div>
        <BackButton label="Back to projects" onClick={onBack} />
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-2xl font-bold">{p.name}</h2><Badge tone={PROJECT_TONE[p.status]}>{PROJECT_STATUS[p.status]}</Badge></div>
            <p className="mt-1 text-base text-slate-600">{[client ?? "No client", p.start_date ? `starts ${dateLabel(p.start_date)}` : null, p.due_date ? `due ${dateLabel(p.due_date)}` : null].filter(Boolean).join(", ")}</p>
            {p.description && <p className="mt-2 max-w-2xl text-base text-slate-600">{p.description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="field !w-auto" aria-label="Project status" value={p.status} onChange={async (e) => { const r = await projects.update(p.id, { status: e.target.value as ProjectStatus }); notify(r.error ?? "Status updated."); }}>
              {(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((x) => <option key={x} value={x}>{PROJECT_STATUS[x]}</option>)}
            </select>
            <button className="btn btn-light" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>
            {canDelete && <button className="btn btn-danger-soft" onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete</button>}
          </div>
        </div>
      </div>

      <section>
        <div className="text-base text-slate-500">Profit so far</div>
        <div className="mt-1 text-4xl font-bold tabular">{money(s.profit)}</div>
        <div className="mt-2">{s.profit < 0 ? <State tone="neg" icon={TrendingDown}>Losing money</State> : s.margin != null ? <State tone="muted">{`${s.margin}% of what you billed`}</State> : null}</div>
        <div className="list mt-5">
          <div className="row"><span className="row-title">Billed</span><span className="row-amount text-xl font-bold">{money(s.billed)}</span>
            <span className="row-detail">{Number(p.budget) > 0 ? `Budget ${money(Number(p.budget))}` : "No budget set"}</span>{s.budgetUsed != null ? <State tone={s.budgetUsed > 100 ? "warn" : "muted"} icon={s.budgetUsed > 100 ? AlertTriangle : undefined}>{`${s.budgetUsed}% of budget`}</State> : <span />}</div>
          <div className="row"><span className="row-title">Collected</span><span className="row-amount text-xl font-bold">{money(s.collected)}</span><span className="row-detail">Payments received</span><span /></div>
          <div className="row"><span className="row-title">Still owed</span><span className="row-amount text-xl font-bold">{money(s.outstanding)}</span><span className="row-detail">Billed but not yet paid</span>{s.outstanding > 0.004 ? <State tone="pos" icon={ArrowDownLeft}>Coming in</State> : <span />}</div>
          <div className="row"><span className="row-title">Expenses</span><span className="row-amount text-xl font-bold">{money(s.expenses)}</span><span className="row-detail">Costs linked to this project</span><span /></div>
        </div>
        {p.notes && <p className="mt-4 max-w-2xl whitespace-pre-line text-base text-slate-600">{p.notes}</p>}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">Billing</h3><button className="btn btn-primary" onClick={() => setBilling(true)}><Receipt size={16} /> Bill client</button></div>
        {mySales.length === 0 ? <p className="text-base text-slate-500">Nothing billed yet. Use Bill client for a deposit, milestone or final invoice.</p> : (
          <div className="list">
            {mySales.map((x) => (
              <div key={x.id} className="flex items-center pr-2">
                <div className="row flex-1">
                  <span className="row-title">{x.description}</span><span className="row-amount">{money(toNumber(x.amount))}</span>
                  <span className="row-detail">{dateLabel(x.sale_date)}, received {money(toNumber(x.amount_paid))}</span>
                  <PayState status={x.payment_status} saleDate={x.sale_date} />
                </div>
                <button className="link min-h-[44px] px-2 text-sm" onClick={async () => { const r = await projectsApi.setSaleProject(x.id, null); notify(r.error ?? "Removed from this project."); }}>Unlink</button>
              </div>
            ))}
          </div>
        )}
        {act.data.salesCount > mySales.length && <p className="mt-2 text-sm text-slate-500">Showing the newest {mySales.length} of {act.data.salesCount.toLocaleString("en-PH")} sales on this project. The totals above include all of them.</p>}
        {linkable.length > 0 && (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <select className="field sm:max-w-md" aria-label="Link an existing sale" value={link} onChange={(e) => setLink(e.target.value)}>
              <option value="">Link an existing sale to this project…</option>{linkable.map((x) => <option key={x.id} value={x.id}>{dateLabel(x.sale_date)}, {x.description}, {money(toNumber(x.amount))}</option>)}
            </select>
            <button className="btn btn-light" disabled={!link} onClick={async () => { const r = await projectsApi.setSaleProject(link, p.id); setLink(""); notify(r.error ?? "Sale linked to the project."); }}>Link sale</button>
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">Project expenses</h3><button className="btn btn-light" onClick={() => setAddingExpense(true)}><Plus size={18} /> Add expense</button></div>
        {myExpenses.length === 0 ? <p className="text-base text-slate-500">No expenses on this project. You can also pick a project when adding any expense in the Expenses tab.</p> : (
          <div className="list">
            {myExpenses.map((x) => (
              <div key={x.id} className="row"><span className="row-title">{x.description}</span><span className="row-amount">{money(toNumber(x.amount))}</span><span className="row-detail">{dateLabel(x.expense_date)}{x.vendor ? `, ${x.vendor}` : ""}</span><span /></div>
            ))}
          </div>
        )}
        {act.data.expensesCount > myExpenses.length && <p className="mt-2 text-sm text-slate-500">Showing the newest {myExpenses.length} of {act.data.expensesCount.toLocaleString("en-PH")} expenses on this project. The totals above include all of them.</p>}
      </section>

      {editing && <ProjectForm project={p} onClose={() => setEditing(false)} onSaved={(m) => { setEditing(false); notify(m); }} />}
      {billing && <BillForm project={p} billed={s.billed} onClose={() => setBilling(false)} onDone={(m) => { setBilling(false); notify(m); }} />}
      {addingExpense && <ExpenseForm project={p} onClose={() => setAddingExpense(false)} onDone={(m) => { setAddingExpense(false); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete project?" message={`"${p.name}" will be removed. Its sales and expenses are kept, they just stop belonging to a project.`} onCancel={() => setDeleting(false)}
        onConfirm={async () => { const r = await projects.remove(p.id); setDeleting(false); if (r.error) notify(r.error); else { notify("Project deleted."); onBack(); } }} />}
    </div>
  );
}

function ProjectForm({ project, onClose, onSaved }: { project: Project | null; onClose: () => void; onSaved: (m: string, id?: string) => void }) {
  const { projects, customers } = useWorkspace();
  const [f, setF] = useState({ name: project?.name ?? "", customer_id: project?.customer_id ?? "", status: (project?.status ?? "active") as ProjectStatus, start_date: project?.start_date ?? "", due_date: project?.due_date ?? "", budget: project ? String(project.budget) : "", description: project?.description ?? "", notes: project?.notes ?? "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  async function save() {
    if (!f.name.trim()) return setError("Project name is required.");
    const budget = f.budget.trim() === "" ? 0 : Number(f.budget);
    if (!Number.isFinite(budget) || budget < 0) return setError("Budget cannot be negative.");
    if (f.start_date && f.due_date && f.due_date < f.start_date) return setError("The due date cannot be before the start date.");
    const v = { name: f.name.trim(), customer_id: f.customer_id || null, status: f.status, start_date: f.start_date || null, due_date: f.due_date || null, budget: round2(budget), description: f.description.trim() || null, notes: f.notes.trim() || null };
    const r = project ? await projects.update(project.id, v) : await projects.create(v);
    if (r.error) return setError(r.error);
    onSaved(project ? "Project updated." : "Project created.", project ? undefined : (r as { row?: Project }).row?.id);
  }
  return (
    <Modal title={project ? "Edit project" : "New project"} onClose={onClose} wide>
      <Form onSubmit={save} error={error} submitLabel={project ? "Save changes" : "Create project"} onCancel={onClose}>
        <FormRow label="Project name *"><input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus placeholder="e.g. Website redesign" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Client"><select className="field" value={f.customer_id} onChange={(e) => set("customer_id", e.target.value)}><option value="">No client</option>{customers.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FormRow>
          <FormRow label="Status"><select className="field" value={f.status} onChange={(e) => set("status", e.target.value)}>{(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((x) => <option key={x} value={x}>{PROJECT_STATUS[x]}</option>)}</select></FormRow>
          <FormRow label="Start date"><DatePicker value={f.start_date} onChange={(v) => set("start_date", v)} /></FormRow>
          <FormRow label="Due date"><DatePicker value={f.due_date} onChange={(v) => set("due_date", v)} min={f.start_date || undefined} /></FormRow>
          <FormRow label="Budget / agreed fee (PHP)" hint="Optional. Shows how much of it you have billed."><input className="field" inputMode="decimal" value={f.budget} onChange={(e) => set("budget", e.target.value)} placeholder="0.00" /></FormRow>
        </div>
        <FormRow label="Description"><textarea className="field" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></FormRow>
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
      </Form>
    </Modal>
  );
}

function BillForm({ project, billed, onClose, onDone }: { project: Project; billed: number; onClose: () => void; onDone: (m: string) => void }) {
  const { projectsApi } = useWorkspace();
  const left = Math.max(0, round2(Number(project.budget) - billed));
  const [f, setF] = useState({ description: "", amount: left > 0 ? String(left) : "", date: today(), paid: "0", method: "Bank transfer" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  async function save() {
    const amount = Number(f.amount), paid = Number(f.paid || 0);
    if (!(amount > 0)) return setError("Enter the amount to bill (greater than zero).");
    if (!Number.isFinite(paid) || paid < 0 || paid > amount) return setError("Amount received must be between 0 and the amount billed.");
    const r = await projectsApi.bill(project.id, { description: f.description, amount, sale_date: f.date, amount_paid: paid, payment_method: f.method });
    if (r.error) return setError(r.error);
    onDone("Client billed. It is recorded as a sale on this project.");
  }
  return (
    <Modal title={`Bill client: ${project.name}`} subtitle="This records a sale for the client, linked to the project." onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Bill client" onCancel={onClose}>
        <FormRow label="What are you billing?"><input className="field" value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="e.g. 50% deposit, Phase 1, Final payment" autoFocus /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Amount (PHP) *" hint={left > 0 ? `${money(left)} of the budget is not billed yet.` : undefined}><input className="field" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} /></FormRow>
          <FormRow label="Billing date"><DatePicker value={f.date} onChange={(v) => set("date", v)} max={today()} /></FormRow>
          <FormRow label="Amount received now (PHP)" hint="Leave 0 if they have not paid yet. Add payments later from Sales."><input className="field" inputMode="decimal" value={f.paid} onChange={(e) => set("paid", e.target.value)} /></FormRow>
          <FormRow label="Payment method"><select className="field" value={f.method} onChange={(e) => set("method", e.target.value)}>{["Bank transfer", "Cash", "GCash", "Maya", "Card", "Check", "Other"].map((m) => <option key={m}>{m}</option>)}</select></FormRow>
        </div>
      </Form>
    </Modal>
  );
}

function ExpenseForm({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: (m: string) => void }) {
  const { expenses } = useWorkspace();
  const [f, setF] = useState({ description: "", amount: "", date: today(), method: "Cash", vendor: "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  async function save() {
    const amount = Number(f.amount);
    if (!f.description.trim()) return setError("Describe the expense.");
    if (!(amount > 0)) return setError("Enter an amount greater than zero.");
    const r = await expenses.create({ expense_date: f.date, description: f.description.trim(), amount: round2(amount), category_id: null, payment_method: f.method, vendor: f.vendor.trim() || null, notes: null, recurrence: "none", next_due_date: null, project_id: project.id });
    if (r.error) return setError(r.error);
    onDone("Expense added to the project.");
  }
  return (
    <Modal title={`Add expense: ${project.name}`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel="Add expense" onCancel={onClose}>
        <FormRow label="Description *"><input className="field" value={f.description} onChange={(e) => set("description", e.target.value)} autoFocus placeholder="e.g. Stock photos, freelancer fee" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Amount (PHP) *"><input className="field" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} /></FormRow>
          <FormRow label="Date"><DatePicker value={f.date} onChange={(v) => set("date", v)} max={today()} /></FormRow>
          <FormRow label="Payment method"><select className="field" value={f.method} onChange={(e) => set("method", e.target.value)}>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          <FormRow label="Paid to"><input className="field" value={f.vendor} onChange={(e) => set("vendor", e.target.value)} /></FormRow>
        </div>
      </Form>
    </Modal>
  );
}
