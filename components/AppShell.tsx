"use client";

import { useEffect, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import {
  BriefcaseBusiness, Boxes, CalendarClock, ChefHat, Contact, FolderKanban, FileText, LayoutDashboard, LogOut, Package, Settings, ShoppingBag, Users, Wallet, type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import type { NavFilter } from "@/lib/dashboard";
import { hasModule } from "@/lib/modules";
import { LoadingState } from "./ui";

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
  const { business, user, isDemo, signOut, notice, notify, can } = useWorkspace();
  // The menu also follows what this person is allowed to use (the database enforces it; this only hides dead ends).
  const NAV = navFor(hasModule(business, "inventory"), hasModule(business, "menu") && can("view_costs"), hasModule(business, "services"), hasModule(business, "projects") && can("view_projects")).filter((n) => n.name !== "Reports" || can("view_reports"));
  const [nav, setNav] = useState<{ section: string; filter?: NavFilter; n: number }>({ section: "Overview", n: 0 });
  const section = nav.section;
  // Every navigation remounts the target tab (new key), so dashboard filters are applied fresh.
  const setSection = (s: string, filter?: NavFilter) => setNav((c) => ({ section: s, filter, n: c.n + 1 }));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.";

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [notice, notify]);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-slate-200 bg-white px-5 py-6 lg:block">
        <div className="mb-10 flex items-center gap-3 px-2"><div className="rounded-xl bg-blue-600 p-2.5 text-white"><BriefcaseBusiness size={21} /></div><div><div className="text-lg font-extrabold tracking-tight">BizPilot</div><div className="text-[11px] text-slate-400">BUSINESS WORKSPACE</div></div></div>
        <div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Workspace</div>
        <nav className="space-y-1">{NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} className={`nav-item ${section === n.name ? "active" : ""}`}><n.icon size={17} />{n.name}</button>)}</nav>
      </aside>

      <main className="lg:pl-64">
        <header className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-slate-200 bg-white/90 px-5 backdrop-blur md:px-8">
          <div className="flex items-center gap-3"><div className="rounded-lg bg-blue-50 p-2 text-blue-600 lg:hidden"><BriefcaseBusiness size={19} /></div>
            <div><p className="text-sm font-bold">{business?.name}</p><p className="text-xs text-slate-400">{business?.industry} workspace</p></div></div>
          <div className="flex items-center gap-2">
            <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 sm:flex">{(user?.email?.[0] ?? "D").toUpperCase()}</div>
            {user && <button onClick={signOut} className="btn btn-light"><LogOut size={14} /> Sign out</button>}
          </div>
        </header>

        {/* Mobile navigation (the sidebar is hidden below the lg breakpoint) */}
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
          {NAV.map((n) => <button key={n.name} onClick={() => setSection(n.name)} className={`nav-item !w-auto shrink-0 whitespace-nowrap ${section === n.name ? "active" : ""}`}><n.icon size={15} />{n.name}</button>)}
        </nav>

        <div className="mx-auto max-w-[1440px] p-5 md:p-8">
          {isDemo && <div className="mb-6 flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center"><span><strong>Preview mode:</strong> Sample data, not saved. Connect Supabase to enable accounts and persistent records.</span><span className="text-xs font-semibold">DEMO DATA</span></div>}
          <div className="mb-7">
            <p className="mb-1 text-xs font-bold uppercase tracking-[.15em] text-blue-600">{section === "Overview" ? "Business overview" : business?.name}</p>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 md:text-3xl">{section === "Overview" ? greeting : section}</h1>
            <p className="mt-1 text-sm text-slate-500">{section === "Overview" ? (can("view_all_sales") ? "Here is what is recorded in your business so far." : "Here is your own work so far this month.") : "Manage and review your business information."}</p>
          </div>

          {section === "Overview" ? (can("view_all_sales") ? <Dashboard goTo={setSection} /> : <MyWork goTo={setSection} />) :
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

      {notice && <div className="fixed bottom-5 right-5 z-[60] max-w-sm rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl">{notice}<button className="ml-3 text-slate-300" aria-label="Dismiss" onClick={() => notify("")}>×</button></div>}
    </div>
  );
}
