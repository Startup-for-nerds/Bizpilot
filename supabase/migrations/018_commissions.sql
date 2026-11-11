-- BizPilot migration 018 — Staff commissions.
-- Run AFTER 017. Safe to re-run.
--
-- Rules (kept deliberately simple; chosen from how salon/service software handles commissions)
--   * Each employee has ONE default commission rate (percent of the sale). A service can have its own rate that overrides it
--     for that service ("service commissions"). No rate = 0%.
--   * Commission is worked out on the sale amount AFTER discounts (the real price the customer pays).
--   * Earned = the share of the commission matching what the customer has actually paid so far; Pending = the rest, which
--     becomes earned as the balance is collected. So an unpaid sale never counts as money you owe.
--   * Rates and commission totals are pay information: only owner/admin/manager can read or change them.
--   * Not included yet: tiers, base pay, cost deductions, draws, payroll.

alter table public.employee_details add column if not exists commission_rate numeric(5,2) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'employee_details_commission_rate_check') then
    alter table public.employee_details add constraint employee_details_commission_rate_check check (commission_rate >= 0 and commission_rate <= 100);
  end if;
end $$;

create table if not exists public.service_commissions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null,
  commission_rate numeric(5,2) not null check (commission_rate >= 0 and commission_rate <= 100),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, product_id),
  foreign key (business_id, product_id) references public.products (business_id, id) on delete cascade
);
drop trigger if exists service_commissions_updated_at on public.service_commissions;
create trigger service_commissions_updated_at before update on public.service_commissions for each row execute function public.set_updated_at();
drop trigger if exists service_commissions_lock_business on public.service_commissions;
create trigger service_commissions_lock_business before update on public.service_commissions for each row execute function public.prevent_business_change();

alter table public.service_commissions enable row level security;
drop policy if exists "Managers can view service commissions" on public.service_commissions;
create policy "Managers can view service commissions" on public.service_commissions for select using (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Managers can add service commissions" on public.service_commissions;
create policy "Managers can add service commissions" on public.service_commissions for insert to authenticated
  with check (public.has_business_role(business_id, array['owner','admin','manager']) and created_by = auth.uid());
drop policy if exists "Managers can update service commissions" on public.service_commissions;
create policy "Managers can update service commissions" on public.service_commissions for update
  using (public.has_business_role(business_id, array['owner','admin','manager'])) with check (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Managers can delete service commissions" on public.service_commissions;
create policy "Managers can delete service commissions" on public.service_commissions for delete using (public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- staff_commissions(): per employee for a date range (sale date)
------------------------------------------------------------------
create or replace function public.staff_commissions(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin','manager']) then raise exception 'Only the owner, admins and managers can see commissions' using errcode = '42501'; end if;
  with s as (
    select sa.id, sa.staff_id, sa.amount, sa.amount_paid,
           coalesce(ed.commission_rate, 0) as emp_rate,
           (select coalesce(sum(i.line_total), 0) from public.sale_items i where i.sale_id = sa.id) as items_total,
           (select coalesce(sum(i.line_total * coalesce(sc.commission_rate, coalesce(ed.commission_rate, 0))), 0)
              from public.sale_items i left join public.service_commissions sc on sc.business_id = sa.business_id and sc.product_id = i.product_id
             where i.sale_id = sa.id) as weighted
      from public.sales sa
      left join public.employee_details ed on ed.business_id = sa.business_id and ed.staff_id = sa.staff_id
     where sa.business_id = p_business_id and sa.staff_id is not null
       and (p_from is null or sa.sale_date >= p_from) and (p_to is null or sa.sale_date <= p_to)
  ), c as (
    select s.*, case when s.items_total > 0 then s.weighted / s.items_total else s.emp_rate end as eff_rate from s
  ), t as (
    select c.staff_id, c.amount, c.amount_paid, round(c.amount * c.eff_rate / 100, 2) as commission,
           case when c.amount > 0 then round(c.amount * c.eff_rate / 100 * least(c.amount_paid, c.amount) / c.amount, 2) else 0 end as earned
      from c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'staff_id', staff_id, 'jobs', jobs, 'revenue', revenue, 'collected', collected, 'commission', commission, 'earned', earned, 'pending', commission - earned)
      order by commission desc), '[]'::jsonb)
    into result
    from (select staff_id, count(*) as jobs, sum(amount) as revenue, sum(least(amount_paid, amount)) as collected, sum(commission) as commission, sum(earned) as earned
            from t group by staff_id) g;
  return result;
end $$;
revoke all on function public.staff_commissions(uuid, date, date) from public, anon;
grant execute on function public.staff_commissions(uuid, date, date) to authenticated;
