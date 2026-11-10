// Runs before every page request (Security.md §1, §14, §15).
//  1. Builds a strict Content-Security-Policy with a fresh nonce, so only our own scripts can run.
//  2. Refreshes the Supabase session cookie (@supabase/ssr), so sessions live in cookies, not localStorage.
// It never reads business data and holds no secrets: only the public Supabase URL and anon key.
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

function supabaseOrigins(): { https: string; wss: string } {
  try {
    const origin = new URL(SUPABASE_URL).origin;
    return { https: origin, wss: origin.replace(/^http/, "ws") };
  } catch {
    return { https: "", wss: "" };
  }
}

function buildCsp(nonce: string, isDev: boolean): string {
  const sb = supabaseOrigins();
  return [
    "default-src 'self'",
    // 'strict-dynamic' lets Next.js's nonce'd scripts load their own chunks; nothing else can run.
    // Next.js dev mode (hot reload) needs eval; production never gets it.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Tailwind and Recharts set inline styles; styles cannot run code.
    "style-src 'self' 'unsafe-inline'",
    // Receipt thumbnails come from Supabase Storage signed URLs; blob/data for compressed previews and PDFs.
    `img-src 'self' data: blob: ${sb.https}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' ${sb.https} ${sb.wss}`.trim(),
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, process.env.NODE_ENV !== "production");

  // Next.js reads the CSP from the request headers and adds the nonce to its own scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const makeResponse = () => {
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };
  let response = makeResponse();

  if (SUPABASE_URL && SUPABASE_KEY) {
    const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies: { name: string; value: string; options: CookieOptions }[]) => {
          cookies.forEach(({ name, value }) => request.cookies.set(name, value));
          response = makeResponse();
          cookies.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, {
              ...options,
              sameSite: "lax",
              secure: process.env.NODE_ENV === "production",
              path: "/",
            }),
          );
        },
      },
    });
    // Verifies the session with Supabase and refreshes the cookie when needed. Never trust getSession() here.
    await supabase.auth.getUser();
  }

  return response;
}

export const config = {
  // Every page, but not Next.js static files, images or the favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)"],
};
