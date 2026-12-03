/** A one-off notice carried across a full page load (e.g. "Password changed" from /reset into the app).
 *  sessionStorage, so it stays in this tab only; wrapped in try/catch because storage can be blocked. */
const KEY = "bizpilot_notice";

export function carryNotice(text: string) {
  try { sessionStorage.setItem(KEY, text); } catch { /* storage blocked: the notice is skipped */ }
}

/** The carried notice, removed as it is read; "" when there is none. */
export function takeNotice(): string {
  try {
    const t = sessionStorage.getItem(KEY) ?? "";
    if (t) sessionStorage.removeItem(KEY);
    return t;
  } catch { return ""; }
}
