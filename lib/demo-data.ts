// Demo-mode sample data. Used ONLY when Supabase is not configured. Never shown to signed-in users.
import { qa, qaData } from "./qa-data";
import { BACKSTAGE_APPOINTMENTS, backstageMovers, backstageStock } from "./qa-backstage";
import type { Movers, StockRunout } from "./analytics";
import type { AppointmentStaff, Project, EmployeeDetail, Appointment, Business, Category, Customer, Expense, Product, RecipeLine, Sale, SaleItem, StaffMember, StockMovement, Supplier } from "./types";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();

export const DEMO_BUSINESS: Business = qaData === "backstage"
  // The Backstage variant is a whole business, so it carries its own name and trade too - a dance studio
  // labelled "Demo Business / Retail" would undercut the point of showing it.
  ? { id: "demo", name: "BACKSTAGE PH", industry: "Dance studio", modules: { inventory: true, menu: false, services: true, projects: false } }
  : { id: "demo", name: "Demo Business", industry: "Retail", modules: { inventory: true, menu: true, services: true, projects: true } };

const dateOnly = (n: number) => {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const demoSale = (id: string, description: string, amount: number, paid: number, n: number, method: string, customer: string | null = null): Sale => ({
  id, description, amount, subtotal: amount, discount_amount: 0, amount_paid: paid,
  payment_status: paid <= 0 ? "unpaid" : paid >= amount ? "paid" : "partial",
  customer_id: customer, sale_date: dateOnly(n), created_at: daysAgo(n), payment_method: method,
});

/**
 * Ten weeks of trading history, so the Stage 2 analytics can actually be shown in demo mode.
 *
 * Without this the demo has four sales over four days, and the forecast correctly refuses to say anything (decision
 * D-04 needs 28 days), which means the feature cannot be demonstrated at all. The shape is deliberate rather than
 * random, so the demo tells the same story every time it is opened:
 *
 *   * Sundays are closed. The forecast shows PHP 0.00 for a Sunday with the reason "never sells on this day" - a
 *     meaningful zero, not missing data, which is the distinction migration 034 exists to make.
 *   * Fridays and Saturdays take roughly twice a Monday, so the day-of-week pattern is visible rather than flat.
 *   * One Wednesday carries a PHP 95,000 catering order. The median ignores it, so the Wednesday figure stays
 *     ordinary while the "usual range" high still shows it happened. That is migration 037's main fix, visible.
 *
 * Amounts vary by a fixed rule, never at random, so two people looking at the demo see the same numbers.
 */
const HISTORY_DAYS = 70;
const BY_WEEKDAY: Record<number, number> = { 1: 4200, 2: 3800, 3: 4600, 4: 5100, 5: 8800, 6: 9600, 0: 0 };

/**
 * What was actually in each demo sale.
 *
 * Every demo sale used to be shown as one invented line ("Counter sales, 1 x PHP 4,200"), so nothing in demo mode
 * could be worked out per product: the stock run-out had to share usage out evenly by value across the shelf, which
 * is why a t-shirt once read "62 a day". The lines below are the real thing on sample data, so the twins can read
 * them the way the database functions read `sale_items`.
 *
 * A day's takings are the sum of its lines, never the other way round, so the two cannot disagree. The mix moves
 * across the ten weeks on purpose: iced coffee climbs and the latte slides, far enough apart (the bar is 25%) that
 * "fast and slow movers" has something true to find, while bottled water stays flat and the Thursday consultation
 * is the same every week. The weekday shape above is unchanged - it now sets the day's volume rather than its
 * takings directly, so Friday is still about twice a Monday and Sunday is still closed.
 */
export const DEMO_SALE_LINES: Record<string, SaleItem[]> = {};

/** The handful of catalogue items the sample sales draw on. `demo-data.test.ts` holds these to DEMO_PRODUCTS. */
const MENU = {
  coffee: { id: "p1", name: "Iced Coffee 16oz", price: 120, cost: 42 as number | null },
  latte: { id: "p7", name: "Caffe Latte", price: 140, cost: 33.3 as number | null },
  water: { id: "p2", name: "Bottled Water 500ml", price: 25, cost: 14 as number | null },
  advice: { id: "p3", name: "Business Consultation (1 hr)", price: 1500, cost: null as number | null },
};
type MenuItem = (typeof MENU)[keyof typeof MENU];

const demoLine = (saleId: string, i: number, m: MenuItem, quantity: number, item_type: SaleItem["item_type"] = "product"): SaleItem => ({
  id: `${saleId}-i${i}`, sale_id: saleId, product_id: m.id, item_name: m.name, item_type,
  quantity, unit_price: m.price, unit_cost: m.cost, discount_amount: 0,
  line_total: Math.round(m.price * quantity * 100) / 100,
});
const linesTotal = (items: SaleItem[]) => Math.round(items.reduce((n, i) => n + i.line_total, 0) * 100) / 100;

/** Records a sale's lines and gives back what they come to, so an amount can never drift from its items. */
const withLines = (saleId: string, items: SaleItem[]) => {
  DEMO_SALE_LINES[saleId] = items;
  return linesTotal(items);
};

const demoHistory = (): Sale[] => {
  const rows: Sale[] = [];
  for (let n = 4; n <= HISTORY_DAYS; n++) {
    const d = new Date(Date.now() - n * 86400000);
    const base = BY_WEEKDAY[d.getDay()];
    if (!base) continue;                                   // Sunday: closed, so no row at all
    const wobble = ((n * 37) % 11) - 5;                    // -5..+5 per cent, fixed per day
    const target = base * (1 + wobble / 100);
    // 1 on the most recent day, 0 eight weeks back: the two 4-week windows movers compares sit either side of 0.5,
    // so a share written against `t` separates cleanly between them instead of averaging itself away.
    const t = Math.max(0, Math.min(1, (56 - n) / 56));
    const share = { coffee: 0.26 + 0.36 * t, latte: 0.44 - 0.32 * t, water: 0.06 };
    const whole = share.coffee + share.latte + share.water;
    const qty = (part: number, price: number) => Math.max(1, Math.round((target * (part / whole)) / price));
    const id = `sh${n}`;
    const items = [
      demoLine(id, 1, MENU.coffee, qty(share.coffee, MENU.coffee.price)),
      demoLine(id, 2, MENU.latte, qty(share.latte, MENU.latte.price)),
      demoLine(id, 3, MENU.water, qty(share.water, MENU.water.price)),
    ];
    if (d.getDay() === 4) items.push(demoLine(id, 4, MENU.advice, 1, "service"));  // the standing Thursday booking
    const amount = withLines(id, items);
    // A day's roll-up, so the description says so; the breakdown is in the lines, as it is for a real sale.
    rows.push(demoSale(id, "Counter sales", amount, amount, n, n % 3 === 0 ? "GCash" : "Cash"));
  }
  // The freak order the median has to ignore. 38 days back lands on a weekday in every week of the year. It is one
  // custom line, as a real one-off would be: it belongs to no product, so movers correctly never counts it.
  DEMO_SALE_LINES["sh-big"] = [{
    id: "sh-big-i1", sale_id: "sh-big", product_id: null, item_name: "Catering, office party (50 pax)",
    item_type: "custom", quantity: 1, unit_price: 95000, unit_cost: null, discount_amount: 0, line_total: 95000,
  }];
  rows.push(demoSale("sh-big", "Catering order, office party", 95000, 95000, 38, "Bank transfer", "u2"));
  return rows;
};

// The four recent sales, each with lines that come to the amount it has always had (the owner's test checklist
// looks for "3850", so these four amounts are fixed and the lines are chosen to match them).
const S1 = withLines("s1", [demoLine("s1", 1, MENU.coffee, 50), demoLine("s1", 2, MENU.latte, 40), demoLine("s1", 3, MENU.water, 48)]);
const S2 = withLines("s2", [demoLine("s2", 1, MENU.coffee, 30), demoLine("s2", 2, MENU.latte, 15), demoLine("s2", 3, MENU.water, 30)]);
const S3 = withLines("s3", [demoLine("s3", 1, MENU.advice, 6, "service"), demoLine("s3", 2, MENU.water, 8)]);
const S4 = withLines("s4", [demoLine("s4", 1, MENU.coffee, 20), demoLine("s4", 2, MENU.latte, 10), demoLine("s4", 3, MENU.water, 2)]);

export const DEMO_SALES: Sale[] = qa("sales", [
  { ...demoSale("s1", "Website order #1048", S1, S1, 0, "GCash", "u1"), project_id: "pj1" },
  { ...demoSale("s2", "Walk-in purchase", S2, S2, 1, "Cash"), staff_id: "st2" },
  { ...demoSale("s3", "Service package", S3, 4000, 2, "Bank transfer", "u2"), staff_id: "st1" },
  { ...demoSale("s4", "Product order #1045", S4, 0, 3, "Cash", "u1"), project_id: "pj1" },
  ...demoHistory(),
]);

const demoExpense = (id: string, description: string, amount: number, n: number, category_id: string, payment_method: string, vendor: string | null = null): Expense => ({
  id, description, amount, expense_date: dateOnly(n), payment_method, vendor, notes: null, category_id,
  recurrence: "none", next_due_date: null, created_at: daysAgo(n),
});

export const DEMO_EXPENSES: Expense[] = [
  demoExpense("e1", "Office supplies", 1850, 0, "xc1", "Cash", "National Bookstore"),
  demoExpense("e2", "Internet and utilities", 3200, 1, "xc2", "Bank transfer", "Converge"),
  { ...demoExpense("e3", "Marketing campaign", 4500, 2, "xc3", "GCash"), project_id: "pj1" },
];

export const DEMO_CATEGORIES: Category[] = [
  { id: "c1", kind: "product", name: "Beverages", created_at: daysAgo(10) },
  { id: "c2", kind: "product", name: "Consulting", created_at: daysAgo(10) },
  { id: "xc1", kind: "expense", name: "Operations", created_at: daysAgo(10) },
  { id: "xc2", kind: "expense", name: "Utilities", created_at: daysAgo(10) },
  { id: "xc3", kind: "expense", name: "Marketing", created_at: daysAgo(10) },
];

export const DEMO_PRODUCTS: Product[] = qa("products", [
  { id: "p1", category_id: "c1", item_type: "product", name: "Iced Coffee 16oz", description: "House blend", sku: "BEV-001", unit: "cup", selling_price: 120, cost_price: 42, is_active: true, track_stock: true, stock_qty: 8, reorder_level: 10, created_at: daysAgo(9) },
  { id: "p2", category_id: "c1", item_type: "product", name: "Bottled Water 500ml", description: null, sku: "BEV-002", unit: "bottle", selling_price: 25, cost_price: 14, is_active: true, track_stock: true, stock_qty: 24, reorder_level: 12, created_at: daysAgo(9) },
  { id: "p3", category_id: "c2", item_type: "service", name: "Business Consultation (1 hr)", description: "On-site or online", sku: null, unit: "hour", selling_price: 1500, cost_price: null, is_active: true, created_at: daysAgo(8) },
  { id: "p5", category_id: null, item_type: "product", name: "Coffee beans", description: null, sku: "ING-001", unit: "kg", selling_price: 0, cost_price: 600, is_active: true, track_stock: true, stock_qty: 5, reorder_level: 2, created_at: daysAgo(9) },
  { id: "p6", category_id: null, item_type: "product", name: "Fresh milk", description: null, sku: "ING-002", unit: "L", selling_price: 0, cost_price: 90, is_active: true, track_stock: true, stock_qty: 12, reorder_level: 6, created_at: daysAgo(9) },
  { id: "p7", category_id: "c1", item_type: "product", name: "Caffe Latte", description: "Hot, 12oz", sku: "MENU-001", unit: "serving", selling_price: 140, cost_price: 33.3, is_active: true, is_dish: true, recipe_yield: 1, created_at: daysAgo(7) },
  { id: "p4", category_id: null, item_type: "product", name: "Discontinued Mug", description: null, sku: "MUG-OLD", unit: "pc", selling_price: 180, cost_price: 90, is_active: false, created_at: daysAgo(8) },
]);

export const DEMO_RECIPE_LINES: RecipeLine[] = [
  { id: "r1", product_id: "p7", ingredient_id: "p5", quantity: 0.018, created_at: daysAgo(7) },
  { id: "r2", product_id: "p7", ingredient_id: "p6", quantity: 0.25, created_at: daysAgo(7) },
];

export const DEMO_SUPPLIERS: Supplier[] = [
  { id: "sp1", name: "Davao Beverage Wholesale", contact_person: "Ana Reyes", phone: "0917 555 0101", email: null, address: "Bajada, Davao City", notes: "Delivers on Tuesdays", is_active: true, created_at: daysAgo(30) },
];

export const DEMO_MOVEMENTS: StockMovement[] = [
  { id: "m1", product_id: "p1", movement_type: "stock_in", quantity: 60, balance_after: 60, unit_cost: 42, supplier_id: "sp1", sale_id: null, movement_date: dateOnly(12), note: "Opening stock", created_at: daysAgo(12) },
  { id: "m3", product_id: "p1", movement_type: "sale", quantity: -52, balance_after: 8, unit_cost: null, supplier_id: null, sale_id: null, movement_date: dateOnly(1), note: "Sold (earlier sales)", created_at: daysAgo(1) },
  { id: "m2", product_id: "p2", movement_type: "stock_in", quantity: 24, balance_after: 24, unit_cost: 14, supplier_id: "sp1", sale_id: null, movement_date: dateOnly(12), note: "Opening stock", created_at: daysAgo(12) },
];

export const DEMO_CUSTOMERS: Customer[] = qa("customers", [
  { id: "u1", name: "Maria Santos", email: "maria@example.com", phone: "0917 000 0001", address: "Lanang, Davao City", notes: "Prefers GCash", created_at: daysAgo(7) },
  { id: "u2", name: "Davao Fresh Trading", email: null, phone: "0922 000 0002", address: "Toril, Davao City", notes: null, created_at: daysAgo(6) },
]);

export const DEMO_STAFF: StaffMember[] = qa("staff", [
  { id: "st1", name: "Ana Santos", title: "Senior consultant", phone: "0917 555 0111", active: true, status: "active", end_date: null, created_at: daysAgo(40) },
  { id: "st2", name: "Ben Cruz", title: "Technician", phone: null, active: true, status: "active", end_date: null, created_at: daysAgo(30) },
]);
export const DEMO_EMPLOYEE_DETAILS: EmployeeDetail[] = [
  { id: "ed1", staff_id: "st1", email: "ana@example.com", address: "Matina, Davao City", emergency_name: "Luis Santos", emergency_phone: "0917 555 0199", hire_date: dateOnly(400), end_reason: null, notes: null, commission_rate: 40 },
];
const inHours = (h: number) => new Date(Date.now() + h * 3600000).toISOString();
// The Backstage persona keeps its own diary: studio hires as bookings, and the weekly timetable as
// sessions. A dance studio with "Initial consultation" in its diary is not demonstrating anything.
export const DEMO_APPOINTMENTS: Appointment[] = qaData === "backstage" ? BACKSTAGE_APPOINTMENTS : [
  { id: "ap1", customer_id: "u1", staff_id: "st1", product_id: null, service_name: "Initial consultation", price: 1500, starts_at: inHours(2), duration_minutes: 60, status: "booked", notes: null, sale_id: null, created_at: daysAgo(1) },
  { id: "ap2", customer_id: "u2", staff_id: "st2", product_id: null, service_name: "Site visit", price: 2500, starts_at: inHours(26), duration_minutes: 90, status: "booked", notes: "Bring the measuring tools", sale_id: null, created_at: daysAgo(1) },
];

export const DEMO_APPOINTMENT_STAFF: AppointmentStaff[] = [
  { id: "as1", appointment_id: "ap1", staff_id: "st1", share_percent: 50 },
  { id: "as2", appointment_id: "ap1", staff_id: "st2", share_percent: 50 },
  { id: "as3", appointment_id: "ap2", staff_id: "st2", share_percent: 100 },
];

export const DEMO_PROJECTS: Project[] = [
  { id: "pj1", customer_id: "u1", name: "Website redesign", description: "New company website and brand refresh", status: "active", start_date: dateOnly(20), due_date: dateOnly(-25), budget: 60000, notes: null, created_at: daysAgo(20) },
  { id: "pj2", customer_id: "u2", name: "Monthly social media", description: null, status: "planned", start_date: null, due_date: null, budget: 15000, notes: null, created_at: daysAgo(5) },
];

/** The Backstage persona works its own movers out from its timetable; every other variant uses the
  * generic twin, because it has no line items to work from either. */
export const DEMO_MOVERS: Movers | null = qaData === "backstage" ? backstageMovers() : null;
export const DEMO_STOCK: StockRunout | null = qaData === "backstage" ? backstageStock() : null;
