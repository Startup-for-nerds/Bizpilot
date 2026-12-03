// Turns a database or storage error into words a business owner can act on (Security.md §20:
// raw database text, table names and SQL never reach the screen).

/** Shown when a record cannot be deleted because other records point to it. Screens compare against it to add detail. */
export const IN_USE = "This is still used by other records, so it cannot be deleted.";

export function explain(error: { message?: string; code?: string }): string {
  const { code, message = "" } = error;
  // Our own database functions raise plain-language messages ("Enter the amount to bill"): pass those through.
  if (code === "P0001") return message;
  if (code === "42501") return /row-level security|permission denied/i.test(message) ? "You do not have permission to do that." : message;
  if (/row-level security/i.test(message)) return "You do not have permission to do that.";
  if (code === "28000") return "Please sign in again.";
  if (code === "23505") return "That value already exists (for example a duplicate name or SKU).";
  if (code === "23503") return /^update or delete/i.test(message) ? IN_USE : "Something this record points to no longer exists. Reload and try again.";
  if (code === "23514" || code === "23502") return "Some information is missing or not allowed. Check the amounts and dates.";
  if (code === "42P01" || code === "PGRST202" || code === "PGRST205") return "The database is missing an update. Run the latest SQL migrations (see README).";
  if (/failed to fetch|network|load failed/i.test(message)) return "No connection. Check your internet and try again.";
  return `Something went wrong${code ? ` (code ${code})` : ""}. Please try again.`;
}
