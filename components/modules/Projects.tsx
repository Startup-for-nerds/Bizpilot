"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, FolderKanban, Pencil, Plus, Receipt, Search, Trash2 } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { dateLabel, dayKey, money, round2, toNumber } from "@/lib/format";
import { EXPENSE_METHODS } from "@/lib/expenses";
import { clientProfitability, PROJECT_STATUS, PROJECT_TONE, projectStats } from "@/lib/projects";
import type { Project, ProjectStatus } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";
import { StatusBadge } from "./Sales";

const today = () => dayKey(new Date());
const profitTone = (n: number) => (n < 0 ? "text-rose-600" : "text-emerald-700");

export default function Projects() {
  const [tab, setTab] = useState<"projects" | "clients">("projects");
  const [viewing, setViewing] = useState<string | null>(null);
  if (viewing) return <ProjectPage id={viewing} onBack={() => setViewing(null)} />;
  return (
    <div className="space-y-6">
      <div role="tablist" className="inline-flex gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
        {([["projects", "Projects"], ["clients", "Profit by client"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 transition ${tab === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}>{l}</button>)}
      </div>
      {tab === "projects" ? <ProjectList onOpen={setViewing} /> : <ClientProfit />}
    </div>
  );
}

function ProjectList({ onOpen }: { onOpen: (id: string) => void }) {
  const { projects, sales, expenses, customers, notify } = useWorkspace();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("open");
  const [editing, setEditing] = useState(false);
  const client = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "No client";
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return projects.rows.filter((p) => (status === "all" ? true : status === "open" ? ["planned", "active", "on_hold"].includes(p.status) : p.status === status) &&
      (!term || p.name.toLowerCase().includes(term) || client(p.customer_id).toLowerCase().includes(term)))
      .map((p) => ({ p, s: projectStats(p, sales.rows, expenses.rows) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects.rows, sales.rows, expenses.rows, customers.rows, q, status]);
  return (
    <section className="card overflow-hidden">
      <div className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[1fr_200px_auto]">
        <SearchBox value={q} onChange={setQ} placeholder="Search project or client" />
        <select className="field" aria-label="Project status filter" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Open projects</option><option value="all">All projects</option>{(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((s) => <option key={s} value={s}>{PROJECT_STATUS[s]}</option>)}
        </select>
        <button className="btn btn-primary" onClick={() => setEditing(true)}><Plus size={15} /> New project</button>
      </div>
      {projects.loading ? <LoadingState /> : projects.error ? <ErrorState message={projects.error} onRetry={projects.reload} /> : projects.rows.length === 0 ? (
        <EmptyState icon={FolderKanban} title="No projects yet" text="Create a project for each client job. Bill the client from it, add its expenses, and see its profit."
          action={<button className="btn btn-primary" onClick={() => setEditing(true)}><Plus size={15} /> Create your first project</button>} />
      ) : rows.length === 0 ? <EmptyState icon={Search} title="No matches" text="No project matches your search or filter." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Project</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Budget</th><th className="px-5 py-3 text-right">Billed</th><th className="px-5 py-3 text-right">Collected</th><th className="px-5 py-3 text-right">Expenses</th><th className="px-5 py-3 text-right">Profit</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ p, s }) => (
                <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(p.id)}>
                  <td className="px-5 py-4"><div className="font-semibold text-blue-700">{p.name}</div><div className="text-xs text-slate-400">{client(p.customer_id)}{p.due_date ? ` · due ${dateLabel(p.due_date)}` : ""}</div></td>
                  <td className="px-5 py-4"><Badge tone={PROJECT_TONE[p.status]}>{PROJECT_STATUS[p.status]}</Badge></td>
                  <td className="px-5 py-4 text-right text-slate-500">{Number(p.budget) > 0 ? money(Number(p.budget)) : "—"}</td>
                  <td className="px-5 py-4 text-right">{money(s.billed)}{s.budgetUsed != null && <div className="text-xs text-slate-400">{s.budgetUsed}% of budget</div>}</td>
                  <td className="px-5 py-4 text-right">{money(s.collected)}</td><td className="px-5 py-4 text-right">{money(s.expenses)}</td>
                  <td className={`px-5 py-4 text-right font-bold ${profitTone(s.profit)}`}>{money(s.profit)}{s.margin != null && <div className="text-xs font-normal text-slate-400">{s.margin}%</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ProjectForm project={null} onClose={() => setEditing(false)} onSaved={(m, id) => { setEditing(false); notify(m); if (id) onOpen(id); }} />}
    </section>
  );
}

function ClientProfit() {
  const { projects, sales, expenses, customers } = useWorkspace();
  const rows = useMemo(() => clientProfitability(projects.rows, sales.rows, expenses.rows, customers.rows), [projects.rows, sales.rows, expenses.rows, customers.rows]);
  return (
    <section className="card overflow-hidden">
      <p className="border-b border-slate-100 p-4 text-xs text-slate-400">Totals across each client&apos;s projects. Profit = billed minus the expenses linked to those projects. Sales that are not on a project are not included here.</p>
      {rows.length === 0 ? <EmptyState icon={FolderKanban} title="Nothing to show yet" text="Create projects for your clients and bill them to see which clients make you the most." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-3">Client</th><th className="px-5 py-3 text-right">Projects</th><th className="px-5 py-3 text-right">Billed</th><th className="px-5 py-3 text-right">Collected</th><th className="px-5 py-3 text-right">Still owed</th><th className="px-5 py-3 text-right">Expenses</th><th className="px-5 py-3 text-right">Profit</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.customer_id ?? "none"}><td className="px-5 py-4 font-semibold">{r.name}</td><td className="px-5 py-4 text-right">{r.projects}</td><td className="px-5 py-4 text-right">{money(r.billed)}</td><td className="px-5 py-4 text-right">{money(r.collected)}</td>
                  <td className="px-5 py-4 text-right text-amber-700">{money(r.outstanding)}</td><td className="px-5 py-4 text-right">{money(r.expenses)}</td><td className={`px-5 py-4 text-right font-bold ${profitTone(r.profit)}`}>{money(r.profit)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- One project */
function ProjectPage({ id, onBack }: { id: string; onBack: () => void }) {
  const { projects, sales, expenses, customers, projectsApi, canDelete, notify } = useWorkspace();
  const p = projects.rows.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const [billing, setBilling] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [link, setLink] = useState("");
  if (!p) return <div className="space-y-4"><button className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700" onClick={onBack}><ArrowLeft size={15} /> Back to projects</button><EmptyState icon={FolderKanban} title="Project not found" text="It may have been deleted." /></div>;
  const s = projectStats(p, sales.rows, expenses.rows);
  const mySales = sales.rows.filter((x) => x.project_id === p.id).sort((a, b) => b.sale_date.localeCompare(a.sale_date));
  const myExpenses = expenses.rows.filter((x) => x.project_id === p.id).sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  const client = customers.rows.find((c) => c.id === p.customer_id)?.name;
  const linkable = sales.rows.filter((x) => !x.project_id && (!p.customer_id || x.customer_id === p.customer_id)).slice(0, 50);
  const stat = (l: string, v: string, tone = "") => <div className="rounded-xl bg-slate-50 p-3 text-center"><div className="text-xs text-slate-400">{l}</div><div className={`mt-1 font-extrabold ${tone}`}>{v}</div></div>;

  return (
    <div className="space-y-6">
      <button className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:underline" onClick={onBack}><ArrowLeft size={15} /> Back to projects</button>
      <section className="card p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-extrabold">{p.name}</h2><Badge tone={PROJECT_TONE[p.status]}>{PROJECT_STATUS[p.status]}</Badge></div>
            <p className="mt-1 text-sm text-slate-500">{client ?? "No client"}{p.start_date ? ` · starts ${dateLabel(p.start_date)}` : ""}{p.due_date ? ` · due ${dateLabel(p.due_date)}` : ""}</p>
            {p.description && <p className="mt-2 text-sm text-slate-600">{p.description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="field !w-auto" aria-label="Change project status" value={p.status} onChange={async (e) => { const r = await projects.update(p.id, { status: e.target.value as ProjectStatus }); notify(r.error ?? "Status updated."); }}>
              {(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((x) => <option key={x} value={x}>{PROJECT_STATUS[x]}</option>)}
            </select>
            <button className="btn btn-light" onClick={() => setEditing(true)}><Pencil size={14} /> Edit</button>
            {canDelete && <button aria-label="Delete project" className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(true)}><Trash2 size={16} /></button>}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stat("Budget", Number(p.budget) > 0 ? money(Number(p.budget)) : "—")}{stat("Billed", money(s.billed))}{stat("Collected", money(s.collected))}
          {stat("Still owed", money(s.outstanding), s.outstanding > 0 ? "text-amber-700" : "")}{stat("Expenses", money(s.expenses))}{stat("Profit", money(s.profit) + (s.margin != null ? ` (${s.margin}%)` : ""), profitTone(s.profit))}
        </div>
        {s.budgetUsed != null && (
          <div className="mt-4"><div className="flex justify-between text-xs text-slate-500"><span>Billed so far</span><span>{s.budgetUsed}% of the {money(Number(p.budget))} budget</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${s.budgetUsed > 100 ? "bg-amber-500" : "bg-blue-600"}`} style={{ width: `${Math.min(100, s.budgetUsed)}%` }} /></div></div>
        )}
        {p.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{p.notes}</p>}
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between"><h3 className="font-bold">Billing</h3><button className="btn btn-primary" onClick={() => setBilling(true)}><Receipt size={15} /> Bill client</button></div>
        {mySales.length === 0 ? <p className="mt-2 text-sm text-slate-400">Nothing billed yet. Use “Bill client” for a deposit, milestone or final invoice.</p> : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {mySales.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><div className="truncate font-semibold">{x.description}</div><div className="mt-1 text-xs text-slate-400">{dateLabel(x.sale_date)} · received {money(toNumber(x.amount_paid))}</div></div>
                <div className="flex shrink-0 items-center gap-3"><StatusBadge status={x.payment_status} saleDate={x.sale_date} /><strong>{money(toNumber(x.amount))}</strong>
                  <button className="text-xs font-semibold text-slate-400 hover:text-rose-600" onClick={async () => { const r = await projectsApi.setSaleProject(x.id, null); notify(r.error ?? "Removed from this project."); }}>Unlink</button></div>
              </li>
            ))}
          </ul>
        )}
        {linkable.length > 0 && (
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
            <select className="field sm:max-w-md" aria-label="Link an existing sale" value={link} onChange={(e) => setLink(e.target.value)}>
              <option value="">Link an existing sale to this project…</option>{linkable.map((x) => <option key={x.id} value={x.id}>{dateLabel(x.sale_date)} · {x.description} · {money(toNumber(x.amount))}</option>)}
            </select>
            <button className="btn btn-light" disabled={!link} onClick={async () => { const r = await projectsApi.setSaleProject(link, p.id); setLink(""); notify(r.error ?? "Sale linked to the project."); }}>Link sale</button>
          </div>
        )}
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between"><h3 className="font-bold">Project expenses</h3><button className="btn btn-light" onClick={() => setAddingExpense(true)}><Plus size={15} /> Add expense</button></div>
        {myExpenses.length === 0 ? <p className="mt-2 text-sm text-slate-400">No expenses on this project. You can also pick a project when adding any expense in the Expenses tab.</p> : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {myExpenses.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-3"><div><div className="font-semibold">{x.description}</div><div className="mt-1 text-xs text-slate-400">{dateLabel(x.expense_date)}{x.vendor ? ` · ${x.vendor}` : ""}</div></div><strong>{money(toNumber(x.amount))}</strong></li>
            ))}
          </ul>
        )}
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
          <FormRow label="Start date"><input className="field" type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></FormRow>
          <FormRow label="Due date"><input className="field" type="date" value={f.due_date} min={f.start_date || undefined} onChange={(e) => set("due_date", e.target.value)} /></FormRow>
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
          <FormRow label="Billing date"><input className="field" type="date" value={f.date} max={today()} onChange={(e) => set("date", e.target.value)} /></FormRow>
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
          <FormRow label="Date"><input className="field" type="date" value={f.date} max={today()} onChange={(e) => set("date", e.target.value)} /></FormRow>
          <FormRow label="Payment method"><select className="field" value={f.method} onChange={(e) => set("method", e.target.value)}>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          <FormRow label="Paid to"><input className="field" value={f.vendor} onChange={(e) => set("vendor", e.target.value)} /></FormRow>
        </div>
      </Form>
    </Modal>
  );
}
