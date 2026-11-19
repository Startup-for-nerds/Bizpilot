"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle, BriefcaseBusiness, Boxes, CalendarClock, ChefHat, Contact, FolderKanban, FileText, LayoutDashboard, LogOut, Package, Settings, ShoppingBag, Users, Wallet, X, type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import type { NavFilter } from "@/lib/dashboard";
import { hasModule } from "@/lib/modules";
import { LoadingState } from "./ui";
import { sectionFromHash, sectionSlug } from "@/lib/sections";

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

const BASE_NAV: { name: string; icon: LucideIcon }[] = [
  { name: "Overview", icon: LayoutDashboard }, { name: "Sales", icon: ShoppingBag }, { name: "Expenses", icon: Wallet },
  { name: "Products & Services", icon: Package }, { name: "Customers", icon: Users }, { name: "Employees", icon: Contact }, { name: "Reports", icon: FileText },
  { name: "Settings", icon: Settings },
];

/** The menu follows the modules a business has switched on (Phase 0.5). */
const navFor = (inventory: boolean, menu: boolean, services: boolean, projects: boolean) => [...BASE_NAV.slice(0, 4), ...(projects ? [{ name: "Projects", icon: FolderKanban }] : []), ...(services ? [{ name: "Services", icon: CalendarClock }] : []), ...(menu ? [{ name: "Menu", icon: ChefHat }] : []), ...(inventory ? [{ name: "Inventory", icon: Boxes }] : []), ...BASE_NAV.slice(4)];

export default function AppShell() {
  const { business, user, isDemo, signOut, notice, notify, can, permsLoaded } = useWorkspace();
  // The menu also follows what this person is allowed to use (the database enforces it; this only hides dead ends).
  const NAV = navFor(hasModule(business, "inventory"), hasModule(business, "menu") && can("view_costs"), hasModule(business, "services"), hasModule(business, "projects") && can("view_projects")).filter((n) => n.name !== "Reports" || can("view_reports"));
  const [nav, setNav] = useState<{ section: string; filter?: NavFilter; n: number }>({ section: "Overview", n: 0 });
  const section = nav.section;
  // Every navigation remounts the target tab (new key), so dashboard filters are applied fresh.
  const setSection = (s: string, filter?: NavFilter) => {
    setNav((c) => ({ section: s, filter, n: c.n + 1 }));
    const hash = "#" + sectionSlug(s);
    if (window.location.hash !== hash) window.history.pushState(null, "", hash); // pushState, not location.hash: no hashchange loop
  };
  // Each section has its own address (/#reports): read it on first load, follow Back and Forward, and fall back to
  // Overview when the section is not in this person's menu (checked again once their permissions have loaded).
  const names = NAV.map((n) => n.name);
  const namesKey = names.join("|");
  const namesRef = useRef(names);
  namesRef.current = names;
  useEffect(() => {
    const go = () => {
      const s = sectionFromHash(window.location.hash, namesRef.current);
      setNav((c) => ({ section: s, n: c.n + 1 }));
      if (window.location.hash && window.location.hash !== "#" + sectionSlug(s)) window.history.replaceState(null, "", "#" + sectionSlug(s));
    };
    if (window.location.hash) go();
    window.addEventListener("popstate", go);
    return () => window.removeEventListener("popstate", go);
  }, []);
  useEffect(() => {
    if (namesKey.split("|").includes(section)) return;
    setNav((c) => ({ section: "Overview", n: c.n + 1 }));
    window.history.replaceState(null, "", "#overview");
  }, [namesKey, section]);
  // Screens behind a permission wait until permissions are known, so they never open briefly for someone without it.
  const waitsForPerms = !permsLoaded && (section === "Reports" || section === "Projects" || section === "Menu");
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.";

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [notice, notify]);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col overflow-y-auto border-r border-slate-200 bg-surface px-4 py-6 lg:flex">
        <div className="mb-8 flex items-center gap-3 px-2"><div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-on-brand"><BriefcaseBusiness size={19} /></div><div className="text-lg font-bold">BizPilot</div></div>
        <nav aria-label="Main" className="space-y-0.5">{NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} aria-current={section === n.name ? "page" : undefined} className={`nav-item ${section === n.name ? "active" : ""}`}><n.icon size={19} strokeWidth={1.75} />{n.name}</button>)}</nav>
      </aside>

      <main className="lg:pl-64">
        <header className="sticky top-0 z-10 flex min-h-[64px] items-center justify-between gap-3 border-b border-slate-200 bg-surface px-4 pt-[env(safe-area-inset-top)] md:px-8">
          <div className="flex min-w-0 items-center gap-3"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-on-brand lg:hidden"><BriefcaseBusiness size={18} /></div>
            <div className="min-w-0"><p className="truncate text-base font-semibold">{business?.name}</p><p className="truncate text-xs text-slate-500">{business?.industry}</p></div></div>
          <div className="flex shrink-0 items-center gap-3">
            <div aria-hidden className="hidden h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600 sm:flex">{(user?.email?.[0] ?? "D").toUpperCase()}</div>
            {user && <button onClick={signOut} className="btn btn-light btn-sm"><LogOut size={16} /> Sign out</button>}
          </div>
        </header>

        {/* Phone and tablet navigation: the sidebar is hidden below the lg breakpoint. */}
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-surface px-3 py-2 lg:hidden">
          {NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} aria-current={section === n.name ? "page" : undefined} className={`nav-item !w-auto shrink-0 whitespace-nowrap ${section === n.name ? "active" : ""}`}><n.icon size={17} strokeWidth={1.75} />{n.name}</button>)}
        </nav>

        <div className="px-4 pb-16 pt-6 md:px-8 md:pt-8 2xl:px-10">
          {isDemo && <div role="note" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-600 bg-amber-50 px-4 py-3 text-sm text-ink"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" /><span><strong className="font-semibold">Preview mode.</strong> This is sample data and nothing is saved. Connect Supabase to sign in and keep your records.</span></div>}
          <div className="mb-6">
            <h1 className="text-3xl font-bold text-ink">{section === "Overview" ? greeting : section}</h1>
            {section === "Overview" && <p className="mt-1 text-base text-slate-500">{can("view_all_sales") ? "Here is what is recorded in your business so far." : "Here is your own work so far this month."}</p>}
          </div>

          {waitsForPerms ? <LoadingState /> : section === "Overview" ? (can("view_all_sales") ? <Dashboard goTo={setSection} /> : <MyWork goTo={setSection} />) :
            section === "Sales" ? <Sales key={nav.n} initial={nav.filter} /> :
            section === "Expenses" ? <Expenses key={nav.n} initial={nav.filter} /> :
            section === "Products & Services" ? <Products key={nav.n} initial={nav.filter} /> :
            section === "Customers" ? <Customers /> :
            section === "Employees" ? <Employees /> :
            section === "Reports" && can("view_reports") ? <Reports key={nav.n} initial={nav.filter} goTo={setSection} /> :
            section === "Projects" && hasModule(business, "projects") && can("view_projects") ? <Projects key={nav.n} /> :
            section === "Services" && hasModule(business, "services") ? <Services key={nav.n} initialTab={nav.filter?.tab as never} /> :
            section === "Menu" && hasModule(business, "menu") && can("view_costs") ? <MenuPage /> :
            section === "Inventory" && hasModule(business, "inventory") ? <Inventory key={nav.n} initial={nav.filter} goTo={setSection} /> :
            <SettingsPage />}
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
