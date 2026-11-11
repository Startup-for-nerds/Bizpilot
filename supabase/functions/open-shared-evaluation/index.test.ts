// Run: deno test --node-modules-dir=none --allow-env --allow-net supabase/functions/open-shared-evaluation/
import { ok as assert, strictEqual as assertEquals } from "node:assert";

Deno.env.set("APP_URL", "https://bizpilot.example");
Deno.env.set("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-key");
console.error = () => {}; // expected security logs

// Fake Supabase: the PIN check answers by PIN; signing returns a fixed address. Records what was called.
const calls: string[] = [];
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  calls.push(url);
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  if (url.includes("/rpc/unlock_shared_evaluation")) {
    const { p_pin } = JSON.parse(String(init?.body ?? (input as Request).body));
    if (p_pin === "123456") return reply({ status: "ok", title: "Eval", file_name: "a.pdf", file_path: "biz/e1/secret.pdf" });
    if (p_pin === "000000") return reply({ status: "wrong_pin", attempts_left: 4 });
    return reply(null);
  }
  if (url.includes("/storage/v1/object/sign/evaluations/biz/e1/secret.pdf")) return reply({ signedURL: "/object/sign/evaluations/biz/e1/secret.pdf?token=t" });
  return new Response("unexpected " + url, { status: 500 });
}) as typeof fetch;

const { handler } = await import("./index.ts");
const token = "a".repeat(64);
const post = (body: unknown, origin = "https://bizpilot.example") =>
  handler(new Request("https://fn.example/open-shared-evaluation", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));

Deno.test("right PIN: evaluation plus a signed file address, never the storage path", async () => {
  const res = await post({ token, pin: "123456" });
  assertEquals(res.status, 200);
  const { data } = await res.json();
  assertEquals(data.status, "ok");
  assert(String(data.file_url).includes("token=t"));
  assertEquals("file_path" in data, false);
});

Deno.test("wrong PIN and unusable links pass through without signing anything", async () => {
  calls.length = 0;
  assertEquals((await (await post({ token, pin: "000000" })).json()).data.status, "wrong_pin");
  assertEquals((await (await post({ token, pin: "999999" })).json()).data, null);
  assertEquals(calls.some((c) => c.includes("/storage/")), false);
});

Deno.test("bad input and other websites are refused before the database is asked", async () => {
  calls.length = 0;
  assertEquals((await post({ token, pin: "12345" })).status, 400);
  assertEquals((await post({ token: "short", pin: "123456" })).status, 400);
  assertEquals((await post({ token, pin: "123456", extra: 1 })).status, 400);
  assertEquals((await post({ token, pin: "123456" }, "https://evil.example")).status, 403);
  assertEquals(calls.length, 0);
});
