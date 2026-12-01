"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/*
 * Building blocks for the Overview's card grid (D-26: cards are allowed on the Overview only).
 * Every card and row is a real button: it opens the page or list behind the figure.
 */

/** A small figure: label, the full amount, one line of context. The whole tile opens what is behind the number. */
export function Tile({ label, amount, children, onOpen, hint, className = "" }: {
  label: string; amount: string; children?: ReactNode; onOpen: () => void; hint?: string; className?: string;
}) {
  return (
    <button type="button" onClick={onOpen} title={hint} className={`ov-card ov-hit flex min-w-0 flex-col justify-center px-4 py-2 text-left ${className}`}>
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className="text-lg font-bold tabular">{amount}</span>
      <span className="flex min-h-[18px] items-center text-xs [&_.row-state>svg]:mt-0 [&_.row-state]:items-center [&_.row-state]:justify-start [&_.row-state]:text-left [&_.row-state]:text-xs">{children}</span>
    </button>
  );
}

/** A titled card. The title is the way into the full page (a chevron says so), so no separate "View all" competes for width. */
export function Card({ id, title, onOpen, openLabel, children, className = "" }: {
  id: string; title: string; onOpen?: () => void; openLabel?: string; children: ReactNode; className?: string;
}) {
  return (
    <section aria-labelledby={id} className={`ov-card flex min-w-0 flex-col p-3.5 ${className}`}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-label={openLabel} className="ov-row -mx-1.5 -my-0.5 flex min-w-0 items-center gap-1 self-start rounded-lg px-1.5 py-0.5 text-left">
          <h2 id={id} className="truncate text-sm font-semibold">{title}</h2>
          <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-slate-400" aria-hidden />
        </button>
      ) : <h2 id={id} className="truncate text-sm font-semibold">{title}</h2>}
      <div className="mt-1.5 flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** The figure at the top of a small card, with its state on the line under it (cards can be 200px wide). */
export function Headline({ value, state, onOpen }: { value: string; state?: ReactNode; onOpen?: () => void }) {
  const v = <span className="text-lg font-bold tabular">{value}</span>;
  return (
    <div className="flex flex-col items-start">
      {onOpen ? <button type="button" onClick={onOpen} className="ov-text-hit text-left">{v}</button> : v}
      <span className="flex min-h-[18px] items-center text-xs [&_.row-state>svg]:mt-0 [&_.row-state]:items-center [&_.row-state]:justify-start [&_.row-state]:text-left [&_.row-state]:text-xs">{state}</span>
    </div>
  );
}

/** A compact two-line row inside a card: title and value, then a detail line and an optional state. */
export function MiniRow({ title, value, detail, state, onOpen }: {
  title: string; value?: ReactNode; detail?: ReactNode; state?: ReactNode; onOpen: () => void;
}) {
  return (
    <button type="button" onClick={onOpen} className="ov-row grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-lg px-2 py-px text-left">
      <span className="truncate text-sm font-semibold" title={title}>{title}</span>
      <span className="whitespace-nowrap text-right text-sm font-semibold tabular">{value}</span>
      <span className="truncate text-xs text-slate-500">{detail}</span>
      <span className="flex justify-end text-xs [&_.row-state>svg]:mt-px [&_.row-state]:text-xs">{state}</span>
    </button>
  );
}

/** Rows sit flush with the card's text; their hover fill reaches 8px past it on each side. */
export function Rows({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`-mx-2 mt-1 space-y-0.5 ${className}`}>{children}</div>;
}

export function Quiet({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-sm text-slate-500">{children}</p>;
}

/** A ranked row with a share bar under it (top sellers). */
export function BarRow({ title, value, share, color, onOpen }: { title: string; value: string; share: number; color: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="ov-row block w-full rounded-lg px-2 py-1 text-left">
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-sm font-semibold" title={title}>{title}</span>
        <span className="whitespace-nowrap text-sm font-semibold tabular">{value}</span>
      </span>
      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(3, Math.min(100, share))}%`, background: color }} />
      </span>
    </button>
  );
}

/**
 * Expense categories as one segmented share bar plus a legend. Gold is money out (Design_System.md 2.4); each share
 * steps its strength down. A ring was tried first and dropped: at 200px a ring leaves its legend room for one letter.
 */
export function CategoryShare({ items, total, color, gap, onOpen }: {
  items: { name: string; total: number }[]; total: number; color: string; gap: string; onOpen: (name: string) => void;
}) {
  const strength = [1, 0.7, 0.48, 0.32, 0.2];
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  return (
    <>
      <div aria-hidden className="mt-1 flex h-2.5 overflow-hidden rounded-full" style={{ gap: 2, background: gap }}>
        {items.map((c, i) => <span key={c.name} style={{ flexGrow: Math.max(c.total, 0), flexBasis: 0, background: color, opacity: strength[i] ?? 0.16 }} />)}
      </div>
      <div className="-mx-2 mt-1.5 space-y-0.5">
        {items.slice(0, 3).map((c, i) => (
          <button key={c.name} type="button" onClick={() => onOpen(c.name)} className="ov-row flex w-full items-center gap-2 rounded-lg px-2 py-0.5 text-left">
            <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, opacity: strength[i] }} />
            <span className="min-w-0 flex-1 truncate text-sm" title={c.name}>{c.name}</span>
            <span className="text-sm font-semibold tabular">{pct(c.total)}%</span>
          </button>
        ))}
      </div>
    </>
  );
}
