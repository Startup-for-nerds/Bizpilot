"use client";

import { Download } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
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
  const { sales, expenses, customers, categories, receipts, business, loadReportTables, can } = useWorkspace();
  // Profit needs "See cost prices and profit" (migration 027); without it the Profit & loss tab is hidden.
  const costs = can("view_costs");
  const [tab0, setTab] = useState<"profit" | "sales" | "expenses" | "cashflow" | "receivables" | "automated" | "export">((["profit", "sales", "expenses", "cashflow", "receivables", "automated", "export"] as const).find((t) => t === initial?.tab) ?? "profit");
  // Saved reports and schedules hold profit too, so "Automated reports" also needs the permission.
  const tab = !costs && (tab0 === "profit" || tab0 === "automated") ? "sales" : tab0;
  useEffect(loadReportTables, [loadReportTables]);

  function exportCSV() {
    const customerName = (id: string | null) => customers.rows.find((c) => c.id === id)?.name ?? "";
    const rows = [
      ["Type", "Date", "Description", "Customer / Vendor", "Category", "Payment method", "Total (PHP)", "Received (PHP)", "Balance (PHP)", "Payment status", "Receipts attached"],
      ...sales.rows.map((x) => ["Sale", x.sale_date, x.description, customerName(x.customer_id), "", x.payment_method ?? "", x.amount, x.amount_paid, Math.round((Number(x.amount) - Number(x.amount_paid)) * 100) / 100, x.payment_status, receipts.forRecord("sale", x.id).length]),
      ...expenses.rows.map((x) => ["Expense", x.expense_date, x.description, x.vendor ?? "", expenseCategory(x, categories.rows), x.payment_method, x.amount, "", "", "", receipts.forRecord("expense", x.id).length]),
    ];
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"); // BOM so Excel reads UTF-8
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(business?.name ?? "bizpilot").replace(/[^\w-]+/g, "_")}-activity.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs = (
    <div className="mb-6 flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-sm font-bold sm:inline-flex print:hidden" role="tablist">
      {([...(costs ? [["profit", "Profit & loss"]] as const : []), ["sales", "Sales"], ["expenses", "Expenses"], ["cashflow", "Cash flow"], ["receivables", "Who owes you"], ...(costs ? [["automated", "Automated reports"]] as const : []), ["export", "Export data"]] as const).map(([k, label]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 transition ${tab === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>{label}</button>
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
          <p className="mt-1 text-sm text-slate-500">Download all recorded sales and expenses ({sales.rows.length + expenses.rows.length} entries) as a CSV file.</p>
        </div>
        <button className="btn btn-primary" onClick={exportCSV} disabled={sales.loading || expenses.loading}><Download size={16} /> Export CSV</button>
      </div>
    </section></>
  );
}
