-- BizPilot Phase 0.4 (step 1): report schedules, report history and notification preferences.
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-009.
--
-- What this adds
--   report_schedules          daily / weekly / monthly schedules: who gets which report, when, enabled or not
--   report_runs               report history: a frozen snapshot of every generated report (what was reported, for which period,
--                             whether it was emailed, failures and retry count)
--   notification_preferences  each member's own choices (receive scheduled reports, delivery failure alerts)
--   build_report_summary()    the numbers of one report (same definitions as the dashboard)
--   create_report_run()       "generate a report now" (manual); stores it in the history
--   compute_next_run()        when a schedule should run next (in the business's time zone)
--
-- NOT in this step: sending emails and the background scheduler (Phase 0.4 step 2) and PDF attachments (step 3).
-- Until then schedules are saved with their next run time, and reports can be generated manually.
--
-- Who can do what: every member of the business can read schedules and history. Owner, admin and manager can create,
-- change and delete schedules and generate reports; only owner and admin can delete history. Each person edits only
-- their own notification preferences. Scheduled runs will be written by a trusted server job (service role), never the browser.
------------------------------------------------------------------

create table if not exists public.report_schedules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  day_of_week smallint check (day_of_week between 1 and 7),      -- 1 = Monday ... 7 = Sunday (weekly)
  day_of_month smallint check (day_of_month between 1 and 31),   -- 31 = last day of the month (monthly)
  send_time time not null default '07:00',
  timezone text not null default 'Asia/Manila',
  recipients text[] not null default '{}',
  sections text[] not null default array['sales', 'expenses', 'profit', 'cash', 'receivables'],
  enabled boolean not null default true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  constraint report_schedules_weekly_day check (frequency <> 'weekly' or day_of_week is not null),
  constraint report_schedules_monthly_day check (frequency <> 'monthly' or day_of_month is not null),
  constraint report_schedules_max_recipients check (cardinality(recipients) <= 5),
  constraint report_schedules_sections check (sections <@ array['sales', 'expenses', 'profit', 'cash', 'receivables']::text[] and cardinality(sections) >= 1)
);
create index if not exists report_schedules_due_idx on public.report_schedules (next_run_at) where enabled;
create index if not exists report_schedules_business_idx on public.report_schedules (business_id);

-- Next run time, in the schedule's own time zone. Daily: next send_time. Weekly: next chosen weekday at send_time.
-- Monthly: chosen day (31 = last day; short months use their last day) at send_time.
create or replace function public.compute_next_run(p_freq text, p_dow int, p_dom int, p_time time, p_tz text, p_after timestamptz default now())
returns timestamptz
language plpgsql stable set search_path = public as $$
declare la timestamp; d date; cand timestamp; last_day int;
begin
  la := p_after at time zone p_tz;
  d := la::date;
  if p_freq = 'daily' then
    cand := d + p_time;
    if cand <= la then cand := cand + interval '1 day'; end if;
  elsif p_freq = 'weekly' then
    cand := (d + ((p_dow - extract(isodow from d)::int + 7) % 7)) + p_time;
    if cand <= la then cand := cand + interval '7 days'; end if;
  else
    last_day := extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int;
    cand := (date_trunc('month', d)::date + (least(p_dom, last_day) - 1)) + p_time;
    if cand <= la then
      d := (date_trunc('month', d) + interval '1 month')::date;
      last_day := extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int;
      cand := (d + (least(p_dom, last_day) - 1)) + p_time;
    end if;
  end if;
  return cand at time zone p_tz;
end $$;

-- Clean recipients, check them, and keep next_run_at in step with the schedule.
create or replace function public.report_schedules_prepare()
returns trigger language plpgsql set search_path = public as $$
declare r text; cleaned text[] := '{}';
begin
  foreach r in array coalesce(new.recipients, '{}') loop
    r := lower(btrim(r));
    if r = '' then continue; end if;
    if r !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(r) > 254 then
      raise exception 'Invalid email address: %', r using errcode = '22023';
    end if;
    if not (r = any(cleaned)) then cleaned := cleaned || r; end if;
  end loop;
  new.recipients := cleaned;
  new.name := btrim(new.name);
  perform now() at time zone new.timezone;  -- raises an error for an unknown time zone

  if tg_op = 'INSERT'
     or new.frequency is distinct from old.frequency or new.day_of_week is distinct from old.day_of_week
     or new.day_of_month is distinct from old.day_of_month or new.send_time is distinct from old.send_time
     or new.timezone is distinct from old.timezone or new.enabled is distinct from old.enabled then
    new.next_run_at := case when new.enabled
      then public.compute_next_run(new.frequency, new.day_of_week, new.day_of_month, new.send_time, new.timezone, now()) end;
  end if;
  return new;
end $$;

drop trigger if exists report_schedules_prepare on public.report_schedules;
create trigger report_schedules_prepare before insert or update on public.report_schedules
  for each row execute function public.report_schedules_prepare();
drop trigger if exists report_schedules_updated_at on public.report_schedules;
create trigger report_schedules_updated_at before update on public.report_schedules
  for each row execute function public.set_updated_at();
drop trigger if exists report_schedules_no_move on public.report_schedules;
create trigger report_schedules_no_move before update on public.report_schedules
  for each row execute function public.prevent_business_change();

------------------------------------------------------------------
create table if not exists public.report_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  schedule_id uuid,
  schedule_name text,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'custom')),
  period_from date not null,
  period_to date not null,
  trigger text not null default 'manual' check (trigger in ('manual', 'scheduled')),
  status text not null default 'generated' check (status in ('generated', 'sending', 'sent', 'failed', 'skipped')),
  summary jsonb not null,
  sections text[] not null default array['sales', 'expenses', 'profit', 'cash', 'receivables'],
  recipients text[] not null default '{}',
  attempts int not null default 0,
  last_error text,
  sent_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint report_runs_period check (period_to >= period_from),
  foreign key (business_id, schedule_id) references public.report_schedules (business_id, id) on delete set null (schedule_id)
);
create index if not exists report_runs_business_idx on public.report_runs (business_id, created_at desc);
-- A scheduled report can exist only once per schedule and period, so retries or double-fired jobs cannot send it twice.
create unique index if not exists report_runs_scheduled_once on public.report_runs (schedule_id, period_from, period_to) where trigger = 'scheduled';

------------------------------------------------------------------
create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email_reports boolean not null default true,            -- receive scheduled reports when my login email is a recipient
  delivery_failure_alerts boolean not null default true,  -- be told when a scheduled report could not be delivered
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);
drop trigger if exists notification_preferences_updated_at on public.notification_preferences;
create trigger notification_preferences_updated_at before update on public.notification_preferences
  for each row execute function public.set_updated_at();

------------------------------------------------------------------
-- Row level security
alter table public.report_schedules enable row level security;
alter table public.report_runs enable row level security;
alter table public.notification_preferences enable row level security;

drop policy if exists "Members read schedules" on public.report_schedules;
create policy "Members read schedules" on public.report_schedules for select using (public.is_business_member(business_id));
drop policy if exists "Managers create schedules" on public.report_schedules;
create policy "Managers create schedules" on public.report_schedules for insert
  with check (public.has_business_role(business_id, array['owner', 'admin', 'manager']) and created_by = auth.uid());
drop policy if exists "Managers update schedules" on public.report_schedules;
create policy "Managers update schedules" on public.report_schedules for update
  using (public.has_business_role(business_id, array['owner', 'admin', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'admin', 'manager']));
drop policy if exists "Managers delete schedules" on public.report_schedules;
create policy "Managers delete schedules" on public.report_schedules for delete
  using (public.has_business_role(business_id, array['owner', 'admin', 'manager']));

drop policy if exists "Members read report history" on public.report_runs;
create policy "Members read report history" on public.report_runs for select using (public.is_business_member(business_id));
drop policy if exists "Managers add manual reports" on public.report_runs;
create policy "Managers add manual reports" on public.report_runs for insert
  with check (public.has_business_role(business_id, array['owner', 'admin', 'manager'])
              and trigger = 'manual' and status = 'generated' and created_by = auth.uid() and schedule_id is null);
drop policy if exists "Admins delete report history" on public.report_runs;
create policy "Admins delete report history" on public.report_runs for delete
  using (public.has_business_role(business_id, array['owner', 'admin']));
-- No update policy: history is a record. Only the trusted server job (service role) changes delivery status.

drop policy if exists "Own notification preferences" on public.notification_preferences;
create policy "Own notification preferences" on public.notification_preferences for all
  using (user_id = auth.uid() and public.is_business_member(business_id))
  with check (user_id = auth.uid() and public.is_business_member(business_id) and created_by = auth.uid());

------------------------------------------------------------------
-- The numbers of one report: the dashboard's definitions, plus the previous period of the same length for comparison.
create or replace function public.build_report_summary(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable set search_path = public as $$
declare cur jsonb; prv jsonb; n int;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 366 then raise exception 'A report can cover at most one year'; end if;
  cur := public.dashboard_summary(p_business_id, p_from, p_to);   -- also checks membership
  n := p_to - p_from + 1;
  prv := public.dashboard_summary(p_business_id, p_from - n, p_from - 1);
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'sales', cur->'sales', 'cash_received', cur->'cash_received', 'outstanding', cur->'outstanding',
    'expenses', cur->'expenses', 'gross_profit', cur->'gross_profit', 'net_profit', cur->'net_profit',
    'top_items', cur->'top_items', 'top_expense_categories', cur->'top_expense_categories',
    'previous', jsonb_build_object('from', p_from - n, 'to', p_from - 1,
      'sales', prv->'sales'->'total', 'expenses', prv->'expenses'->'total', 'net_profit', prv->'net_profit', 'cash_received', prv->'cash_received'));
end $$;

-- Generate a report now and keep it in the history. Runs with the caller's permissions (managers and above).
create or replace function public.create_report_run(p_business_id uuid, p_frequency text, p_from date, p_to date, p_sections text[] default null)
returns uuid
language plpgsql set search_path = public as $$
declare new_id uuid; s jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_frequency not in ('daily', 'weekly', 'monthly', 'custom') then raise exception 'Invalid report type'; end if;
  s := public.build_report_summary(p_business_id, p_from, p_to);
  insert into public.report_runs (business_id, frequency, period_from, period_to, trigger, status, summary, sections, created_by)
  values (p_business_id, p_frequency, p_from, p_to, 'manual', 'generated', s,
          coalesce(p_sections, array['sales', 'expenses', 'profit', 'cash', 'receivables']), auth.uid())
  returning id into new_id;
  return new_id;
end $$;

revoke all on function public.build_report_summary(uuid, date, date) from public, anon;
revoke all on function public.create_report_run(uuid, text, date, date, text[]) from public, anon;
revoke all on function public.compute_next_run(text, int, int, time, text, timestamptz) from public, anon;
grant execute on function public.build_report_summary(uuid, date, date) to authenticated;
grant execute on function public.create_report_run(uuid, text, date, date, text[]) to authenticated;
grant execute on function public.compute_next_run(text, int, int, time, text, timestamptz) to authenticated;
