// Builds the email for one report. Pure functions: no network, no secrets. Everything inserted into the HTML is escaped.

export type RunPayload = {
  run_id: string; business_id: string; business_name: string; schedule_name: string | null;
  frequency: "daily" | "weekly" | "monthly" | "custom"; period_from: string; period_to: string;
  recipients: string[]; sections: string[]; attempts: number;
  summary: {
    sales?: { total: number; count: number }; expenses?: { total: number; count: number };
    cash_received?: number; outstanding?: { total: number; count: number };
    gross_profit?: { cogs: number; profit: number; coverage_pct: number | null };
    net_profit?: number;
    top_items?: { name: string; revenue: number; quantity: number }[];
    top_expense_categories?: { name: string; total: number }[];
    previous?: { sales: number; expenses: number; net_profit: number; cash_received: number };
  };
};

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const peso = (n: number) => "₱" + Number(n ?? 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }); };
const period = (a: string, b: string) => (a === b ? day(a) : `${day(a)} – ${day(b)}`);
const change = (cur: number, prev?: number) => {
  if (prev === undefined || !prev) return "";
  const c = Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
  return `${c > 0 ? "+" : ""}${c}% vs previous period`;
};
const title = (f: string) => f[0].toUpperCase() + f.slice(1);

export function renderReport(r: RunPayload): { subject: string; html: string; text: string } {
  const s = r.summary, has = (x: string) => r.sections.includes(x);
  type Tile = [label: string, value: string, note: string];
  const tiles: Tile[] = [];
  if (s.sales && has("sales")) tiles.push(["Sales", peso(s.sales.total), change(s.sales.total, s.previous?.sales) || `${s.sales.count} sale${s.sales.count === 1 ? "" : "s"}`]);
  if (s.expenses && has("expenses")) tiles.push(["Expenses", peso(s.expenses.total), change(s.expenses.total, s.previous?.expenses) || `${s.expenses.count} expense${s.expenses.count === 1 ? "" : "s"}`]);
  if (s.gross_profit && has("profit")) tiles.push(["Gross profit", peso(s.gross_profit.profit), `Sales minus cost of goods (${peso(s.gross_profit.cogs)})`]);
  if (s.net_profit !== undefined && has("profit")) tiles.push(["Net profit (estimate)", peso(s.net_profit), change(s.net_profit, s.previous?.net_profit)]);
  if (s.cash_received !== undefined && has("cash")) tiles.push(["Cash received", peso(s.cash_received), change(s.cash_received, s.previous?.cash_received)]);
  if (s.outstanding && has("receivables")) tiles.push(["Still owed to you", peso(s.outstanding.total), `${s.outstanding.count} unpaid or partly paid sale${s.outstanding.count === 1 ? "" : "s"}`]);

  const warn = has("profit") && s.gross_profit?.coverage_pct != null && s.gross_profit.coverage_pct < 99.95
    ? `Only ${s.gross_profit.coverage_pct}% of product sales had a cost price, so profit is overstated.` : "";
  const items = has("sales") ? (s.top_items ?? []).slice(0, 5) : [];
  const cats = has("expenses") ? (s.top_expense_categories ?? []).slice(0, 5) : [];

  const subject = `${r.business_name}: ${title(r.frequency)} report, ${period(r.period_from, r.period_to)}`;
  const tileHtml = tiles.map(([l, v, n]) =>
    `<td style="padding:6px;width:50%;vertical-align:top"><div style="border:1px solid #e5eaf2;border-radius:12px;padding:14px"><div style="font-size:12px;color:#64748b;font-weight:600">${esc(l)}</div><div style="font-size:22px;font-weight:800;color:#0f172a;margin-top:4px">${esc(v)}</div><div style="font-size:11px;color:#94a3b8;margin-top:2px">${esc(n)}</div></div></td>`);
  const rows: string[] = [];
  for (let i = 0; i < tileHtml.length; i += 2) rows.push(`<tr>${tileHtml[i]}${tileHtml[i + 1] ?? "<td></td>"}</tr>`);
  const list = (h: string, xs: [string, string][]) => xs.length
    ? `<h3 style="font-size:14px;margin:22px 0 8px;color:#0f172a">${esc(h)}</h3>${xs.map(([a, b]) => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px solid #f1f5f9"><span>${esc(a)}</span><strong>${esc(b)}</strong></div>`).join("")}` : "";

  const html = `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#0f172a">
<div style="max-width:620px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border-radius:16px;padding:28px">
<div style="font-size:12px;color:#2f5be7;font-weight:700;letter-spacing:.08em;text-transform:uppercase">${esc(r.business_name)}</div>
<h1 style="font-size:22px;margin:6px 0 2px">${esc(title(r.frequency))} report</h1>
<div style="font-size:13px;color:#64748b;margin-bottom:18px">${esc(period(r.period_from, r.period_to))}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows.join("")}</table>
${warn ? `<p style="background:#fffbeb;color:#92400e;font-size:12px;padding:8px 12px;border-radius:8px">${esc(warn)}</p>` : ""}
${list("Best sellers", items.map((t) => [`${t.name} ×${Number(t.quantity)}`, peso(t.revenue)]))}
${list("Biggest expense categories", cats.map((c) => [c.name, peso(c.total)]))}
<p style="font-size:11px;color:#94a3b8;margin-top:24px">Net profit is an estimate: sales minus cost of goods minus expenses. Sent by BizPilot${r.schedule_name ? ` · schedule “${esc(r.schedule_name)}”` : ""}. To change or stop these emails, open Reports, then Automated reports, in BizPilot.</p>
</div></div></body></html>`;

  const text = [
    `${r.business_name} - ${title(r.frequency)} report`, period(r.period_from, r.period_to), "",
    ...tiles.map(([l, v, n]) => `${l}: ${v}${n ? ` (${n})` : ""}`),
    ...(warn ? ["", warn] : []),
    ...(items.length ? ["", "Best sellers:", ...items.map((t) => `  ${t.name} x${Number(t.quantity)}: ${peso(t.revenue)}`)] : []),
    ...(cats.length ? ["", "Biggest expense categories:", ...cats.map((c) => `  ${c.name}: ${peso(c.total)}`)] : []),
    "", "Net profit is an estimate: sales minus cost of goods minus expenses.",
  ].join("\n");
  return { subject, html, text };
}

export function renderFailureAlert(r: RunPayload, error: string): { subject: string; html: string; text: string } {
  const subject = `${r.business_name}: a scheduled report could not be delivered`;
  const body = `The ${r.frequency} report for ${period(r.period_from, r.period_to)}${r.schedule_name ? ` (schedule “${r.schedule_name}”)` : ""} could not be emailed after 3 attempts. Last error: ${error}. You can still open it in BizPilot under Reports, Automated reports.`;
  return { subject, text: body, html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a"><p>${esc(body)}</p></div>` };
}
