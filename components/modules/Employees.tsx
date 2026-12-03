"use client";

import { DatePicker } from "../DatePicker";
import { useMemo, useState } from "react";
import { Plus, Search, Trash2, UserRound } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { IN_USE } from "@/lib/errors";
import { localDate } from "@/lib/services";
import type { EmploymentStatus, StaffMember } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, Form, FormRow, IconButton, ListBody, ListHeader, Modal, SearchBox } from "../ui";
import { PAGE_SIZE, useServerList } from "@/lib/useServerList";
import { onServer, opt, searchPage } from "@/lib/search-api";

export const STATUS_TEXT: Record<EmploymentStatus, string> = { active: "Active", on_leave: "On leave", resigned: "Resigned", terminated: "Terminated" };
const STATUS_TONE: Record<EmploymentStatus, "green" | "amber" | "slate" | "rose"> = { active: "green", on_leave: "amber", resigned: "slate", terminated: "rose" };
const isFormer = (s: EmploymentStatus) => s === "resigned" || s === "terminated";
const dateText = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });

/** The employee database. Every industry has it; people picked here are used on sales and appointments. */
export default function Employees() {
  const { staff, employeeDetails, isDemo, notify, can, business } = useWorkspace();
  const canManage = can("manage_employees");
  const remote = !isDemo && !!business && onServer("search_staff");
  const [view, setView] = useState<"current" | "former" | "all">("current");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<StaffMember | "new" | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);

  // Demo mode: filter the sample rows in memory, the same way the database function does.
  const demoRows = useMemo(() => {
    if (remote) return [];
    const term = q.trim().toLowerCase();
    return staff.rows.filter((s) => (view === "all" || (view === "former") === isFormer(s.status)) &&
      (!term || [s.name, s.title, s.phone].some((v) => v?.toLowerCase().includes(term))));
  }, [remote, staff.rows, view, q]);
  const params = { p_business_id: business?.id, p_limit: PAGE_SIZE, p_q: q.trim() || null, p_view: view };
  const list = useServerList<StaffMember>({
    query: JSON.stringify(params), version: staff.version, remote, demoRows,
    fetchPage: (after) => searchPage("search_staff", params, after),
  });
  const former = !remote ? staff.rows.filter((s) => isFormer(s.status)).length : Number(list.extra.former ?? 0);
  const current = !remote ? staff.rows.length - former : Number(list.extra.current ?? 0);

  return (
    <section>
      <ListHeader top summary={list.status === "loading" ? "Loading employees" : `${current} current employee${current === 1 ? "" : "s"}${former ? `, ${former} former` : ""}`}
        action={canManage ? <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add employee</button> : undefined} />
      <div className="mb-4 grid gap-3 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_220px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, position or phone" />
        <select className="field" aria-label="Which employees" value={view} onChange={(e) => setView(e.target.value as typeof view)}>
          <option value="current">Current employees</option><option value="former">Former employees{former ? ` (${former})` : ""}</option><option value="all">Everyone</option>
        </select>
      </div>
      <ListBody list={list} filtered={!!q.trim() || view !== "current"}
        empty={<EmptyState icon={UserRound} title="No employees yet" text={canManage ? "Keep the people who work for you here. You can then pick them on sales and appointments to see how each one performs." : "A manager or the owner can add employees."}
          action={canManage ? <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={18} /> Add your first employee</button> : undefined} />}
        noMatch={<EmptyState icon={Search} title="Nobody here" text={view === "former" ? "No former employees." : "No employee matches your search."} />}>
        <div className="list">
          {list.rows.map((s) => {
            const body = <>
              <span className="row-title">{s.name}</span>
              <span className="row-amount"><Badge tone={STATUS_TONE[s.status]}>{STATUS_TEXT[s.status]}</Badge></span>
              <span className="row-detail">{[s.title, s.phone].filter(Boolean).join(", ") || "No details"}{isFormer(s.status) && s.end_date ? `, left ${dateText(s.end_date)}` : ""}</span><span />
            </>;
            return (
              <div key={s.id} className={`flex items-center pr-2 ${isFormer(s.status) ? "opacity-75" : ""}`}>
                {canManage ? <button type="button" className="row flex-1" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}>{body}</button> : <div className="row flex-1">{body}</div>}
                {canManage && <IconButton label={`Delete ${s.name}`} tone="danger" onClick={() => setDeleting(s)}><Trash2 size={18} /></IconButton>}
              </div>
            );
          })}
        </div>
      </ListBody>
      <p className="mt-4 max-w-3xl text-sm text-slate-500">Employees do not need a BizPilot login. Personal details (address, emergency contact, notes) can be seen only by the owner, admins and managers. When someone leaves, set their status instead of deleting them, so past sales and reports stay correct.</p>
      {editing && <EmployeeForm member={editing === "new" ? null : editing} canManage={canManage} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); }} />}
      {deleting && <ConfirmDialog title="Delete employee?" message={`"${deleting.name}" and their personal details will be removed for good. If they have sales or appointments, deleting is blocked. Use Resigned or Terminated for people who left.`}
        onCancel={() => setDeleting(null)} onConfirm={async () => {
          const r = await staff.remove(deleting.id); setDeleting(null);
          notify(r.error ? (r.error === IN_USE ? "This person has sales or appointments, so they cannot be deleted. Edit them and set their status to Resigned or Terminated instead." : r.error) : "Employee deleted.");
        }} />}
    </section>
  );
}

function EmployeeForm({ member, canManage, onClose, onSaved }: { member: StaffMember | null; canManage: boolean; onClose: () => void; onSaved: (m: string) => void }) {
  const { staff, employeeDetails, employeeLogins, linkEmployeeLogin, role, isDemo, can } = useWorkspace();
  const isAdmin = isDemo || role === "owner" || role === "admin";
  const [login, setLogin] = useState(member ? employeeLogins[member.id] ?? "" : "");
  const det = member ? employeeDetails.rows.find((d) => d.staff_id === member.id) : undefined;
  const [f, setF] = useState({
    name: member?.name ?? "", title: member?.title ?? "", phone: member?.phone ?? "", status: (member?.status ?? "active") as EmploymentStatus, end_date: member?.end_date ?? "",
    email: det?.email ?? "", address: det?.address ?? "", emergency_name: det?.emergency_name ?? "", emergency_phone: det?.emergency_phone ?? "",
    hire_date: det?.hire_date ?? "", commission: det?.commission_rate != null ? String(det.commission_rate) : "", end_reason: det?.end_reason ?? "", notes: det?.notes ?? "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const former = isFormer(f.status);

  async function save() {
    if (!f.name.trim()) return setError("Name is required.");
    const cr = f.commission.trim() === "" ? 0 : Number(f.commission);
    if (!Number.isFinite(cr) || cr < 0 || cr > 100) return setError("Commission must be a percentage between 0 and 100.");
    if (former && f.end_date && f.hire_date && f.end_date < f.hire_date) return setError("The last day cannot be before the hire date.");
    const v = { name: f.name.trim(), title: f.title.trim() || null, phone: f.phone.trim() || null, status: f.status, end_date: former ? f.end_date || localDate(new Date()) : null };
    const r = member ? await staff.update(member.id, v) : await staff.create(v);
    if (r.error) return setError(r.error);
    const id = member?.id ?? (r as { row?: StaffMember }).row?.id;
    const d = { email: f.email.trim() || null, address: f.address.trim() || null, emergency_name: f.emergency_name.trim() || null, emergency_phone: f.emergency_phone.trim() || null,
      hire_date: f.hire_date || null, commission_rate: Number(f.commission) || 0, end_reason: former ? f.end_reason.trim() || null : null, notes: f.notes.trim() || null };
    if (canManage && id && (det || Object.values(d).some((x) => x))) {
      const dr = det ? await employeeDetails.update(det.id, d) : await employeeDetails.create({ staff_id: id, ...d });
      if (dr.error) return setError(`Saved, but the personal details were not: ${dr.error}`);
    }
    if (isAdmin && id && login.trim() !== (member ? employeeLogins[member.id] ?? "" : "")) {
      const lr = await linkEmployeeLogin(id, login);
      if (lr.error) return setError(`Saved, but the login was not linked: ${lr.error}`);
    }
    onSaved(member ? "Employee updated." : "Employee added.");
  }

  return (
    <Modal title={member ? "Edit employee" : "Add employee"} onClose={onClose} wide>
      <Form onSubmit={save} error={error} submitLabel={member ? "Save changes" : "Add employee"} onCancel={onClose}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Name *"><input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></FormRow>
          <FormRow label="Position"><input className="field" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Cashier, Stylist" /></FormRow>
          <FormRow label="Phone"><input className="field" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></FormRow>
          <FormRow label="Employment status" hint={f.status === "active" ? "Can be picked on new sales and appointments." : f.status === "on_leave" ? "Hidden from new sales and appointments until set back to Active." : "Hidden from new sales and appointments. Past records and reports keep their name."}>
            <select className="field" value={f.status} onChange={(e) => set("status", e.target.value)}>{(Object.keys(STATUS_TEXT) as EmploymentStatus[]).map((s) => <option key={s} value={s}>{STATUS_TEXT[s]}</option>)}</select>
          </FormRow>
          {former && <FormRow label="Last day of work"><DatePicker value={f.end_date || localDate(new Date())} onChange={(v) => set("end_date", v)} /></FormRow>}
          {canManage && <FormRow label="Hire date"><DatePicker value={f.hire_date} onChange={(v) => set("hire_date", v)} /></FormRow>}
        </div>
        {isAdmin && (
          <fieldset className="mt-2 space-y-2 rounded-xl border border-slate-200 p-4">
            <legend className="px-2 text-xs font-bold text-slate-400">BizPilot login (owner and admins only)</legend>
            <FormRow label="Login email" hint="Optional. Link this employee to their own BizPilot login so they can open evaluations for appointments they are assigned to. They must already be a member of this business. Leave empty to unlink.">
              <input className="field" type="email" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="name@example.com" /></FormRow>
          </fieldset>
        )}
        {canManage && (
          <fieldset className="mt-2 space-y-4 rounded-xl border border-slate-200 p-4">
            <legend className="px-2 text-xs font-bold text-slate-400">Personal details (owner, admins and managers only)</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormRow label="Email"><input className="field" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></FormRow>
              <FormRow label="Address"><input className="field" value={f.address} onChange={(e) => set("address", e.target.value)} /></FormRow>
              <FormRow label="Emergency contact name"><input className="field" value={f.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} /></FormRow>
              <FormRow label="Emergency contact phone"><input className="field" value={f.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} /></FormRow>
            </div>
            {can("view_pay") && <FormRow label="Commission (% of each sale)" hint="Optional. Used in Services → Commissions. A service can have its own rate that replaces this one."><input className="field" inputMode="decimal" value={f.commission} onChange={(e) => set("commission", e.target.value)} placeholder="0" /></FormRow>}
            {former && <FormRow label="Reason for leaving"><input className="field" value={f.end_reason} onChange={(e) => set("end_reason", e.target.value)} /></FormRow>}
            <FormRow label="Notes"><textarea className="field" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></FormRow>
          </fieldset>
        )}
      </Form>
    </Modal>
  );
}
