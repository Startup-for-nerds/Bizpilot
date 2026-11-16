"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Copy, ShieldAlert, UserMinus, UserPlus } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { MODULES, hasModule } from "@/lib/modules";
import { PERMISSIONS, roleTemplate, type PermKey } from "@/lib/permissions";
import type { PermissionLogEntry } from "@/lib/workspace";
import type { AccessLogEntry, BusinessInvite, TeamMember } from "@/lib/types";
import { Badge, ConfirmDialog, EmptyState, ErrorState, FormRow, LoadingState, SearchBox, Segmented } from "../ui";
import { THEMES, currentTheme, setTheme, type Theme } from "@/lib/theme";

/** One collapsible block so the Settings page stays short. */
function Section({ title, subtitle, defaultOpen = false, onOpen, children }: { title: string; subtitle?: string; defaultOpen?: boolean; onOpen?: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `sec-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section className="card overflow-hidden">
      <button type="button" aria-expanded={open} aria-controls={id} className="flex min-h-[64px] w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50"
        onClick={() => { setOpen((o) => !o); if (!open && onOpen) onOpen(); }}>
        <span><span className="block text-base font-semibold">{title}</span>{subtitle && <span className="mt-0.5 block text-sm text-slate-500">{subtitle}</span>}</span>
        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && <div id={id} className="border-t border-slate-100">{children}</div>}
    </section>
  );
}

export default function Settings() {
  const { business, role, isDemo } = useWorkspace();
  const isAdmin = isDemo || role === "owner" || role === "admin";
  const [logKey, setLogKey] = useState(0);
  const [theme, setThemeState] = useState<Theme>("light");
  useEffect(() => { setThemeState(currentTheme()); }, []);
  return (
    <div className="space-y-4">
      <Section title="Business" subtitle={`${business?.name ?? ""}, ${business?.industry ?? ""}`} defaultOpen>
        <dl className="grid gap-3 p-5 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-slate-500">Name</dt><dd className="mt-1 font-semibold">{business?.name}</dd></div>
          <div><dt className="text-xs font-semibold text-slate-500">Industry</dt><dd className="mt-1 font-semibold">{business?.industry}</dd></div>
          <div><dt className="text-xs font-semibold text-slate-500">Your role</dt><dd className="mt-1 font-semibold capitalize">{role ?? "owner"}</dd></div>
        </dl>
      </Section>
      <Section title="Appearance" subtitle={THEMES.find((t) => t.value === theme)?.label} defaultOpen>
        <div className="p-5">
          <Segmented label="Appearance" value={theme} onChange={(t) => { setThemeState(t); setTheme(t); }} options={THEMES.map((t) => [t.value, t.label] as const)} />
          <p className="mt-3 text-sm text-slate-500">Light is the default. This is saved on this device only.</p>
        </div>
      </Section>
      <Section title="Modules" subtitle={`${MODULES.filter((m) => hasModule(business, m.key)).length} of ${MODULES.length} turned on`}><Modules /></Section>
      <Section title="Team & invites" subtitle="People who can log in, their roles, and invite links"><Team /></Section>
      {isAdmin && <Section title="Permission changes" subtitle="Who changed someone's role, or what they can see or do" onOpen={() => setLogKey((k) => k + 1)}><PermissionLog key={`p${logKey}`} /></Section>}
      {isAdmin && <Section title="Evaluation access log" subtitle="Who opened, shared or tried to open evaluations" onOpen={() => setLogKey((k) => k + 1)}><AccessLog key={logKey} /></Section>}
    </div>
  );
}

/* ---------------------------------------------------------------- Modules */
function Modules() {
  const { business, role, isDemo, setModule, notify } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const canEdit = isDemo || role === "owner" || role === "admin";
  async function toggle(key: string, on: boolean) {
    setBusy(key);
    const r = await setModule(key, on);
    setBusy(null);
    notify(r.error ?? (on ? "Module turned on." : "Module turned off. Your data is kept."));
  }
  return (
    <div>
      <p className="px-5 pt-4 text-sm text-slate-500">Turn on only what your business needs. The menu and the Overview adapt. Turning a module off hides it but never deletes your data.</p>
      <ul className="divide-y divide-slate-100">
        {MODULES.map((m) => {
          const on = hasModule(business, m.key);
          return (
            <li key={m.key} className="px-5 py-3">
              <div className="flex items-center justify-between gap-3">
                <button type="button" aria-expanded={info === m.key} className="flex min-w-0 items-center gap-2 text-left" onClick={() => setInfo(info === m.key ? null : m.key)}>
                  <ChevronDown size={15} className={`shrink-0 text-slate-400 transition ${info === m.key ? "rotate-180" : ""}`} aria-hidden />
                  <span className="truncate text-base font-semibold">{m.label}</span>
                  {m.industries.includes(business?.industry ?? "") && <Badge tone="blue">Suggested</Badge>}
                </button>
                <label className="flex shrink-0 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" role="switch" aria-label={`${m.label} module`} checked={on} disabled={!canEdit || busy === m.key} onChange={(e) => toggle(m.key, e.target.checked)} />
                  <span className="w-7 text-slate-600">{on ? "On" : "Off"}</span>
                </label>
              </div>
              {info === m.key && <p className="mt-2 pl-6 text-sm text-slate-500">{m.description}</p>}
            </li>
          );
        })}
      </ul>
      {!canEdit && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Only the owner or an admin can change modules.</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Team */
const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", manager: "Manager", staff: "Staff" };
const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function inviteState(i: BusinessInvite): ["green" | "slate" | "amber" | "blue", string] {
  if (i.accepted_at) return ["green", "Joined"];
  if (i.revoked_at) return ["slate", "Switched off"];
  if (new Date(i.expires_at) <= new Date()) return ["amber", "Expired"];
  return ["blue", "Waiting"];
}

function Team() {
  const { team, staff, role, isDemo, user, notify, teamPerms, setMemberPermission, setMemberRole } = useWorkspace();
  const [openPerms, setOpenPerms] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  async function flip(m: TeamMember, key: PermKey, value: boolean) {
    setSaving(key);
    const r = await setMemberPermission(m.user_id, key, value);
    setSaving(null);
    notify(r.error ?? `${PERMISSIONS.find((p) => p.key === key)?.label}: ${value ? "on" : "off"} for ${m.email}.`);
  }
  const isOwner = isDemo || role === "owner";
  const isAdmin = isOwner || role === "admin";
  const [changingRole, setChangingRole] = useState<{ m: TeamMember; to: "admin" | "manager" | "staff" } | null>(null);
  // Which roles the signed-in person may give this member (mirrors set_member_role in migration 028).
  const roleChoices = (m: TeamMember): ("admin" | "manager" | "staff")[] =>
    m.role === "owner" || m.user_id === user?.id || (m.role === "admin" && !isOwner) ? [] : isOwner ? ["admin", "manager", "staff"] : ["manager", "staff"];
  const [f, setF] = useState({ role: "staff" as "admin" | "manager" | "staff", staff_id: "", email: "", label: "", days: "7" });
  const [made, setMade] = useState<{ url: string; email: string; expires: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const unlinked = staff.rows.filter((s) => !s.user_id && (s.status === "active" || s.status === "on_leave"));
  const staffName = (id: string | null) => staff.rows.find((s) => s.id === id)?.name ?? null;

  if (!isAdmin) return <p className="p-5 text-sm text-slate-500">Only the owner or an admin can see and manage the team.</p>;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const r = await team.invite({ role: f.role, staff_id: f.staff_id || null, email: f.email, label: f.label, days: Number(f.days) });
    setBusy(false);
    if (r.error || !r.url) return setError(r.error ?? "Could not create the invite.");
    setMade({ url: r.url, email: f.email.trim(), expires: r.expires_at ?? "" });
    setF({ role: "staff", staff_id: "", email: "", label: "", days: "7" });
  }
  async function copy() { try { await navigator.clipboard.writeText(made!.url); notify("Invite link copied."); } catch { notify("Select the link and copy it."); } }

  return (
    <div className="space-y-6 p-5">
      <div>
        <h3 className="text-sm font-bold">People who can log in</h3>
        {team.loading ? <LoadingState /> : (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {team.members.map((m) => (
              <li key={m.user_id} className="p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="truncate font-semibold">{m.email}</span><Badge tone={m.role === "owner" ? "blue" : "slate"}>{ROLE_LABEL[m.role]}</Badge>{teamPerms[m.user_id]?.customized && <Badge tone="amber">Customized</Badge>}{m.user_id === user?.id && <span className="text-xs text-slate-400">(you)</span>}</div>
                    <div className="text-xs text-slate-500">{m.staff_name ? `Employee: ${m.staff_name}` : "Not linked to an employee"} · joined {when(m.joined_at)}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {roleChoices(m).length > 0 && (
                      <select className="field !w-auto !py-2 text-sm" aria-label={`Role for ${m.email}`} value={m.role}
                        onChange={(e) => setChangingRole({ m, to: e.target.value as "admin" | "manager" | "staff" })}>
                        {roleChoices(m).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    )}
                    {(m.role === "manager" || m.role === "staff") && m.user_id !== user?.id && <button className="btn btn-secondary" aria-expanded={openPerms === m.user_id} onClick={() => setOpenPerms(openPerms === m.user_id ? null : m.user_id)}>Permissions</button>}
                    {m.role !== "owner" && m.user_id !== user?.id && (m.role !== "admin" || isOwner) && (
                      <button className="btn btn-light" onClick={() => setRemoving(m)}><UserMinus size={14} /> Remove</button>
                    )}
                  </div>
                </div>
                {(m.role === "owner" || m.role === "admin") && <p className="mt-1 text-xs text-slate-400">{ROLE_LABEL[m.role]}s always have full access.</p>}
                {openPerms === m.user_id && (
                  <div className="mt-3 rounded-xl border border-slate-200 p-3">
                    <p className="mb-2 text-xs text-slate-500">Starts from the {ROLE_LABEL[m.role]} template. A change applies at once and is recorded under Permission changes.</p>
                    <ul className="divide-y divide-slate-100">
                      {PERMISSIONS.map((p) => {
                        const on = (teamPerms[m.user_id]?.perms ?? roleTemplate(m.role))[p.key];
                        const differs = on !== roleTemplate(m.role)[p.key];
                        return (
                          <li key={p.key} className="flex items-center justify-between gap-3 py-2">
                            <div className="min-w-0"><div className="font-semibold">{p.label}{differs && <span className="ml-2 text-[11px] font-bold text-amber-700">changed from template</span>}</div>{!on && <div className="text-xs text-slate-500">{p.off}</div>}</div>
                            <label className="flex shrink-0 items-center gap-2 font-semibold"><input type="checkbox" role="switch" aria-label={`${p.label} for ${m.email}`} checked={on} disabled={saving === p.key} onChange={(e) => flip(m, p.key, e.target.checked)} /><span className="w-7">{on ? "On" : "Off"}</span></label>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-2 text-xs text-slate-400">Evaluations are not controlled here: only the author, the employees assigned to the appointment and the owner/admins can open them. Hiding cost prices is not available yet.</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-slate-400">Removing someone ends their access at once and unlinks their employee record. Their past work stays.</p>
      </div>

      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold"><UserPlus size={15} /> Invite someone</h3>
        {made ? (
          <div className="mt-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-900">Invite link created. It is shown only now, so copy it and send it{made.email ? ` to ${made.email}` : ""}.</p>
            <div className="flex gap-2"><input readOnly aria-label="Invite link" className="field" value={made.url} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="btn btn-primary" onClick={copy}><Copy size={16} /> Copy</button></div>
            <p className="text-xs leading-5 text-emerald-800">The person opens it, signs in or creates an account{made.email ? " with that email" : ""}, and joins. It works once{made.expires ? `, until ${when(made.expires)}` : ""}. Sending invites by email will be added when email delivery is set up.</p>
            <button type="button" className="text-xs font-semibold text-emerald-900 underline" onClick={() => setMade(null)}>Invite someone else</button>
          </div>
        ) : (
          <form className="mt-2 grid gap-3 sm:grid-cols-2" onSubmit={create}>
            <FormRow label="Role"><select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as typeof f.role })}>
              <option value="staff">Staff</option><option value="manager">Manager</option>{isOwner && <option value="admin">Admin</option>}</select></FormRow>
            <FormRow label="Employee record (optional)" hint="Links their login to this employee automatically, for example so they can open their evaluations.">
              <select className="field" value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })}><option value="">None</option>{unlinked.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormRow>
            <FormRow label="Their email (optional)" hint="If filled in, only this email can use the invite.">
              <input className="field" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@example.com" /></FormRow>
            <FormRow label="Note for you (optional)"><input className="field" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. New therapist" /></FormRow>
            <FormRow label="Invite works for"><select className="field" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}>{[["1", "1 day"], ["3", "3 days"], ["7", "7 days"], ["14", "14 days"], ["30", "30 days"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FormRow>
            <div className="flex items-end"><button className="btn btn-primary w-full" disabled={busy}>{busy ? "Creating…" : "Create invite link"}</button></div>
            {error && <p role="alert" className="text-sm text-rose-600 sm:col-span-2">{error}</p>}
          </form>
        )}
      </div>

      <div>
        <h3 className="text-sm font-bold">Invites</h3>
        {team.invites.length === 0 ? <p className="mt-1 text-sm text-slate-400">None yet.</p> : (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {team.invites.map((i) => { const [tone, text] = inviteState(i); return (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div><span className="font-semibold">{i.label || i.email || "Invite"}</span> <Badge tone={tone}>{text}</Badge>
                  <div className="text-xs text-slate-500">{ROLE_LABEL[i.role]}{i.email ? ` · only ${i.email}` : ""}{staffName(i.staff_id) ? ` · employee ${staffName(i.staff_id)}` : ""} · made {when(i.created_at)} · {i.accepted_at ? `joined ${when(i.accepted_at)}` : `expires ${when(i.expires_at)}`}</div></div>
                {text === "Waiting" && <button className="btn btn-secondary" onClick={async () => { const r = await team.revokeInvite(i.id); notify(r.error ?? "Invite switched off."); }}>Switch off</button>}
              </li>); })}
          </ul>
        )}
      </div>
      {changingRole && <ConfirmDialog title={`Make ${changingRole.m.email} ${ROLE_LABEL[changingRole.to] === "Admin" ? "an admin" : `a ${ROLE_LABEL[changingRole.to].toLowerCase()}`}?`} confirmLabel="Change role"
        message={`Their role changes from ${ROLE_LABEL[changingRole.m.role]} to ${ROLE_LABEL[changingRole.to]} right away.${changingRole.to === "admin" ? " Admins always have full access, including the team and settings." : ` Their permissions go back to the ${ROLE_LABEL[changingRole.to]} template${teamPerms[changingRole.m.user_id]?.customized ? ", and the switches you customized for them are cleared" : ""}.`} The change is recorded under Permission changes.`}
        onCancel={() => setChangingRole(null)} onConfirm={async () => { const { m, to } = changingRole; setChangingRole(null); const r = await setMemberRole(m.user_id, to); notify(r.error ?? `${m.email} is now ${to === "admin" ? "an admin" : `a ${to}`}.`); }} />}
      {removing && <ConfirmDialog title="Remove from the business?" confirmLabel="Remove" message={`${removing.email} will lose access to this business right away. Their sales, appointments and evaluations stay.`}
        onCancel={() => setRemoving(null)} onConfirm={async () => { const r = await team.removeMember(removing.user_id); setRemoving(null); notify(r.error ?? "Removed from the business."); }} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Permission changes */
function PermissionLog() {
  const { loadPermissionLog } = useWorkspace();
  const [rows, setRows] = useState<PermissionLogEntry[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    loadPermissionLog().then((r) => { if (!live) return; if (r.error) setError(r.error); setRows(r.data ?? []); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const label = (k: string) => PERMISSIONS.find((p) => p.key === k)?.label ?? k;
  return (
    <div>
      {rows === null ? <LoadingState /> : error ? <ErrorState message={error} /> : rows.length === 0 ? <EmptyState icon={ShieldAlert} title="No permission changes yet" text="When the owner or an admin changes someone's role or switches a permission on or off, it is listed here." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Changed by</th><th className="px-4 py-2">For</th><th className="px-4 py-2">Permission</th><th className="px-4 py-2">Change</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-500">{when(r.occurred_at)}</td>
                  <td className="px-4 py-2">{r.actor_email ?? "Former member"}</td>
                  <td className="px-4 py-2">{r.email ?? "—"}{r.role ? <span className="ml-1 text-xs text-slate-400">({ROLE_LABEL[r.role] ?? r.role})</span> : null}</td>
                  {r.roleChange ? <>
                    <td className="px-4 py-2">Role</td>
                    <td className="px-4 py-2"><Badge tone="blue">{ROLE_LABEL[r.roleChange.from] ?? r.roleChange.from} → {ROLE_LABEL[r.roleChange.to] ?? r.roleChange.to}</Badge></td>
                  </> : <>
                    <td className="px-4 py-2">{label(r.permission)}</td>
                    <td className="px-4 py-2"><Badge tone={r.to ? "green" : "rose"}>{r.from ? "On" : "Off"} → {r.to ? "On" : "Off"}</Badge></td>
                  </>}
                </tr>))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400">Showing the latest 300 changes. Entries cannot be changed or deleted by anyone, including the owner.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Access log */
const ACTION: Record<string, [string, "slate" | "blue" | "green" | "amber" | "rose"]> = {
  created: ["Created", "blue"], edited: ["Edited", "slate"], deleted: ["Deleted", "amber"], opened: ["Opened", "green"],
  access_denied: ["Blocked: no access", "rose"], link_created: ["Link created", "blue"], link_switched_off: ["Link switched off", "slate"],
  link_opened: ["Opened by link", "green"], link_wrong_pin: ["Wrong PIN", "amber"], link_locked: ["Link locked", "rose"], link_blocked: ["Blocked link used", "rose"],
};
const PROBLEMS = ["access_denied", "link_wrong_pin", "link_locked", "link_blocked"];

function AccessLog() {
  const { loadAccessLog, customers } = useWorkspace();
  const [rows, setRows] = useState<AccessLogEntry[] | null>(null);
  const [error, setError] = useState("");
  const [only, setOnly] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    loadAccessLog(500).then((r) => { if (!live) return; if (r.error) setError(r.error); setRows(r.data ?? []); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cust = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "";
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => (only === "all" || PROBLEMS.includes(r.action)) && (!t || [r.actor_label ?? "", r.evaluation_title ?? "", cust(r.customer_id), r.detail ?? ""].some((v) => v.toLowerCase().includes(t))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, only, q, customers.rows]);
  const problems = (rows ?? []).filter((r) => PROBLEMS.includes(r.action)).length;

  return (
    <div>
      <div className="grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
        <SearchBox value={q} onChange={setQ} placeholder="Search person, evaluation or client" />
        <select className="field" aria-label="Show" value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">Everything</option><option value="problems">Only warnings ({problems})</option></select>
      </div>
      {rows === null ? <LoadingState /> : error ? <ErrorState message={error} /> : list.length === 0 ? <EmptyState icon={ShieldAlert} title="Nothing to show" text="Opens, links, wrong PINs and blocked attempts on evaluations will appear here." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-sm font-semibold text-slate-500"><tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Who</th><th className="px-4 py-2">What</th><th className="px-4 py-2">Evaluation</th><th className="px-4 py-2">Details</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((r) => { const [label, tone] = ACTION[r.action] ?? [r.action, "slate"]; return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-500">{when(r.created_at)}</td>
                  <td className="px-4 py-2">{r.actor_label ?? "Unknown"}{r.ip ? <div className="text-xs text-slate-400">{r.ip}</div> : null}</td>
                  <td className="px-4 py-2"><Badge tone={tone}>{label}</Badge></td>
                  <td className="px-4 py-2">{r.evaluation_title ?? "—"}{cust(r.customer_id) ? <div className="text-xs text-slate-400">{cust(r.customer_id)}</div> : null}</td>
                  <td className="px-4 py-2 text-slate-500">{r.detail ?? ""}</td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400">Showing the latest 500 entries. Entries are kept and cannot be changed or deleted by anyone, including the owner. Someone who reads the database directly without the app is blocked by the database but is not listed here.</p>
    </div>
  );
}
