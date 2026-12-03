"use client";

import { DatePicker } from "../DatePicker";
import { useMemo, useState } from "react";
import { Info, Plus, Repeat, Search, Trash2, Wallet } from "lucide-react";
import { amountMatches } from "@/lib/search";
import { useWorkspace } from "@/lib/workspace";
import { dateLabel, dayKey, money, round2, toNumber } from "@/lib/format";
import { EXPENSE_METHODS, RECURRENCE_LABEL, expenseCategory, nextDue } from "@/lib/expenses";
import type { Expense } from "@/lib/types";
import type { NavFilter } from "@/lib/dashboard";
import { PendingFiles, ReceiptBadge, ReceiptList } from "../Receipts";
import { ConfirmDialog, DateRange, EmptyState, FilterSummary, Form, FormRow, IconButton, ListBody, ListHeader, Modal, SearchBox, State } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { opt, searchPage } from "@/lib/search-api";

export default function Expenses({ initial }: { initial?: NavFilter }) {
  const { expenses, categories, receipts, canDelete, notify, business, isDemo, can } = useWorkspace();
  const [q, setQ] = useState(initial?.q ?? "");
  const [cat, setCat] = useState(initial?.cat ?? "all");
  const [method, setMethod] = useState("all");
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);

  const expenseCats = categories.rows.filter((c) => c.kind === "expense");

  // Demo mode: filter the sample rows in memory, the same way the database function does.
  const demoRows = useMemo(() => {
    if (!isDemo) return [];
    const term = q.trim().toLowerCase();
    return expenses.rows
      .filter((e) =>
        (cat === "all" || (cat === "none" ? !e.category_id : e.category_id === cat)) &&
        (method === "all" || e.payment_method === method) &&
        (!from || e.expense_date >= from) && (!to || e.expense_date <= to) &&
        (!term || ([e.description, e.vendor, e.notes, expenseCategory(e, categories.rows)].some((v) => v?.toLowerCase().includes(term)) || amountMatches(term, [e.amount]))))
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
  }, [isDemo, expenses.rows, categories.rows, q, cat, method, from, to]);

  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_category: opt(cat), p_method: opt(method), p_from: from || null, p_to: to || null };
  const list = useServerList<Expense & { category_name?: string }>({
    query: JSON.stringify(params), version: expenses.version, remote: !isDemo && !!business, demoRows,
    fetchPage: (after) => searchPage("search_expenses", params, after),
  });
  const filtered = !!(q.trim() || cat !== "all" || method !== "all" || from || to);
  const count = list.total ?? list.rows.length;
  const clear = () => { setQ(""); setCat("all"); setMethod("all"); setFrom(""); setTo(""); };

  return (
    <section>
      <ListHeader top summary={list.status === "loading" ? "Loading expenses" : filtered ? "Filtered expenses" : `${count.toLocaleString("en-PH")} expense${count === 1 ? "" : "s"} recorded${can("view_expenses") ? "" : " (yours only)"}`} action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add expense</button>} />

      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_200px_200px_auto]">
        <SearchBox className="sm:col-span-2 xl:col-span-1" value={q} onChange={setQ} placeholder="Search description, vendor or amount" />
        <select aria-label="Category" className="field" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option><option value="none">Uncategorized</option>{expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Payment method" className="field" value={method} onChange={(e) => setMethod(e.target.value)}><option value="all">All payment methods</option>{EXPENSE_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
        <DateRange className="sm:col-span-2 xl:col-span-1 xl:w-[22rem]" from={from} to={to} onFrom={setFrom} onTo={setTo} />
      </div>
      {filtered && list.status === "ready" && (
        <FilterSummary shown={count} total={isDemo ? expenses.rows.length : null} amount={money(list.amount ?? round2(list.rows.reduce((t, e) => t + toNumber(e.amount), 0)))} onClear={clear} />
      )}

      <ListBody list={list} filtered={filtered}
        empty={<EmptyState icon={Wallet} title="No expenses yet" text="Record rent, supplies, salaries and other costs, and attach the receipt photo."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add your first expense</button>} />}
        noMatch={<EmptyState icon={Search} title="No matches" text="No expenses match your search or filters." action={<button className="btn btn-light" onClick={clear}>Clear filters</button>} />}>
        <div className="list">
          {list.rows.map((e) => (
            <div key={e.id} className="flex items-center pr-2">
              <button type="button" className="row flex-1" onClick={() => setEditing(e)} aria-label={`Edit ${e.description}`}>
                <span className="row-title">{e.description}<ReceiptBadge kind="expense" recordId={e.id} /></span>
                <span className="row-amount">{money(toNumber(e.amount))}</span>
                <span className="row-detail">{[dateLabel(e.expense_date), e.category_name ?? expenseCategory(e, categories.rows), e.vendor, e.payment_method].filter(Boolean).join(", ")}</span>
                {e.recurrence !== "none" ? <State tone="info" icon={Repeat}>{RECURRENCE_LABEL[e.recurrence]}</State> : <span />}
              </button>
              {canDelete && <IconButton label={`Delete ${e.description}`} tone="danger" onClick={() => setDeleting(e)}><Trash2 size={18} /></IconButton>}
            </div>
          ))}
        </div>
      </ListBody>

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
          <FormRow label="Date *"><DatePicker value={f.date} onChange={(v) => set("date", v)} /></FormRow>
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
          <p className="flex items-start gap-2 text-sm text-slate-600"><Info size={16} className="mt-0.5 shrink-0 text-blue-600" />
            Next due: {dateLabel(nextDue(f.date, f.recurrence) ?? f.date)}. This is saved for later. Automatic creation of recurring expenses is not active yet, so you still add each one yourself.</p>
        )}
        <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
        {expense ? <ReceiptList kind="expense" recordId={expense.id} /> : <PendingFiles files={files} onChange={setFiles} />}
      </Form>
    </Modal>
  );
}
