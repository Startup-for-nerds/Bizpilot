"use client";

import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PAGE_SIZE } from "@/lib/useServerList";
import { DateRangePicker } from "./DatePicker";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Hourglass, Search, X, type LucideIcon } from "lucide-react";

export function Modal({
  title, subtitle, onClose, children, wide,
}: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useScrollLock();
  return (
    // A bottom sheet on phones, a centred dialog on larger screens. Escape closes it.
    // Auto margins (not items-end) place it, so a form taller than the screen still scrolls to its top.
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto overscroll-contain bg-black/40 pt-6 sm:p-4" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className={`sheet-in mt-auto w-full self-start rounded-t-2xl border border-slate-200 bg-surface p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:my-auto sm:rounded-2xl sm:p-6 ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="-m-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100"><X size={20} /></button>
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
      <p className="text-base text-slate-600">{message}</p>
      {failed && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-700"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{failed}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button className="btn btn-light" onClick={onCancel} disabled={busy}>Cancel</button>
        <button
          className="btn btn-danger"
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
      {hint && <span className="mt-1.5 block text-xs font-normal text-slate-500">{hint}</span>}
    </label>
  );
}

export function Form({
  onSubmit, error, submitLabel, onCancel, children,
}: { onSubmit: () => Promise<void>; error: string; submitLabel: string; onCancel: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  // QA 2 Dec 2026, finding 19: `busy` is React state, so two clicks inside one frame both saw it false and recorded
  // two sales. A ref changes at once, so the second submit is dropped while the first is still saving.
  const inFlight = useRef(false);
  async function handle(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed("");
    // A save that throws (lost connection, unexpected bug) must never leave the button stuck on "Saving...".
    try { await onSubmit(); } catch { setFailed("Something went wrong. Please try again."); } finally { inFlight.current = false; setBusy(false); }
  }
  return (
    <form onSubmit={handle} className="space-y-4">
      {children}
      {(error || failed) && <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-700"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{error || failed}</p>}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-light" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : submitLabel}</button>
      </div>
    </form>
  );
}

/** Loading: skeleton rows shaped like a list. Screens with another shape use SkeletonStats or their own skeleton. */
export function LoadingState({ label = "Loading", rows = 5 }: { label?: string; rows?: number }) {
  return <SkeletonRows label={label} rows={rows} />;
}

/** Skeleton of a grouped list: the same padding and line heights as .row, so nothing jumps when data arrives. */
export function SkeletonRows({ rows = 6, label = "Loading", bare = false }: { rows?: number; label?: string; bare?: boolean }) {
  const widths = ["w-2/5", "w-1/3", "w-1/2", "w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/5"];
  return (
    <div role="status" aria-label={label} className={bare ? "" : "list"}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row" aria-hidden>
          <span className={`skel h-[18px] ${widths[i % widths.length]}`} style={{ marginBlock: 3 }} />
          <span className="skel h-[18px] w-20 justify-self-end" style={{ marginBlock: 3 }} />
          <span className={`skel h-[15px] ${widths[(i + 3) % widths.length]}`} style={{ marginBlock: 3 }} />
          <span className="skel h-[15px] w-16 justify-self-end" style={{ marginBlock: 3 }} />
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

/** Skeleton of a summary: label, one headline amount and a short list of figures. */
export function SkeletonStats({ rows = 4, headline = true, label = "Loading" }: { rows?: number; headline?: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      {headline && <div aria-hidden className="mb-5"><span className="skel h-[18px] w-40" style={{ marginBlock: 3 }} /><span className="skel mt-2 h-11 w-64 max-w-full" /></div>}
      <SkeletonRows rows={rows} label={label} />
    </div>
  );
}

/** Shown inside the one list that is being searched, while its new results load. */
export function SearchingState({ label = "Searching" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="list flex min-h-[220px] flex-col items-center justify-center gap-4 py-10">
      <div className="search-loader-box" aria-hidden><div className="search-loader" /></div>
      <span className="text-sm text-slate-500">{label}…</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="m-4 flex flex-col items-center gap-3 rounded-xl border border-rose-600 bg-rose-50 p-6 text-center">
      <AlertTriangle className="text-rose-600" />
      <p className="max-w-md text-base text-ink">{message}</p>
      {onRetry && <button className="btn btn-light" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function EmptyState({
  icon: Icon, title, text, action,
}: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <Icon size={28} strokeWidth={1.75} className="mx-auto mb-3 text-slate-400" aria-hidden />
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-base text-slate-500">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Badge({ tone, children }: { tone: "blue" | "green" | "slate" | "amber" | "rose"; children: ReactNode }) {
  const map = {
    blue: "bg-blue-50 text-blue-700", green: "bg-emerald-50 text-emerald-700",
    slate: "bg-slate-100 text-slate-700", amber: "bg-amber-50 text-amber-700", rose: "bg-rose-50 text-rose-700",
  };
  return <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${map[tone]}`}>{children}</span>;
}

/** Clearly visible search input with a search icon, tinted background and a clear button. */
export function SearchBox({ value, onChange, placeholder, className = "" }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={`flex min-h-[52px] items-center gap-2 rounded-xl border border-slate-300 bg-surface px-3.5 transition-colors focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600 sm:min-h-[44px] ${className}`}>
      <Search size={18} className="shrink-0 text-slate-500" aria-hidden />
      <input type="search" aria-label={placeholder} className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-slate-400 focus-visible:outline-none sm:text-base [&::-webkit-search-cancel-button]:hidden" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && <button type="button" aria-label="Clear search" className="-mr-1.5 grid h-9 w-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-ink" onClick={() => onChange("")}><X size={16} /></button>}
    </div>
  );
}

/**
 * A dropdown with a search box above it once the list is long (QA 2 Dec 2026, finding 18: at 100+ customers a plain
 * dropdown stops being usable). The control stays a native <select>, so phones keep their own picker and keyboard
 * use is unchanged. The chosen option always stays in the list, so filtering never silently changes the value.
 */
export function FilterSelect({ value, onChange, options, before, after, label, searchLabel, threshold = 12 }: {
  value: string; onChange: (v: string) => void; options: { id: string; name: string }[];
  before?: ReactNode; after?: ReactNode; label?: string; searchLabel: string; threshold?: number;
}) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const shown = term ? options.filter((o) => o.id === value || o.name.toLowerCase().includes(term)) : options;
  return (
    <div className="space-y-2">
      {options.length > threshold && (
        <input type="search" className="field" aria-label={searchLabel} placeholder={searchLabel} value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <select aria-label={label} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {before}
        {shown.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        {term && shown.length === 0 && <option disabled value="__none">No match for "{q.trim()}"</option>}
        {after}
      </select>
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
  return <DateRangePicker className={className} from={from} to={to} onChange={(a, b) => { onFrom(a); onTo(b); }} />;
}

/** Segmented control: switches between two to five views of the same thing. */
export function Segmented<T extends string>({ value, onChange, options, label, className = "" }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={`seg max-w-full overflow-x-auto ${className}`}>
      {options.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

/** A state line: icon plus words, coloured by meaning. Colour never carries the meaning alone. */
export function State({ tone, icon: Icon, children, className = "" }: { tone: "pos" | "neg" | "warn" | "muted" | "info"; icon?: LucideIcon; children: ReactNode; className?: string }) {
  const c = { pos: "text-emerald-700", neg: "text-rose-600", warn: "text-amber-600", muted: "text-slate-500", info: "text-blue-600" }[tone];
  return <span className={`row-state ${c} ${className}`}>{Icon && <Icon size={16} strokeWidth={2} aria-hidden />}{children}</span>;
}

/** Locks page scrolling while a sheet is open. */
export function useScrollLock(on = true) {
  useEffect(() => {
    if (!on) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [on]);
}

/** Top of a list screen: how many records, and the main action. The page title is already in the frame. */
/**
 * The page's title row (UI overhaul, 3 Dec 2026): AppShell draws the title and two empty places beside it, one under
 * the title for a summary and one on the right for the page's main buttons. A list screen whose header is the first
 * thing on the page passes `top`, and its summary and buttons are drawn up there instead of on a row of their own.
 */
export const PageHead = createContext<{ summary: HTMLElement | null; actions: HTMLElement | null }>({ summary: null, actions: null });

/** Puts a page's view tabs (or other top controls) in the title row; drawn in place when there is no title row. */
export function HeadSlot({ children }: { children: ReactNode }) {
  const slot = useContext(PageHead);
  return slot.actions ? createPortal(children, slot.actions) : <>{children}</>;
}

export function ListHeader({ summary, action, top }: { summary: ReactNode; action?: ReactNode; top?: boolean }) {
  const slot = useContext(PageHead);
  if (top && slot.summary && slot.actions) {
    return <>
      {createPortal(<p className="text-base text-slate-500">{summary}</p>, slot.summary)}
      {action && createPortal(<div className="flex flex-col gap-2 sm:flex-row [&>.btn]:w-full sm:[&>.btn]:w-auto">{action}</div>, slot.actions)}
    </>;
  }
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-base text-slate-500">{summary}</p>
      {action && <div className="flex shrink-0 flex-col gap-2 sm:flex-row [&>.btn]:w-full sm:[&>.btn]:w-auto">{action}</div>}
    </div>
  );
}

/** Shown while filters are on: how many match, their total, and a way to clear them. `total` is left out when the
 *  full count is not on the device (database search), so it reads "12 matches" instead of "12 of 340". */
export function FilterSummary({ shown, total, amount, onClear }: { shown: number; total?: number | null; amount?: string | null; onClear: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-sm text-slate-600">
      <span>{total != null ? `Showing ${shown.toLocaleString("en-PH")} of ${total.toLocaleString("en-PH")}` : `${shown.toLocaleString("en-PH")} ${shown === 1 ? "match" : "matches"}`}{amount && <>, totalling <strong className="font-semibold text-ink tabular">{amount}</strong></>}</span>
      <button className="link min-h-[44px]" onClick={onClear}>Clear filters</button>
    </div>
  );
}

/** Previous / Next with "Showing 11 to 20 of 134" and "Page 2 of 14". */
export function Pager({ page, pageCount, total, pageSize, canPrev, canNext, onPrev, onNext }: {
  page: number; pageCount: number; total: number | null; pageSize: number; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void;
}) {
  if (pageCount <= 1 && !canNext) return null;
  const first = (page - 1) * pageSize + 1;
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-col items-center justify-between gap-3 sm:flex-row">
      <p className="text-sm text-slate-500 tabular">{total != null ? `Showing ${first.toLocaleString("en-PH")} to ${Math.min(page * pageSize, total).toLocaleString("en-PH")} of ${total.toLocaleString("en-PH")}` : `Page ${page.toLocaleString("en-PH")}`}</p>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <button className="btn btn-light flex-1 sm:flex-none" disabled={!canPrev} onClick={onPrev}><ChevronLeft size={18} /> Previous</button>
        <span className="min-w-[96px] text-center text-sm font-semibold tabular" aria-live="polite">Page {page.toLocaleString("en-PH")} of {pageCount.toLocaleString("en-PH")}</span>
        <button className="btn btn-light flex-1 sm:flex-none" disabled={!canNext} onClick={onNext}>Next <ChevronRight size={18} /></button>
      </div>
    </nav>
  );
}

type ListLike = { rows: unknown[]; status: "loading" | "searching" | "paging" | "ready" | "error"; error: string | null; retry: () => void;
  total: number | null; page: number; pageCount: number; canPrev: boolean; canNext: boolean; prev: () => void; next: () => void };

/**
 * The body of a list screen for every state: skeleton on first load and while a page loads, the search loader while
 * new search results are coming (only in this list), an error with Try again, empty and no-match states, the rows,
 * and the pager.
 */
export function ListBody({ list, filtered, empty, noMatch, pageSize = PAGE_SIZE, children }: {
  list: ListLike; filtered: boolean; empty: ReactNode; noMatch: ReactNode; pageSize?: number; children: ReactNode;
}) {
  const pager = <Pager page={list.page} pageCount={list.pageCount} total={list.total} pageSize={pageSize} canPrev={list.canPrev} canNext={list.canNext}
    onPrev={() => { list.prev(); topOfList(); }} onNext={() => { list.next(); topOfList(); }} />;
  if (list.status === "loading") return <SkeletonRows rows={pageSize} />;
  if (list.status === "searching") return <SearchingState />;
  if (list.status === "paging") return <><SkeletonRows rows={Math.max(list.rows.length, 3)} label="Loading the next page" />{pager}</>;
  if (list.status === "error") return <div className="card"><ErrorState message={list.error || "Could not load this list."} onRetry={list.retry} /></div>;
  if (list.rows.length === 0) return <div className="card">{filtered ? noMatch : empty}</div>;
  return <>{children}{pager}</>;
}

/** After turning a page, bring the top of the list into view (instantly when reduced motion is on). */
function topOfList() {
  if (typeof window === "undefined") return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const main = document.querySelector("main h1");
  if (main && main.getBoundingClientRect().top < 0) main.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Small icon button for edit and delete inside a row. 44px tap area. */
export function IconButton({ label, onClick, tone = "neutral", children }: { label: string; onClick: () => void; tone?: "neutral" | "danger"; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-400 ${tone === "danger" ? "hover:bg-rose-50 hover:text-rose-600" : "hover:bg-slate-100 hover:text-ink"}`}>{children}</button>
  );
}

/** "Back to …" text action at the top of a detail page. */
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="link -ml-1 inline-flex min-h-[44px] items-center gap-1.5 px-1 text-base" onClick={onClick}><ArrowLeft size={18} aria-hidden /> {label}</button>;
}

export type Stat = { label: string; value: string; note?: ReactNode; state?: ReactNode; onClick?: () => void; title?: string };
/** Summary figures as one grouped list (the design system's Balance pattern), never a grid of boxes. */
export function StatList({ items, className = "" }: { items: Stat[]; className?: string }) {
  return (
    <div className={`list ${className}`}>
      {items.map((it) => {
        const body = <><span className="row-title">{it.label}</span><span className="row-amount text-xl font-bold">{it.value}</span><span className="row-detail">{it.note}</span>{it.state ?? <span />}</>;
        // A long amount (₱100,000.00 and up, 11+ characters) on a phone would squeeze the label to one letter a line; "row-long"
        // lets it take its own line there (app/globals.css). Wider screens are unchanged.
        const cls = it.value.length > 10 ? "row row-long" : "row";
        return it.onClick ? <button key={it.label} type="button" title={it.title} className={cls} onClick={it.onClick}>{body}</button> : <div key={it.label} className={cls}>{body}</div>;
      })}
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

/**
 * "Not enough data yet" — shown when an analytic is deliberately withholding a number (decision D-04).
 *
 * This is NOT an error and NOT an empty state, and it must not look like either. A forecast built on thin history is
 * worse than no forecast, because one bad reorder suggestion loses a customer for good. So the screen says what is
 * missing and roughly how long it will take, in words the owner can act on, and otherwise stays calm and neutral.
 */
export function NotEnoughYet({ title, detail, compact = false, action }: { title: string; detail: string; compact?: boolean; action?: ReactNode }) {
  return (
    <div className={`rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center ${compact ? "px-4 py-5" : "px-6 py-8"}`}>
      <Hourglass size={compact ? 20 : 24} strokeWidth={1.75} className="mx-auto mb-2 text-slate-400" aria-hidden />
      <p className={`font-semibold text-ink ${compact ? "text-sm" : "text-base"}`}>{title}</p>
      <p className={`mx-auto mt-1 max-w-sm text-slate-500 ${compact ? "text-xs" : "text-sm"}`}>{detail}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
