"use client";

import { useMemo, useState } from "react";
import { Info, Pencil, Plus, Repeat, Search, Trash2, Wallet } from "lucide-react";
import { amountMatches } from "@/lib/search";
import { useWorkspace } from "@/lib/workspace";
import { dateLabel, dayKey, money, round2, toNumber } from "@/lib/format";
import { EXPENSE_METHODS, RECURRENCE_LABEL, expenseCategory, nextDue } from "@/lib/expenses";
import type { Expense } from "@/lib/types";
import type { NavFilter } from "@/lib/dashboard";
import { PendingFiles, ReceiptBadge, ReceiptList } from "../Receipts";
import { Badge, ConfirmDialog, DateRange, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";

export default function Expenses({ initial }: { initial?: NavFilter }) {
  const { expenses, categories, receipts, canDelete, notify } = useWorkspace();
  const [q, setQ] = useState(initial?.q ?? "");
  const [cat, setCat] = useState(initial?.cat ?? "all");
  const [method, setMethod] = useState("all");
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);

  const expenseCats = categories.rows.filter((c) => c.kind === "expense");

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return expenses.rows
      .filter((e) =>
        (cat === "all" || (cat === "none" ? !e.category_id && !e.category : e.category_id === cat)) &&
        (method === "all" || e.payment_method === method) &&
        (!from || e.expense_date >= from) && (!to || e.expense_date <= to) &&
        (!term || ([e.description, e.vendor, e.notes, expenseCategory(e, categories.rows)].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, [e.amount]))))
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
  }, [expenses.rows, categories.rows, q, cat, method, from, to]);

  const filtered = q || cat !== "all" || method !== "all" || from || to;
  const total = round2(rows.reduce((t, e) => t + toNumber(e.amount), 0));
  const loading = expenses.loading || categories.loading;
  const error = expenses.error || categories.error;

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
        <div><h2 className="font-bold">Expenses</h2><p className="mt-1 text-xs text-slate-400">{expenses.rows.length} recorded</p></div>
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add expense</button>
      </div>

      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <SearchBox className="sm:col-span-2 lg:col-span-1" value={q} onChange={setQ} placeholder="Search description, vendor or amount" />
        <select aria-label="Category filter" className="field" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option><option value="none">Uncategorized</option>{expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Payment method filter" className="field" value={method} onChange={(e) => setMethod(e.target.value)}><option value="all">All payment methods</option>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
        <DateRange className="sm:col-span-2 lg:col-span-1" from={from} to={to} onFrom={setFrom} onTo={setTo} />
      </div>
      {filtered && !loading && !error && expenses.rows.length > 0 && (
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs text-slate-500">
          <span>Showing {rows.length} of {expenses.rows.length}</span><span>Total of shown: <strong className="text-slate-800">{money(total)}</strong></span>
        </div>
      )}

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => { expenses.reload(); categories.reload(); }} /> :
        expenses.rows.length === 0 ? (
          <EmptyState icon={Wallet} title="No expenses yet" text="Record rent, supplies, salaries and other costs, and attach the receipt photo."
            action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add your first expense</button>} />
        ) : rows.length === 0 ? <EmptyState icon={Search} title="No matches" text="No expenses match your search or filters." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr>
                <th className="px-5 py-3">Date</th><th className="px-5 py-3">Description</th><th className="px-5 py-3">Category</th><th className="px-5 py-3">Paid by</th><th className="px-5 py-3 text-right">Amount</th><th className="px-5 py-3" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-500">{dateLabel(e.expense_date)}</td>
                    <td className="px-5 py-4"><div className="font-semibold">{e.description}<ReceiptBadge kind="expense" recordId={e.id} />
                      {e.recurrence !== "none" && <span className="ml-2 align-middle"><Badge tone="blue"><Repeat size={10} className="mr-1 inline" />{RECURRENCE_LABEL[e.recurrence]}</Badge></span>}</div>
                      {e.vendor && <div className="mt-0.5 text-xs text-slate-400">{e.vendor}</div>}</td>
                    <td className="px-5 py-4 text-slate-500">{expenseCategory(e, categories.rows)}</td>
                    <td className="px-5 py-4 text-slate-500">{e.payment_method}</td>
                    <td className="px-5 py-4 text-right font-bold">{money(toNumber(e.amount))}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <button aria-label={`Edit ${e.description}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(e)}><Pencil size={15} /></button>
                      {canDelete && <button aria-label={`Delete ${e.description}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(e)}><Trash2 size={15} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {editing && <ExpenseForm expense={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog title="Delete expense?" message={`"${deleting.description}" and its receipt photos will be permanently removed.`} onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            const cleared = await receipts.removeAllFor("expense", deleting.id);
            if (cleared.error) { setDeleting(null); notify(cleared.error); return; }
            const r = await expenses.remove(deleting.id); setDeleting(null); notify(r.error ?? "Expense deleted.");
          }} />
      )}
    </section>
  );
}

function ExpenseForm({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const { expenses, categories, receipts, notify, projects, business, can } = useWorkspace();
  const projectsOn = !!business?.modules?.projects && can("view_projects");
  const expenseCats = categories.rows.filter((c) => c.kind === "expense");
  const [f, setF] = useState({
    date: expense?.expense_date ?? dayKey(new Date()), description: expense?.description ?? "", amount: expense ? String(expense.amount) : "",
    categoryId: expense?.category_id ?? "", newCategory: "", method: expense?.payment_method ?? "Cash", vendor: expense?.vendor ?? "",
    notes: expense?.notes ?? "", recurrence: (expense?.recurrence ?? "none") as Expense["recurrence"], projectId: expense?.project_id ?? "",
  });
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    const value = round2(Number(f.amount));
    if (!f.description.trim()) return setError("Enter a description.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount greater than zero.");
    if (!f.date) return setError("Choose the expense date.");

    let categoryId: string | null = f.categoryId && f.categoryId !== "__new" ? f.categoryId : null;
    if (f.categoryId === "__new") {
      const name = f.newCategory.trim();
      if (!name) return setError("Enter a name for the new category.");
      const existing = expenseCats.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (existing) categoryId = existing.id;
      else {
        const made = await categories.create({ kind: "expense", name });
        if (made.error || !made.row) return setError(made.error ?? "Could not create the category.");
        categoryId = made.row.id;
      }
    }

    const values = {
      expense_date: f.date, description: f.description.trim(), amount: value, category_id: categoryId, payment_method: f.method,
      vendor: f.vendor.trim() || null, notes: f.notes.trim() || null, recurrence: f.recurrence, next_due_date: nextDue(f.date, f.recurrence),
      ...(projectsOn ? { project_id: f.projectId || null } : {}),
    };
    let newId: string | undefined;
    if (expense) {
      const res = await expenses.update(expense.id, values);
      if (res.error) return setError(res.error);
    } else {
      const res = await expenses.create(values);
      if (res.error) return setError(res.error);
      newId = res.row?.id;
    }

    let message = expense ? "Expense updated." : "Expense added.";
    if (newId && files.length) {
      const problems = await receipts.uploadMany("expense", newId, files);
      if (problems.length) message = `Expense saved, but ${problems.length} receipt(s) could not be uploaded: ${problems[0]} Open the expense to add them again.`;
    }
    notify(message);
    onClose();
  }

  return (
    <Modal title={expense ? "Edit expense" : "Add expense"} onClose={onClose} wide>
      <Form onSubmit={save} error={error} submitLabel={expense ? "Save changes" : "Add expense"} onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Date *"><input className="field" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></FormRow>
          <FormRow label="Amount (PHP) *"><input className="field" type="number" min="0" step="0.01" value={f.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" /></FormRow>
        </div>
        <FormRow label="Description *"><input className="field" value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="e.g. Office supplies" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Category">
            <select className="field" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              <option value="">Uncategorized</option>{expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ New category…</option>
            </select>
          </FormRow>
          {f.categoryId === "__new" ? <FormRow label="New category name"><input className="field" value={f.newCategory} onChange={(e) => set("newCategory", e.target.value)} /></FormRow> : <span />}
          <FormRow label="Payment method"><select className="field" value={f.method} onChange={(e) => set("method", e.target.value)}>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}</select></FormRow>
          <FormRow label="Vendor / paid to"><input className="field" value={f.vendor} onChange={(e) => set("vendor", e.target.value)} /></FormRow>
        </div>
        {projectsOn && <FormRow label="Project (optional)" hint="Counts this expense against the project's profit."><select className="field" value={f.projectId} onChange={(e) => set("projectId", e.target.value)}><option value="">Not on a project</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></FormRow>}
        <FormRow label="Repeats">
          <select className="field" value={f.recurrence} onChange={(e) => set("recurrence", e.target.value as Expense["recurrence"])}>
            {Object.entries(RECURRENCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </FormRow>
        {f.recurrence !== "none" && (
          <p className="flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-slate-600"><Info size={14} className="mt-0.5 shrink-0 text-blue-600" />
            Next due: {dateLabel(nextDue(f.date, f.recurrence) ?? f.date)}. This is saved for later. Automatic creation of recurring expenses is not active yet, so you still add each one yourself.</p>
        )}
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
        {expense ? <ReceiptList kind="expense" recordId={expense.id} /> : <PendingFiles files={files} onChange={setFiles} />}
      </Form>
    </Modal>
  );
}
