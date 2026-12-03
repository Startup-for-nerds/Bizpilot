// Responses and error handling for Edge Functions (Security.md §6, §20).
// Errors reach the browser as { error: { code, message } } with a plain message, never a stack trace.
import { corsHeaders, handlePreflight } from "./cors.ts";
import { logEvent, requestMeta } from "./log.ts";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function json(req: Request, body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...corsHeaders(req), ...extra } });
}

export function errorResponse(req: Request, status: number, code: string, message: string, extra: Record<string, string> = {}): Response {
  return json(req, { error: { code, message } }, status, extra);
}

type Options = {
  /** Allowed HTTP methods besides OPTIONS. Default: POST only (data-changing calls never use GET). */
  methods?: string[];
  /** Function name used in logs. */
  name: string;
};

/**
 * Wraps a handler with: CORS preflight, method check, browser Origin check for data-changing calls (Security.md §16),
 * HttpError → clean JSON, and any other error → generic 500 with the details only in the logs.
 */
export function serve(opts: Options, handler: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  const methods = opts.methods ?? ["POST"];
  const methodList = [...methods, "OPTIONS"].join(", ");
  return async (req: Request) => {
    const pre = handlePreflight(req, methodList);
    if (pre) return pre;
    if (!methods.includes(req.method)) return errorResponse(req, 405, "method_not_allowed", "This action is not allowed.");
    // A browser always sends Origin on cross-site POSTs. If it's present it must be ours.
    const origin = req.headers.get("origin");
    if (origin && !corsHeaders(req)["Access-Control-Allow-Origin"]) {
      logEvent("security", "origin_rejected", { fn: opts.name, origin, ...requestMeta(req) });
      return errorResponse(req, 403, "origin_not_allowed", "This request is not allowed.");
    }
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status === 401 || e.status === 403 || e.status === 429) {
          logEvent("security", e.code, { fn: opts.name, status: e.status, ...requestMeta(req) });
        }
        return errorResponse(req, e.status, e.code, e.message);
      }
      logEvent("error", "unhandled_error", { fn: opts.name, message: e instanceof Error ? e.message : String(e) });
      return errorResponse(req, 500, "server_error", "Something went wrong. Please try again.");
    }
  };
}
