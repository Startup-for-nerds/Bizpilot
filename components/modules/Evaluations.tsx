"use client";

import { useMemo, useState } from "react";
import { Copy, FileText, Link2, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { dayLabel, localDate } from "@/lib/services";
import { formatBytes } from "@/lib/receipts";
import type { Evaluation } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal, SearchBox } from "../ui";

const ACCEPT = "application/pdf,.docx,image/*";

/**
 * Evaluations: a short note and/or a file about a client (therapy and similar services).
 * Who can open one is decided by the database: the person who wrote it, the employees assigned to its appointment
 * (through their linked login) and the owner/admins. The client or guardian gets an expiring private link.
 */
export default function Evaluations() {
  const { evaluations, evaluationsApi, evaluationShares, customers, appointments, isDemo, user, role, notify } = useWorkspace();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Evaluation | "new" | null>(null);
  const [sharing, setSharing] = useState<Evaluation | null>(null);
  const [deleting, setDeleting] = useState<Evaluation | null>(null);
  const isAdmin = isDemo || role === "owner" || role === "admin";
  const cust = (id: string) => customers.rows.find((c) => c.id === id)?.name ?? "Client";
  const svc = (id: string | null) => appointments.rows.find((a) => a.id === id);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return evaluations.rows.filter((e) => !t || [e.title, cust(e.customer_id), e.file_name ?? "", e.summary ?? ""].some((v) => v.toLowerCase().includes(t)))
      .sort((a, b) => b.evaluation_date.localeCompare(a.evaluation_date) || b.created_at.localeCompare(a.created_at));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evaluations.rows, customers.rows, q]);

  async function open(e: Evaluation) {
    const url = await evaluationsApi.fileUrl(e);
    if (!url) return notify("Could not open the file.");
    window.open(url, "_blank", "noopener,noreferrer");
  }
  const liveShares = (id: string) => evaluationShares.rows.filter((s) => s.evaluation_id === id && !s.revoked_at && new Date(s.expires_at) > new Date()).length;

  return (
    <section className="card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-slate-100 bg-emerald-50/60 p-4 text-xs leading-5 text-emerald-900">
        <ShieldCheck size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p><strong>Confidential.</strong> An evaluation can be opened only by the person who wrote it, the employees assigned to its appointment, and the owner and admins. To give a copy to the client or guardian, create a private link that expires.</p>
      </div>
      <div className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[1fr_auto]">
        <SearchBox value={q} onChange={setQ} placeholder="Search title, client or file name" />
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> New evaluation</button>
      </div>
      {evaluations.loading ? <LoadingState /> : evaluations.error ? <ErrorState message={evaluations.error} onRetry={evaluations.reload} /> : evaluations.rows.length === 0 ? (
        <EmptyState icon={Lock} title="No evaluations you can see yet" text="Add an evaluation after a session: a short note, a file (PDF, Word or photo), or both. You only see evaluations you wrote or are assigned to."
          action={<button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> Add an evaluation</button>} />
      ) : rows.length === 0 ? <EmptyState icon={FileText} title="Nothing here" text="No evaluation matches your search." /> : (
        <ul className="divide-y divide-slate-100">
          {rows.map((e) => {
            const a = svc(e.appointment_id), mine = isDemo || e.author_id === user?.id, live = liveShares(e.id);
            return (
              <li key={e.id} className="flex flex-col gap-3 p-5 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{e.title}</span>{live > 0 && <Badge tone="blue">{live} active link{live > 1 ? "s" : ""}</Badge>}{!mine && <Badge tone="slate">Written by a colleague</Badge>}</div>
                  <div className="mt-1 text-xs text-slate-500">{cust(e.customer_id)} · {dayLabel(e.evaluation_date + "T12:00:00")}{a ? ` · ${a.service_name}` : ""}</div>
                  {e.summary && <p className="mt-2 max-w-2xl whitespace-pre-line text-sm text-slate-600">{e.summary}</p>}
                  {e.file_name && <button className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200" onClick={() => open(e)}><FileText size={13} /> {e.file_name}{e.size_bytes ? ` · ${formatBytes(e.size_bytes)}` : ""}</button>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button className="btn btn-secondary" onClick={() => setSharing(e)}><Link2 size={14} /> Share with client</button>
                  {mine && <button aria-label={`Edit ${e.title}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setEditing(e)}><Pencil size={15} /></button>}
                  {(mine || isAdmin) && <button aria-label={`Delete ${e.title}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => setDeleting(e)}><Trash2 size={15} /></button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <EvaluationForm ev={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {sharing && <ShareDialog ev={sharing} onClose={() => setSharing(null)} />}
      {deleting && <ConfirmDialog title="Delete evaluation?" message={`"${deleting.title}" and its file will be deleted for good, and any link already sent stops working.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await evaluationsApi.remove(deleting); setDeleting(null); notify(r.error ?? "Evaluation deleted."); }} />}
    </section>
  );
}

function EvaluationForm({ ev, onClose, onSaved }: { ev: Evaluation | null; onClose: () => void; onSaved: (m: string) => void }) {
  const { evaluationsApi, customers, appointments, staff, appointmentStaff } = useWorkspace();
  const [f, setF] = useState({ customer_id: ev?.customer_id ?? "", appointment_id: ev?.appointment_id ?? "", title: ev?.title ?? "", date: ev?.evaluation_date ?? localDate(new Date()), summary: ev?.summary ?? "" });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const forClient = appointments.rows.filter((a) => a.customer_id === f.customer_id && a.status !== "cancelled").sort((x, y) => y.starts_at.localeCompare(x.starts_at));
  const crew = f.appointment_id ? appointmentStaff.rows.filter((l) => l.appointment_id === f.appointment_id).map((l) => staff.rows.find((s) => s.id === l.staff_id)?.name).filter(Boolean) : [];
  async function save() {
    if (!ev && !f.customer_id) return setError("Choose the client.");
    if (!f.title.trim()) return setError("Enter a title, for example “Speech evaluation – November”.");
    if (!f.summary.trim() && !file && !ev) return setError("Add a short note, a file, or both.");
    const r = ev ? await evaluationsApi.update(ev.id, { title: f.title, evaluation_date: f.date, summary: f.summary })
      : await evaluationsApi.create({ customer_id: f.customer_id, appointment_id: f.appointment_id || null, title: f.title, evaluation_date: f.date, summary: f.summary }, file);
    if (r.error) return setError(r.error);
    onSaved(ev ? "Evaluation updated." : "Evaluation saved.");
  }
  return (
    <Modal title={ev ? "Edit evaluation" : "New evaluation"} subtitle="Confidential. Only you, the assigned employees and the owner/admins can open it." onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={ev ? "Save changes" : "Save evaluation"} onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Client *"><select className="field" disabled={!!ev} value={f.customer_id} onChange={(e) => { set("customer_id", e.target.value); set("appointment_id", ""); }}><option value="">Choose a client</option>{customers.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FormRow>
          <FormRow label="Date"><input className="field" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></FormRow>
        </div>
        <FormRow label="For which appointment?" hint={ev ? "The appointment cannot be changed after saving." : crew.length ? `Employees on it can open this evaluation: ${crew.join(", ")}.` : "Optional. Choosing one lets the employees assigned to it open this evaluation. Without one, only you and the owner/admins can."}>
          <select className="field" disabled={!!ev || !f.customer_id} value={f.appointment_id} onChange={(e) => set("appointment_id", e.target.value)}>
            <option value="">{f.customer_id ? "No appointment (only me and the owner/admins)" : "Choose a client first"}</option>
            {forClient.map((a) => <option key={a.id} value={a.id}>{a.service_name} · {dayLabel(a.starts_at)}</option>)}
          </select>
        </FormRow>
        <FormRow label="Title *"><input className="field" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Progress evaluation – November" /></FormRow>
        <FormRow label="Short note" hint="Shown to the client or guardian together with the file."><textarea className="field" rows={4} value={f.summary} onChange={(e) => set("summary", e.target.value)} /></FormRow>
        {!ev && <FormRow label="File (PDF, Word or photo, up to 10 MB)"><input className="field" type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></FormRow>}
        {ev && <p className="text-xs text-slate-400">To replace the file, add a new evaluation and delete this one.</p>}
      </Form>
    </Modal>
  );
}

function ShareDialog({ ev, onClose }: { ev: Evaluation; onClose: () => void }) {
  const { evaluationsApi, evaluationShares, isDemo, customers, notify } = useWorkspace();
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ url: string; pin: string; expires: string } | null>(null);
  const shares = evaluationShares.rows.filter((s) => s.evaluation_id === ev.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const client = customers.rows.find((c) => c.id === ev.customer_id)?.name ?? "the client";
  const state = (s: (typeof shares)[number]) => (s.revoked_at ? ["slate", "Switched off"] : s.locked_at ? ["rose", "Locked"] : new Date(s.expires_at) <= new Date() ? ["amber", "Expired"] : ["green", "Active"]) as ["slate" | "amber" | "green" | "rose", string];
  const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  async function create() {
    setBusy(true); setError("");
    const r = await evaluationsApi.share(ev.id, label, Number(days));
    setBusy(false);
    if (r.error || !r.url) return setError(r.error ?? "Could not create the link.");
    setMade({ url: r.url, pin: r.pin ?? "", expires: r.expires_at ?? "" }); setLabel("");
  }
  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); notify(`${what} copied.`); } catch { notify(`Select the ${what.toLowerCase()} and copy it.`); }
  }
  return (
    <Modal title="Share with the client" subtitle={`${ev.title} · ${client}`} onClose={onClose} wide>
      <div className="space-y-5">
        {isDemo && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">Demo mode: this link will not open for anyone, because nothing is saved to a database. In your connected workspace it works.</p>}
        {made ? (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-900">Link and PIN created. They are shown only now, so copy both before closing.</p>
            <div className="flex gap-2"><input readOnly aria-label="Private link" className="field text-xs" value={made.url} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="btn btn-primary" onClick={() => copy(made.url, "Link")}><Copy size={14} /> Copy link</button></div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-3">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">PIN</span>
              <span aria-label="PIN" className="font-mono text-2xl font-extrabold tracking-[0.3em] text-slate-900">{made.pin}</span>
              <button type="button" className="btn btn-secondary" onClick={() => copy(made.pin, "PIN")}><Copy size={14} /> Copy PIN</button>
            </div>
            <p className="text-xs leading-5 text-emerald-800"><strong>Send the link and the PIN separately</strong>, for example the link by message and the PIN by a phone call, so one lost message is not enough to open it. Five wrong PINs lock the link for good.{made.expires ? ` The link stops working on ${when(made.expires)}.` : ""}</p>
            <button type="button" className="text-xs font-semibold text-emerald-900 underline" onClick={() => setMade(null)}>Create another link</button>
          </div>
        ) : (
          <form className="grid gap-3 sm:grid-cols-[1fr_150px_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <FormRow label="Who is it for? (just a label)"><input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Mother of Kid A" /></FormRow>
            <FormRow label="Link works for"><select className="field" value={days} onChange={(e) => setDays(e.target.value)}>{[["1", "1 day"], ["3", "3 days"], ["7", "7 days"], ["14", "14 days"], ["30", "30 days"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FormRow>
            <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create link"}</button>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <div>
          <h4 className="mb-2 text-sm font-bold">Links made for this evaluation</h4>
          {shares.length === 0 ? <p className="text-sm text-slate-400">None yet.</p> : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
              {shares.map((s) => { const [tone, text] = state(s); return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div><span className="font-semibold">{s.label || "Link"}</span> <Badge tone={tone}>{text}</Badge>
                    <div className="text-xs text-slate-500">{s.locked_at ? "Locked after 5 wrong PINs · " : ""}Made {when(s.created_at)} · expires {when(s.expires_at)} · opened {s.opened_count} time{s.opened_count === 1 ? "" : "s"}{s.last_opened_at ? `, last ${when(s.last_opened_at)}` : ""}</div></div>
                  {tone === "green" && <button className="btn btn-secondary" onClick={async () => { const r = await evaluationsApi.revoke(s.id); notify(r.error ?? "Link switched off."); }}>Switch off</button>}
                </li>); })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
