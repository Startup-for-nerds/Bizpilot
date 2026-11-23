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

/**
 * The shortest password the app accepts, on sign-up and on reset alike. Length is the rule, not a mix of
 * character types: an owner typing on a phone picks a worse password when made to add a symbol, and the
 * leaked-password check that would catch the common ones is a Supabase Pro feature we do not have
 * (owner, 23 Nov 2026). Supabase Auth has its own minimum in its dashboard, and it is the one that is
 * enforced; this rule only keeps the screen from sending a password the server will refuse, so the two
 * must be set to the same number.
 */
export const PASSWORD_MIN = 8;

/** What is wrong with a password being set, or null when it can be used. */
export function passwordProblem(p: string): string | null {
  return p.length < PASSWORD_MIN ? `Enter a password of at least ${PASSWORD_MIN} characters.` : null;
}

/** What is wrong with a new password and its repeat, or null when it can be saved. */
export function newPasswordProblem(a: string, b: string): string | null {
  if (a.length < PASSWORD_MIN) return `Enter a new password of at least ${PASSWORD_MIN} characters.`;
  if (a !== b) return "The two passwords are not the same.";
  return null;
}

/**
 * Supabase signs an existing owner in even when their password is below the current minimum, and says so in
 * `weakPassword`. Raising the minimum must not lock those owners out, so sign-in still succeeds and they get
 * this nudge instead of a refusal they cannot act on.
 */
export const WEAK_PASSWORD_NOTICE = `Your password is shorter than ${PASSWORD_MIN} characters. Change it in Settings when you have a moment.`;
