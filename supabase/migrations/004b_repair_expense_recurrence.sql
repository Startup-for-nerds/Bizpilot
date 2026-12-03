-- BizPilot migration 004b — repair for databases where BOTH expense migrations were run
-- (004_expenses_and_receipts.sql AND the stray 004_expenses_upgrade.sql). Symptom when saving a repeating expense:
--   new row for relation "expenses" violates check constraint "expenses_recurrence_valid"
-- Safe to run on any database (does nothing harmful if the problem never happened). Safe to re-run.

alter table public.expenses drop constraint if exists expenses_recurrence_valid;

do $$
begin
  -- the stray migration added is_recurring / recurrence_interval; carry any such rows over, then remove them
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'expenses' and column_name = 'is_recurring') then
    execute $q$update public.expenses set recurrence = recurrence_interval
               where is_recurring and recurrence_interval in ('weekly','monthly','quarterly','yearly')$q$;
    execute 'drop function if exists public.record_recurring_expense(uuid)';
    execute 'alter table public.expenses drop column if exists is_recurring, drop column if exists recurrence_interval';
  end if;
end $$;

alter table public.expenses add constraint expenses_recurrence_valid check (
  recurrence in ('none','weekly','monthly','quarterly','yearly') and (recurrence = 'none' or next_due_date is not null)
);

-- restore the stricter category check (the stray migration replaced it with a version that ignores business_id)
create or replace function public.check_expense_category_kind()
returns trigger language plpgsql as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and business_id = new.business_id and kind = 'expense') then
    raise exception 'Expenses can only use expense categories' using errcode = '23514';
  end if;
  return new;
end $$;
