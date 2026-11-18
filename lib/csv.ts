// CSV exports for the report screens. Security.md rule 16: a text cell that starts with
// = + - @ tab or a line break would run as a formula in Excel, so it gets a ' in front and
// shows as plain text. Plain numbers (including negatives such as -500) stay numbers.

const RISKY_START = /^[=+\-@\t\r\n]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (typeof v !== "number" && RISKY_START.test(s) && !PLAIN_NUMBER.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}

// BOM first so Excel reads UTF-8 (peso sign, ñ).
export function toCsv(rows: unknown[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export function downloadCsv(rows: unknown[][], filename: string): void {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
