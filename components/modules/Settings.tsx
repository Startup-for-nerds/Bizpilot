"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/workspace";
import { MODULES, hasModule } from "@/lib/modules";
import { Badge } from "../ui";

/** Minimal settings page for Phase 0.5: switch optional modules on or off. Team management comes in a later phase. */
export default function Settings() {
  const { business, role, isDemo, setModule, notify } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = isDemo || role === "owner" || role === "admin";

  async function toggle(key: string, on: boolean) {
    setBusy(key);
    const r = await setModule(key, on);
    setBusy(null);
    notify(r.error ?? (on ? "Module turned on." : "Module turned off. Your data is kept."));
  }

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="font-bold">Business</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-slate-500">Name</dt><dd className="mt-1 font-semibold">{business?.name}</dd></div>
          <div><dt className="text-xs font-semibold text-slate-500">Industry</dt><dd className="mt-1 font-semibold">{business?.industry}</dd></div>
        </dl>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 p-5">
          <h2 className="font-bold">Modules</h2>
          <p className="mt-1 text-xs text-slate-400">Turn on only what your business needs. The menu and the Overview page adapt to the modules you use. Turning a module off hides it but never deletes your data.</p>
        </div>
        <ul className="divide-y divide-slate-100">
          {MODULES.map((m) => {
            const on = hasModule(business, m.key);
            return (
              <li key={m.key} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2"><span className="font-semibold">{m.label}</span>{m.industries.includes(business?.industry ?? "") && <Badge tone="blue">Suggested for {business?.industry}</Badge>}</div>
                  <p className="mt-1 text-sm text-slate-500">{m.description}</p>
                </div>
                <label className="flex shrink-0 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" role="switch" aria-label={`${m.label} module`} checked={on} disabled={!canEdit || busy === m.key} onChange={(e) => toggle(m.key, e.target.checked)} />
                  {on ? "On" : "Off"}
                </label>
              </li>
            );
          })}
        </ul>
        {!canEdit && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Only the owner or an admin can change modules.</p>}
      </section>
      <p className="text-xs text-slate-400">Team members and roles will be added in a later phase.</p>
    </div>
  );
}
