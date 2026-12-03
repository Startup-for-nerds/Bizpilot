-- BizPilot Phase 0.4 (step 2): server-side pieces for scheduled email delivery.
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-010.
--
-- These functions are called ONLY by the trusted background job (the Edge Function `send-scheduled-reports`, which uses the
-- service-role key). They are not executable by signed-in users, anonymous visitors, or the browser.
--
--   enqueue_due_reports()      for every enabled schedule whose time has come: freeze the report numbers into report_runs
--                              (status 'sending') and move the schedule to its next time. Safe to call repeatedly: the same
--                              schedule and period can only produce one report, so a double-fired job cannot send twice.
--   claim_report_runs(n)       hand out reports waiting to be emailed (new ones and retries) and "lease" them for 10 minutes,
--                              so two job runs never email the same report, and a crashed run is retried automatically.
--   finish_report_run(id,ok,err)  record the result. Failure: retry after 5, then 30, then 120 minutes; after 3 failed
--                              attempts the report is marked 'failed'.
--   report_failure_alert_targets(id)  owners/admins to warn about a failed report (respecting their preference).
-- Rules built in: members who switched off "Email me scheduled reports" are removed from the recipients; a business can have at most
-- 50 scheduled reports per 24 hours; a schedule whose creator is no longer a member of the business is not sent (marked failed).
-- If the job was down for a while, the missed slot is sent once and the schedule moves to its next future time (no flood).
------------------------------------------------------------------
alter table public.report_schedules alter column send_time set default '09:00';
alter table public.report_runs add column if not exists next_attempt_at timestamptz;
create index if not exists report_runs_due_idx on public.report_runs (next_attempt_at) where status = 'sending';

create or replace function public.enqueue_due_reports(p_max int default 50)
returns int
language plpgsql security definer set search_path = public as $$
declare
  s record; l date; pf date; pt date; recips text[]; sm jsonb; n int := 0;
  v_status text; v_err text; recent int;
begin
  for s in
    select * from report_schedules
    where enabled and next_run_at is not null and next_run_at <= now()
    order by next_run_at limit p_max for update skip locked
  loop
    -- period: the last completed day / Monday-Sunday week / calendar month before the scheduled local date
    l := (s.next_run_at at time zone s.timezone)::date;
    if s.frequency = 'daily' then pf := l - 1; pt := l - 1;
    elsif s.frequency = 'weekly' then pf := date_trunc('week', l::timestamp)::date - 7; pt := pf + 6;
    else pf := (date_trunc('month', l::timestamp) - interval '1 month')::date; pt := date_trunc('month', l::timestamp)::date - 1;
    end if;

    -- recipients, minus members who switched off email reports
    recips := coalesce(array(
      select r from unnest(s.recipients) r
      where not exists (
        select 1 from auth.users u
        join business_members bm on bm.user_id = u.id and bm.business_id = s.business_id
        join notification_preferences np on np.business_id = bm.business_id and np.user_id = u.id
        where lower(u.email) = r and np.email_reports = false)), '{}');

    v_status := 'sending'; v_err := null; sm := '{}'::jsonb;
    begin
      -- build the numbers as the person who created the schedule (they must still belong to the business)
      perform set_config('request.jwt.claims', json_build_object('sub', s.created_by, 'role', 'authenticated')::text, true);
      sm := build_report_summary(s.business_id, pf, pt);
    exception when others then
      v_status := 'failed'; v_err := 'Could not build the report: ' || sqlerrm;
    end;

    select count(*) into recent from report_runs
      where business_id = s.business_id and trigger = 'scheduled' and created_at > now() - interval '24 hours';
    if v_status = 'sending' and cardinality(recips) = 0 then
      v_status := 'skipped'; v_err := 'Nobody to email: no recipients, or all of them switched off email reports.';
    elsif v_status = 'sending' and recent >= 50 then
      v_status := 'skipped'; v_err := 'Daily limit of 50 scheduled reports per business reached.';
    end if;

    insert into report_runs (business_id, schedule_id, schedule_name, frequency, period_from, period_to, trigger, status,
                             summary, sections, recipients, attempts, last_error, next_attempt_at)
    values (s.business_id, s.id, s.name, s.frequency, pf, pt, 'scheduled', v_status, sm, s.sections, recips, 0, v_err,
            case when v_status = 'sending' then now() end)
    on conflict (schedule_id, period_from, period_to) where trigger = 'scheduled' do nothing;

    update report_schedules
       set last_run_at = now(),
           next_run_at = compute_next_run(s.frequency, s.day_of_week, s.day_of_month, s.send_time, s.timezone, greatest(now(), s.next_run_at))
     where id = s.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.claim_report_runs(p_limit int default 20)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  with due as (
    select id from report_runs where status = 'sending' and next_attempt_at <= now()
    order by next_attempt_at limit p_limit for update skip locked),
  leased as (
    update report_runs r set next_attempt_at = now() + interval '10 minutes'
    from due where r.id = due.id returning r.*)
  select coalesce(jsonb_agg(jsonb_build_object(
           'run_id', l.id, 'business_id', l.business_id, 'business_name', b.name, 'schedule_name', l.schedule_name,
           'frequency', l.frequency, 'period_from', l.period_from, 'period_to', l.period_to, 'recipients', l.recipients,
           'sections', l.sections, 'attempts', l.attempts, 'summary', l.summary) order by l.created_at), '[]'::jsonb)
  into res from leased l join businesses b on b.id = l.business_id;
  return res;
end $$;

create or replace function public.finish_report_run(p_run_id uuid, p_ok boolean, p_error text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare a int; st text;
begin
  select attempts into a from report_runs where id = p_run_id and status = 'sending' for update;
  if not found then return 'ignored'; end if;
  a := a + 1;
  if p_ok then
    update report_runs set status = 'sent', sent_at = now(), attempts = a, last_error = null, next_attempt_at = null where id = p_run_id;
    return 'sent';
  elsif a >= 3 then
    update report_runs set status = 'failed', attempts = a, last_error = left(coalesce(p_error, 'Unknown error'), 500), next_attempt_at = null where id = p_run_id;
    return 'failed';
  else
    update report_runs set status = 'sending', attempts = a, last_error = left(coalesce(p_error, 'Unknown error'), 500),
           next_attempt_at = now() + (array[5, 30, 120])[a] * interval '1 minute' where id = p_run_id;
    return 'retry';
  end if;
end $$;

create or replace function public.report_failure_alert_targets(p_run_id uuid)
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct lower(u.email)), '{}')
  from report_runs r
  join business_members bm on bm.business_id = r.business_id and bm.role in ('owner', 'admin')
  join auth.users u on u.id = bm.user_id
  left join notification_preferences np on np.business_id = bm.business_id and np.user_id = bm.user_id
  where r.id = p_run_id and u.email is not null and coalesce(np.delivery_failure_alerts, true);
$$;

revoke all on function public.enqueue_due_reports(int) from public, anon, authenticated;
revoke all on function public.claim_report_runs(int) from public, anon, authenticated;
revoke all on function public.finish_report_run(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.report_failure_alert_targets(uuid) from public, anon, authenticated;
grant execute on function public.enqueue_due_reports(int) to service_role;
grant execute on function public.claim_report_runs(int) to service_role;
grant execute on function public.finish_report_run(uuid, boolean, text) to service_role;
grant execute on function public.report_failure_alert_targets(uuid) to service_role;
