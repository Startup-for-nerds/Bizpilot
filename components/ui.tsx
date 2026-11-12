"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Loader2, Search, X, type LucideIcon } from "lucide-react";

export function Modal({
  title, subtitle, onClose, children, wide,
}: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4" role="dialog" aria-modal="true">
      <div className={`card my-auto w-full p-6 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {subtitle && <p className="mt-1 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 hover:bg-slate-100"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title, message, confirmLabel = "Delete", onConfirm, onCancel,
}: { title: string; message: string; confirmLabel?: string; onConfirm: () => Promise<void>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm leading-6 text-slate-600">{message}</p>
      {failed && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{failed}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-light" onClick={onCancel} disabled={busy}>Cancel</button>
        <button
          className="btn bg-rose-600 text-white hover:bg-rose-700"
          disabled={busy}
          onClick={async () => { setBusy(true); setFailed(""); try { await onConfirm(); } catch { setFailed("Something went wrong. Please try again."); } finally { setBusy(false); } }}
        >
          {busy ? "Working..." : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function FormRow({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      <div className="mt-2 font-normal">{children}</div>
      {hint && <span className="mt-1 block text-xs font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export function Form({
  onSubmit, error, submitLabel, onCancel, children,
}: { onSubmit: () => Promise<void>; error: string; submitLabel: string; onCancel: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  async function handle(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed("");
    // A save that throws (lost connection, unexpected bug) must never leave the button stuck on "Saving...".
    try { await onSubmit(); } catch { setFailed("Something went wrong. Please try again."); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={handle} className="space-y-4">
      {children}
      {(error || failed) && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error || failed}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className="btn btn-light" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : submitLabel}</button>
      </div>
    </form>
  );
}

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
      <Loader2 size={16} className="animate-spin" /> {label}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="m-5 flex flex-col items-center gap-3 rounded-xl border border-rose-100 bg-rose-50 p-8 text-center">
      <AlertTriangle className="text-rose-600" />
      <p className="max-w-md text-sm text-rose-800">{message}</p>
      {onRetry && <button className="btn btn-light" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function EmptyState({
  icon: Icon, title, text, action,
}: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="p-10 text-center">
      <div className="mx-auto mb-3 w-fit rounded-2xl bg-blue-50 p-4 text-blue-600"><Icon size={25} /></div>
      <h3 className="text-base font-bold">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Badge({ tone, children }: { tone: "blue" | "green" | "slate" | "amber" | "rose"; children: ReactNode }) {
  const map = {
    blue: "bg-blue-50 text-blue-700", green: "bg-emerald-50 text-emerald-700",
    slate: "bg-slate-100 text-slate-600", amber: "bg-amber-50 text-amber-700", rose: "bg-rose-50 text-rose-700",
  };
  return <span className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${map[tone]}`}>{children}</span>;
}

/** Clearly visible search input with a search icon, tinted background and a clear button. */
export function SearchBox({ value, onChange, placeholder, className = "" }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl border-2 border-blue-200 bg-blue-50/60 px-3 transition focus-within:border-blue-500 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(82,119,232,.15)] ${className}`}>
      <Search size={17} className="shrink-0 text-blue-600" aria-hidden />
      <input type="search" aria-label={placeholder} className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && <button type="button" aria-label="Clear search" className="rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={() => onChange("")}><X size={14} /></button>}
    </div>
  );
}

/** Unit dropdown: pick from the list, or choose "Other…" and type your own. Remount (key) when the list changes. */
export function UnitSelect({ value, onChange, groups, label = "Unit" }: { value: string; onChange: (v: string) => void; groups: { label: string; units: string[] }[]; label?: string }) {
  const all = groups.flatMap((g) => g.units);
  const match = all.find((u) => u.toLowerCase() === value.trim().toLowerCase());
  const [other, setOther] = useState(!match && value.trim() !== "");
  return (
    <div className="space-y-2">
      <select className="field" aria-label={label} value={other ? "__other" : match ?? ""} onChange={(e) => {
        if (e.target.value === "__other") { setOther(true); onChange(""); } else { setOther(false); onChange(e.target.value); }
      }}>
        {!match && !other && <option value="" disabled>Choose a unit…</option>}
        {groups.map((g) => <optgroup key={g.label} label={g.label}>{g.units.map((u) => <option key={u} value={u}>{u}</option>)}</optgroup>)}
        <option value="__other">Other…</option>
      </select>
      {other && <input className="field" aria-label={`${label} (type your own)`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Type the unit, e.g. carton" autoFocus />}
    </div>
  );
}

/** From / To date pair for filters, clearly labelled so it reads as a date range. */
export function DateRange({ from, to, onFrom, onTo, className = "" }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void; className?: string }) {
  return (
    <div role="group" aria-label="Date range" className={`flex items-end gap-2 ${className}`}>
      <label className="block min-w-0 flex-1 text-[11px] font-semibold text-slate-500">Date from
        <input aria-label="From date" className="field mt-0.5 text-sm font-normal text-slate-900" type="date" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} /></label>
      <span aria-hidden className="pb-3 text-slate-400">–</span>
      <label className="block min-w-0 flex-1 text-[11px] font-semibold text-slate-500">Date to
        <input aria-label="To date" className="field mt-0.5 text-sm font-normal text-slate-900" type="date" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} /></label>
    </div>
  );
}

/** Footer for a paged list: how many are shown, and a button for the next page. */
export function LoadMore({ shown, total, hasMore, loading, onMore, noun = "records" }: { shown: number; total: number | null; hasMore: boolean; loading: boolean; onMore: () => void; noun?: string }) {
  if (!hasMore && (total == null || total <= shown)) return null;
  return (
    <div className="flex flex-col items-center gap-2 border-t border-slate-100 px-5 py-4 text-xs text-slate-500 sm:flex-row sm:justify-between">
      <span>Showing {shown.toLocaleString("en-PH")}{total != null ? ` of ${total.toLocaleString("en-PH")}` : ""} {noun}, newest first</span>
      {hasMore && <button className="btn btn-light" disabled={loading} onClick={onMore}>{loading ? "Loading…" : "Load more"}</button>}
    </div>
  );
}
