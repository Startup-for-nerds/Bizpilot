"use client";
// Dev-only QA switch for demo mode: ?data=worst | empty | one | huge | new | rough replaces the sample sales,
// customers, staff and products with realistic worst cases, so screens can be checked against real-world data
// instead of kind demo data. It never runs in production builds and never touches Supabase data.
//
// `new` and `rough` exist for the analytics tiers added in migration 039. The sample shop has 70 days of history,
// so without them the only way to see what a three-day-old shop is shown would be to wait a month. They keep the
// ordinary demo products and staff, because the point is to look at the Insights and Overview wording, not to
// stress the lists.
import type { Customer, Product, Sale, StaffMember } from "./types";
import { BACKSTAGE_CUSTOMERS, BACKSTAGE_PRODUCTS, BACKSTAGE_STAFF, backstageSales } from "./qa-backstage";

export type QaData = "worst" | "empty" | "one" | "huge" | "new" | "rough" | "sparse" | "max" | "backstage";
const VARIANTS: QaData[] = ["worst", "empty", "one", "huge", "new", "rough", "sparse", "max", "backstage"];

export const qaData: QaData | null = (() => {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("data");
  return VARIANTS.includes(v as QaData) ? (v as QaData) : null;
})();

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const dateOnly = (n: number) => daysAgo(n).slice(0, 10);
const sale = (id: string, description: string, amount: number, paid: number, n: number, customer: string | null, staff: string | null = null): Sale => ({
  id, description, amount, subtotal: amount, discount_amount: 0, amount_paid: paid, payment_status: paid <= 0 ? "unpaid" : paid >= amount ? "paid" : "partial",
  customer_id: customer, staff_id: staff, sale_date: dateOnly(n), created_at: daysAgo(n), payment_method: "GCash",
} as Sale);

const WORST_CUSTOMERS: Customer[] = [
  { id: "w1", name: "Aleksandra Wiśniewska-Kowalczyk Trading & General Merchandise Corporation", email: "bartholomew.fitzgerald@northwind-industries-holdings.example.com", phone: "+63 917 123 4567 loc. 1234", address: "Unit 2304, 23rd Floor, Abreeza Corporate Center, J.P. Laurel Avenue, Bajada, Davao City 8000", notes: null, created_at: daysAgo(400) },
  { id: "w2", name: "Jo", email: null, phone: null, address: null, notes: null, created_at: daysAgo(3) },
  { id: "w3", name: "Nguyễn Thị Phương Thảo", email: "thao@example.vn", phone: null, address: null, notes: null, created_at: daysAgo(2) },
  { id: "w4", name: "王小明", email: null, phone: null, address: null, notes: null, created_at: daysAgo(1) },
] as Customer[];
const WORST_STAFF: StaffMember[] = [
  { id: "ws1", name: "Maria Concepcion Dela Cruz-Villanueva Jr.", title: "Senior Customer Experience and Sales Operations Supervisor", phone: null, active: true, status: "active", end_date: null, created_at: daysAgo(40) },
  { id: "ws2", name: "Al", title: null, phone: null, active: true, status: "active", end_date: null, created_at: daysAgo(30) },
] as StaffMember[];
const WORST_PRODUCTS: Product[] = [
  { id: "wp1", category_id: null, item_type: "product", name: "Extra-large Iced Caramel Macchiato with Oat Milk, Sugar-free Vanilla Syrup and an Extra Espresso Shot (24 oz)", description: null, sku: "BEV-XL-CARAMEL-OAT-SF-VAN-XSHOT-24", unit: "cup", selling_price: 245.5, cost_price: 61.25, is_active: true, track_stock: true, stock_qty: 0.5, reorder_level: 10, created_at: daysAgo(9) },
  { id: "wp2", category_id: null, item_type: "product", name: "Commercial espresso machine (3-group)", description: null, sku: null, unit: "unit", selling_price: 1250000, cost_price: 980000, is_active: true, track_stock: false, created_at: daysAgo(9) },
  { id: "wp3", category_id: null, item_type: "product", name: "Kalamansi", description: null, sku: null, unit: "piece", selling_price: 0.25, cost_price: 0.1, is_active: true, track_stock: true, stock_qty: 12500, reorder_level: 1000, created_at: daysAgo(9) },
  { id: "wp4", category_id: null, item_type: "service", name: "Ube", description: null, sku: null, unit: "kg", selling_price: 136.25, cost_price: null, is_active: true, created_at: daysAgo(9) },
] as Product[];
const WORST_SALES: Sale[] = [
  sale("ws-1", "Extra-large Iced Caramel Macchiato with Oat Milk, Sugar-free Vanilla Syrup and an Extra Espresso Shot (24 oz), Commercial espresso machine (3-group), Kalamansi +3 more", 12345678.9, 2000000, 400, "w1", "ws1"),
  sale("ws-2", "Ube", 0.01, 0, 1, "w2", "ws2"),
  sale("ws-3", "🎂 Birthday cake (custom) — 2 tiers, 2× candles", 1850, 1850, 0, null),
  sale("ws-4", "<b>Promo</b> &amp; bundle **sale**", 499.99, 0, 1, "w3", "deleted-staff-id"),
  sale("ws-5", "Bulk order", 999999999999.99, 0.01, 31, "w4"),
  sale("ws-6", "Kalamansi", 4.91, 4.91, 2, "deleted-customer-id"),
];

/** The sample rows to use: the QA variant when one is selected, otherwise the normal demo rows. */
/**
 * A young shop: `days` of trading ending yesterday. Takings wobble between about PHP 1,900 and PHP 3,100 so the
 * middle-day figure and the range around it have something to work with, and the most recent day is a PHP 24,000
 * catering order — the single freak sale that the median is there to ignore.
 */
function youngShop(days: number): Sale[] {
  const out: Sale[] = [];
  for (let n = days; n >= 1; n--) {
    const amount = 2500 + (((n * 37) % 13) - 6) * 100;
    out.push(sale(`y${n}`, "Day's takings", amount, amount, n, "w1", "ws1"));
  }
  if (days >= 2) out.push(sale("y-big", "Catering order — office party", 24000, 24000, 1, "w2", "ws1"));
  return out;
}

/**
 * A shop that has been open a while but barely sells: 13 sales spread over 50 days. Modelled on the live business
 * that found the bug in migration 040. Before that fix the screen told this shop it was "closed" on three weekdays
 * and projected a confident PHP 0.00 for each. It must now get no forward figure at all, and the right sentence:
 * its problem is sales, not that the app needs more time.
 */
function sporadicShop(): Sale[] {
  const out: Sale[] = [];
  for (let n = 50; n >= 1; n -= 4) out.push(sale(`sp${n}`, "Occasional sale", 1200, 1200, n, "w1", "ws1"));
  return out;
}

/**
 * "Max amounts" (break-ui, 21 Nov 2026): the largest values the database accepts since migration 035, for the
 * Insights tab and the Overview cards. Ten weeks of trading where every day has a PHP 100,000,000 sale (the per-sale
 * limit) on top of ordinary takings, and stock items at the edges: the 1,000,000 quantity limit, 0.001 of a unit,
 * oversold below zero, less stock than a day's selling, a long imported name with no spaces, and a long unit.
 */
function maxShop(): Sale[] {
  const out: Sale[] = [];
  for (let n = 70; n >= 1; n--) {
    out.push(sale(`m${n}`, "Distributor order", 100000000, 100000000, n, "w1", "ws1"));
    out.push(sale(`mt${n}`, "Counter sales", 98765.43, 98765.43, n, null));
  }
  return out;
}
const MAX_PRODUCTS: Product[] = [
  { id: "mp1", category_id: null, item_type: "product", name: "Extra-large Iced Caramel Macchiato with Oat Milk, Sugar-free Vanilla Syrup and an Extra Espresso Shot (24 oz)", description: null, sku: null, unit: "cup", selling_price: 245.5, cost_price: 61.25, is_active: true, track_stock: true, stock_qty: 0.5, reorder_level: 10, created_at: daysAgo(90) },
  { id: "mp2", category_id: null, item_type: "product", name: "BEV-XL-CARAMEL-OAT-SF-VAN-XSHOT-24-IMPORTED-FROM-LOYVERSE", description: null, sku: null, unit: "bottle (500 ml, glass, returnable)", selling_price: 35, cost_price: 20, is_active: true, track_stock: true, stock_qty: 1000000, reorder_level: 1000, created_at: daysAgo(90) },
  { id: "mp3", category_id: null, item_type: "product", name: "Saffron", description: null, sku: null, unit: "kg", selling_price: 90000, cost_price: 60000, is_active: true, track_stock: true, stock_qty: 0.001, reorder_level: 0.05, created_at: daysAgo(90) },
  { id: "mp4", category_id: null, item_type: "product", name: "Nguyễn's Bánh Mì Đặc Biệt", description: null, sku: null, unit: "piece", selling_price: 85, cost_price: 30, is_active: true, track_stock: true, stock_qty: -5, reorder_level: 10, created_at: daysAgo(90) },
  { id: "mp5", category_id: null, item_type: "product", name: "Ice", description: null, sku: null, unit: null, selling_price: 5, cost_price: 1, is_active: true, track_stock: true, stock_qty: 1, reorder_level: null, created_at: daysAgo(90) },
] as Product[];

export function qa<T>(kind: "sales" | "customers" | "staff" | "products", demo: T[]): T[] {
  if (!qaData) return demo;
  // The two young-shop variants are about wording, not worst-case data, so everything else stays ordinary.
  if (qaData === "new") return kind === "sales" ? youngShop(3) as unknown as T[] : demo;
  if (qaData === "rough") return kind === "sales" ? youngShop(12) as unknown as T[] : demo;
  if (qaData === "sparse") return kind === "sales" ? sporadicShop() as unknown as T[] : demo;
  // A whole business rather than a stress case: see qa-backstage.ts.
  if (qaData === "backstage") {
    return ({ sales: backstageSales(), products: BACKSTAGE_PRODUCTS,
              customers: BACKSTAGE_CUSTOMERS, staff: BACKSTAGE_STAFF }[kind]) as unknown as T[];
  }
  if (qaData === "max") return kind === "sales" ? maxShop() as unknown as T[] : kind === "products" ? MAX_PRODUCTS as unknown as T[] : demo;
  const worst = { sales: WORST_SALES, customers: WORST_CUSTOMERS, staff: WORST_STAFF, products: WORST_PRODUCTS }[kind] as unknown as T[];
  if (qaData === "worst") return worst;
  if (qaData === "empty") return kind === "sales" ? [] : worst;
  if (qaData === "one") return kind === "sales" ? worst.slice(1, 2) : worst;
  return kind === "sales" // huge: 6,000 sales spread over two years
    ? Array.from({ length: 6000 }, (_, i) => ({ ...WORST_SALES[i % WORST_SALES.length], id: `h${i}`, sale_date: dateOnly(i % 730) })) as unknown as T[]
    : worst;
}

/** Dev-only switch shown at the bottom of the screen in demo mode. Switching reloads the page with ?data=… */
export function QaDataSwitch() {
  if (process.env.NODE_ENV === "production") return null;
  const opts: [QaData | null, string][] = [[null, "Demo data"], ["worst", "Worst case"], ["empty", "Empty"], ["one", "One"], ["huge", "6,000 rows"], ["new", "3 days old"], ["rough", "12 days old"], ["sparse", "Barely sells"], ["backstage", "Backstage PH"], ["max", "Max amounts"]];
  return (
    <div style={{ position: "fixed", bottom: 12, left: "50%", transform: "translateX(-50%)", zIndex: 1000, display: "flex", gap: 2, padding: 3, borderRadius: 999, background: "#e5e7eb", font: "12px system-ui", boxShadow: "0 1px 4px rgba(0,0,0,.15)" }} aria-label="QA data (dev only)">
      {opts.map(([v, label]) => (
        <a key={label} href={v ? `?data=${v}` : "?"} style={{ padding: "4px 10px", borderRadius: 999, color: "#111", textDecoration: "none", background: qaData === v ? "#fff" : "transparent", fontWeight: qaData === v ? 600 : 400 }}>{label}</a>
      ))}
    </div>
  );
}
