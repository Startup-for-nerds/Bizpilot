// CORS for BizPilot Edge Functions (Security.md §13).
// Only our own front end may call functions from a browser. Never "*".
// Allowed origins: APP_URL (e.g. https://bizpilot.example) plus optional EXTRA_ALLOWED_ORIGINS
// (comma-separated, e.g. http://localhost:3000,https://bizpilot-preview.vercel.app). Both are Edge Function secrets.

const ALLOWED_HEADERS = "authorization, x-client-info, apikey, content-type";

export function allowedOrigins(): string[] {
  return [Deno.env.get("APP_URL") ?? "", ...(Deno.env.get("EXTRA_ALLOWED_ORIGINS") ?? "").split(",")]
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function isAllowedOrigin(origin: string | null): boolean {
  return !!origin && allowedOrigins().includes(origin.replace(/\/+$/, ""));
}

/** CORS headers for this request: only when the caller's origin is on the allowlist. */
export function corsHeaders(req: Request, methods = "POST, OPTIONS"): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin!,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** Answers the browser's OPTIONS preflight. Returns null for any other method. */
export function handlePreflight(req: Request, methods = "POST, OPTIONS"): Response | null {
  if (req.method !== "OPTIONS") return null;
  if (!isAllowedOrigin(req.headers.get("origin"))) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  return new Response(null, { status: 204, headers: corsHeaders(req, methods) });
}
