"use client";

import { Download } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { fetchAllForExport } from "@/lib/insights";
import { expenseCategory } from "@/lib/expenses";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { LoadingState } from "../ui";
import type { NavFilter } from "@/lib/dashboard";

// Each report tab loads when opened, so the chart library is not downloaded for tabs nobody looks at.
const loading = () => <LoadingState />;
const ProfitReportView = dynamic(() => import("./ProfitReport"), { loading });
const ReceivablesView = dynamic(() => import("./Receivables"), { loading });
const CashFlowView = dynamic(() => import("./CashFlowReport"), { loading });
const AutomatedReports = dynamic(() => import("./AutomatedReports"), { loading });
const SalesReportView = dynamic(() => import("./SalesReport"), { loading });
const ExpenseReportView = dynamic(() => import("./ExpenseReport"), { loading });

const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

export default function Reports({ initial, goTo }: { initial?: NavFilter; goTo?: (section: string, filter?: NavFilter) => void }) {
  const { sales, expenses, customers, categories, receipts, business, loadReportTables, can, isDemo } = useWorkspace();
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  // Profit needs "See cost prices and profit" (migration 027); without it the Profit & loss tab is hidden.
  const costs = can("view_costs");
  const [tab0, setTab] = useState<"profit" | "sales" | "expenses" | "cashflow" | "receivables" | "automated" | "export">((["profit", "sales", "expenses", "cashflow", "receivables", "automated", "export"] as const).find((t) => t === initial?.tab) ?? "profit");
  // Saved reports and schedules hold profit too, so "Automated reports" also needs the permission.
  const tab = !costs && (tab0 === "profit" || tab0 === "automated") ? "sales" : tab0;
  useEffect(loadReportTables, [loadReportTables]);

  async function exportCSV() {
    const header = ["Type", "Date", "Description", "Customer / Vendor", "Category", "Payment method", "Total (PHP)", "Received (PHP)", "Balance (PHP)", "Payment status", "Receipts attached"];
    let rows: (string | number)[][];
    if (isDemo) {
      const customerName = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "";
      rows = [header,
        ...sales.rows.map((x) => ["Sale", x.sale_date, x.description, customerName(x.customer_id), "", x.payment_method ?? "", x.amount, x.amount_paid, Math.round((Number(x.amount) - Number(x.amount_paid)) * 100) / 100, x.payment_status, receipts.forRecord("sale", x.id).length]),
        ...expenses.rows.map((x) => ["Expense", x.expense_date, x.description, x.vendor ?? "", expenseCategory(x, categories.rows), x.payment_method, x.amount, "", "", "", receipts.forRecord("expense", x.id).length]),
      ];
    } else {
      // Every sale and expense, fetched from the database 1,000 at a time (migration 032), not from a downloaded copy.
      if (!business) return;
      setExportError(null);
      setExporting("Preparing sales…");
      const s = await fetchAllForExport(business.id, "sales", (n) => setExporting(`Preparing sales… ${n.toLocaleString("en-PH")}`));
      if (!s.data) { setExporting(null); setExportError(s.error ?? "The export could not be prepared."); return; }
      setExporting("Preparing expenses…");
      const e = await fetchAllForExport(business.id, "expenses", (n) => setExporting(`Preparing expenses… ${n.toLocaleString("en-PH")}`));
      setExporting(null);
      if (!e.data) { setExportError(e.error ?? "The export could not be prepared."); return; }
      rows = [header,
        ...s.data.map((x) => ["Sale", x.date, x.description, x.party, "", x.payment_method, x.amount, x.amount_paid ?? "", x.balance ?? "", x.payment_status ?? "", x.receipts]),
        ...e.data.map((x) => ["Expense", x.date, x.description, x.party, x.category ?? "", x.payment_method, x.amount, "", "", "", x.receipts]),
      ];
    }
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"); // BOM so Excel reads UTF-8
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-activity.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs = (
    <div className="seg mb-6 max-w-full overflow-x-auto print:hidden" role="tablist" aria-label="Reports">
      {([...(costs ? [["profit", "Profit & loss"]] as const : []), ["sales", "Sales"], ["expenses", "Expenses"], ["cashflow", "Cash flow"], ["receivables", "Who owes you"], ...(costs ? [["automated", "Automated reports"]] as const : []), ["export", "Export data"]] as const).map(([k, label]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
      ))}
    </div>
  );
  if (tab === "sales") return <>{tabs}<SalesReportView /></>;
  if (tab === "expenses") return <>{tabs}<ExpenseReportView /></>;
  if (tab === "automated") return <>{tabs}<AutomatedReports /></>;
  if (tab === "cashflow") return <>{tabs}<CashFlowView /></>;
  if (tab === "receivables") return <>{tabs}<ReceivablesView goTo={goTo} /></>;
  if (tab === "profit") return <>{tabs}<ProfitReportView initial={initial} /></>;

  return (
    <>{tabs}<section className="card p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-bold">Export business activity</h2>
          <p className="mt-1 text-sm text-slate-500">Download every recorded sale and expense as a CSV file.</p>
          {exportError && <p role="alert" className="mt-2 text-sm text-rose-700">{exportError}</p>}
        </div>
        <button className="btn btn-primary" onClick={exportCSV} disabled={!!exporting}><Download size={16} /> {exporting ?? "Export CSV"}</button>
      </div>
    </section></>
  );
}
