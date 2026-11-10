/**
 * Amount-aware search. A search term such as "1500", "1,500.50" or "₱1500" is read as a number and compared with
 * money values: it matches when it equals the amount exactly, or when it appears inside the plain amount
 * (so "150" finds ₱150.00 and ₱1,500.00). Text search still works as before.
 */
export function parseAmountTerm(term: string): string | null {
  const t = term.replace(/[₱\s,]/g, "").replace(/^php/i, "");
  return /^\d+(\.\d{0,2})?$/.test(t) && t !== "" ? t : null;
}

export function amountMatches(term: string, values: (number | string | null | undefined)[]): boolean {
  const t = parseAmountTerm(term);
  if (t === null) return false;
  const n = Number(t);
  return values.some((v) => {
    if (v === null || v === undefined || v === "") return false;
    const x = Number(v);
    if (!Number.isFinite(x)) return false;
    return Math.abs(x - n) < 0.005 || x.toFixed(2).includes(t);
  });
}
