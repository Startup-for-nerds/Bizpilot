"use client";

import { useState } from "react";
import { BellRing, CalendarClock, FileDown, FileText, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { downloadPdf, pdfMoney, safeName } from "@/lib/pdf";
import {
  ALL_SECTIONS, FREQUENCY_PERIOD_NOTE, MANUAL_PERIODS, SECTION_LABEL, WEEKDAYS, describeSchedule,
  type Frequency, type ReportRun, type ReportSchedule, type Section,
} from "@/lib/schedules";
import { dateLabel, money } from "@/lib/format";
import type { PdfBlock } from "@/lib/pdf";
import { pctChange } from "@/lib/dashboard";
import { Badge, ConfirmDialog, EmptyState, ErrorState, Form, FormRow, LoadingState, Modal } from "../ui";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-PH", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const periodLabel = (a: string, b: string) => (a === b ? dateLabel(a) : `${dateLabel(a)} – ${dateLabel(b)}`);
const STATUS_TONE = { generated: "blue", sending: "amber", sent: "green", failed: "amber", skipped: "slate" } as const;
const STATUS_LABEL = { generated: "Saved", sending: "Sending", sent: "Emailed", failed: "Failed", skipped: "Skipped" } as const;
const statusText = (r: ReportRun) => (r.status === "sending" && r.attempts > 0 ? `Retrying (${r.attempts}/3)` : STATUS_LABEL[r.status]);

export default function AutomatedReports() {
  const { reportSchedules, reportRuns, notificationPrefs, generateReport, canDelete, user, business, notify, can } = useWorkspace();
  // Saved reports hold profit and every sale and expense, so saving one needs all of these (the database checks the same).
  const canGenerate = canDelete && can("view_all_sales") && can("view_expenses") && can("view_costs");
  const [editing, setEditing] = useState<ReportSchedule | "new" | null>(null);
  const [deleting, setDeleting] = useState<ReportSchedule | null>(null);
  const [viewing, setViewing] = useState<ReportRun | null>(null);
  const [period, setPeriod] = useState("yesterday");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const isDemo = business?.id === "demo";

  const me = user?.id ?? "demo";
  const prefs = notificationPrefs.rows.find((p) => p.user_id === me);
  const emailReports = prefs?.email_reports ?? true;
  const failureAlerts = prefs?.delivery_failure_alerts ?? true;
  async function setPref(values: { email_reports?: boolean; delivery_failure_alerts?: boolean }) {
    const r = prefs ? await notificationPrefs.update(prefs.id, values) : await notificationPrefs.create({ user_id: me, email_reports: emailReports, delivery_failure_alerts: failureAlerts, ...values });
    if (r.error) notify(r.error); else notify("Preference saved.");
  }

  /** Queue a schedule to run at the next 5-minute check (the background job does the sending). */
  async function sendNow(s: ReportSchedule) {
    if (isDemo) { notify("Sending email needs a connected project. Preview mode only shows how it looks."); return; }
    const r = await reportSchedules.update(s.id, { next_run_at: new Date().toISOString() });
    notify(r.error ?? "Queued. The report will be emailed within about 5 minutes. Check the history below.");
  }

  async function generate() {
    const p = MANUAL_PERIODS.find((x) => x.key === period)!;
    const { from, to } = p.range();
    setGenerating(true); setGenError("");
    const r = await generateReport(p.frequency, from, to, ALL_SECTIONS);
    setGenerating(false);
    if (r.error) { setGenError(r.error); return; }
    notify("Report generated and saved to the history.");
  }

  return (
    <div className="space-y-6">
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
        <strong>Emails go out only after email delivery is set up for your project</strong> (see <code>docs/EMAIL_SETUP.md</code>). Until then schedules and reports are saved here but nothing is emailed.
        Reports are checked every 5 minutes, so an email can arrive up to about 5 minutes after the scheduled time.
      </p>

      {/* Schedules */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div><h2 className="font-bold">Report schedules</h2>
            <p className="mt-1 text-xs text-slate-400">A daily report covers the previous day, a weekly one the previous Monday–Sunday, a monthly one the previous month.</p></div>
          {canDelete && <button className="btn btn-primary shrink-0" onClick={() => setEditing("new")}><Plus size={16} /> New schedule</button>}
        </div>
        {reportSchedules.loading ? <LoadingState /> : reportSchedules.error ? <ErrorState message={reportSchedules.error} onRetry={reportSchedules.reload} /> :
          reportSchedules.rows.length === 0 ? <EmptyState icon={CalendarClock} title="No schedules yet" text={canDelete ? "Create a daily, weekly or monthly report and choose who should receive it." : "Owners, admins and managers can create schedules."} /> : (
          <ul className="divide-y divide-slate-100">
            {reportSchedules.rows.map((s) => (
              <li key={s.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{s.name}</span><Badge tone={s.enabled ? "green" : "slate"}>{s.enabled ? "On" : "Off"}</Badge></div>
                  <div className="mt-1 text-sm text-slate-600">{describeSchedule(s)} · {s.frequency === "daily" ? "yesterday's" : s.frequency === "weekly" ? "last week's" : "last month's"} numbers</div>
                  <div className="mt-1 truncate text-xs text-slate-400">
                    To: {s.recipients.length ? s.recipients.join(", ") : "no recipients yet"} · {s.sections.map((x) => SECTION_LABEL[x]).join(", ")}
                  </div>
                  <div className="mt-1 text-xs text-slate-400">{s.enabled ? `Next report: ${when(s.next_run_at)}` : "Paused"}{s.last_run_at && ` · Last: ${when(s.last_run_at)}`}</div>
                </div>
                {canDelete && (
                  <div className="flex shrink-0 items-center gap-2">
                    {s.enabled && s.recipients.length > 0 && <button className="btn btn-light" title="Email this report within about 5 minutes" onClick={() => sendNow(s)}>Send now</button>}
                    <button className="btn btn-light" onClick={async () => { const r = await reportSchedules.update(s.id, { enabled: !s.enabled }); if (r.error) notify(r.error); }}>{s.enabled ? "Pause" : "Turn on"}</button>
                    <button className="btn btn-light" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}><Pencil size={15} /></button>
                    <button className="btn btn-light text-rose-600" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><Trash2 size={15} /></button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Notification preferences */}
      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-bold"><BellRing size={17} /> My notification preferences</h2>
        <p className="mb-4 mt-1 text-xs text-slate-400">These apply to you only{user?.email && <> ({user.email})</>}.</p>
        <div className="space-y-3 text-sm">
          <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 h-4 w-4" checked={emailReports} onChange={(e) => setPref({ email_reports: e.target.checked })} />
            <span><strong>Email me scheduled reports</strong><br /><span className="text-xs text-slate-500">When your login email is one of a schedule&apos;s recipients.</span></span></label>
          <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 h-4 w-4" checked={failureAlerts} onChange={(e) => setPref({ delivery_failure_alerts: e.target.checked })} />
            <span><strong>Tell me when a report could not be delivered</strong><br /><span className="text-xs text-slate-500">Only matters once email delivery is on.</span></span></label>
        </div>
      </section>

      {/* History */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-end sm:justify-between">
          <div><h2 className="font-bold">Report history</h2><p className="mt-1 text-xs text-slate-400">Every report is saved as it was when generated, so old reports never change.</p></div>
          {canGenerate && (
            <div className="flex items-end gap-2">
              <label className="block text-xs font-semibold text-slate-500">Generate a report now
                <select className="field mt-1 w-56 text-sm font-normal text-slate-900" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  {MANUAL_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select></label>
              <button className="btn btn-primary" disabled={generating} onClick={generate}>{generating ? "Generating…" : "Generate"}</button>
            </div>
          )}
        </div>
        {genError && <p className="border-b border-slate-100 px-5 py-3 text-sm text-rose-600">{genError}</p>}
        {reportRuns.loading ? <LoadingState /> : reportRuns.error ? <ErrorState message={reportRuns.error} onRetry={reportRuns.reload} /> :
          reportRuns.rows.length === 0 ? <EmptyState icon={FileText} title="No reports yet" text="Generated and scheduled reports will be listed here." /> : (
          <ul className="divide-y divide-slate-100">
            {reportRuns.rows.map((r) => (
              <li key={r.id}><button className="flex w-full flex-col gap-1 p-5 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between" onClick={() => setViewing(r)}>
                <span className="min-w-0">
                  <span className="font-bold capitalize">{r.frequency} report</span><span className="text-slate-500"> · {periodLabel(r.period_from, r.period_to)}</span>
                  <span className="block text-xs text-slate-400">{r.schedule_name ?? "Generated manually"} · {when(r.created_at)}{(r.status === "failed" || r.status === "skipped" || (r.status === "sending" && r.attempts > 0)) && r.last_error && ` · ${r.last_error}`}</span>
                </span>
                <span className="flex items-center gap-3"><span className="text-sm font-bold">{r.summary?.sales ? <>{money(r.summary.net_profit)} <span className="text-xs font-normal text-slate-400">net profit</span></> : <span className="text-xs font-normal text-slate-400">no figures saved</span>}</span><Badge tone={r.status === "failed" ? "amber" : STATUS_TONE[r.status]}>{statusText(r)}</Badge></span>
              </button></li>
            ))}
          </ul>
        )}
      </section>

      {editing && <ScheduleForm schedule={editing === "new" ? null : editing} onClose={() => setEditing(null)} isDemo={isDemo} />}
      {viewing && <ReportViewer run={viewing} onClose={() => setViewing(null)} canDeleteRun={canDelete} onDelete={async () => { const r = await reportRuns.remove(viewing.id); if (r.error) notify(r.error); else setViewing(null); }} />}
      {deleting && <ConfirmDialog title="Delete schedule?" message={`“${deleting.name}” will stop and be removed. Reports already generated stay in the history.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => { const r = await reportSchedules.remove(deleting.id); if (r.error) notify(r.error); setDeleting(null); }} />}
    </div>
  );
}

function ScheduleForm({ schedule, onClose, isDemo }: { schedule: ReportSchedule | null; onClose: () => void; isDemo: boolean }) {
  const { reportSchedules, notify } = useWorkspace();
  const [name, setName] = useState(schedule?.name ?? "");
  const [frequency, setFrequency] = useState<Frequency>(schedule?.frequency ?? "weekly");
  const [dow, setDow] = useState(schedule?.day_of_week ?? 1);
  const [dom, setDom] = useState(schedule?.day_of_month ?? 1);
  const [time, setTime] = useState((schedule?.send_time ?? "09:00").slice(0, 5));
  const [recipients, setRecipients] = useState((schedule?.recipients ?? []).join(", "));
  const [sections, setSections] = useState<Section[]>(schedule?.sections ?? ALL_SECTIONS);
  const [enabled, setEnabled] = useState(schedule?.enabled ?? true);
  const [error, setError] = useState("");

  async function save() {
    setError("");
    const list = recipients.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!name.trim()) return setError("Give the schedule a name.");
    if (list.length > 5) return setError("A schedule can have at most 5 recipients.");
    const bad = list.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (bad) return setError(`“${bad}” is not a valid email address.`);
    if (sections.length === 0) return setError("Choose at least one section to include.");
    const values: Record<string, unknown> = {
      name: name.trim(), frequency, day_of_week: frequency === "weekly" ? dow : null, day_of_month: frequency === "monthly" ? dom : null,
      send_time: time, timezone: "Asia/Manila", recipients: [...new Set(list)], sections, enabled,
      ...(isDemo ? { next_run_at: null, last_run_at: null } : {}),
    };
    const r = schedule ? await reportSchedules.update(schedule.id, values) : await reportSchedules.create(values);
    if (r.error) return setError(r.error);
    notify(schedule ? "Schedule updated." : "Schedule created.");
    onClose();
  }

  return (
    <Modal title={schedule ? "Edit schedule" : "New report schedule"} subtitle={`${FREQUENCY_PERIOD_NOTE[frequency] ? `This report ${FREQUENCY_PERIOD_NOTE[frequency]}.` : ""} Times are Philippine time.`} onClose={onClose}>
      <Form onSubmit={save} error={error} submitLabel={schedule ? "Save changes" : "Create schedule"} onCancel={onClose}>
        <div className="space-y-4">
          <FormRow label="Name"><input className="field" value={name} maxLength={80} placeholder="e.g. Monday owner report" onChange={(e) => setName(e.target.value)} /></FormRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="How often"><select className="field" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}><option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option></select></FormRow>
            {frequency === "weekly" && <FormRow label="On"><select className="field" value={dow} onChange={(e) => setDow(Number(e.target.value))}>{WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></FormRow>}
            {frequency === "monthly" && <FormRow label="On"><select className="field" value={dom} onChange={(e) => setDom(Number(e.target.value))}>{Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Day {d}</option>)}<option value={31}>Last day of the month</option></select></FormRow>}
            <FormRow label="Send at"><input className="field" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormRow>
          </div>
          <FormRow label="Send to (email addresses)" hint="Up to 5, separated by commas. They do not need a BizPilot account."><textarea className="field min-h-[72px]" value={recipients} placeholder="owner@example.com, accountant@example.com" onChange={(e) => setRecipients(e.target.value)} /></FormRow>
          <fieldset><legend className="text-sm font-semibold">Include</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {ALL_SECTIONS.map((x) => <label key={x} className="flex items-center gap-2"><input type="checkbox" checked={sections.includes(x)} onChange={(e) => setSections((c) => e.target.checked ? [...c, x] : c.filter((y) => y !== x))} />{SECTION_LABEL[x]}</label>)}
            </div></fieldset>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Schedule is on</label>
        </div>
      </Form>
    </Modal>
  );
}

function Delta({ cur, prev, lowerIsBetter }: { cur: number; prev: number; lowerIsBetter?: boolean }) {
  const c = pctChange(cur, prev);
  if (c == null) return <span className="text-xs text-slate-400">no earlier data to compare</span>;
  const good = lowerIsBetter ? c <= 0 : c >= 0;
  return <span className={`text-xs font-bold ${good ? "text-emerald-600" : "text-rose-600"}`}>{c > 0 ? "+" : ""}{c}% vs the previous period</span>;
}

function ReportViewer({ run, onClose, onDelete, canDeleteRun }: { run: ReportRun; onClose: () => void; onDelete: () => Promise<void>; canDeleteRun: boolean }) {
  const { business } = useWorkspace();
  const s = run.summary;
  async function exportPDF() {
    const has = (x: Section) => run.sections.includes(x);
    const kp: [string, string, string?][] = [];
    if (has("sales")) kp.push(["Sales", pdfMoney(s.sales.total), `${s.sales.count} sale${s.sales.count === 1 ? "" : "s"}`]);
    if (has("expenses")) kp.push(["Expenses", pdfMoney(s.expenses.total), `${s.expenses.count} expense${s.expenses.count === 1 ? "" : "s"}`]);
    if (has("profit")) { kp.push(["Gross profit", pdfMoney(s.gross_profit.profit)]); kp.push(["Net profit (estimate)", pdfMoney(s.net_profit)]); }
    if (has("cash")) kp.push(["Cash received", pdfMoney(s.cash_received)]);
    if (has("receivables")) kp.push(["Still owed to you", pdfMoney(s.outstanding.total), `${s.outstanding.count} sale${s.outstanding.count === 1 ? "" : "s"}`]);
    const blocks: PdfBlock[] = [{ kind: "kpis", items: kp }];
    if (has("sales") && s.top_items.length) blocks.push({ kind: "table", title: "Best sellers", head: ["Item", "Qty", "Revenue"], right: [1, 2], rows: s.top_items.slice(0, 10).map((t) => [t.name, Number(t.quantity), pdfMoney(t.revenue)]) });
    if (has("expenses") && s.top_expense_categories.length) blocks.push({ kind: "table", title: "Biggest expense categories", head: ["Category", "Total"], right: [1], rows: s.top_expense_categories.slice(0, 10).map((c) => [c.name, pdfMoney(c.total)]) });
    blocks.push({ kind: "note", text: `Compared with ${periodLabel(s.previous.from, s.previous.to)}: sales ${pdfMoney(s.previous.sales)}, expenses ${pdfMoney(s.previous.expenses)}, net profit ${pdfMoney(s.previous.net_profit)}. Numbers are frozen as they were when this report was generated.` });
    await downloadPdf({ business: business?.name ?? "BizPilot", title: `${run.frequency[0].toUpperCase()}${run.frequency.slice(1)} report`, subtitle: `${periodLabel(run.period_from, run.period_to)} · generated ${when(run.created_at)}`,
      fileName: `${safeName(business?.name ?? "bizpilot")}-${run.frequency}-report-${run.period_from}-to-${run.period_to}.pdf`, blocks });
  }
  const has = (x: Section) => run.sections.includes(x);
  const [confirm, setConfirm] = useState(false);
  const Tile = ({ label, value, cur, prev, note, lowerIsBetter }: { label: string; value: string; cur?: number; prev?: number; note?: string; lowerIsBetter?: boolean }) => (
    <div className="rounded-xl border border-slate-100 p-4"><div className="text-xs font-semibold text-slate-500">{label}</div><div className="mt-1 text-xl font-extrabold">{value}</div>
      {cur != null && prev != null ? <Delta cur={cur} prev={prev} lowerIsBetter={lowerIsBetter} /> : note && <span className="text-xs text-slate-400">{note}</span>}</div>
  );
  if (!s?.sales) {
    return (
      <Modal title="Report not available" subtitle={periodLabel(run.period_from, run.period_to)} onClose={onClose}>
        <p className="text-sm text-slate-600">{run.last_error ?? "No figures were saved for this report."}</p>
        <div className="mt-5 text-right"><button className="btn btn-primary" onClick={onClose}>Close</button></div>
      </Modal>
    );
  }
  return (
    <Modal wide title={`${run.frequency[0].toUpperCase()}${run.frequency.slice(1)} report`} subtitle={`${periodLabel(run.period_from, run.period_to)} · generated ${when(run.created_at)}`} onClose={onClose}>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {has("sales") && <Tile label="Sales" value={money(s.sales.total)} cur={s.sales.total} prev={s.previous.sales} />}
          {has("expenses") && <Tile label="Expenses" value={money(s.expenses.total)} cur={s.expenses.total} prev={s.previous.expenses} lowerIsBetter />}
          {has("profit") && <Tile label="Gross profit" value={money(s.gross_profit.profit)} note={`Sales minus cost of goods (${money(s.gross_profit.cogs)})`} />}
          {has("profit") && <Tile label="Net profit (estimate)" value={money(s.net_profit)} cur={s.net_profit} prev={s.previous.net_profit} />}
          {has("cash") && <Tile label="Cash received" value={money(s.cash_received)} cur={s.cash_received} prev={s.previous.cash_received} />}
          {has("receivables") && <Tile label="Still owed to you" value={money(s.outstanding.total)} note={`${s.outstanding.count} unpaid or partly paid sale${s.outstanding.count === 1 ? "" : "s"}`} />}
        </div>
        {has("profit") && s.gross_profit.coverage_pct != null && s.gross_profit.coverage_pct < 99.95 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Only {s.gross_profit.coverage_pct}% of product sales had a cost price, so profit is overstated.</p>
        )}
        {has("sales") && s.top_items.length > 0 && (
          <div><h3 className="mb-2 text-sm font-bold">Best sellers</h3>
            <ul className="space-y-1 text-sm">{s.top_items.slice(0, 5).map((t) => <li key={t.name} className="flex justify-between"><span>{t.name} <span className="text-slate-400">×{Number(t.quantity)}</span></span><strong>{money(t.revenue)}</strong></li>)}</ul></div>
        )}
        {has("expenses") && s.top_expense_categories.length > 0 && (
          <div><h3 className="mb-2 text-sm font-bold">Biggest expense categories</h3>
            <ul className="space-y-1 text-sm">{s.top_expense_categories.slice(0, 5).map((c) => <li key={c.name} className="flex justify-between"><span>{c.name}</span><strong>{money(c.total)}</strong></li>)}</ul></div>
        )}
        {run.status === "sent" && run.recipients.length > 0 && <p className="text-xs text-slate-500">Emailed to {run.recipients.join(", ")}{run.sent_at && ` on ${when(run.sent_at)}`}.</p>}
        <p className="text-xs text-slate-400">Compared with {periodLabel(s.previous.from, s.previous.to)}. Numbers are frozen as they were when this report was generated.</p>
        <div className="flex flex-wrap justify-between gap-2 print:hidden">
          <div>{canDeleteRun && <button className="btn btn-light text-rose-600" onClick={() => setConfirm(true)}><Trash2 size={15} /> Delete from history</button>}</div>
          <div className="flex gap-2"><button className="btn btn-light" onClick={() => window.print()}><Printer size={15} /> Print</button><button className="btn btn-light" onClick={exportPDF}><FileDown size={15} /> Download PDF</button><button className="btn btn-primary" onClick={onClose}>Close</button></div>
        </div>
      </div>
      {confirm && <ConfirmDialog title="Delete this report?" message="It will be removed from the history. Only owners and admins can do this." onCancel={() => setConfirm(false)} onConfirm={onDelete} />}
    </Modal>
  );
}
