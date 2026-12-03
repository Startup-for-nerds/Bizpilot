// Supabase Edge Function: send-scheduled-reports
// Called every 5 minutes by pg_cron (see docs/EMAIL_SETUP.md). Needs three secrets, set with `supabase secrets set`:
//   RESEND_API_KEY   your Resend API key
//   CRON_SECRET      a long random string; the cron job sends it so strangers cannot trigger the function
//   REPORT_FROM      optional sender, e.g. "BizPilot Reports <reports@yourdomain.ph>"; defaults to Resend's test sender
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically. None of these ever reach the browser.
import { createClient } from "npm:@supabase/supabase-js@2";
import { runJob, type Mail } from "./deliver.ts";

const enc = new TextEncoder();
function sameSecret(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET") ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (req.method !== "POST" || secret.length < 16 || !sameSecret(given, secret)) return new Response("Unauthorized", { status: 401 });

  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return new Response(JSON.stringify({ error: "RESEND_API_KEY is not set" }), { status: 500 });
  const from = Deno.env.get("REPORT_FROM") ?? "BizPilot <onboarding@resend.dev>";

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const result = await runJob({
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, args ?? {});
      return { data, error: error ? { message: error.message } : null };
    },
    send: async (m: Mail) => {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": m.idempotencyKey },
          body: JSON.stringify({ from, to: m.to, subject: m.subject, html: m.html, text: m.text }),
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) return { ok: true };
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: `Resend ${res.status}: ${body?.message ?? "request failed"}` };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });
  // The result contains counts and error text only: no secrets, no email addresses.
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
});
