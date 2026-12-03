// Supabase Edge Function: open-shared-evaluation
// The public /share page sends the link secret and the PIN here. The database checks both (and counts wrong PINs);
// only then does this function hand out a 2-minute download address for the file. The storage bucket itself stays
// staff-only, so nobody can list or download evaluation files without going through this check (migration 023).
// Deploy with --no-verify-jwt: visitors are not signed in. Secrets: APP_URL / EXTRA_ALLOWED_ORIGINS (see _shared/README.md).
import { serve, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/auth.ts";
import { parseBody, z } from "../_shared/validate.ts";

const Body = z.object({ token: z.string().min(32).max(128), pin: z.string().regex(/^\d{6}$/) }).strict();

export const handler = serve({ name: "open-shared-evaluation" }, async (req) => {
  const { token, pin } = await parseBody(req, Body);
  // Pass the visitor's IP and browser on, so the evaluation access log records them rather than this function's.
  // They go in our own header names. Do NOT set "user-agent" here: Supabase rejects a secret key that arrives with a
  // browser user-agent ("Forbidden use of secret API key in browser"), which broke every PIN check.
  const db = serviceClient({
    "x-visitor-ip": (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64),
    "x-visitor-user-agent": (req.headers.get("user-agent") ?? "").slice(0, 300),
  });
  const { data, error } = await db.rpc("unlock_shared_evaluation", { p_token: token, p_pin: pin });
  if (error) throw error;
  const d = data as ({ status: string; file_path?: string | null } & Record<string, unknown>) | null;
  if (!d || d.status !== "ok") return json(req, { data: d }); // null (not usable), wrong_pin or locked: nothing secret in it

  const { file_path, ...rest } = d; // the storage path is never sent to the browser
  let file_url: string | null = null;
  if (file_path) {
    const { data: signed, error: e } = await db.storage.from("evaluations").createSignedUrl(file_path, 120);
    if (e) throw e;
    file_url = signed.signedUrl;
  }
  return json(req, { data: { ...rest, file_url } });
});

if (import.meta.main) Deno.serve(handler);
