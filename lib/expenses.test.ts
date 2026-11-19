// Expense category names shown on screen. Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { expenseCategory } from "./expenses";
import { filterExpenses } from "./paging";
import type { Category, Expense } from "./types";

const rent = { id: "c1", name: "Rent", kind: "expense" } as Category;

test("an expense with no category is Uncategorized, even with leftover 'General' text", () => {
  eq(expenseCategory({ category_id: null, category: "General" }, [rent]), "Uncategorized");
});

test("an expense with a category shows that category's name", () => {
  eq(expenseCategory({ category_id: "c1", category: "General" }, [rent]), "Rent");
});

test("the Uncategorized filter (demo mode) includes an expense with leftover 'General' text", () => {
  const e = (id: string, category_id: string | null) =>
    ({ id, description: id, amount: 1, expense_date: "2026-11-19", created_at: "2026-11-19T00:00:00Z", payment_method: "Cash", vendor: null, notes: null, category_id, category: "General" }) as unknown as Expense;
  const got = filterExpenses([e("none-1", null), e("rent-1", "c1")], { q: "", category: "none", method: "all", from: "", to: "" }, [rent]);
  eq(got.map((x) => x.id).join(","), "none-1");
});

test("an expense whose category has not loaded yet is not called Uncategorized", () => {
  eq(expenseCategory({ category_id: "c1", category: null }, []), "");
});
