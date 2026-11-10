// Structured logs for Edge Functions (Security.md §8). One JSON line per event, readable in
// Supabase → Edge Functions → Logs. Secrets and personal data are removed before anything is written.

const SECRET_KEY = /(authorization|password|passwd|secret|token|api[-_]?key|apikey|cookie|signature|card|cvv|otp)/i;
const MAX_STRING = 300;

/** Deep copy with secret-looking keys replaced and long strings cut, so logs never carry credentials. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

type Level = "info" | "warn" | "error" | "security";

/** Log one event. Use level "security" for denied access, failed signatures, rate-limit hits, bad input bursts. */
export function logEvent(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ at: new Date().toISOString(), level, event, ...(redact(fields) as Record<string, unknown>) });
  if (level === "error" || level === "security") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Caller details worth keeping for security events (no secrets): IP and user agent. */
export function requestMeta(req: Request): Record<string, string> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  return { ip: ip || "unknown", user_agent: (req.headers.get("user-agent") ?? "").slice(0, 150) };
}
