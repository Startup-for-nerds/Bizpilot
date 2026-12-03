import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && anonKey);

// Browser client from @supabase/ssr: the session lives in cookies (refreshed by middleware.ts),
// not in localStorage (Security.md §15). Only the public URL and anon key are used here.
// createBrowserClient returns one shared client per page, so importing this anywhere is safe.
export const supabase = isSupabaseConfigured
  ? createBrowserClient(url!, anonKey!, {
      cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" },
    })
  : null;
