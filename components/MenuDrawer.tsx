"use client";

import { useEffect, useRef, type RefObject } from "react";
import { BriefcaseBusiness, X, type LucideIcon } from "lucide-react";
import { useScrollLock } from "./ui";

/** Phones and tablets: the menu slides in from the left (design §4.3). It stays in the page while closed (inert and
 *  hidden) so it can slide out. Closes on a pick, the backdrop, X, Esc, or the window reaching computer width. */
export default function MenuDrawer({ open, onClose, items, current, onPick, returnFocusTo }: {
  open: boolean;
  onClose: () => void;
  items: { name: string; icon: LucideIcon }[];
  current: string;
  onPick: (name: string) => void;
  returnFocusTo: RefObject<HTMLButtonElement | null>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    (el?.querySelector<HTMLElement>('[aria-current="page"]') ?? el?.querySelector<HTMLElement>("button"))?.focus();
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => { if (wide.matches) onClose(); };
    wide.addEventListener("change", onWide);
    const back = returnFocusTo.current;
    return () => { wide.removeEventListener("change", onWide); back?.focus(); };
  }, [open, onClose, returnFocusTo]);

  // Esc closes; Tab stays inside the drawer while it is open.
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key !== "Tab" || !panel.current) return;
    const f = [...panel.current.querySelectorAll<HTMLElement>("button")];
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  return (
    <div className="lg:hidden">
      <div aria-hidden className="menu-backdrop fixed inset-0 z-40 bg-black/40" data-open={open} onClick={onClose} />
      <div ref={panel} id="menu-drawer" role="dialog" aria-modal="true" aria-label="Menu" inert={!open} data-open={open} onKeyDown={onKeyDown}
        className="menu-drawer fixed inset-y-0 left-0 z-50 flex w-[min(280px,85vw)] flex-col overflow-y-auto overscroll-contain border-r border-slate-300 bg-surface px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(20px,env(safe-area-inset-top))]">
        <div className="mb-6 flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-on-brand"><BriefcaseBusiness size={19} /></div>
          <div className="text-lg font-bold">BizPilot</div>
          <button onClick={onClose} aria-label="Close menu" className="-mr-2 ml-auto grid h-11 w-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100"><X size={20} /></button>
        </div>
        <nav aria-label="Main" className="space-y-0.5">
          {items.map((n) => (
            <button key={n.name} onClick={() => onPick(n.name)} aria-current={current === n.name ? "page" : undefined} className={`nav-item ${current === n.name ? "active" : ""}`}>
              <n.icon size={19} strokeWidth={1.75} />{n.name}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
