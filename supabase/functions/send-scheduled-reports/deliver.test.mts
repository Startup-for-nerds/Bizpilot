// Run with: npx tsx supabase/functions/send-scheduled-reports/deliver.test.mts
import { runJob, type Deps, type Mail } from "./deliver.ts";
import { esc, renderReport, type RunPayload } from "./render.ts";

const run = (over: Partial<RunPayload> = {}): RunPayload => ({
  run_id: "r1", business_id: "b1", business_name: "Dela Cruz <Bakery> & Sons", schedule_name: 'Mon "owner"', frequency: "weekly",
  period_from: "2026-11-02", period_to: "2026-11-08", recipients: ["owner@example.com"], sections: ["sales", "expenses", "profit", "cash", "receivables"], attempts: 0,
  summary: { sales: { total: 12345.5, count: 4 }, expenses: { total: 2000, count: 2 }, cash_received: 9000, outstanding: { total: 3345.5, count: 1 },
    gross_profit: { cogs: 4000, profit: 8345.5, coverage_pct: 80 }, net_profit: 6345.5,
    top_items: [{ name: "<script>alert(1)</script>", revenue: 500, quantity: 2 }], top_expense_categories: [{ name: "Rent", total: 1500 }],
    previous: { sales: 10000, expenses: 2500, net_profit: 5000, cash_received: 9000 } }, ...over });

let failures = 0;
const check = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

function harness(runs: RunPayload[], sendResult: (m: Mail, n: number) => { ok: boolean; error?: string } | "throw", finishAnswers: string[], alertTargets: string[] = ["admin@example.com"]) {
  const sent: Mail[] = []; const finished: unknown[][] = []; let n = 0, fi = 0;
  const deps: Deps = {
    rpc: async (fn, args) => {
      if (fn === "enqueue_due_reports") return { data: runs.length, error: null };
      if (fn === "claim_report_runs") return { data: runs, error: null };
      if (fn === "finish_report_run") { finished.push([args?.p_ok, args?.p_error]); return { data: finishAnswers[fi++], error: null }; }
      if (fn === "report_failure_alert_targets") return { data: alertTargets, error: null };
      return { data: null, error: { message: "unknown " + fn } };
    },
    send: async (m) => { sent.push(m); const r = sendResult(m, n++); if (r === "throw") throw new Error("network down"); return r; },
  };
  return { deps, sent, finished };
}

// rendering
const mail = renderReport(run());
check("subject has business and period", mail.subject.includes("Weekly report") && mail.subject.includes("Nov"));
check("HTML escapes business name", !mail.html.includes("<Bakery>") && mail.html.includes("&lt;Bakery&gt;"));
check("HTML escapes item names (no script injection)", !mail.html.includes("<script>") && mail.html.includes("&lt;script&gt;"));
check("amounts formatted as pesos", mail.html.includes("₱12,345.50") && mail.text.includes("₱12,345.50"));
check("shows comparison with previous period", mail.html.includes("+23.5% vs previous period"));
check("cost-price warning shown when coverage < 100%", mail.html.includes("Only 80% of product sales"));
check("sections respected", !renderReport(run({ sections: ["sales"] })).html.includes("Expenses"));
check("esc handles null", esc(null) === "");

// success
{ const h = harness([run()], () => ({ ok: true }), ["sent"]);
  const r = await runJob(h.deps);
  check("success: sent once and recorded", r.sent === 1 && h.sent.length === 1 && h.finished[0][0] === true);
  check("success: recipients passed through", h.sent[0].to[0] === "owner@example.com");
  check("success: idempotency key includes attempt", h.sent[0].idempotencyKey === "report-r1-0"); }
// failure with retry
{ const h = harness([run({ attempts: 1 })], () => ({ ok: false, error: "Resend 500: boom" }), ["retry"]);
  const r = await runJob(h.deps);
  check("failure: counted as retrying, error recorded, no alert", r.retrying === 1 && r.alerts === 0 && h.finished[0][1] === "Resend 500: boom" && h.sent.length === 1); }
// thrown network error, then final failure sends alert
{ const h = harness([run({ attempts: 2 })], (_m, n) => (n === 0 ? "throw" : { ok: true }), ["failed"]);
  const r = await runJob(h.deps);
  check("final failure: marked failed and owners alerted", r.failed === 1 && r.alerts === 1 && h.sent[1].to[0] === "admin@example.com" && h.sent[1].subject.includes("could not be delivered"));
  check("a thrown error does not crash the job", h.finished[0][1] === "network down"); }
// alert failing does not break the job
{ const h = harness([run({ attempts: 2 }), run({ run_id: "r2" })], (_m, n) => (n === 1 ? { ok: false, error: "alert failed" } : { ok: true }), ["failed", "sent"]);
  const r = await runJob(h.deps);
  check("a failed alert is reported but later reports still go out", r.failed === 1 && r.sent === 1 && r.errors.length === 1); }
// database errors
{ const deps: Deps = { rpc: async () => ({ data: null, error: { message: "db down" } }), send: async () => ({ ok: true }) };
  const r = await runJob(deps); check("database error stops the job cleanly and is reported", r.claimed === 0 && r.errors[0].startsWith("enqueue")); }
// nothing to do
{ const h = harness([], () => ({ ok: true }), []); const r = await runJob(h.deps); check("nothing due: nothing sent", r.sent === 0 && h.sent.length === 0); }

console.log(failures === 0 ? "\nAll checks passed" : `\n${failures} check(s) FAILED`);
if (failures) process.exit(1);
