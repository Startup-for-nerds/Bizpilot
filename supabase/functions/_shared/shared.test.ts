// Tests for the shared Edge Function helpers. Run: deno test --allow-env --allow-net supabase/functions/_shared/
import { ok as assert, strictEqual as assertEquals } from "node:assert";
import { corsHeaders, handlePreflight } from "./cors.ts";
import { HttpError, serve } from "./http.ts";
import { fields, parseBody, z } from "./validate.ts";
import { redact } from "./log.ts";
import { requireUser, sameSecret } from "./auth.ts";

Deno.env.set("APP_URL", "https://bizpilot.example");
Deno.env.set("EXTRA_ALLOWED_ORIGINS", "http://localhost:3000, https://preview.example/");
Deno.env.set("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
Deno.env.set("SUPABASE_ANON_KEY", "test");

const req = (method: string, origin?: string, body?: string, type = "application/json") =>
  new Request("https://fn.example/x", { method, headers: { ...(origin ? { origin } : {}), ...(body !== undefined ? { "content-type": type } : {}) }, body });

// Silence expected security logs during tests.
console.error = () => {};

Deno.test("CORS allows only listed origins, never *", () => {
  assertEquals(corsHeaders(req("POST", "https://bizpilot.example"))["Access-Control-Allow-Origin"], "https://bizpilot.example");
  assertEquals(corsHeaders(req("POST", "http://localhost:3000"))["Access-Control-Allow-Origin"], "http://localhost:3000");
  assertEquals(corsHeaders(req("POST", "https://preview.example"))["Access-Control-Allow-Origin"], "https://preview.example");
  assertEquals(corsHeaders(req("POST", "https://evil.example"))["Access-Control-Allow-Origin"], undefined);
  assertEquals(corsHeaders(req("POST"))["Access-Control-Allow-Origin"], undefined);
});

Deno.test("preflight: 204 for ours, 403 for others", () => {
  assertEquals(handlePreflight(req("OPTIONS", "https://bizpilot.example"))?.status, 204);
  assertEquals(handlePreflight(req("OPTIONS", "https://evil.example"))?.status, 403);
  assertEquals(handlePreflight(req("POST", "https://bizpilot.example")), null);
});

const handler = serve({ name: "test" }, async (r) => {
  const body = await parseBody(r, z.object({ business_id: fields.uuid, amount: fields.money }).strict());
  if (body.amount === 13) throw new HttpError(403, "role_not_allowed", "You do not have permission to do that.");
  if (body.amount === 99) throw new Error("db password=hunter2 leaked in message");
  return new Response(JSON.stringify({ ok: true }));
});
const good = JSON.stringify({ business_id: crypto.randomUUID(), amount: 12.5 });

Deno.test("serve: method, origin and error handling", async () => {
  assertEquals((await handler(req("GET", "https://bizpilot.example"))).status, 405);
  assertEquals((await handler(req("POST", "https://evil.example", good))).status, 403);
  assertEquals((await handler(req("POST", "https://bizpilot.example", good))).status, 200);
  assertEquals((await handler(req("POST", undefined, good))).status, 200); // server-to-server (no Origin)
  const denied = await handler(req("POST", "https://bizpilot.example", JSON.stringify({ business_id: crypto.randomUUID(), amount: 13 })));
  assertEquals(denied.status, 403);
  const crash = await handler(req("POST", "https://bizpilot.example", JSON.stringify({ business_id: crypto.randomUUID(), amount: 99 })));
  assertEquals(crash.status, 500);
  const text = await crash.text();
  assert(!text.includes("hunter2") && !text.includes("password"), "internal error details must not reach the caller");
});

Deno.test("parseBody rejects bad input", async () => {
  const p = (body: string, type?: string) => handler(req("POST", "https://bizpilot.example", body, type));
  assertEquals((await p(good, "text/plain")).status, 415);
  assertEquals((await p("{not json")).status, 400);
  assertEquals((await p(JSON.stringify({ business_id: "x", amount: 1 }))).status, 400);
  assertEquals((await p(JSON.stringify({ business_id: crypto.randomUUID(), amount: 1, is_admin: true }))).status, 400); // unknown field
  assertEquals((await p(JSON.stringify({ business_id: crypto.randomUUID(), amount: -5 }))).status, 400);
  assertEquals((await p(JSON.stringify({ business_id: crypto.randomUUID(), amount: 1.005 }))).status, 400);
  assertEquals((await p(JSON.stringify({ business_id: crypto.randomUUID(), amount: 0.07 }))).status, 200);
  assertEquals((await p(JSON.stringify({ business_id: crypto.randomUUID(), amount: 1, pad: "x".repeat(70_000) }))).status, 413);
});

Deno.test("logs never contain secrets", () => {
  const out = JSON.stringify(redact({ Authorization: "Bearer abc", nested: { api_key: "k", password: "p", ok: "fine" }, long: "y".repeat(500) }));
  assert(!out.includes("Bearer abc") && !out.includes('"k"') && !out.includes('"p"'));
  assert(out.includes("fine") && out.includes("[redacted]"));
  assert(!out.includes("y".repeat(301)));
});

Deno.test("requireUser rejects a missing token without calling Supabase", async () => {
  try {
    await requireUser(new Request("https://fn.example/x", { method: "POST" }));
    throw new Error("should have thrown");
  } catch (e) {
    assert(e instanceof HttpError && e.status === 401);
  }
});

Deno.test("sameSecret", () => {
  assert(sameSecret("a-long-secret-value", "a-long-secret-value"));
  assert(!sameSecret("a-long-secret-value", "a-long-secret-valuf"));
  assert(!sameSecret("short", "shorter"));
});
