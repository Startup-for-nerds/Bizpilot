# Phase 0.4: Automated Reporting: plan and status

Goal (master prompt): reduce manual reporting work with daily, weekly and monthly summaries, scheduled email delivery, custom
schedules, report history, downloadable PDF attachments and notification preferences. Scheduled work must not depend on a
browser being open; scheduled tasks and email credentials must be secured; failed deliveries are retried; users can turn
schedules on and off and change them.

## Steps
| Step | What | Status |
|---|---|---|
| 1 | Data model (migration 010), schedule screens, report history, "generate now", notification preferences | **Done** (this delivery) |
| 2 | Email delivery on schedule: background job, email service, retries, failure handling | **Built, setup paused by the owner (resume later)**;  (migration 011, Edge Function, docs/EMAIL_SETUP.md). Real delivery tested only with mocks; needs your Resend setup |
| 3 | PDF attachments and PDF download from history | Not started |

## Step 1 (built)
- `report_schedules`: name, daily/weekly/monthly, weekday or day of month (31 = last day), send time, Philippine time zone,
  up to 5 recipient emails (validated, lower-cased, de-duplicated), sections to include, on/off, `next_run_at`, `last_run_at`.
- `report_runs` (history): a frozen snapshot of the numbers (so an old report never changes), period, status
  (`generated`, `sending`, `sent`, `failed`, `skipped`), attempts, last error, who/what created it. A partial unique index allows
  one scheduled report per schedule and period, so a retry or a double-fired job can never produce a second copy.
- `notification_preferences`: per person and business: receive scheduled reports, delivery-failure alerts.
- `build_report_summary()`, `create_report_run()`, `compute_next_run()` (database functions; same money definitions as the dashboard).
- Security: row level security on all three tables. Everyone in the business reads schedules and history; owner/admin/manager
  create and change schedules and generate reports; only owner/admin delete history; scheduled runs will be written only by the trusted
  server job; each person edits only their own preferences. Tested on a scratch Postgres with owner, manager, staff and an outsider.
- A schedule's period: daily = previous day, weekly = previous Monday to Sunday, monthly = previous calendar month.

## Step 2 (original design)
- **Scheduler:** a Supabase scheduled job (pg_cron) calls an Edge Function every 15 minutes. It never depends on a browser.
- **Function:** with the service-role key (stored only as an Edge Function secret, never in the frontend or the repository) it takes due
  schedules (`enabled` and `next_run_at <= now()`), locking rows so two runs cannot take the same schedule, computes the period,
  inserts the `report_runs` row (the unique index prevents duplicates), builds the email from the stored snapshot, sends it, then marks
  `sent` and moves `next_run_at` forward.
- **Failures and retries:** on error, `attempts + 1` and `last_error` are stored; retries after about 5, 30 and 120 minutes; after the
  third failure the run is `failed` and the owner/admins who kept "delivery failure alerts" on are told.
- **Abuse limits:** at most 5 recipients per schedule, manager+ only, and a daily send cap per business.
- **Privacy:** reports contain financial data and go only to the addresses a manager typed; members who switched off "Email me
  scheduled reports" are skipped if their login email is a recipient.

## Decisions (made by the project owner)
- **Email service:** Resend.
- **Domain / sender:** the owner has no domain yet, so step 2 is built to run in Resend's test mode (only the Resend account's own email address can receive). A domain and `REPORT_FROM` are needed before emailing other people (docs/EMAIL_SETUP.md section 9).
- **Send time:** default 9:00 AM Philippine time, changeable per schedule.

## Step 2 (built)
- Migration 011: `enqueue_due_reports`, `claim_report_runs`, `finish_report_run`, `report_failure_alert_targets` (service role only), `next_attempt_at` on `report_runs`, default send time 09:00.
- Edge Function `supabase/functions/send-scheduled-reports` (`render.ts` email layout with HTML escaping, `deliver.ts` job logic with injected dependencies, `index.ts` wiring: secret check, Resend call with idempotency key, 15 s timeout).
- Tested: database logic on a scratch Postgres (periods for daily/weekly/monthly, recipient filtering by preference, duplicate protection, leases, retry backoff 5/30/120 min, failure after 3 attempts, alert targets, no access for signed-in/anonymous users); job logic with 17 automated checks (`npx tsx supabase/functions/send-scheduled-reports/deliver.test.mts`).
- NOT tested: the real Resend call, the deployed function and pg_cron (these need your accounts; see the test steps in docs/EMAIL_SETUP.md).

## Step 3 (design, not built)
PDF of each report generated on the server (so it can be attached to the email) and downloadable from the history; the same layout as the on-screen report.
