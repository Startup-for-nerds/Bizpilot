// Who is calling? (Security.md §1, §9)
// Edge Functions act AS THE SIGNED-IN USER: the Supabase client carries the caller's token, so every query
// still goes through row-level security. The service role is only for jobs with no user (webhooks, cron).
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

export type Role = "owner" | "admin" | "manager" | "staff";

/** Verifies the caller's token with Supabase and returns the user plus a client that acts as them. */
export async function requireUser(req: Request): Promise<{ user: User; db: SupabaseClient; token: string }> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new HttpError(401, "not_signed_in", "Please sign in again.");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // getUser() checks the token with Supabase Auth; never trust a user id sent in the request body.
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "not_signed_in", "Please sign in again.");
  return { user: data.user, db, token };
}

/** Confirms the user belongs to the business (and has one of the roles, if given). Returns their role. */
export async function requireMember(db: SupabaseClient, userId: string, businessId: string, roles?: Role[]): Promise<Role> {
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) throw new HttpError(400, "bad_request", "Invalid business.");
  const { data, error } = await db
    .from("business_members")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) throw new HttpError(403, "not_a_member", "You do not have access to this business.");
  const role = data.role as Role;
  if (roles && !roles.includes(role)) throw new HttpError(403, "role_not_allowed", "You do not have permission to do that.");
  return role;
}

/** Service-role client for webhooks and scheduled jobs ONLY. Always filter by business_id yourself. */
export function serviceClient(headers: Record<string, string> = {}): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    global: { headers },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Constant-time comparison for shared secrets (cron secrets, webhook tokens). */
export function sameSecret(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
