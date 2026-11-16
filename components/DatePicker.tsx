"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

/*
 * BizPilot's own date picker: a field that opens a calendar in a pop-up (a bottom sheet on phones).
 * Dates are plain "YYYY-MM-DD" strings in the business's local time, the same as the database.
 * Keyboard: arrows move a day or a week, Page Up / Page Down a month, Home / End the start or end of the week,
 * Enter picks, Escape closes and returns to the field.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = [["Su", "Sunday"], ["Mo", "Monday"], ["Tu", "Tuesday"], ["We", "Wednesday"], ["Th", "Thursday"], ["Fr", "Friday"], ["Sa", "Saturday"]] as const;

const pad = (n: number) => String(n).padStart(2, "0");
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (k: string, n: number) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
const addMonths = (k: string, n: number) => {
  const d = fromKey(k); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return toKey(d);
};
const todayKey = () => toKey(new Date());
const valid = (k: string | null | undefined): k is string => !!k && /^\d{4}-\d{2}-\d{2}$/.test(k);

/** "Fri, Nov 13, 2026". */
export const longDate = (k: string) => fromKey(k).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
/** "Nov 1 to 13, 2026", "Oct 28 to Nov 3, 2026", "Dec 29, 2025 to Jan 4, 2026". */
export function rangeLabel(from: string, to: string) {
  const a = fromKey(from), b = fromKey(to);
  const md = (d: Date) => d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
  if (from === to) return longDate(from).replace(/^\w+, /, "");
  if (a.getFullYear() !== b.getFullYear()) return `${md(a)}, ${a.getFullYear()} to ${md(b)}, ${b.getFullYear()}`;
  if (a.getMonth() === b.getMonth()) return `${md(a)} to ${b.getDate()}, ${b.getFullYear()}`;
  return `${md(a)} to ${md(b)}, ${b.getFullYear()}`;
}

type View = "days" | "months" | "years";

/* ------------------------------------------------------------------ the pop-up shell */

function useMedia(q: string) {
  const [m, setM] = useState(false);
  useEffect(() => { const mq = window.matchMedia(q); const u = () => setM(mq.matches); u(); mq.addEventListener("change", u); return () => mq.removeEventListener("change", u); }, [q]);
  return m;
}

/** Positions the pop-up under its field (or above it when there is no room), or as a bottom sheet on a phone. */
function Popover({ anchor, onClose, children, label, wide }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; label: string; wide?: boolean }) {
  const phone = useMedia("(max-width: 639px)");
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);

  const place = useCallback(() => {
    if (!anchor || !ref.current || phone) return;
    const r = anchor.getBoundingClientRect(), w = ref.current.offsetWidth, h = ref.current.offsetHeight;
    const below = window.innerHeight - r.bottom >= h + 12 || r.top < h + 12;
    // Line up with the field's left edge; when that runs off the screen, line up with its right edge instead.
    const fitsLeft = r.left + w <= window.innerWidth - 12;
    const left = fitsLeft ? Math.max(12, r.left) : Math.max(12, Math.min(r.right, window.innerWidth - 12) - w);
    const side = fitsLeft ? "left" : "right";
    setPos({ top: below ? r.bottom + 8 : r.top - h - 8, left, origin: `${below ? "top" : "bottom"} ${side}` });
  }, [anchor, phone]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [place]);
  // Close on a click outside (but not on the field itself, which toggles).
  useEffect(() => {
    const down = (e: PointerEvent) => { const t = e.target as Node; if (ref.current?.contains(t) || anchor?.contains(t)) return; onClose(); };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [anchor, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    phone ? (
      <div className="fixed inset-0 z-[70] flex overflow-y-auto overscroll-contain bg-black/40 pt-6" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={ref} role="dialog" aria-label={label} className="sheet-in mt-auto w-full self-start rounded-t-2xl border border-slate-200 bg-surface p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
          {children}
        </div>
      </div>
    ) : (
      <div ref={ref} role="dialog" aria-label={label}
        className={`dp-pop fixed z-[70] rounded-2xl border border-slate-300 bg-surface p-3 ${wide ? "w-[min(560px,calc(100vw-24px))]" : "w-[320px]"}`}
        style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, transformOrigin: pos?.origin ?? "top left", visibility: pos ? "visible" : "hidden" }}>
        {children}
      </div>
    ),
    document.body,
  );
}

/* ------------------------------------------------------------------ the calendar */

function Calendar({ value, range, min, max, onPick, onHover, autoFocus }: {
  value: string | null; range?: { from: string | null; to: string | null; hover: string | null }; min?: string; max?: string;
  onPick: (k: string) => void; onHover?: (k: string | null) => void; autoFocus?: boolean;
}) {
  const today = todayKey();
  const [focus, setFocus] = useState<string>(() => value ?? range?.to ?? range?.from ?? (max && today > max ? max : min && today < min ? min : today));
  const [view, setView] = useState<View>("days");
  const grid = useRef<HTMLDivElement>(null);
  const monthStart = useMemo(() => { const d = fromKey(focus); return toKey(new Date(d.getFullYear(), d.getMonth(), 1)); }, [focus]);
  const fd = fromKey(focus);
  const allowed = (k: string) => (!min || k >= min) && (!max || k <= max);

  // Six weeks starting on the Sunday on or before the 1st, so the grid never changes height.
  const days = useMemo(() => {
    const first = fromKey(monthStart); const start = addDays(monthStart, -first.getDay());
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [monthStart]);

  useEffect(() => {
    if (view !== "days") return;
    const el = grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`);
    if (el && (autoFocus || grid.current?.contains(document.activeElement))) el.focus({ preventScroll: true });
  }, [focus, view, autoFocus]);

  const key = (e: KeyboardEvent) => {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1), ArrowRight: () => addDays(focus, 1), ArrowUp: () => addDays(focus, -7), ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, e.shiftKey ? -12 : -1), PageDown: () => addMonths(focus, e.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -fd.getDay()), End: () => addDays(focus, 6 - fd.getDay()),
    };
    if (moves[e.key]) { e.preventDefault(); setFocus(moves[e.key]()); return; }
    if ((e.key === "Enter" || e.key === " ") && allowed(focus)) { e.preventDefault(); onPick(focus); }
  };

  const inRange = (k: string) => {
    if (!range) return false;
    const end = range.to ?? range.hover;
    if (!range.from || !end) return false;
    const [a, b] = range.from <= end ? [range.from, end] : [end, range.from];
    return k > a && k < b;
  };
  const isEdge = (k: string) => (range ? k === range.from || k === (range.to ?? (range.from ? range.hover : null)) : k === value);

  const header = (
    <div className="mb-2 flex items-center justify-between gap-1">
      <button type="button" className="dp-head" aria-label={view === "days" ? `${MONTHS[fd.getMonth()]} ${fd.getFullYear()}. Choose a month` : "Back to days"}
        onClick={() => setView(view === "days" ? "months" : view === "months" ? "years" : "days")}>
        {view === "years" ? `${fd.getFullYear() - 7} to ${fd.getFullYear() + 4}` : view === "months" ? fd.getFullYear() : `${MONTHS[fd.getMonth()]} ${fd.getFullYear()}`}
        <ChevronRight size={16} className={`transition-transform duration-150 ${view === "days" ? "rotate-90" : "-rotate-90"}`} aria-hidden />
      </button>
      <div className="flex">
        <button type="button" className="dp-nav" aria-label={view === "years" ? "Earlier years" : view === "months" ? "Previous year" : "Previous month"}
          onClick={() => setFocus(addMonths(focus, view === "years" ? -144 : view === "months" ? -12 : -1))}><ChevronLeft size={20} /></button>
        <button type="button" className="dp-nav" aria-label={view === "years" ? "Later years" : view === "months" ? "Next year" : "Next month"}
          onClick={() => setFocus(addMonths(focus, view === "years" ? 144 : view === "months" ? 12 : 1))}><ChevronRight size={20} /></button>
      </div>
    </div>
  );

  if (view === "months") {
    return (
      <div>{header}
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((m, i) => {
            const k = toKey(new Date(fd.getFullYear(), i, Math.min(fd.getDate(), new Date(fd.getFullYear(), i + 1, 0).getDate())));
            const on = i === fd.getMonth();
            return <button key={m} type="button" className={`dp-cell h-12 ${on ? "dp-sel" : ""} ${toKey(new Date()).slice(0, 7) === k.slice(0, 7) ? "dp-today" : ""}`} onClick={() => { setFocus(k); setView("days"); }}>{m.slice(0, 3)}</button>;
          })}
        </div>
      </div>
    );
  }
  if (view === "years") {
    const y0 = fd.getFullYear() - 7;
    return (
      <div>{header}
        <div className="grid grid-cols-3 gap-1.5">
          {Array.from({ length: 12 }, (_, i) => y0 + i).map((y) => (
            <button key={y} type="button" className={`dp-cell h-12 tabular ${y === fd.getFullYear() ? "dp-sel" : ""} ${y === new Date().getFullYear() ? "dp-today" : ""}`}
              onClick={() => { setFocus(toKey(new Date(y, fd.getMonth(), Math.min(fd.getDate(), new Date(y, fd.getMonth() + 1, 0).getDate())))); setView("months"); }}>{y}</button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div onKeyDown={key}>
      {header}
      <div role="grid" aria-label={`${MONTHS[fd.getMonth()]} ${fd.getFullYear()}`} ref={grid} onPointerLeave={() => onHover?.(null)}>
        <div role="row" className="grid grid-cols-7">
          {WEEKDAYS.map(([s, l]) => <span key={s} role="columnheader" aria-label={l} className="grid h-8 place-items-center text-xs font-semibold text-slate-500">{s}</span>)}
        </div>
        {Array.from({ length: 6 }, (_, w) => (
          <div role="row" key={w} className="grid grid-cols-7">
            {days.slice(w * 7, w * 7 + 7).map((k) => {
              const d = fromKey(k), out = d.getMonth() !== fd.getMonth(), ok = allowed(k);
              const sel = isEdge(k), mid = inRange(k);
              return (
                <div key={k} role="gridcell" aria-selected={sel} className={`dp-slot ${mid ? "dp-mid" : ""} ${sel && range?.from && (range.to ?? range.hover) && range.from !== (range.to ?? range.hover) ? (k === [range.from, range.to ?? range.hover].sort()[0] ? "dp-mid-start" : "dp-mid-end") : ""}`}>
                  <button type="button" data-day={k} tabIndex={k === focus ? 0 : -1} disabled={!ok}
                    aria-label={`${longDate(k)}${k === today ? ", today" : ""}${ok ? "" : ", not available"}`}
                    className={`dp-day ${out ? "dp-out" : ""} ${sel ? "dp-sel" : ""} ${k === today ? "dp-today" : ""}`}
                    onClick={() => { setFocus(k); onPick(k); }} onPointerEnter={() => ok && onHover?.(k)} onFocus={() => onHover?.(k)}>
                    {d.getDate()}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ one date */

/** A single date field with BizPilot's pop-up calendar. Use in place of <input type="date">. */
export function DatePicker({ value, onChange, min, max, label = "Choose a date", placeholder = "Pick a date", clearable = false, className = "", id }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; label?: string; placeholder?: string; clearable?: boolean; className?: string; id?: string;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const autoId = useId();
  const close = useCallback(() => { setOpen(false); btn.current?.focus({ preventScroll: true }); }, []);
  const today = todayKey();
  const todayOk = (!min || today >= min) && (!max || today <= max);
  return (
    <div className={`relative ${className}`}>
      <button ref={btn} id={id ?? autoId} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}${valid(value) ? `: ${longDate(value)}` : ""}`}
        className="field dp-trigger" onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); } }}>
        <CalendarDays size={18} className="shrink-0 text-slate-500" aria-hidden />
        <span className={`min-w-0 flex-1 truncate text-left ${valid(value) ? "" : "text-slate-400"}`}>{valid(value) ? longDate(value) : placeholder}</span>
      </button>
      {clearable && valid(value) && (
        <button type="button" aria-label="Clear date" onClick={() => onChange("")} className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-ink"><X size={16} /></button>
      )}
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)} label={label}>
          <div onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
            <Calendar value={valid(value) ? value : null} min={min} max={max} autoFocus onPick={(k) => { onChange(k); close(); }} />
            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
              {clearable ? <button type="button" className="dp-foot" onClick={() => { onChange(""); close(); }}>Clear</button> : <span />}
              {todayOk && <button type="button" className="dp-foot" onClick={() => { onChange(today); close(); }}>Today</button>}
            </div>
          </div>
        </Popover>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ a date range */

type Preset = { label: string; range: () => [string, string] };
const PRESETS: Preset[] = [
  { label: "Today", range: () => [todayKey(), todayKey()] },
  { label: "Yesterday", range: () => [addDays(todayKey(), -1), addDays(todayKey(), -1)] },
  { label: "Last 7 days", range: () => [addDays(todayKey(), -6), todayKey()] },
  { label: "Last 30 days", range: () => [addDays(todayKey(), -29), todayKey()] },
  { label: "This month", range: () => { const d = new Date(); return [toKey(new Date(d.getFullYear(), d.getMonth(), 1)), todayKey()]; } },
  { label: "Last month", range: () => { const d = new Date(); return [toKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)), toKey(new Date(d.getFullYear(), d.getMonth(), 0))]; } },
  { label: "This year", range: () => [`${new Date().getFullYear()}-01-01`, todayKey()] },
];

/** One "Dates" field that opens a range calendar with quick picks. Either end may be empty ("any date"). */
export function DateRangePicker({ from, to, onChange, className = "", label = "Dates" }: {
  from: string; to: string; onChange: (from: string, to: string) => void; className?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); setStart(null); setHover(null); btn.current?.focus({ preventScroll: true }); }, []);
  const has = valid(from) || valid(to);
  const text = valid(from) && valid(to) ? rangeLabel(from, to) : valid(from) ? `From ${longDate(from).replace(/^\w+, /, "")}` : valid(to) ? `Up to ${longDate(to).replace(/^\w+, /, "")}` : "Any date";
  const pick = (k: string) => {
    if (!start) { setStart(k); return; }
    const [a, b] = start <= k ? [start, k] : [k, start];
    onChange(a, b); close();
  };
  const activePreset = PRESETS.find((p) => { const [a, b] = p.range(); return a === from && b === to; })?.label;
  return (
    <div className={`relative ${className}`}>
      <span className="sr-only" id={`${label}-l`}>{label}</span>
      <button ref={btn} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${text}`}
        className="field dp-trigger" onClick={() => (open ? close() : setOpen(true))}>
        <CalendarDays size={18} className="shrink-0 text-slate-500" aria-hidden />
        <span className={`min-w-0 flex-1 truncate text-left ${has ? "" : "text-slate-400"}`}>{text}</span>
      </button>
      {has && <button type="button" aria-label="Clear dates" onClick={() => onChange("", "")} className="absolute bottom-[5px] right-1.5 grid h-9 w-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-ink sm:bottom-1"><X size={16} /></button>}
      {open && (
        <Popover anchor={btn.current} onClose={close} label={label} wide>
          <div className="flex flex-col gap-3 sm:flex-row" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
            <div role="group" aria-label="Quick picks" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:w-40 sm:shrink-0 sm:flex-col sm:overflow-visible sm:border-r sm:border-slate-100 sm:px-0 sm:pb-0 sm:pr-3">
              {PRESETS.map((p) => (
                <button key={p.label} type="button" className={`dp-preset ${activePreset === p.label ? "dp-preset-on" : ""}`} onClick={() => { const [a, b] = p.range(); onChange(a, b); close(); }}>{p.label}</button>
              ))}
              <button type="button" className={`dp-preset ${!has ? "dp-preset-on" : ""}`} onClick={() => { onChange("", ""); close(); }}>Any date</button>
            </div>
            <div className="min-w-0 flex-1">
              <Calendar value={null} range={{ from: start ?? (valid(from) ? from : null), to: start ? null : valid(to) ? to : null, hover: start ? hover : null }}
                max={undefined} autoFocus onPick={pick} onHover={setHover} />
              <p className="mt-2 border-t border-slate-100 pt-2 text-sm text-slate-500" aria-live="polite">
                {start ? `From ${longDate(start).replace(/^\w+, /, "")}. Now pick the last day.` : "Pick the first day, then the last day."}
              </p>
            </div>
          </div>
        </Popover>
      )}
    </div>
  );
}
