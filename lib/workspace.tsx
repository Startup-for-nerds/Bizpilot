"use client";

import { uid } from "./uid";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, useMemo } from "react";
import { calcSale, statusFor, type DraftLine } from "./sales-calc";
import { normUnit, unitFactor } from "./units";
import { hourlyPrice, isHourly } from "./unit-options";
import { creditsOf, equalShares } from "./services";
import { ALL_PERMS, roleTemplate, type PermKey, type Perms } from "./permissions";
import { computeCommissions, type CommissionRow } from "./commissions";
import type { User } from "@supabase/supabase-js";
import { explain } from "./errors";
import { WEAK_PASSWORD_NOTICE } from "./password-reset";
import { filterCustomers, filterExpenses, filterSales, localPage, PAGE_SIZE, type CustomerTotals, type CustomerWithStats, type ExpenseFilter, type ExpenseTotals, type Page, type PageResult, type SalesFilter, type SalesTotals } from "./paging";
import { isSupabaseConfigured, supabase } from "./supabase";
import { useBusinessTable, type TableState } from "./useBusinessTable";
import { DEMO_SALE_LINES, DEMO_APPOINTMENT_STAFF,
  DEMO_BUSINESS, DEMO_CATEGORIES, DEMO_CUSTOMERS, DEMO_EXPENSES, DEMO_MOVEMENTS, DEMO_PRODUCTS, DEMO_RECIPE_LINES, DEMO_SALES, DEMO_SUPPLIERS, DEMO_STAFF, DEMO_APPOINTMENTS, DEMO_EMPLOYEE_DETAILS, DEMO_PROJECTS,
} from "./demo-data";
import { extFor, prepareForUpload } from "./receipts";
import { demoSummary, type DashboardSummary } from "./dashboard";
import { demoProfit, type ProfitReport } from "./profit";
import { demoReceivables, type Receivables } from "./receivables";
import { dayKey, round2 } from "./format";
import { demoReportSummary, type Frequency, type NotificationPrefs, type ReportRun, type ReportSchedule, type Section } from "./schedules";
import { demoCashFlow, type CashFlowData, demoExpenseReport, demoSalesReport, type ExpenseReportData, type ExpenseReportFilter, type SalesReportData, type SalesReportFilter } from "./reports";
import type { AccessLogEntry, BusinessInvite, SaleStaff, TeamMember, AppointmentStaff, Evaluation, EvaluationShare, Project, ServiceCommission, EmployeeDetail, Appointment, AppointmentStatus, StaffMember, Attachment, Business, Category, Customer, Expense, Product, RecipeLine, UnitConversion, Purchase, PurchaseItem, PurchasePayment, Role, Sale, SaleItem, SalePayment, StockMovement, StockMovementType, Supplier } from "./types";

type Status = "loading" | "signed_out" | "needs_business" | "ready" | "error";

export type NewSaleInput = {
  customer_id: string | null; sale_date: string; payment_method: string; amount_paid: number;
  discount: number; notes: string; lines: DraftLine[]; staff_id?: string | null; project_id?: string | null;
};
export type AppointmentInput = {
  id?: string; customer_id: string | null; staff_ids: string[]; shares?: number[]; product_id: string | null; service_name: string; price: number | null;
  starts_at: string; duration_minutes: number; notes: string;
};
/** Columns the app may read (cost columns are left out on purpose, see migration 027). Keep in step with the grants there. */
const PRODUCT_COLUMNS = "id,business_id,category_id,item_type,name,description,sku,unit,selling_price,is_active,created_by,created_at,updated_at,track_stock,stock_qty,reorder_level,is_dish,recipe_yield,default_duration_minutes";
const SALE_ITEM_COLUMNS = "id,business_id,sale_id,product_id,item_name,item_type,quantity,unit_price,discount_amount,line_total,created_at";
const STOCK_MOVEMENT_COLUMNS = "id,business_id,product_id,movement_type,quantity,balance_after,supplier_id,sale_id,movement_date,note,created_by,created_at,purchase_id";
type CostData = { products: Record<string, number>; movements: Record<string, number> };

export type StockInput = { product_id: string; type: "stock_in" | "damaged" | "adjustment"; quantity: number; unit_cost?: number | null; supplier_id?: string | null; note?: string; date?: string };
export type NewPurchaseInput = {
  supplier_id: string | null; purchase_date: string; reference: string; amount_paid: number; payment_method: string; notes: string;
  lines: { product_id: string; name: string; quantity: number; unit_cost: number }[];
};
export type PurchaseDetail = { items: PurchaseItem[]; payments: PurchasePayment[] };
export type SaleDetail = { items: SaleItem[]; payments: SalePayment[] };
type Result = { error: string | null };
export type PermissionLogEntry = { id: string; occurred_at: string; actor_email: string | null; email: string | null; role: string | null; permission: string; from: boolean; to: boolean;
  /** Set for a role change (migration 028) instead of a single switch. */
  roleChange?: { from: string; to: string } };
export type RecordKind = "sale" | "expense";

type Workspace = {
  /** Long lists, one page at a time, with search/filters/totals done by the database (migration 030). */
  listSales: (f: SalesFilter, cursor: unknown | null) => Promise<PageResult<Sale, SalesTotals>>;
  listExpenses: (f: ExpenseFilter, cursor: unknown | null) => Promise<PageResult<Expense, ExpenseTotals>>;
  listCustomers: (q: string, cursor: unknown | null) => Promise<PageResult<CustomerWithStats, CustomerTotals>>;
  /** Goes up whenever sales, expenses or customers change, so paged lists know to start over. */
  listVersion: number;
  isDemo: boolean;
  status: Status;
  error: string;
  user: User | null;
  business: Business | null;
  role: Role | null;
  canDelete: boolean; // owner / admin / manager (mirrors the database policy)
  notice: string;
  notify: (message: string) => void;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string) => Promise<string | null>;
  /** Asks Supabase for a reset email. Says nothing back on purpose (Security.md rule 28). */
  requestPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  createBusiness: (name: string, industry: string) => Promise<string | null>;
  retry: () => void;
  sales: TableState<Sale>;
  salesApi: {
    create: (input: NewSaleInput) => Promise<Result & { id?: string }>;
    addPayment: (saleId: string, amount: number, method: string, paidAt: string) => Promise<Result>;
    detail: (saleId: string) => Promise<Result & { data?: SaleDetail }>;
  };
  expenses: TableState<Expense>;
  /** Dashboard numbers for a date range. Connected mode: computed by the database. Demo mode: from sample rows. */
  dashboard: (from: string, to: string) => Promise<{ error: string | null; data?: DashboardSummary }>;
  /** Profit report for a date range (detail=false returns the summary only). */
  profitReport: (from: string, to: string, detail?: boolean) => Promise<{ error: string | null; data?: ProfitReport }>;
  /** Sales report and expense report for a date range with optional filters (computed by the database). */
  /** Phase 0.4: report schedules, report history and the current user's notification preferences. */
  /** The report schedule tables load the first time the Reports screen is opened. */
  loadReportTables: () => void;
  reportSchedules: TableState<ReportSchedule>;
  reportRuns: TableState<ReportRun>;
  notificationPrefs: TableState<NotificationPrefs>;
  /** Generate a report now (manual) and keep it in the history. */
  generateReport: (frequency: Frequency | "custom", from: string, to: string, sections: Section[]) => Promise<{ error: string | null; id?: string }>;
  cashFlow: (from: string, to: string) => Promise<{ error: string | null; data?: CashFlowData }>;
  salesReport: (from: string, to: string, filter?: SalesReportFilter) => Promise<{ error: string | null; data?: SalesReportData }>;
  expenseReport: (from: string, to: string, filter?: ExpenseReportFilter) => Promise<{ error: string | null; data?: ExpenseReportData }>;
  /** Unpaid sales grouped by age, as of today. */
  receivables: () => Promise<{ error: string | null; data?: Receivables }>;
  attachments: TableState<Attachment>;
  receipts: {
    forRecord: (kind: RecordKind, id: string) => Attachment[];
    upload: (kind: RecordKind, recordId: string, file: File) => Promise<Result>;
    /** Uploads several files; returns a list of problems (empty when all succeeded). */
    uploadMany: (kind: RecordKind, recordId: string, files: File[]) => Promise<string[]>;
    remove: (att: Attachment) => Promise<Result>;
    /** Removes every stored file of a record. Call BEFORE deleting the sale/expense itself. */
    removeAllFor: (kind: RecordKind, recordId: string) => Promise<Result>;
    url: (att: Attachment) => Promise<string | null>;
  };
  categories: TableState<Category>;
  products: TableState<Product>;
  /** A product's cost price, or null when it has none or the person may not see costs (migration 027). Lists paged in the
   *  database (migration 031) never carry costs, so screens fill them in from here. */
  productCost: (productId: string) => number | null;
  customers: TableState<Customer>;
  /** Phase 0.5 (Retail): optional modules, suppliers and the stock ledger. */
  suppliers: TableState<Supplier>;
  setModule: (key: string, enabled: boolean) => Promise<Result>;
  /** Purchases from suppliers (money you owe). Written only through database functions. */
  /** Phase 0.5 step 3 (Restaurants): recipes. Saving replaces the dish's whole recipe. */
  recipeLines: TableState<RecipeLine>;
  /** Recipe lines may carry a unit (cup, g...); the database converts it to the ingredient's stock unit. */
  recipesApi: { save: (productId: string, servings: number, lines: { ingredient_id: string; quantity: number; unit?: string }[]) => Promise<Result> };
  unitConversions: TableState<UnitConversion>;
  conversionsApi: { save: (productId: string, items: { unit: string; factor: number }[]) => Promise<Result> };
  purchases: TableState<Purchase>;
  purchasesApi: {
    create: (input: NewPurchaseInput) => Promise<Result & { id?: string }>;
    addPayment: (purchaseId: string, amount: number, method: string, paidAt: string) => Promise<Result>;
    detail: (purchaseId: string) => Promise<Result & { data?: PurchaseDetail }>;
    remove: (purchaseId: string) => Promise<Result>;
  };
  stock: {
    movements: (productId?: string, limit?: number) => Promise<Result & { data?: StockMovement[] }>;
    record: (input: StockInput) => Promise<Result>;
  };
  /** Phase 0.5 step 4 (Service providers): staff list and appointments/jobs. Appointments change only through database functions. */
  staff: TableState<StaffMember>;
  /** Private employee details; empty for people who are not owner/admin/manager. */
  employeeDetails: TableState<EmployeeDetail>;
  /** Phase 0.5 step 5: projects. Billing a project records a sale linked to it. */
  projects: TableState<Project>;
  projectsApi: {
    bill: (projectId: string, input: { description: string; amount: number; sale_date: string; amount_paid: number; payment_method: string }) => Promise<Result>;
    setSaleProject: (saleId: string, projectId: string | null) => Promise<Result>;
  };
  /** Per-service commission rates (managers only) and the commission report for a date range (managers only). */
  serviceCommissions: TableState<ServiceCommission>;
  commissions: (from: string, to: string) => Promise<{ error: string | null; data?: CommissionRow[] }>;
  appointments: TableState<Appointment>;
  /** Who is on each appointment (several employees can share one). The first one is the lead whose sale credit/commission applies. */
  appointmentStaff: TableState<AppointmentStaff>;
  /** Confidential evaluations. The database returns only the ones the signed-in person may open. */
  evaluations: TableState<Evaluation>;
  evaluationShares: TableState<EvaluationShare>;
  evaluationsApi: {
    create: (input: { customer_id: string; appointment_id: string | null; title: string; evaluation_date: string; summary: string }, file: File | null) => Promise<Result>;
    update: (id: string, input: { title: string; evaluation_date: string; summary: string }) => Promise<Result>;
    remove: (ev: Evaluation) => Promise<Result>;
    fileUrl: (ev: Evaluation) => Promise<string | null>;
    share: (evaluationId: string, label: string, days: number) => Promise<Result & { url?: string; pin?: string; expires_at?: string }>;
    revoke: (shareId: string) => Promise<Result>;
  };
  /** Build D1: how each sale's credit is shared between employees. */
  saleStaff: TableState<SaleStaff>;
  /** Owner/admin: the evaluation access log (newest first). */
  loadAccessLog: (limit?: number) => Promise<Result & { data?: AccessLogEntry[] }>;
  /** Owner/admin: people who can log in, and invites. */
  team: {
    members: TeamMember[]; invites: BusinessInvite[]; loading: boolean; reload: () => Promise<void>;
    invite: (input: { role: "admin" | "manager" | "staff"; staff_id: string | null; email: string; label: string; days: number }) => Promise<Result & { url?: string; expires_at?: string }>;
    revokeInvite: (id: string) => Promise<Result>;
    removeMember: (userId: string) => Promise<Result>;
  };
  /** Build D2: what the signed-in person may do. The database enforces it; screens use it to hide what cannot be used. */
  perms: Perms;
  /** False while this person's permissions are still loading (they start as "everything allowed"). */
  permsLoaded: boolean;
  can: (key: PermKey) => boolean;
  /** Owner/admin: each member's switches, and changing one (applies at once, written to the audit log). */
  teamPerms: Record<string, { perms: Perms; customized: boolean }>;
  setMemberPermission: (userId: string, key: PermKey, value: boolean) => Promise<Result>;
  /** Owner/admin: change someone's role. Their switches go back to the new role's template. */
  setMemberRole: (userId: string, role: "admin" | "manager" | "staff") => Promise<Result>;
  loadPermissionLog: () => Promise<Result & { data?: PermissionLogEntry[] }>;
  /** The signed-in person's own commission (their linked employee record). */
  myCommissions: (from: string, to: string) => Promise<Result & { linked?: boolean; rate?: number; rows?: CommissionRow[] }>;
  /** Join a business with an invite link (the person must be signed in). */
  acceptInvite: (token: string) => Promise<Result>;
  /** Which employee record is linked to which BizPilot login (owner/admin only). */
  employeeLogins: Record<string, string>;
  linkEmployeeLogin: (staffId: string, email: string) => Promise<Result>;
  appointmentsApi: {
    save: (input: AppointmentInput) => Promise<Result>;
    setStatus: (id: string, status: Exclude<AppointmentStatus, "done">) => Promise<Result>;
    complete: (id: string, input: { amount_paid: number; payment_method: string; sale_date: string; price: number }) => Promise<Result>;
    remove: (id: string) => Promise<Result>;
  };
  setSaleStaff: (saleId: string, staffId: string | null) => Promise<Result>;
};

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * What a demo sale contained. The sample sales carry real lines (`DEMO_SALE_LINES`); the dev-only QA variants in
 * `lib/qa-data.ts` replace the sales wholesale and have none, so those still show as a single custom line.
 */
function demoFallback(sale: Sale): SaleDetail {
  const items = DEMO_SALE_LINES[sale.id];
  return {
    items: items ?? [{ id: `${sale.id}-i`, sale_id: sale.id, product_id: null, item_name: sale.description, item_type: "custom", quantity: 1, unit_price: sale.subtotal, unit_cost: null, discount_amount: 0, line_total: sale.subtotal }],
    payments: sale.amount_paid > 0 ? [{ id: `${sale.id}-p`, sale_id: sale.id, amount: sale.amount_paid, method: sale.payment_method ?? "Cash", paid_at: sale.sale_date }] : [],
  };
}

const Ctx = createContext<Workspace | null>(null);

export function useWorkspace() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return v;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const isDemo = !isSupabaseConfigured;
  // Demo mode becomes "ready" after the first render, so the server and browser render the same thing first
  // (the dev-only QA data switch in lib/qa-data.ts reads the address, which only the browser knows).
  const [status, setStatus] = useState<Status>("loading");
  useEffect(() => { if (isDemo) setStatus("ready"); }, [isDemo]);
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(isDemo ? DEMO_BUSINESS : null);
  const [role, setRole] = useState<Role | null>(isDemo ? "owner" : null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const loadedFor = useRef<string | null>(null);

  const loadBusiness = useCallback(async (u: User) => {
    if (!supabase) return;
    setStatus((s) => (s === "ready" ? s : "loading"));
    let first = await supabase
      .from("business_members")
      .select("role, businesses(id,name,industry,modules)")
      .eq("user_id", u.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (first.error && /modules/i.test(first.error.message)) {
      // migration 012 not run yet: load the business without the modules column so the app keeps working
      const fb = await supabase.from("business_members").select("role, businesses(id,name,industry)")
        .eq("user_id", u.id).order("created_at", { ascending: true }).limit(1).maybeSingle();
      first = fb as typeof first;
    }
    const { data, error: err } = first;
    if (err) {
      loadedFor.current = null;
      setError(explain(err));
      setStatus("error");
      return;
    }
    const row = data as unknown as { role: Role; businesses: Business | Business[] | null } | null;
    const b = Array.isArray(row?.businesses) ? row?.businesses[0] : row?.businesses;
    loadedFor.current = u.id;
    if (!row || !b) {
      setBusiness(null);
      setRole(null);
      setStatus("needs_business");
    } else {
      setBusiness(b);
      setRole(row.role);
      setStatus("ready");
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    // onAuthStateChange also fires INITIAL_SESSION on subscribe, so no separate getSession() call is needed.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user ?? null;
      if (!u) {
        loadedFor.current = null;
        setUser(null);
        setBusiness(null);
        setRole(null);
        setStatus("signed_out");
        return;
      }
      setUser(u);
      if (event === "TOKEN_REFRESHED" || loadedFor.current === u.id) return; // already loaded
      // Defer: calling Supabase inside this callback can deadlock the auth client.
      setTimeout(() => loadBusiness(u), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [loadBusiness]);

  const scope = { businessId: business?.id ?? null, userId: user?.id ?? null, demo: isDemo };
  // Load a table only when something can show it: its module is switched on, or its screen has been opened.
  const on = { inventory: !!business?.modules?.inventory, menu: !!business?.modules?.menu, services: !!business?.modules?.services, projects: !!business?.modules?.projects };
  const [reportTablesOn, setReportTablesOn] = useState(false);
  const loadReportTables = useCallback(() => setReportTablesOn(true), []);
  // Sales, expenses, purchases and sale credits are NOT downloaded for signed-in people (migrations 030–032): every screen
  // asks the database for a page or a total. Demo mode ignores `enabled` and keeps its sample rows in memory. Saving still
  // calls reload(), which now only bumps `version` so the lists refresh.
  const sales = useBusinessTable<Sale>("sales", { ...scope, enabled: false, seed: DEMO_SALES, orderBy: "sale_date" });
  const expenses = useBusinessTable<Expense>("expenses", { ...scope, enabled: false, seed: DEMO_EXPENSES });
  const attachments = useBusinessTable<Attachment>("attachments", { ...scope, seed: [] });
  const categories = useBusinessTable<Category>("categories", { ...scope, seed: DEMO_CATEGORIES, orderBy: "name", ascending: true });
  // refetch: changing an ingredient's cost updates the cost of its dishes (database trigger), so products re-downloads.
  const productsRaw = useBusinessTable<Product>("products", { ...scope, refetch: true, seed: DEMO_PRODUCTS, orderBy: "name", ascending: true, columns: PRODUCT_COLUMNS });
  // Cost prices are not readable as table columns (migration 027). The database hands them out only to people with
  // "See cost prices and profit"; everyone else gets nothing and the screens hide cost figures.
  const [costs, setCosts] = useState<CostData>({ products: {}, movements: {} });
  const fetchCosts = useCallback(async (): Promise<CostData> => {
    const empty: CostData = { products: {}, movements: {} };
    if (isDemo || !supabase || !business) return empty;
    const { data, error: err } = await supabase.rpc("cost_data", { p_business_id: business.id });
    let next = empty;
    if (!err && data) {
      const d = data as { hidden: boolean; products?: Record<string, number>; movements?: Record<string, number> };
      next = d.hidden ? empty : { products: d.products ?? {}, movements: d.movements ?? {} };
    } else if (err?.code === "PGRST202") {
      // Migration 027 not run yet: the columns are still readable, so read them the old way.
      const [p, m] = await Promise.all([
        supabase.from("products").select("id, cost_price").eq("business_id", business.id).not("cost_price", "is", null).limit(5000),
        supabase.from("stock_movements").select("id, unit_cost").eq("business_id", business.id).not("unit_cost", "is", null).order("created_at", { ascending: false }).limit(5000),
      ]);
      next = { products: Object.fromEntries(((p.data ?? []) as { id: string; cost_price: number }[]).map((r) => [r.id, r.cost_price])),
               movements: Object.fromEntries(((m.data ?? []) as { id: string; unit_cost: number }[]).map((r) => [r.id, r.unit_cost])) };
    }
    setCosts(next);
    return next;
  }, [isDemo, business]);
  useEffect(() => { fetchCosts(); }, [fetchCosts, productsRaw.rows]); // costs follow the product list (stock in, purchases and recipes change them)
  const products = useMemo<TableState<Product>>(() => (isDemo ? productsRaw : {
    ...productsRaw,
    rows: productsRaw.rows.map((r) => ({ ...r, cost_price: costs.products[r.id] ?? null })),
  }), [isDemo, productsRaw, costs]);
  const productCost = useCallback((id: string): number | null => (isDemo
    ? productsRaw.rows.find((r) => r.id === id)?.cost_price ?? null
    : costs.products[id] ?? null), [isDemo, productsRaw.rows, costs]);
  const reportSchedules = useBusinessTable<ReportSchedule>("report_schedules", { ...scope, enabled: reportTablesOn, seed: [], orderBy: "created_at" });
  const reportRuns = useBusinessTable<ReportRun>("report_runs", { ...scope, enabled: reportTablesOn, seed: [], orderBy: "created_at" });
  const notificationPrefs = useBusinessTable<NotificationPrefs>("notification_preferences", { ...scope, enabled: reportTablesOn, seed: [], orderBy: "created_at" });
  const recipeLines = useBusinessTable<RecipeLine>("recipe_lines", { ...scope, enabled: on.menu, seed: DEMO_RECIPE_LINES });
  const unitConversions = useBusinessTable<UnitConversion>("unit_conversions", { ...scope, enabled: on.menu, seed: [] });
  const suppliers = useBusinessTable<Supplier>("suppliers", { ...scope, enabled: on.inventory, seed: DEMO_SUPPLIERS, orderBy: "name", ascending: true });
  const staff = useBusinessTable<StaffMember>("staff_members", { ...scope, seed: DEMO_STAFF, orderBy: "name", ascending: true });
  const employeeDetails = useBusinessTable<EmployeeDetail>("employee_details", { ...scope, seed: DEMO_EMPLOYEE_DETAILS });
  const projects = useBusinessTable<Project>("projects", { ...scope, enabled: on.projects, seed: DEMO_PROJECTS, orderBy: "created_at" });
  const serviceCommissions = useBusinessTable<ServiceCommission>("service_commissions", { ...scope, enabled: on.services, seed: [] });
  // Newest first, so the 5,000-row copy (calendar, clash check, evaluations) always holds the upcoming appointments.
  const appointments = useBusinessTable<Appointment>("appointments", { ...scope, enabled: on.services, seed: DEMO_APPOINTMENTS, orderBy: "starts_at", ascending: false });
  const appointmentStaff = useBusinessTable<AppointmentStaff>("appointment_staff", { ...scope, enabled: on.services, seed: DEMO_APPOINTMENT_STAFF });
  const saleStaff = useBusinessTable<SaleStaff>("sale_staff", { ...scope, enabled: false, seed: [] });
  const evaluations = useBusinessTable<Evaluation>("evaluations", { ...scope, enabled: on.services, seed: [], orderBy: "evaluation_date" });
  const evaluationShares = useBusinessTable<EvaluationShare>("evaluation_shares", { ...scope, enabled: on.services, seed: [], columns: "id,business_id,evaluation_id,label,expires_at,revoked_at,locked_at,failed_attempts,opened_count,last_opened_at,created_by,created_at" });
  const purchases = useBusinessTable<Purchase>("purchases", { ...scope, enabled: false, seed: [], orderBy: "purchase_date" });
  const customers = useBusinessTable<Customer>("customers", { ...scope, seed: DEMO_CUSTOMERS, orderBy: "name", ascending: true });

  // ---- Paged lists (migration 030). Demo mode, and a database without 030, page through the rows already in memory.
  const [listVersion, setListVersion] = useState(0);
  useEffect(() => { setListVersion((v) => v + 1); }, [sales.version, expenses.version, customers.version]);
  const custName = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? null;
  const salesTotals = (all: Sale[]): SalesTotals => ({ count: all.length, amount: round2(all.reduce((t, s) => t + Number(s.amount), 0)), balance: round2(all.reduce((t, s) => t + Number(s.amount) - Number(s.amount_paid), 0)) });
  const listSales: Workspace["listSales"] = async (f, cursor) => {
    const local = () => ({ error: null, data: localPage(filterSales(sales.rows, f, custName), cursor, salesTotals) });
    if (isDemo || !supabase || !business) return local();
    if (typeof cursor === "number") return local();
    const { data, error: err } = await supabase.rpc("list_sales", { p_business_id: business.id, p_q: f.q || null, p_status: f.status || "all", p_from: f.from || null,
      p_to: f.to || null, p_customer_id: f.customerId || null, p_cursor: cursor ?? null, p_limit: PAGE_SIZE });
    if (err) return err.code === "PGRST202" ? local() : { error: explain(err) };
    return { error: null, data: data as Page<Sale, SalesTotals> };
  };
  const listExpenses: Workspace["listExpenses"] = async (f, cursor) => {
    const local = () => ({ error: null, data: localPage(filterExpenses(expenses.rows, f, categories.rows), cursor, (all: Expense[]) => ({ count: all.length, amount: round2(all.reduce((t, e) => t + Number(e.amount), 0)) })) });
    if (isDemo || !supabase || !business) return local();
    if (typeof cursor === "number") return local();
    const { data, error: err } = await supabase.rpc("list_expenses", { p_business_id: business.id, p_q: f.q || null, p_category: f.category || "all", p_method: f.method || "all",
      p_from: f.from || null, p_to: f.to || null, p_cursor: cursor ?? null, p_limit: PAGE_SIZE });
    if (err) return err.code === "PGRST202" ? local() : { error: explain(err) };
    return { error: null, data: data as Page<Expense, ExpenseTotals> };
  };
  const listCustomers: Workspace["listCustomers"] = async (q, cursor) => {
    const local = () => ({ error: null, data: localPage(filterCustomers(customers.rows, q, sales.rows), cursor, (all: CustomerWithStats[]) => ({ count: all.length })) });
    if (isDemo || !supabase || !business) return local();
    if (typeof cursor === "number") return local();
    const { data, error: err } = await supabase.rpc("list_customers", { p_business_id: business.id, p_q: q || null, p_cursor: cursor ?? null, p_limit: PAGE_SIZE });
    if (err) return err.code === "PGRST202" ? local() : { error: explain(err) };
    return { error: null, data: data as Page<CustomerWithStats, CustomerTotals> };
  };

  // ---- Sales API. Connected mode uses database functions (totals computed server-side); demo mode keeps it in memory.
  const demoDetails = useRef(new Map<string, SaleDetail>());
  const missingMigration = "Run supabase/migrations/003_sales_line_items.sql in Supabase (see README).";
  const missingServices = "Run supabase/migrations/016_services_staff_appointments.sql in Supabase (see README).";
  const missingD1 = "Run supabase/migrations/022_pins_access_log_invites_split.sql in Supabase (see README).";
  const missingEvaluations = "Run supabase/migrations/021_multi_employee_evaluations.sql in Supabase (see README).";
  const missingProjects = "Run supabase/migrations/020_projects.sql in Supabase (see README).";

  const salesApi: Workspace["salesApi"] = {
    async create(input) {
      const { lines } = input;
      if (isDemo) {
        const t = calcSale(lines, input.discount);
        const id = uid();
        const names = lines.map((l) => l.name);
        const description = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} more` : "");
        const items: SaleItem[] = lines.map((l, i) => ({
          id: uid(), sale_id: id, product_id: l.product_id, item_name: l.name, item_type: l.product_id ? "product" : "custom",
          quantity: l.quantity, unit_price: l.unit_price, unit_cost: null, discount_amount: l.discount, line_total: t.lineTotals[i],
        }));
        const payments: SalePayment[] = input.amount_paid > 0
          ? [{ id: uid(), sale_id: id, amount: input.amount_paid, method: input.payment_method, paid_at: input.sale_date }] : [];
        demoDetails.current.set(id, { items, payments });
        for (const l of lines) { // demo: tracked products lose stock when sold
          const p = l.product_id ? products.rows.find((x) => x.id === l.product_id) : null;
          if (p?.is_dish && !p.track_stock) { // demo: a sold dish uses up its ingredients
            for (const rl of recipeLines.rows.filter((x) => x.product_id === p.id)) {
              const ing = products.rows.find((x) => x.id === rl.ingredient_id);
              if (!ing?.track_stock) continue;
              const use = Math.round((l.quantity * rl.quantity) / Number(p.recipe_yield ?? 1) * 1e6) / 1e6, bal2 = Number(ing.stock_qty ?? 0) - use;
              await products.update(ing.id, { stock_qty: bal2 });
              demoMoves.current.unshift({ id: uid(), product_id: ing.id, movement_type: "recipe_use", quantity: -use, balance_after: bal2, unit_cost: null, supplier_id: null, sale_id: id, movement_date: input.sale_date, note: "Used in " + p.name, created_at: new Date().toISOString() });
            }
          }
          if (p?.track_stock) {
            const bal = Number(p.stock_qty ?? 0) - l.quantity;
            await products.update(p.id, { stock_qty: bal });
            demoMoves.current.unshift({ id: uid(), product_id: p.id, movement_type: "sale", quantity: -l.quantity, balance_after: bal, unit_cost: null, supplier_id: null, sale_id: id, movement_date: input.sale_date, note: "Sale", created_at: new Date().toISOString() });
          }
        }
        const created = await sales.create({
          id, description, amount: t.total, subtotal: t.subtotal, discount_amount: input.discount, amount_paid: input.amount_paid,
          payment_status: statusFor(t.total, input.amount_paid), customer_id: input.customer_id, sale_date: input.sale_date,
          payment_method: input.payment_method, notes: input.notes || null, staff_id: input.staff_id ?? null, project_id: input.project_id ?? null,
        });
        return { error: created.error, id };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { data, error: err } = await supabase.rpc("create_sale", {
        p_business_id: business.id, p_customer_id: input.customer_id, p_sale_date: input.sale_date,
        p_payment_method: input.payment_method, p_amount_paid: input.amount_paid, p_discount: input.discount, p_notes: input.notes,
        p_items: lines.map((l) => ({ product_id: l.product_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount })),
      });
      if (err) return { error: err.code === "PGRST202" ? missingMigration : explain(err) };
      const newId = (data as unknown as Sale | null)?.id;
      if (input.staff_id && newId) { // the sale is saved; naming the staff member is a second small step
        const st = await supabase.rpc("set_sale_staff", { p_sale_id: newId, p_staff_id: input.staff_id });
        if (st.error) { await sales.reload(); return { error: `The sale was saved, but the staff member could not be added: ${st.error.code === "PGRST202" ? missingServices : explain(st.error)}`, id: newId }; }
      }
      if (input.project_id && newId) {
        const pr = await supabase.rpc("set_sale_project", { p_sale_id: newId, p_project_id: input.project_id });
        if (pr.error) { await sales.reload(); return { error: `The sale was saved, but it could not be linked to the project: ${pr.error.code === "PGRST202" ? missingProjects : explain(pr.error)}`, id: newId }; }
      }
      await sales.reload();
      if (business.modules?.inventory) await products.reload(); // stock was deducted in the database
      return { error: null, id: newId };
    },

    async addPayment(saleId, amount, method, paidAt) {
      if (isDemo) {
        const sale = sales.rows.find((x) => x.id === saleId);
        if (!sale) return { error: "Sale not found." };
        const balance = round(sale.amount - sale.amount_paid);
        if (amount <= 0 || amount > balance) return { error: `Payment must be between 0 and the balance (${balance}).` };
        const d = demoDetails.current.get(saleId) ?? demoFallback(sale);
        d.payments = [...d.payments, { id: uid(), sale_id: saleId, amount, method, paid_at: paidAt }];
        demoDetails.current.set(saleId, d);
        const paid = round(sale.amount_paid + amount);
        return sales.update(saleId, { amount_paid: paid, payment_status: statusFor(sale.amount, paid) });
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("add_sale_payment", { p_sale_id: saleId, p_amount: amount, p_method: method, p_paid_at: paidAt });
      if (err) return { error: err.code === "PGRST202" ? missingMigration : explain(err) };
      await sales.reload();
      return { error: null };
    },

    async detail(saleId) {
      if (isDemo) {
        const sale = sales.rows.find((x) => x.id === saleId);
        const d = demoDetails.current.get(saleId) ?? (sale ? demoFallback(sale) : { items: [], payments: [] });
        return { error: null, data: d };
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const [i, p] = await Promise.all([
        supabase.from("sale_items").select(SALE_ITEM_COLUMNS).eq("sale_id", saleId).order("created_at", { ascending: true }),
        supabase.from("sale_payments").select("*").eq("sale_id", saleId).order("paid_at", { ascending: true }),
      ]);
      if (i.error || p.error) return { error: explain((i.error ?? p.error)!) };
      return { error: null, data: { items: ((i.data ?? []) as unknown as SaleItem[]).map((x) => ({ ...x, unit_cost: null })), payments: (p.data ?? []) as SalePayment[] } };
    },
  };

  // ---- Dashboard summary
  const dashboard: Workspace["dashboard"] = async (from, to) => {
    if (isDemo) return { error: null, data: demoSummary(sales.rows, expenses.rows, categories.rows, from, to, DEMO_SALE_LINES) };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("dashboard_summary", { p_business_id: business.id, p_from: from, p_to: to });
    if (err) return { error: err.code === "PGRST202" ? "The dashboard function is missing. Run supabase/migrations/005_dashboard_summary.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as DashboardSummary };
  };

  // ---- Profit report
  const profitReport: Workspace["profitReport"] = async (from, to, detail = true) => {
    if (isDemo) return { error: null, data: demoProfit(sales.rows, expenses.rows, categories.rows, from, to, detail, DEMO_SALE_LINES) };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("profit_report", { p_business_id: business.id, p_from: from, p_to: to, p_detail: detail });
    if (err) return { error: err.code === "PGRST202" ? "The profit report function is missing. Run supabase/migrations/006_profit_report.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as ProfitReport };
  };

  // ---- Sales and expense reports
  const generateReport: Workspace["generateReport"] = async (frequency, from, to, sections) => {
    if (isDemo) {
      const r = await reportRuns.create({
        schedule_id: null, schedule_name: null, frequency, period_from: from, period_to: to, trigger: "manual", status: "generated",
        summary: demoReportSummary(sales.rows, expenses.rows, categories.rows, from, to, DEMO_SALE_LINES), sections, recipients: [], attempts: 0, last_error: null, sent_at: null,
      });
      return { error: r.error, id: r.row?.id };
    }
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("create_report_run", { p_business_id: business.id, p_frequency: frequency, p_from: from, p_to: to, p_sections: sections });
    if (err) return { error: err.code === "PGRST202" ? "The report function is missing. Run supabase/migrations/010_report_schedules.sql in Supabase (see README)." : err.code === "42501" || /row-level security/i.test(err.message) ? "Only owners, admins and managers can generate reports." : explain(err) };
    await reportRuns.reload();
    return { error: null, id: data as string };
  };
  const cashFlow: Workspace["cashFlow"] = async (from, to) => {
    if (isDemo) {
      // supplier payments count as money out (a payment is shown as an expense row only for the calculation)
      const sp = [...demoPurchases.current.values()].flatMap((d) => d.payments).filter((x) => x.paid_at >= from && x.paid_at <= to);
      const pseudo = sp.map((x) => ({ id: x.id, expense_date: x.paid_at, amount: x.amount, payment_method: x.method }) as unknown as Expense);
      const cf = demoCashFlow(sales.rows, [...expenses.rows, ...pseudo], from, to);
      cf.summary.expenses_count -= pseudo.length;
      cf.summary.supplier_payments = round(sp.reduce((t, x) => t + x.amount, 0));
      cf.summary.supplier_payments_count = sp.length;
      return { error: null, data: cf };
    }
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("cash_flow", { p_business_id: business.id, p_from: from, p_to: to });
    if (err) return { error: err.code === "PGRST202" ? "The cash flow function is missing. Run supabase/migrations/009_cash_flow.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as CashFlowData };
  };
  const salesReport: Workspace["salesReport"] = async (from, to, f = {}) => {
    if (isDemo) return { error: null, data: demoSalesReport(sales.rows, customers.rows, from, to, f, DEMO_SALE_LINES) };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("sales_report", { p_business_id: business.id, p_from: from, p_to: to, p_customer_id: f.customerId || null, p_product_id: f.productId || null, p_status: f.status || null, p_row_limit: f.limit ?? 500 });
    if (err) return { error: err.code === "PGRST202" ? "The sales report function is missing. Run supabase/migrations/008_sales_expense_reports.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as SalesReportData };
  };
  const expenseReport: Workspace["expenseReport"] = async (from, to, f = {}) => {
    if (isDemo) return { error: null, data: demoExpenseReport(expenses.rows, categories.rows, from, to, f) };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("expense_report", { p_business_id: business.id, p_from: from, p_to: to, p_category: f.category || null, p_method: f.method || null, p_row_limit: f.limit ?? 500 });
    if (err) return { error: err.code === "PGRST202" ? "The expense report function is missing. Run supabase/migrations/008_sales_expense_reports.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as ExpenseReportData };
  };

  // ---- Accounts receivable aging
  const receivables: Workspace["receivables"] = async () => {
    const today = dayKey(new Date());
    if (isDemo) return { error: null, data: demoReceivables(sales.rows, customers.rows, today) };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("receivables_aging", { p_business_id: business.id, p_as_of: today });
    if (err) return { error: err.code === "PGRST202" ? "The receivables function is missing. Run supabase/migrations/007_receivables_aging.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: data as unknown as Receivables };
  };

  // ---- Receipts. Files go to the private "receipts" bucket under <business_id>/..., metadata to the attachments table.
  const demoFiles = useRef(new Map<string, string>()); // attachment id -> object URL (demo mode only)
  const rowKey = (kind: RecordKind) => (kind === "sale" ? "sale_id" : "expense_id") as "sale_id" | "expense_id";

  const receipts: Workspace["receipts"] = {
    forRecord: (kind, id) => attachments.rows.filter((a) => a[rowKey(kind)] === id),

    async upload(kind, recordId, file) {
      const prepared = await prepareForUpload(file);
      if ("error" in prepared) return { error: prepared.error };
      const f = prepared.file;
      if (receipts.forRecord(kind, recordId).length >= 5) return { error: "A record can have at most 5 receipt files." };
      if (isDemo) {
        const row = await attachments.create({ [rowKey(kind)]: recordId, file_path: `demo/${uid()}`, file_name: f.name, mime_type: f.type, size_bytes: f.size });
        if (row.row) demoFiles.current.set(row.row.id, URL.createObjectURL(f));
        return { error: row.error };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const path = `${business.id}/${kind}s/${recordId}/${uid()}.${extFor(f.type)}`;
      const up = await supabase.storage.from("receipts").upload(path, f, { contentType: f.type, upsert: false });
      if (up.error) {
        if (/bucket not found/i.test(up.error.message)) return { error: "Receipt storage is not set up. Run migration 004 in Supabase (see README)." };
        return { error: explain(up.error) };
      }
      const row = await attachments.create({ [rowKey(kind)]: recordId, file_path: path, file_name: f.name, mime_type: f.type, size_bytes: f.size });
      if (row.error) {
        await supabase.storage.from("receipts").remove([path]); // do not leave an unreferenced file behind
        return { error: row.error };
      }
      return { error: null };
    },

    async uploadMany(kind, recordId, files) {
      const problems: string[] = [];
      for (const f of files) {
        const r = await receipts.upload(kind, recordId, f);
        if (r.error) problems.push(r.error);
      }
      return problems;
    },

    async remove(att) {
      // Row first (permission-checked by RLS), then the file (allowed once no row references it).
      const r = await attachments.remove(att.id);
      if (r.error) return r;
      if (isDemo) {
        const u = demoFiles.current.get(att.id);
        if (u) URL.revokeObjectURL(u);
        demoFiles.current.delete(att.id);
      } else if (supabase) await supabase.storage.from("receipts").remove([att.file_path]);
      return { error: null };
    },

    async removeAllFor(kind, recordId) {
      const list = receipts.forRecord(kind, recordId);
      if (list.length === 0) return { error: null };
      if (isDemo) {
        list.forEach((a) => { const u = demoFiles.current.get(a.id); if (u) URL.revokeObjectURL(u); demoFiles.current.delete(a.id); });
        return { error: null };
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.storage.from("receipts").remove(list.map((a) => a.file_path));
      return { error: err ? `Could not remove receipt files: ${explain(err)}` : null };
    },

    async url(att) {
      if (isDemo) return demoFiles.current.get(att.id) ?? null;
      if (!supabase) return null;
      const { data } = await supabase.storage.from("receipts").createSignedUrl(att.file_path, 3600);
      return data?.signedUrl ?? null;
    },
  };

  // ---- Phase 0.5: modules and stock. Connected mode writes through database functions (stock can only change that way).
  const demoMoves = useRef<StockMovement[]>([...DEMO_MOVEMENTS]);
  const setModule: Workspace["setModule"] = async (key, enabled) => {
    if (!business) return { error: "No active business workspace." };
    const modules = { ...(business.modules ?? {}), [key]: enabled };
    if (!isDemo) {
      if (!supabase) return { error: "Supabase is not configured." };
      const { data, error: err } = await supabase.from("businesses").update({ modules }).eq("id", business.id).select("id");
      if (err) return { error: /modules/i.test(err.message) ? "Run supabase/migrations/012_retail_inventory.sql in Supabase (see README)." : explain(err) };
      if (!data || data.length === 0) return { error: "Only the owner or an admin can change modules." };
    }
    setBusiness({ ...business, modules });
    return { error: null };
  };

  const projectsApi: Workspace["projectsApi"] = {
    async bill(projectId, i) {
      const pr = projects.rows.find((x) => x.id === projectId);
      if (!pr) return { error: "Project not found." };
      if (pr.status === "cancelled") return { error: "This project is cancelled. Re-open it before billing." };
      if (!(i.amount > 0)) return { error: "Enter the amount to bill (greater than zero)." };
      if (i.amount_paid < 0 || i.amount_paid > i.amount) return { error: "Amount received must be between 0 and the amount billed." };
      const desc = (i.description.trim() || "Project billing") + ` (${pr.name})`;
      if (isDemo) {
        const r = await salesApi.create({ customer_id: pr.customer_id, sale_date: i.sale_date, payment_method: i.payment_method, amount_paid: i.amount_paid, discount: 0, notes: "Project: " + pr.name, project_id: pr.id,
          lines: [{ product_id: null, name: desc, quantity: 1, unit_price: i.amount, discount: 0 }] });
        return { error: r.error };
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("bill_project", { p_project_id: projectId, p_description: i.description, p_amount: i.amount, p_sale_date: i.sale_date, p_amount_paid: i.amount_paid, p_method: i.payment_method });
      if (err) return { error: err.code === "PGRST202" ? missingProjects : explain(err) };
      await sales.reload();
      return { error: null };
    },
    async setSaleProject(saleId, projectId) {
      if (isDemo) return sales.update(saleId, { project_id: projectId });
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("set_sale_project", { p_sale_id: saleId, p_project_id: projectId });
      if (err) return { error: err.code === "PGRST202" ? missingProjects : explain(err) };
      await sales.reload();
      return { error: null };
    },
  };
  const commissions: Workspace["commissions"] = async (from, to) => {
    if (isDemo) {
      const rate = (id: string) => Number(employeeDetails.rows.find((d) => d.staff_id === id)?.commission_rate ?? 0);
      const over = (pid: string) => { const c = serviceCommissions.rows.find((x) => x.product_id === pid); return c ? Number(c.commission_rate) : null; };
      return { error: null, data: computeCommissions(sales.rows, (id) => demoDetails.current.get(id)?.items ?? [], rate, over, from, to, (s) => creditsOf(s, saleStaff.rows)) };
    }
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("staff_commissions", { p_business_id: business.id, p_from: from || null, p_to: to || null });
    if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/018_commissions.sql in Supabase (see README)." : explain(err) };
    return { error: null, data: ((data as unknown as CommissionRow[]) ?? []).map((r) => ({ ...r, jobs: Number(r.jobs), revenue: Number(r.revenue), collected: Number(r.collected), commission: Number(r.commission), earned: Number(r.earned), pending: Number(r.pending) })) };
  };
  const setSaleStaff: Workspace["setSaleStaff"] = async (saleId, staffId) => {
    if (isDemo) { for (const r of saleStaff.rows.filter((x) => x.sale_id === saleId)) await saleStaff.remove(r.id); return sales.update(saleId, { staff_id: staffId }); }
    if (!supabase) return { error: "Supabase is not configured." };
    const { error: err } = await supabase.rpc("set_sale_staff", { p_sale_id: saleId, p_staff_id: staffId });
    if (err) return { error: err.code === "PGRST202" ? missingServices : explain(err) };
    await Promise.all([sales.reload(), saleStaff.reload()]);
    return { error: null };
  };
  const appointmentsApi: Workspace["appointmentsApi"] = {
    async save(i) {
      const prod = i.product_id ? products.rows.find((p) => p.id === i.product_id) : null;
      const name = i.service_name.trim() || prod?.name || "";
      if (!name) return { error: "Enter the service." };
      const ids = [...new Set(i.staff_ids)];
      if (isDemo) {
        const price = i.price ?? (prod ? (isHourly(prod.unit) ? hourlyPrice(Number(prod.selling_price), i.duration_minutes) : Number(prod.selling_price)) : 0);
        const body = { customer_id: i.customer_id, staff_id: ids[0] ?? null, product_id: i.product_id, service_name: name, price, starts_at: i.starts_at, duration_minutes: i.duration_minutes, notes: i.notes.trim() || null };
        let apptId = i.id ?? "";
        if (i.id) {
          const cur = appointments.rows.find((a) => a.id === i.id);
          if (cur && (cur.status === "done" || cur.status === "cancelled")) return { error: "A completed or cancelled appointment cannot be edited." };
          const r = await appointments.update(i.id, body); if (r.error) return r;
        } else {
          const r = await appointments.create({ ...body, status: "booked", sale_id: null }); if (r.error || !r.row) return { error: r.error ?? "Could not save." };
          apptId = r.row.id;
        }
        const shares = i.shares && i.shares.length === ids.length ? i.shares : equalShares(ids.length);
        if (ids.length && Math.round(shares.reduce((t, x) => t + x, 0) * 100) !== 10000) return { error: "The shares must add up to exactly 100%." };
        if (shares.some((x) => !(x > 0))) return { error: "Each share must be more than 0%." };
        for (const l of appointmentStaff.rows.filter((x) => x.appointment_id === apptId && !ids.includes(x.staff_id))) await appointmentStaff.remove(l.id);
        for (const [k, sid] of ids.entries()) {
          const cur = appointmentStaff.rows.find((x) => x.appointment_id === apptId && x.staff_id === sid);
          if (cur) await appointmentStaff.update(cur.id, { share_percent: shares[k] }); else await appointmentStaff.create({ appointment_id: apptId, staff_id: sid, share_percent: shares[k] });
        }
        return { error: null };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { error: err } = await supabase.rpc("save_appointment", {
        p_business_id: business.id, p_id: i.id ?? null, p_customer_id: i.customer_id, p_staff_ids: ids, p_product_id: i.product_id,
        p_service_name: name, p_price: i.price, p_starts_at: i.starts_at, p_duration: i.duration_minutes, p_notes: i.notes,
        p_shares: i.shares && i.shares.length === ids.length && ids.length > 1 ? i.shares : null,
      });
      if (err) return { error: err.code === "PGRST202" ? missingD1 : explain(err) };
      await Promise.all([appointments.reload(), appointmentStaff.reload()]);
      return { error: null };
    },
    async setStatus(id, status) {
      if (isDemo) {
        const cur = appointments.rows.find((a) => a.id === id);
        if (!cur) return { error: "Appointment not found." };
        if (cur.status === "done") return { error: "This appointment is already completed." };
        if (status === "in_progress" && cur.status !== "booked") return { error: "Only a booked appointment can be started." };
        return appointments.update(id, { status });
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("set_appointment_status", { p_appointment_id: id, p_status: status });
      if (err) return { error: err.code === "PGRST202" ? missingServices : explain(err) };
      await appointments.reload();
      return { error: null };
    },
    async complete(id, i) {
      if (isDemo) {
        const a = appointments.rows.find((x) => x.id === id);
        if (!a) return { error: "Appointment not found." };
        if (a.status === "done") return { error: "This appointment is already completed." };
        if (a.status === "cancelled") return { error: "A cancelled appointment cannot be completed. Re-open it first." };
        if (!(i.price > 0)) return { error: "Enter the final price (greater than zero)." };
        if (i.amount_paid < 0 || i.amount_paid > i.price) return { error: "Amount received must be between 0 and the price." };
        const r = await salesApi.create({ customer_id: a.customer_id, sale_date: i.sale_date, payment_method: i.payment_method, amount_paid: i.amount_paid, discount: 0, notes: "Appointment: " + a.service_name, staff_id: a.staff_id,
          lines: [{ product_id: a.product_id, name: a.service_name, quantity: 1, unit_price: i.price, discount: 0 }] });
        if (r.error) return { error: r.error };
        for (const l of appointmentStaff.rows.filter((x) => x.appointment_id === id)) if (r.id) await saleStaff.create({ sale_id: r.id, staff_id: l.staff_id, share_percent: l.share_percent });
        return appointments.update(id, { status: "done", price: i.price, sale_id: r.id ?? null });
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("complete_appointment", { p_appointment_id: id, p_amount_paid: i.amount_paid, p_payment_method: i.payment_method, p_sale_date: i.sale_date, p_price: i.price });
      if (err) return { error: err.code === "PGRST202" ? missingServices : explain(err) };
      await Promise.all([appointments.reload(), sales.reload(), saleStaff.reload()]);
      return { error: null };
    },
    async remove(id) {
      if (isDemo) {
        const a = appointments.rows.find((x) => x.id === id);
        if (a && (a.status === "done" || a.status === "in_progress")) return { error: "Only booked or cancelled appointments can be deleted. Cancel it first." };
        for (const l of appointmentStaff.rows.filter((x) => x.appointment_id === id)) await appointmentStaff.remove(l.id);
        for (const e of evaluations.rows.filter((x) => x.appointment_id === id)) await evaluations.update(e.id, { appointment_id: null });
        return appointments.remove(id);
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("delete_appointment", { p_appointment_id: id });
      if (err) return { error: err.code === "PGRST202" ? missingServices : explain(err) };
      await Promise.all([appointments.reload(), appointmentStaff.reload(), evaluations.reload()]);
      return { error: null };
    },
  };

  // ---- Evaluations (confidential). Files go to the private "evaluations" bucket; the client gets an expiring link.
  const EVAL_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx" };
  const demoEvalFiles = useRef(new Map<string, string>());
  const demoLog = useRef<AccessLogEntry[]>([]);
  const demoLogAdd = (evaluationId: string | null, action: string, detail: string | null = null, actor = "you (demo)") => {
    const ev = evaluations.rows.find((e) => e.id === evaluationId);
    demoLog.current.unshift({ id: uid(), evaluation_id: evaluationId, evaluation_title: ev?.title ?? null, customer_id: ev?.customer_id ?? null, share_id: null, actor_label: actor, action, detail, ip: null, created_at: new Date().toISOString() });
  };
  const evaluationsApi: Workspace["evaluationsApi"] = {
    async create(input, file) {
      if (!input.title.trim()) return { error: "Enter a title for the evaluation." };
      if (!file && !input.summary.trim()) return { error: "Add a short note, a file, or both." };
      if (file) {
        if (!EVAL_TYPES[file.type]) return { error: `"${file.name}" is not supported. Use a PDF, a Word (.docx) file or a photo.` };
        if (file.size > 10 * 1024 * 1024) return { error: `"${file.name}" is larger than 10 MB.` };
      }
      const id = uid();
      const base = { customer_id: input.customer_id, appointment_id: input.appointment_id, title: input.title.trim(), evaluation_date: input.evaluation_date, summary: input.summary.trim() || null };
      if (isDemo) {
        if (file) demoEvalFiles.current.set(id, URL.createObjectURL(file));
        const r = await evaluations.create({ id, ...base, file_path: file ? `demo/${id}` : null, file_name: file?.name ?? null, mime_type: file?.type ?? null, size_bytes: file?.size ?? null, author_id: "demo" });
        demoLog.current.unshift({ id: uid(), evaluation_id: id, evaluation_title: base.title, customer_id: base.customer_id, share_id: null, actor_label: "you (demo)", action: "created", detail: file ? `File: ${file.name}` : null, ip: null, created_at: new Date().toISOString() });
        return { error: r.error };
      }
      if (!supabase || !business || !user) return { error: "No active business workspace." };
      let path: string | null = null;
      if (file) {
        path = `${business.id}/${id}/${uid()}.${EVAL_TYPES[file.type]}`;
        const up = await supabase.storage.from("evaluations").upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) return { error: /bucket not found/i.test(up.error.message) ? missingEvaluations : `Could not upload the file: ${explain(up.error)}` };
      }
      const { error: err } = await supabase.from("evaluations").insert({ id, business_id: business.id, ...base, author_id: user.id,
        file_path: path, file_name: file?.name ?? null, mime_type: file?.type ?? null, size_bytes: file?.size ?? null });
      if (err) {
        if (path) await supabase.storage.from("evaluations").remove([path]); // never leave an unreferenced file behind
        return { error: err.code === "42P01" ? missingEvaluations : /row-level security/i.test(err.message) ? "You can only add an evaluation for an appointment you are assigned to." : explain(err) };
      }
      await evaluations.reload();
      return { error: null };
    },
    async update(id, input) {
      if (!input.title.trim()) return { error: "Enter a title for the evaluation." };
      return evaluations.update(id, { title: input.title.trim(), evaluation_date: input.evaluation_date, summary: input.summary.trim() || null });
    },
    async remove(ev) {
      const r = await evaluations.remove(ev.id);
      if (r.error) return r;
      if (isDemo) { demoLogAdd(ev.id, "deleted"); const u = demoEvalFiles.current.get(ev.id); if (u) URL.revokeObjectURL(u); demoEvalFiles.current.delete(ev.id); }
      else if (supabase && ev.file_path) await supabase.storage.from("evaluations").remove([ev.file_path]);
      return { error: null };
    },
    async fileUrl(ev) {
      if (isDemo) { demoLogAdd(ev.id, "opened", ev.file_name ? `File: ${ev.file_name}` : null); return demoEvalFiles.current.get(ev.id) ?? null; }
      if (!supabase || !ev.file_path) return null;
      // Opening goes through the database so it is written to the access log
      const { data: o, error: oe } = await supabase.rpc("open_evaluation", { p_evaluation_id: ev.id });
      const path = (o as { file_path?: string } | null)?.file_path;
      if (oe || !path) return null;
      const { data } = await supabase.storage.from("evaluations").createSignedUrl(path, 120);
      return data?.signedUrl ?? null;
    },
    async share(evaluationId, label, days) {
      const exp = new Date(Date.now() + days * 86400000).toISOString();
      if (isDemo) {
        const token = uid().replace(/-/g, "");
        await evaluationShares.create({ evaluation_id: evaluationId, label: label.trim() || null, expires_at: exp, revoked_at: null, opened_count: 0, last_opened_at: null });
        demoLogAdd(evaluationId, "link_created", label.trim() || "Link");
        return { error: null, url: `${window.location.origin}/share#${token}`, pin: String(Math.floor(Math.random() * 1000000)).padStart(6, "0"), expires_at: exp };
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { data, error: err } = await supabase.rpc("create_evaluation_share", { p_evaluation_id: evaluationId, p_label: label, p_days: days });
      if (err) return { error: err.code === "PGRST202" ? missingEvaluations : explain(err) };
      const d = data as { token: string; pin?: string; expires_at: string };
      if (!d.pin) return { error: missingD1 };
      await evaluationShares.reload();
      return { error: null, url: `${window.location.origin}/share#${d.token}`, pin: d.pin, expires_at: d.expires_at };
    },
    async revoke(shareId) {
      if (isDemo) { demoLogAdd(evaluationShares.rows.find((s) => s.id === shareId)?.evaluation_id ?? null, "link_switched_off"); return evaluationShares.update(shareId, { revoked_at: new Date().toISOString() }); }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("revoke_evaluation_share", { p_share_id: shareId });
      if (err) return { error: explain(err) };
      await evaluationShares.reload();
      return { error: null };
    },
  };

  // ---- Access log (owner/admin read it; nobody can change it)
  const loadAccessLog: Workspace["loadAccessLog"] = async (limit = 300) => {
    if (isDemo) return { error: null, data: [...demoLog.current] };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.from("evaluation_access_log").select("*").eq("business_id", business.id).order("created_at", { ascending: false }).limit(limit);
    if (err) return { error: err.code === "42P01" ? missingD1 : explain(err) };
    return { error: null, data: ((data ?? []) as unknown as AccessLogEntry[]).map((r) => ({ ...r, id: String(r.id) })) };
  };

  // ---- Team: members and invites (owner/admin)
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<BusinessInvite[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const isAdminRole = role === "owner" || role === "admin";
  const reloadTeam = useCallback(async () => {
    if (isDemo) {
      setMembers((m) => (m.length ? m : [{ user_id: "demo-owner", email: "owner@demo.ph", role: "owner", joined_at: new Date().toISOString(), staff_id: null, staff_name: null }]));
      return;
    }
    if (!supabase || !business || !isAdminRole) { setMembers([]); setInvites([]); return; }
    setTeamLoading(true);
    const [m, i] = await Promise.all([
      supabase.rpc("business_team", { p_business_id: business.id }),
      supabase.from("business_invites").select("id, role, staff_id, email, label, expires_at, revoked_at, accepted_at, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(200),
    ]);
    setMembers(((m.data ?? []) as TeamMember[]));
    setInvites(((i.data ?? []) as BusinessInvite[]));
    setTeamLoading(false);
  }, [isDemo, business, isAdminRole]);
  useEffect(() => { reloadTeam(); }, [reloadTeam]);
  const team: Workspace["team"] = {
    members, invites, loading: teamLoading, reload: reloadTeam,
    async invite(input) {
      if (isDemo) {
        const inv: BusinessInvite = { id: uid(), role: input.role, staff_id: input.staff_id, email: input.email.trim().toLowerCase() || null, label: input.label.trim() || null,
          expires_at: new Date(Date.now() + input.days * 86400000).toISOString(), revoked_at: null, accepted_at: null, created_at: new Date().toISOString() };
        setInvites((l) => [inv, ...l]);
        return { error: null, url: `${window.location.origin}/join#${uid().replace(/-/g, "")}`, expires_at: inv.expires_at };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { data, error: err } = await supabase.rpc("create_business_invite", { p_business_id: business.id, p_role: input.role, p_staff_id: input.staff_id, p_email: input.email, p_label: input.label, p_days: input.days });
      if (err) return { error: err.code === "PGRST202" ? missingD1 : explain(err) };
      const d = data as { token: string; expires_at: string };
      await reloadTeam();
      return { error: null, url: `${window.location.origin}/join#${d.token}`, expires_at: d.expires_at };
    },
    async revokeInvite(id) {
      if (isDemo) { setInvites((l) => l.map((x) => (x.id === id ? { ...x, revoked_at: new Date().toISOString() } : x))); return { error: null }; }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("revoke_business_invite", { p_invite_id: id });
      if (err) return { error: explain(err) };
      await reloadTeam(); return { error: null };
    },
    async removeMember(userId) {
      if (isDemo) return { error: "In demo mode there are no other members to remove." };
      if (!supabase || !business) return { error: "No active business workspace." };
      const { error: err } = await supabase.rpc("remove_business_member", { p_business_id: business.id, p_user_id: userId });
      if (err) return { error: explain(err) };
      await Promise.all([reloadTeam(), staff.reload()]); return { error: null };
    },
  };
  async function acceptInvite(token: string): Promise<Result> {
    if (!supabase) return { error: "Supabase is not configured." };
    const { error: err } = await supabase.rpc("accept_business_invite", { p_token: token });
    if (err) return { error: err.code === "PGRST202" ? missingD1 : explain(err) };
    return { error: null };
  }

  // ---- Permissions (migration 024). Until it is run, everyone keeps the access they had before.
  const missingD2 = "Run supabase/migrations/024_member_permissions.sql in Supabase (see README).";
  const [perms, setPerms] = useState<Perms>(ALL_PERMS);
  const [teamPerms, setTeamPerms] = useState<Workspace["teamPerms"]>({});
  // Which business the loaded permissions belong to: permsLoaded is true only once this business's answer is in.
  const [permsFor, setPermsFor] = useState<string | null>(null);
  const loadPerms = useCallback(async () => {
    if (isDemo || !supabase || !business) { setPerms(ALL_PERMS); setTeamPerms({}); return; }
    const { data, error: err } = await supabase.rpc("my_permissions", { p_business_id: business.id });
    setPermsFor(business.id);
    if (err || !data) { setPerms(ALL_PERMS); return; } // migration not run yet: the database still allows everything
    setPerms({ ...roleTemplate(role), ...(data as Partial<Perms>) });
    if (role === "owner" || role === "admin") {
      const t = await supabase.rpc("team_permissions", { p_business_id: business.id });
      setTeamPerms(Object.fromEntries(((t.data ?? []) as { user_id: string; perms: Perms; customized: boolean }[]).map((r) => [r.user_id, { perms: r.perms, customized: r.customized }])));
    }
  }, [isDemo, business, role]);
  useEffect(() => { loadPerms(); }, [loadPerms]);
  const permsLoaded = isDemo || !supabase || (!!business && permsFor === business.id);
  const can = useCallback((k: PermKey) => perms[k] !== false, [perms]);
  async function setMemberPermission(userId: string, key: PermKey, value: boolean): Promise<Result> {
    if (isDemo) return { error: "In demo mode there are no other members." };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { error: err } = await supabase.rpc("set_member_permissions", { p_business_id: business.id, p_user_id: userId, p_perms: { [key]: value } });
    if (err) return { error: err.code === "PGRST202" ? missingD2 : err.message };
    await loadPerms();
    return { error: null };
  }
  async function setMemberRole(userId: string, newRole: "admin" | "manager" | "staff"): Promise<Result> {
    if (isDemo) return { error: "In demo mode there are no other members." };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { error: err } = await supabase.rpc("set_member_role", { p_business_id: business.id, p_user_id: userId, p_role: newRole });
    if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/028_change_member_role.sql in Supabase (see README)." : explain(err) };
    await Promise.all([reloadTeam(), loadPerms()]);
    return { error: null };
  }
  const loadPermissionLog: Workspace["loadPermissionLog"] = async () => {
    if (isDemo) return { error: null, data: [] };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.from("audit_log").select("id, occurred_at, actor_id, action, details").eq("business_id", business.id).in("action", ["permission_changed", "role_changed"]).order("occurred_at", { ascending: false }).limit(300);
    if (err) return { error: err.message };
    const emailOf = (id: string | null) => members.find((m) => m.user_id === id)?.email ?? null;
    type Row = { id: number; occurred_at: string; actor_id: string | null; action: string; details: { email?: string; user_id?: string; role?: string; permission?: string; from?: boolean | string; to?: boolean | string } };
    return { error: null, data: ((data ?? []) as Row[]).map((r) => r.action === "role_changed"
      ? { id: String(r.id), occurred_at: r.occurred_at, actor_email: emailOf(r.actor_id), email: emailOf(r.details.user_id ?? null), role: String(r.details.to ?? ""), permission: "", from: false, to: false,
          roleChange: { from: String(r.details.from ?? ""), to: String(r.details.to ?? "") } }
      : { id: String(r.id), occurred_at: r.occurred_at, actor_email: emailOf(r.actor_id), email: r.details.email ?? null, role: r.details.role ?? null,
          permission: r.details.permission ?? "", from: !!r.details.from, to: !!r.details.to }) };
  };
  const myCommissions: Workspace["myCommissions"] = async (from, to) => {
    if (isDemo) return { error: null, linked: false, rate: 0, rows: [] };
    if (!supabase || !business) return { error: "No active business workspace." };
    const { data, error: err } = await supabase.rpc("my_commissions", { p_business_id: business.id, p_from: from || null, p_to: to || null });
    if (err) return { error: err.code === "PGRST202" ? missingD2 : err.message };
    const d = data as { linked: boolean; rate?: number; rows: CommissionRow[] };
    return { error: null, linked: d.linked, rate: Number(d.rate ?? 0), rows: (d.rows ?? []).map((r) => ({ ...r, jobs: Number(r.jobs), revenue: Number(r.revenue), collected: Number(r.collected), commission: Number(r.commission), earned: Number(r.earned), pending: Number(r.pending) })) };
  };

  // ---- Which employee record belongs to which login (owner/admin only; others get an empty list)
  const [employeeLogins, setEmployeeLogins] = useState<Record<string, string>>({});
  const loadLogins = useCallback(async () => {
    if (isDemo || !supabase || !business || !(role === "owner" || role === "admin")) { setEmployeeLogins({}); return; }
    const { data } = await supabase.rpc("employee_logins", { p_business_id: business.id });
    setEmployeeLogins(Object.fromEntries(((data ?? []) as { staff_id: string; email: string }[]).map((r) => [r.staff_id, r.email])));
  }, [isDemo, business, role]);
  useEffect(() => { loadLogins(); }, [loadLogins]);
  async function linkEmployeeLogin(staffId: string, email: string): Promise<Result> {
    if (isDemo) { setEmployeeLogins((m) => { const n = { ...m }; if (email.trim()) n[staffId] = email.trim(); else delete n[staffId]; return n; }); return { error: null }; }
    if (!supabase) return { error: "Supabase is not configured." };
    const { error: err } = await supabase.rpc("link_employee_login", { p_staff_id: staffId, p_email: email });
    if (err) return { error: err.code === "PGRST202" ? missingEvaluations : explain(err) };
    await Promise.all([staff.reload(), loadLogins()]);
    return { error: null };
  }
  const demoPurchases = useRef(new Map<string, PurchaseDetail>());
  const purchasesApi: Workspace["purchasesApi"] = {
    async create(i) {
      const total = round(i.lines.reduce((t, l) => t + l.quantity * l.unit_cost, 0));
      if (isDemo) {
        const id = uid();
        const names = i.lines.map((l) => l.name);
        const items: PurchaseItem[] = i.lines.map((l) => ({ id: uid(), purchase_id: id, product_id: l.product_id, item_name: l.name, quantity: l.quantity, unit_cost: l.unit_cost, line_total: round(l.quantity * l.unit_cost) }));
        const payments: PurchasePayment[] = i.amount_paid > 0 ? [{ id: uid(), purchase_id: id, amount: i.amount_paid, method: i.payment_method, paid_at: i.purchase_date }] : [];
        demoPurchases.current.set(id, { items, payments });
        for (const l of i.lines) {
          const p = products.rows.find((x) => x.id === l.product_id);
          if (p?.track_stock) {
            const have = Number(p.stock_qty ?? 0), bal = have + l.quantity;
            const cost = have > 0 && p.cost_price != null ? round((have * p.cost_price + l.quantity * l.unit_cost) / bal) : l.unit_cost;
            await products.update(p.id, { stock_qty: bal, cost_price: cost });
            demoMoves.current.unshift({ id: uid(), product_id: p.id, movement_type: "stock_in", quantity: l.quantity, balance_after: bal, unit_cost: l.unit_cost, supplier_id: i.supplier_id, sale_id: null, movement_date: i.purchase_date, note: "Purchase" + (i.reference ? ` ${i.reference}` : ""), created_at: new Date().toISOString() });
          }
        }
        const r = await purchases.create({ id, supplier_id: i.supplier_id, purchase_date: i.purchase_date, reference: i.reference || null, description: names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} more` : ""), amount: total, amount_paid: i.amount_paid, payment_status: statusFor(total, i.amount_paid), notes: i.notes || null });
        return { error: r.error, id };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { data, error: err } = await supabase.rpc("create_purchase", {
        p_business_id: business.id, p_supplier_id: i.supplier_id, p_purchase_date: i.purchase_date, p_reference: i.reference, p_amount_paid: i.amount_paid,
        p_payment_method: i.payment_method, p_notes: i.notes, p_items: i.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_cost: l.unit_cost })),
      });
      if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/013_purchases.sql in Supabase (see README)." : explain(err) };
      await Promise.all([purchases.reload(), products.reload()]);
      return { error: null, id: (data as unknown as Purchase | null)?.id };
    },
    async addPayment(id, amount, method, paidAt) {
      if (isDemo) {
        const pu = purchases.rows.find((x) => x.id === id);
        if (!pu) return { error: "Purchase not found." };
        const bal = round(pu.amount - pu.amount_paid);
        if (amount <= 0 || amount > bal) return { error: `Payment must be between 0 and the balance (${bal}).` };
        const d = demoPurchases.current.get(id) ?? { items: [], payments: [] };
        d.payments = [...d.payments, { id: uid(), purchase_id: id, amount, method, paid_at: paidAt }];
        demoPurchases.current.set(id, d);
        const paid = round(pu.amount_paid + amount);
        return purchases.update(id, { amount_paid: paid, payment_status: statusFor(pu.amount, paid) });
      }
      if (!supabase) return { error: "Supabase is not configured." };
      const { error: err } = await supabase.rpc("add_purchase_payment", { p_purchase_id: id, p_amount: amount, p_method: method, p_paid_at: paidAt });
      if (err) return { error: explain(err) };
      await purchases.reload();
      return { error: null };
    },
    async detail(id) {
      if (isDemo) return { error: null, data: demoPurchases.current.get(id) ?? { items: [], payments: [] } };
      if (!supabase) return { error: "Supabase is not configured." };
      const [i, p] = await Promise.all([
        supabase.from("purchase_items").select("*").eq("purchase_id", id).order("created_at", { ascending: true }),
        supabase.from("purchase_payments").select("*").eq("purchase_id", id).order("paid_at", { ascending: true }),
      ]);
      if (i.error || p.error) return { error: explain((i.error ?? p.error)!) };
      return { error: null, data: { items: (i.data ?? []) as PurchaseItem[], payments: (p.data ?? []) as PurchasePayment[] } };
    },
    async remove(id) {
      const r = await purchases.remove(id);
      if (!r.error && !isDemo) await products.reload(); // stock was taken back out by the database
      return r;
    },
  };

  const demoConv = useRef<{ product_id: string; unit: string; factor: number }[]>([]); // demo only: state updates are async, so keep a live copy
  const recipesApi: Workspace["recipesApi"] = {
    async save(productId, servings, lines) {
      if (isDemo) {
        const conv = (pid: string) => demoConv.current.filter((c) => c.product_id === pid);
        const conv2 = lines.map((l) => {
          const ing = products.rows.find((p) => p.id === l.ingredient_id);
          const f = l.unit && ing ? unitFactor(ing.unit, l.unit, conv(ing.id)) : 1;
          return { ...l, f: f ?? NaN, ing };
        });
        const bad = conv2.find((l) => Number.isNaN(l.f));
        if (bad) return { error: `No conversion from "${bad.unit}" to "${bad.ing?.unit}" for "${bad.ing?.name}". Set one first.` };
        const cost = lines.length ? round(conv2.reduce((t, l) => t + l.quantity * l.f * (l.ing?.cost_price ?? 0), 0) / servings) : undefined;
        for (const old of recipeLines.rows.filter((x) => x.product_id === productId)) await recipeLines.remove(old.id);
        for (const l of conv2) {
          const typed = !!l.unit && normUnit(l.unit) !== normUnit(l.ing?.unit ?? "");
          await recipeLines.create({ product_id: productId, ingredient_id: l.ingredient_id, quantity: Math.round(l.quantity * l.f * 1e6) / 1e6, input_quantity: typed ? l.quantity : null, input_unit: typed ? normUnit(l.unit!) : null });
        }
        return products.update(productId, lines.length ? { is_dish: true, recipe_yield: servings, cost_price: cost } : { is_dish: false, recipe_yield: 1 });
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const args = { p_business_id: business.id, p_product_id: productId, p_yield: servings, p_lines: lines };
      let { error: err } = await supabase.rpc("save_recipe", args); // checks "See cost prices and profit" (migration 027)
      if (err?.code === "PGRST202") ({ error: err } = await supabase.rpc("set_recipe", args)); // 027 not run yet
      if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/015_recipe_units_ingredient_stock.sql in Supabase (see README)." : explain(err) };
      await Promise.all([products.reload(), recipeLines.reload()]);
      return { error: null };
    },
  };
  const conversionsApi: Workspace["conversionsApi"] = {
    async save(productId, items) {
      if (isDemo) {
        for (const old of unitConversions.rows.filter((x) => x.product_id === productId)) await unitConversions.remove(old.id);
        demoConv.current = [...demoConv.current.filter((c) => c.product_id !== productId), ...items.map((it) => ({ product_id: productId, unit: normUnit(it.unit), factor: it.factor }))];
        for (const it of items) await unitConversions.create({ product_id: productId, unit: normUnit(it.unit), factor: it.factor });
        return { error: null };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { error: err } = await supabase.rpc("set_unit_conversions", { p_business_id: business.id, p_product_id: productId, p_items: items });
      if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/015_recipe_units_ingredient_stock.sql in Supabase (see README)." : explain(err) };
      await Promise.all([unitConversions.reload(), recipeLines.reload(), products.reload()]);
      return { error: null };
    },
  };

  const stock: Workspace["stock"] = {
    async movements(productId, limit = 200) {
      if (isDemo) return { error: null, data: demoMoves.current.filter((m) => !productId || m.product_id === productId).slice(0, limit) };
      if (!supabase || !business) return { error: "No active business workspace." };
      let q = supabase.from("stock_movements").select(STOCK_MOVEMENT_COLUMNS).eq("business_id", business.id).order("created_at", { ascending: false }).limit(limit);
      if (productId) q = q.eq("product_id", productId);
      const [{ data, error: err }, c] = await Promise.all([q, fetchCosts()]);
      if (err) return { error: err.code === "42P01" ? "Run supabase/migrations/012_retail_inventory.sql in Supabase (see README)." : explain(err) };
      return { error: null, data: ((data ?? []) as unknown as StockMovement[]).map((m) => ({ ...m, unit_cost: c.movements[m.id] ?? null })) };
    },
    async record(i) {
      if (isDemo) {
        const p = products.rows.find((x) => x.id === i.product_id);
        if (!p) return { error: "Product not found." };
        const delta = i.type === "damaged" ? -Math.abs(i.quantity) : i.quantity;
        const bal = Number(p.stock_qty ?? 0) + delta;
        let cost = p.cost_price;
        if (i.type === "stock_in" && i.unit_cost != null) cost = Number(p.stock_qty ?? 0) > 0 && p.cost_price != null ? round((Number(p.stock_qty) * p.cost_price + i.quantity * i.unit_cost) / (Number(p.stock_qty) + i.quantity)) : i.unit_cost;
        await products.update(p.id, { stock_qty: bal, cost_price: cost });
        demoMoves.current.unshift({ id: uid(), product_id: p.id, movement_type: i.type as StockMovementType, quantity: delta, balance_after: bal, unit_cost: i.type === "stock_in" ? i.unit_cost ?? null : null, supplier_id: i.supplier_id ?? null, sale_id: null, movement_date: i.date ?? dayKey(new Date()), note: i.note?.trim() || null, created_at: new Date().toISOString() });
        return { error: null };
      }
      if (!supabase || !business) return { error: "No active business workspace." };
      const { error: err } = await supabase.rpc("record_stock_movement", {
        p_business_id: business.id, p_product_id: i.product_id, p_type: i.type, p_quantity: i.quantity,
        p_unit_cost: i.unit_cost ?? null, p_supplier_id: i.supplier_id ?? null, p_note: i.note ?? null, p_date: i.date ?? null,
      });
      if (err) return { error: err.code === "PGRST202" ? "Run supabase/migrations/012_retail_inventory.sql in Supabase (see README)." : explain(err) };
      await products.reload(); // stock_qty changed in the database
      return { error: null };
    },
  };

  const signIn = async (email: string, password: string) => {
    if (!supabase) return "Supabase is not configured.";
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) return err.message;
    // Signed in, but the password predates the current minimum: a nudge, never a refusal (WEAK_PASSWORD_NOTICE).
    if (data.weakPassword) setNotice(WEAK_PASSWORD_NOTICE);
    return null;
  };

  const signUp = async (email: string, password: string) => {
    if (!supabase) return "Supabase is not configured.";
    const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password });
    if (err) return err.message;
    if (!data.session) return "Account created. Check your email to confirm it, then sign in.";
    return null;
  };

  const requestPasswordReset = async (email: string) => {
    if (!supabase) return;
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset` });
    if (err && process.env.NODE_ENV !== "production") console.error("Password reset request:", err.message);
  };

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
  };

  const createBusiness = async (name: string, industry: string) => {
    if (!supabase || !user) return "You are not signed in.";
    const { error: err } = await supabase.rpc("create_business", { p_name: name.trim(), p_industry: industry });
    if (err) {
      if (err.code === "PGRST202")
        return "The create_business function is missing. Run supabase/migrations/002_core_catalog_customers.sql (see README).";
      return explain(err);
    }
    loadedFor.current = null;
    await loadBusiness(user);
    setNotice("Your business workspace is ready.");
    return null;
  };

  const retry = () => {
    if (user) loadBusiness(user);
  };

  const value: Workspace = {
    listSales, listExpenses, listCustomers, listVersion,
    isDemo, status, error, user, business, role,
    canDelete: isDemo || role === "owner" || role === "admin" || role === "manager",
    notice, notify: setNotice, requestPasswordReset,
    signIn, signUp, signOut, createBusiness, retry,
    loadReportTables, sales, salesApi, expenses, dashboard, profitReport, cashFlow, reportSchedules, reportRuns, notificationPrefs, generateReport, salesReport, expenseReport, receivables, attachments, receipts, categories, products, productCost, customers, suppliers, setModule, stock, purchases, purchasesApi, recipeLines, recipesApi, unitConversions, conversionsApi, staff, employeeDetails, projects, projectsApi, serviceCommissions, commissions, appointments, appointmentsApi, setSaleStaff, appointmentStaff, evaluations, evaluationShares, evaluationsApi, employeeLogins, linkEmployeeLogin, saleStaff, loadAccessLog, team, acceptInvite, perms, permsLoaded, can, teamPerms, setMemberPermission, setMemberRole, loadPermissionLog, myCommissions,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
