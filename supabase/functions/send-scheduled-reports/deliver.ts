// The delivery job: enqueue due reports, email them, record results. All outside effects are injected, so it can be tested without a network.
import { renderFailureAlert, renderReport, type RunPayload } from "./render.ts";

export type Mail = { to: string[]; subject: string; html: string; text: string; idempotencyKey: string };
export type Deps = {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  send: (mail: Mail) => Promise<{ ok: boolean; error?: string }>;
};
export type JobResult = { enqueued: number; claimed: number; sent: number; retrying: number; failed: number; alerts: number; errors: string[] };

export async function runJob(deps: Deps, batch = 20): Promise<JobResult> {
  const out: JobResult = { enqueued: 0, claimed: 0, sent: 0, retrying: 0, failed: 0, alerts: 0, errors: [] };

  const enq = await deps.rpc("enqueue_due_reports");
  if (enq.error) { out.errors.push(`enqueue: ${enq.error.message}`); return out; }
  out.enqueued = Number(enq.data ?? 0);

  const claim = await deps.rpc("claim_report_runs", { p_limit: batch });
  if (claim.error) { out.errors.push(`claim: ${claim.error.message}`); return out; }
  const runs = (claim.data ?? []) as RunPayload[];
  out.claimed = runs.length;

  for (const run of runs) {
    let ok = false, error = "";
    try {
      const mail = renderReport(run);
      const res = await deps.send({ to: run.recipients, ...mail, idempotencyKey: `report-${run.run_id}-${run.attempts}` });
      ok = res.ok; error = res.error ?? "";
    } catch (e) { error = e instanceof Error ? e.message : String(e); }

    const fin = await deps.rpc("finish_report_run", { p_run_id: run.run_id, p_ok: ok, p_error: ok ? null : error });
    if (fin.error) { out.errors.push(`finish ${run.run_id}: ${fin.error.message}`); continue; }
    if (fin.data === "sent") out.sent++;
    else if (fin.data === "retry") out.retrying++;
    else if (fin.data === "failed") {
      out.failed++;
      // best effort: tell owners/admins who asked to be told
      const t = await deps.rpc("report_failure_alert_targets", { p_run_id: run.run_id });
      const targets = ((t.data ?? []) as string[]).filter(Boolean);
      if (targets.length) {
        try {
          const res = await deps.send({ to: targets, ...renderFailureAlert(run, error), idempotencyKey: `alert-${run.run_id}` });
          if (res.ok) out.alerts++; else out.errors.push(`alert ${run.run_id}: ${res.error}`);
        } catch (e) { out.errors.push(`alert ${run.run_id}: ${e instanceof Error ? e.message : String(e)}`); }
      }
    }
  }
  return out;
}
