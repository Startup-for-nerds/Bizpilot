/** Password reset (design: docs/superpowers/specs/2026-11-19-five-improvements-design.md §4.1). */

/** The one message after "Send reset link", whatever happened: it never tells whether an email has an account
 *  (Security.md rule 28). The link lifetime is the Supabase setting (1 hour, owner's decision 19 Nov 2026). */
export const RESET_SENT_TEXT = "If an account uses this email, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder too.";

/** The one-time token from a reset link (`/reset?token_hash=…&type=recovery`), or null. */
export function resetTokenFrom(search: string): string | null {
  const q = new URLSearchParams(search);
  const t = q.get("token_hash");
  return t && q.get("type") === "recovery" ? t : null;
}

/** What is wrong with a new password and its repeat, or null when it can be saved. */
export function newPasswordProblem(a: string, b: string): string | null {
  if (a.length < 6) return "Enter a new password of at least 6 characters.";
  if (a !== b) return "The two passwords are not the same.";
  return null;
}
