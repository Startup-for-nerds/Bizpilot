"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle, BriefcaseBusiness, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Boxes, CalendarClock, ChefHat, Contact, FolderKanban, FileText, LayoutDashboard, LogOut, Package, Settings, ShoppingBag, Sparkles, Users, Wallet, X, type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import type { NavFilter } from "@/lib/dashboard";
import { hasModule } from "@/lib/modules";
import { LoadingState, PageHead } from "./ui";
import { takeNotice } from "@/lib/notice";
import { sectionFromHash, sectionSlug } from "@/lib/sections";
import { currentSidebar, setSidebar, type Sidebar } from "@/lib/sidebar";
import MenuDrawer from "./MenuDrawer";

// Each screen's code (and the chart library some of them use) downloads only when that screen is first opened.
const screen = <P,>(load: () => Promise<{ default: ComponentType<P> }>) => dynamic(load, { loading: () => <LoadingState /> });
const Dashboard = screen(() => import("./modules/Dashboard"));
const Sales = screen(() => import("./modules/Sales"));
const Expenses = screen(() => import("./modules/Expenses"));
const Products = screen(() => import("./modules/Products"));
const Customers = screen(() => import("./modules/Customers"));
const Reports = screen(() => import("./modules/Reports"));
const Inventory = screen(() => import("./modules/Inventory"));
const MenuPage = screen(() => import("./modules/Menu"));
const Services = screen(() => import("./modules/Services"));
const Employees = screen(() => import("./modules/Employees"));
const Projects = screen(() => import("./modules/Projects"));
const SettingsPage = screen(() => import("./modules/Settings"));
const MyWork = screen(() => import("./modules/MyWork"));
const Insights = screen(() => import("./modules/Insights"));

const BASE_NAV: { name: string; icon: LucideIcon }[] = [
  { name: "Overview", icon: LayoutDashboard }, { name: "Sales", icon: ShoppingBag }, { name: "Expenses", icon: Wallet },
  { name: "Products & Services", icon: Package }, { name: "Customers", icon: Users }, { name: "Employees", icon: Contact }, { name: "Insights", icon: Sparkles }, { name: "Reports", icon: FileText },
  { name: "Settings", icon: Settings },
];

/** The menu follows the modules a business has switched on (Phase 0.5). */
const navFor = (inventory: boolean, menu: boolean, services: boolean, projects: boolean) => [...BASE_NAV.slice(0, 4), ...(projects ? [{ name: "Projects", icon: FolderKanban }] : []), ...(services ? [{ name: "Services", icon: CalendarClock }] : []), ...(menu ? [{ name: "Menu", icon: ChefHat }] : []), ...(inventory ? [{ name: "Inventory", icon: Boxes }] : []), ...BASE_NAV.slice(4)];

export default function AppShell() {
  const { business, user, isDemo, signOut, notice, notify, can, permsLoaded, staff } = useWorkspace();
  // The menu also follows what this person is allowed to use (the database enforces it; this only hides dead ends).
  const NAV = navFor(hasModule(business, "inventory"), hasModule(business, "menu") && can("view_costs"), hasModule(business, "services"), hasModule(business, "projects") && can("view_projects")).filter((n) => (n.name !== "Reports" && n.name !== "Insights") || can("view_reports"));
  // Each section has its own address (/#reports). AppShell is never server-rendered (app/page.tsx shows a loader until
  // the workspace is ready), so the first frame can already read the address.
  const names = NAV.map((n) => n.name);
  const namesKey = names.join("|");
  const [nav, setNav] = useState<{ section: string; filter?: NavFilter; n: number }>(() => ({ section: typeof window === "undefined" ? "Overview" : sectionFromHash(window.location.hash, names), n: 0 }));
  // What is shown: a section no longer in this person's menu (e.g. once their permissions load) shows Overview at once.
  const section = names.includes(nav.section) ? nav.section : "Overview";
  // Every navigation remounts the target tab (new key), so dashboard filters are applied fresh.
  const setSection = (s: string, filter?: NavFilter) => {
    setNav((c) => ({ section: s, filter, n: c.n + 1 }));
    const hash = "#" + sectionSlug(s);
    if (window.location.hash !== hash) window.history.pushState(null, "", hash); // pushState, not location.hash: no hashchange loop
  };
  const namesRef = useRef(names);
  useEffect(() => { namesRef.current = names; });
  // Correct an address that names a section this person cannot open; follow Back and Forward.
  useEffect(() => {
    const fixAddress = (s: string) => { if (window.location.hash && window.location.hash !== "#" + sectionSlug(s)) window.history.replaceState(null, "", "#" + sectionSlug(s)); };
    fixAddress(sectionFromHash(window.location.hash, namesRef.current));
    const go = () => { const s = sectionFromHash(window.location.hash, namesRef.current); setNav((c) => ({ section: s, n: c.n + 1 })); fixAddress(s); };
    window.addEventListener("popstate", go);
    return () => window.removeEventListener("popstate", go);
  }, []);
  useEffect(() => {
    if (namesKey.split("|").includes(nav.section)) return;
    setNav((c) => ({ section: "Overview", n: c.n + 1 }));
    window.history.replaceState(null, "", "#overview");
  }, [namesKey, nav.section]);
  // Screens behind a permission wait until this business's permissions are known, so they never open briefly for someone without it.
  const waitsForPerms = !permsLoaded && (section === "Reports" || section === "Insights" || section === "Projects" || section === "Menu");
  // Computer sidebar: full or icons (remembered on this device, also set on <html> by the server). Phones and tablets: the menu drawer.
  const [bar, setBar] = useState<Sidebar>(() => currentSidebar());
  const aside = useRef<HTMLElement>(null);
  const fullToggle = useRef<HTMLButtonElement>(null);
  const railToggle = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const glide = useRef<Animation | null>(null);
  function toggleBar() {
    const next: Sidebar = bar === "full" ? "icons" : "full";
    toggled.current = true;
    setBar(next);
    setSidebar(next); // the panel slides (CSS on <html data-sidebar>)
    // Version B (glide): the content takes its new width at once, then glides from where it was to its new place
    // with the panel (transform only, Optimization.md rule 22). 192 px = 256 px full sidebar - 64 px icon strip.
    document.documentElement.dataset.sidebarContent = next;
    // Only on computers (the sidebar is not shown below 1024 px) and not with reduced motion.
    if (!window.matchMedia("(min-width: 1024px)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !mainRef.current) return;
    glide.current?.cancel();
    glide.current = mainRef.current.animate(
      [{ transform: `translateX(${next === "icons" ? 192 : -192}px)` }, { transform: "translateX(0)" }],
      { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }
  // After a toggle, keyboard focus moves to the toggle in the layer now showing (the other one has just become inert).
  useEffect(() => {
    if (!toggled.current) return;
    (bar === "icons" ? railToggle : fullToggle).current?.focus();
  }, [bar]);
  // The strip scrolls on short screens, so its tooltips are placed against the sidebar, not inside the strip.
  const tipAt = (e: React.SyntheticEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--tip-y", `${r.top + r.height / 2}px`);
  };
  // The two places in the title row that a list screen's ListHeader fills (see PageHead in ui.tsx).
  const [headSummary, setHeadSummary] = useState<HTMLDivElement | null>(null);
  const [headActions, setHeadActions] = useState<HTMLDivElement | null>(null);
  const head = useMemo(() => ({ summary: headSummary, actions: headActions }), [headSummary, headActions]);
  const [drawer, setDrawer] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);

  const hour = new Date().getHours();
  // Staff home screen: greet the person by the first name on their linked employee record ("Good morning, Liza.").
  const firstName = staff.rows.find((s) => s.user_id && s.user_id === user?.id)?.name.split(/\s+/).find((w) => w && !w.startsWith("[")) ?? "";
  const greeting = `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}${firstName ? `, ${firstName}` : ""}.`;

  // A notice carried from another page (e.g. "Password changed" from /reset), shown once.
  useEffect(() => { const n = takeNotice(); if (n) notify(n); }, [notify]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [notice, notify]);

  return (
    <div className="app-frame min-h-screen">
      <aside ref={aside} className="app-sidebar fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-slate-200 bg-surface lg:block">
        {/* Full menu: names and icons. */}
        <div className="sidebar-full flex h-full flex-col overflow-y-auto px-4 py-6" inert={bar === "icons"}>
          <div className="mb-8 flex items-center gap-3 px-2">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-on-brand"><BriefcaseBusiness size={19} /></div>
            <div className="text-lg font-bold">BizPilot</div>
            <button ref={fullToggle} onClick={toggleBar} aria-label="Shrink menu" aria-expanded={bar === "full"} aria-controls="app-sidebar-nav" className="-mr-2 ml-auto grid h-11 w-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100"><PanelLeftClose size={19} strokeWidth={1.75} /></button>
          </div>
          <nav id="app-sidebar-nav" aria-label="Main" className="space-y-0.5">{NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} aria-current={section === n.name ? "page" : undefined} className={`nav-item ${section === n.name ? "active" : ""}`}><n.icon size={19} strokeWidth={1.75} />{n.name}</button>)}</nav>
        </div>
        {/* Icon strip: the right 64 px, which stays on screen when the panel slides 192 px to the left. */}
        <div className="sidebar-rail absolute inset-y-0 right-0 flex w-16 flex-col items-center pt-6" inert={bar === "full"}>
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-xl bg-brand text-on-brand"><BriefcaseBusiness size={19} /></div>
          <button ref={railToggle} onClick={toggleBar} aria-label="Show full menu" aria-expanded={bar === "full"} aria-controls="app-sidebar-nav" className="mb-4 grid h-11 w-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100"><PanelLeftOpen size={19} strokeWidth={1.75} /></button>
          <nav aria-label="Main" className="rail-nav flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto pb-6">{NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} onMouseEnter={tipAt} onFocus={tipAt} aria-current={section === n.name ? "page" : undefined} data-tip={n.name} className={`rail-item shrink-0 ${section === n.name ? "active" : ""}`}><n.icon size={19} strokeWidth={1.75} /><span className="sr-only">{n.name}</span></button>)}</nav>
        </div>
      </aside>

      <main ref={mainRef} className="app-main">
        <header className="sticky top-0 z-10 flex min-h-[64px] items-center justify-between gap-3 border-b border-slate-200 bg-surface px-4 pt-[env(safe-area-inset-top)] md:px-8">
          <div className="flex min-w-0 items-center gap-3"><button ref={menuButton} onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer} aria-controls="menu-drawer" className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-slate-100 lg:hidden"><MenuIcon size={22} strokeWidth={1.75} /></button>
            <div className="min-w-0"><p className="truncate text-base font-semibold">{business?.name}</p><p className="truncate text-xs text-slate-500">{business?.industry}</p></div></div>
          <div className="flex shrink-0 items-center gap-3">
            <div aria-hidden className="hidden h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600 sm:flex">{(user?.email?.[0] ?? "D").toUpperCase()}</div>
            {user && <button onClick={signOut} className="btn btn-light btn-sm"><LogOut size={16} /> Sign out</button>}
          </div>
        </header>

        {/* Phones and tablets: the menu opens as a drawer from the ☰ button (no tab strip, no bottom bar). */}
        <MenuDrawer open={drawer} onClose={closeDrawer} items={NAV} current={section} onPick={(name) => { setSection(name); setDrawer(false); }} returnFocusTo={menuButton} />

        <div className={`px-4 pt-6 md:px-8 2xl:px-10 ${section === "Overview" ? "pb-6 md:pt-6" : "pb-16 md:pt-8"}`}>
          {isDemo && <div role="note" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-600 bg-amber-50 px-4 py-3 text-sm text-ink"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" /><span><strong className="font-semibold">Preview mode.</strong> This is sample data and nothing is saved. Connect Supabase to sign in and keep your records.</span></div>}
          {/* The owner's Overview draws its own title row beside the period picker (D-26), so it fits one laptop screen. */}
          {/* Every other page: one row with the title, its summary under it, and the page's main buttons on the right
              (filled by ListHeader top). Saves the separate summary row each list used to have (UI overhaul, 3 Dec). */}
          {!(section === "Overview" && can("view_all_sales")) && <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h1 className="text-3xl font-bold text-ink">{section === "Overview" ? greeting : section}</h1>
              {section === "Overview" && <p className="mt-1 text-base text-slate-500">Your work today.</p>}
              <div ref={setHeadSummary} className="mt-1 empty:hidden" />
            </div>
            <div ref={setHeadActions} className="w-full max-w-full empty:hidden sm:w-auto" />
          </div>}

          <PageHead.Provider value={head}>
          {waitsForPerms ? <LoadingState /> : section === "Overview" ? (can("view_all_sales") ? <Dashboard goTo={setSection} /> : <MyWork goTo={setSection} />) :
            section === "Sales" ? <Sales key={nav.n} initial={nav.filter} /> :
            section === "Expenses" ? <Expenses key={nav.n} initial={nav.filter} /> :
            section === "Products & Services" ? <Products key={nav.n} initial={nav.filter} /> :
            section === "Customers" ? <Customers /> :
            section === "Employees" ? <Employees /> :
            section === "Reports" && can("view_reports") ? <Reports key={nav.n} initial={nav.filter} goTo={setSection} /> :
            section === "Insights" && can("view_reports") ? <Insights key={nav.n} goTo={setSection} /> :
            section === "Projects" && hasModule(business, "projects") && can("view_projects") ? <Projects key={nav.n} /> :
            section === "Services" && hasModule(business, "services") ? <Services key={nav.n} initialTab={nav.filter?.tab as never} /> :
            section === "Menu" && hasModule(business, "menu") && can("view_costs") ? <MenuPage /> :
            section === "Inventory" && hasModule(business, "inventory") ? <Inventory key={nav.n} initial={nav.filter} goTo={setSection} /> :
            <SettingsPage />}
          </PageHead.Provider>
        </div>
      </main>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-[60] flex justify-center sm:inset-x-auto sm:right-6 sm:justify-end">
        {notice && <div role="status" className="sheet-in pointer-events-auto flex max-w-sm items-center gap-3 rounded-2xl border border-slate-300 bg-surface py-2 pl-4 pr-2 text-base text-ink">
          <span className="min-w-0 flex-1">{notice}</span>
          <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100" aria-label="Dismiss" onClick={() => notify("")}><X size={18} /></button>
        </div>}
      </div>
    </div>
  );
}
