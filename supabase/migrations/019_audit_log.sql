-- BizPilot migration 019 — Security foundation: audit log (Security.md §8).
-- Run AFTER 018. Supabase SQL Editor. Safe to re-run.
--
-- What it records, automatically (database triggers, so no screen or tool can skip it):
--   * deleted sales, expenses, purchases and employees (with a copy of the deleted row, so it can be checked later)
--   * team changes: member added, role changed, member removed
--   * employee status changes (active / on leave / resigned / terminated) and commission-rate changes (pay information)
--   * business changes: modules switched on/off, business renamed
--   * stock adjustments: stock counts and damaged/lost stock
--   * app events sent through log_audit_event() (e.g. report and PDF exports)
-- Who can see it: owners and admins of that business only. Nobody can edit or delete entries (append-only).
-- When a whole business is deleted, the cascade of deletes is not logged (the business is gone).
-- Retention: purge_audit_log() removes entries older than 1 year; schedule it later (Security.md §8).

------------------------------------------------------------------
-- 1. Table
------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  -- No foreign key on purpose: deleting a business must never be blocked by its own audit entries.
  business_id uuid not null,
  actor_id uuid,                       -- signed-in user (null for scheduled jobs / service tasks)
  action text not null check (length(action) between 3 and 60),
  target_table text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) <= 16384)
);

create index if not exists audit_log_business_time on public.audit_log (business_id, occurred_at desc);
create index if not exists audit_log_old on public.audit_log (occurred_at);

alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;

drop policy if exists "Owners and admins can read the audit log" on public.audit_log;
create policy "Owners and admins can read the audit log" on public.audit_log
  for select using (public.has_business_role(business_id, array['owner','admin']));
-- No insert/update/delete policies: entries are only written by the security-definer functions below.

revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

------------------------------------------------------------------
-- 2. Writer (internal)
------------------------------------------------------------------
create or replace function public.audit_write(p_business_id uuid, p_action text, p_table text, p_target uuid, p_details jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Skip when the business itself is being deleted (its rows disappear in the same statement).
  if p_business_id is null or not exists (select 1 from public.businesses b where b.id = p_business_id) then
    return;
  end if;
  insert into public.audit_log (business_id, actor_id, action, target_table, target_id, details)
  values (p_business_id, auth.uid(), p_action, p_table, p_target, coalesce(p_details, '{}'::jsonb));
end $$;
revoke all on function public.audit_write(uuid, text, text, uuid, jsonb) from public, anon, authenticated;

------------------------------------------------------------------
-- 3. Triggers
------------------------------------------------------------------
-- Deleted records: keep a copy of the row (long notes trimmed) so a deletion can be reviewed.
create or replace function public.audit_on_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec jsonb := to_jsonb(old);
begin
  if rec ->> 'notes' is not null then
    rec := jsonb_set(rec, '{notes}', to_jsonb(left(rec ->> 'notes', 300)));
  end if;
  perform public.audit_write((rec ->> 'business_id')::uuid, tg_table_name || '_deleted', tg_table_name, (rec ->> 'id')::uuid, jsonb_build_object('row', rec));
  return old;
end $$;

do $$
declare t text;
begin
  foreach t in array array['sales','expenses','purchases','staff_members'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit_delete', t);
    execute format('create trigger %I after delete on public.%I for each row execute function public.audit_on_delete()', t || '_audit_delete', t);
  end loop;
end $$;

-- Team changes
create or replace function public.audit_members()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit_write(new.business_id, 'member_added', 'business_members', new.id, jsonb_build_object('user_id', new.user_id, 'role', new.role));
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      perform public.audit_write(new.business_id, 'role_changed', 'business_members', new.id, jsonb_build_object('user_id', new.user_id, 'from', old.role, 'to', new.role));
    end if;
  else
    perform public.audit_write(old.business_id, 'member_removed', 'business_members', old.id, jsonb_build_object('user_id', old.user_id, 'role', old.role));
  end if;
  return null;
end $$;
drop trigger if exists business_members_audit on public.business_members;
create trigger business_members_audit after insert or update or delete on public.business_members
  for each row execute function public.audit_members();

-- Business settings: modules and name
create or replace function public.audit_business()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.modules is distinct from old.modules then
    perform public.audit_write(new.id, 'modules_changed', 'businesses', new.id, jsonb_build_object('from', old.modules, 'to', new.modules));
  end if;
  if new.name is distinct from old.name then
    perform public.audit_write(new.id, 'business_renamed', 'businesses', new.id, jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  return null;
end $$;
drop trigger if exists businesses_audit on public.businesses;
create trigger businesses_audit after update on public.businesses
  for each row execute function public.audit_business();

-- Stock adjustments (counts, damaged/lost). Sales, returns, purchases and recipe use are already traceable from their own records.
create or replace function public.audit_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.movement_type in ('adjustment','damaged') then
    perform public.audit_write(new.business_id, 'stock_' || new.movement_type, 'stock_movements', new.id,
      jsonb_build_object('product_id', new.product_id, 'quantity', new.quantity, 'balance_after', new.balance_after, 'note', left(new.note, 200)));
  end if;
  return null;
end $$;
drop trigger if exists stock_movements_audit on public.stock_movements;
create trigger stock_movements_audit after insert on public.stock_movements
  for each row execute function public.audit_stock();

-- Employees (from 017): employment status changes. Only status and dates are logged, never personal details.
create or replace function public.audit_staff_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    perform public.audit_write(new.business_id, 'employee_status_changed', 'staff_members', new.id,
      jsonb_build_object('name', new.name, 'from', old.status, 'to', new.status, 'end_date', new.end_date));
  end if;
  return null;
end $$;
drop trigger if exists staff_members_audit_status on public.staff_members;
create trigger staff_members_audit_status after update on public.staff_members
  for each row execute function public.audit_staff_status();

-- Pay information (from 018): employee commission % and per-service commission %.
-- Only the rate is copied; address, contacts and notes in employee_details are never written to the log.
create or replace function public.audit_commission_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'employee_details' then
    if tg_op = 'INSERT' and coalesce(new.commission_rate, 0) <> 0 then
      perform public.audit_write(new.business_id, 'commission_rate_changed', 'employee_details', new.staff_id,
        jsonb_build_object('scope', 'employee', 'from', null, 'to', new.commission_rate));
    elsif tg_op = 'UPDATE' and new.commission_rate is distinct from old.commission_rate then
      perform public.audit_write(new.business_id, 'commission_rate_changed', 'employee_details', new.staff_id,
        jsonb_build_object('scope', 'employee', 'from', old.commission_rate, 'to', new.commission_rate));
    end if;
  else -- service_commissions
    if tg_op = 'INSERT' then
      perform public.audit_write(new.business_id, 'commission_rate_changed', 'service_commissions', new.product_id,
        jsonb_build_object('scope', 'service', 'from', null, 'to', new.commission_rate));
    elsif tg_op = 'UPDATE' and new.commission_rate is distinct from old.commission_rate then
      perform public.audit_write(new.business_id, 'commission_rate_changed', 'service_commissions', new.product_id,
        jsonb_build_object('scope', 'service', 'from', old.commission_rate, 'to', new.commission_rate));
    elsif tg_op = 'DELETE' then
      perform public.audit_write(old.business_id, 'commission_rate_changed', 'service_commissions', old.product_id,
        jsonb_build_object('scope', 'service', 'from', old.commission_rate, 'to', null));
    end if;
  end if;
  return null;
end $$;
drop trigger if exists employee_details_audit_commission on public.employee_details;
create trigger employee_details_audit_commission after insert or update on public.employee_details
  for each row execute function public.audit_commission_rate();
drop trigger if exists service_commissions_audit on public.service_commissions;
create trigger service_commissions_audit after insert or update or delete on public.service_commissions
  for each row execute function public.audit_commission_rate();

------------------------------------------------------------------
-- 4. App events (called from the browser for things the database can't see, e.g. exports)
------------------------------------------------------------------
create or replace function public.log_audit_event(p_business_id uuid, p_action text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.business_members m where m.business_id = p_business_id and m.user_id = auth.uid()
  ) then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  -- Only known event names, so the log can't be filled with arbitrary text.
  if p_action not in ('report_exported_pdf','report_exported_csv','report_printed','receipt_downloaded') then
    raise exception 'unknown audit event' using errcode = '22023';
  end if;
  if pg_column_size(coalesce(p_details, '{}'::jsonb)) > 2048 then
    raise exception 'audit details too large' using errcode = '22023';
  end if;
  perform public.audit_write(p_business_id, p_action, null, null, coalesce(p_details, '{}'::jsonb));
end $$;
revoke all on function public.log_audit_event(uuid, text, jsonb) from public, anon;
grant execute on function public.log_audit_event(uuid, text, jsonb) to authenticated;

------------------------------------------------------------------
-- 5. Retention (1 year). Not scheduled yet; run manually or via Supabase Cron later.
------------------------------------------------------------------
create or replace function public.purge_audit_log(p_keep interval default interval '1 year')
returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  delete from public.audit_log where occurred_at < now() - p_keep;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.purge_audit_log(interval) from public, anon, authenticated;

-- Trigger functions are not meant to be called directly.
revoke all on function public.audit_on_delete() from public, anon, authenticated;
revoke all on function public.audit_members() from public, anon, authenticated;
revoke all on function public.audit_business() from public, anon, authenticated;
revoke all on function public.audit_stock() from public, anon, authenticated;
revoke all on function public.audit_staff_status() from public, anon, authenticated;
revoke all on function public.audit_commission_rate() from public, anon, authenticated;
