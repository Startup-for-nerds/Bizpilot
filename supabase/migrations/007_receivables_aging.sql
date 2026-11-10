-- BizPilot Phase 0.3: accounts receivable aging ("who owes me, and for how long").
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-006.
--
-- receivables_aging(business, as_of) returns one JSON document:
--   total / count   everything still unpaid (sales with a balance), as of the given day
--   buckets         balance by age: 0-30, 31-60, 61-90, over 90 days
--   customers       balance per customer (walk-in sales are grouped together), by bucket, largest first
--   sales           each unpaid sale with its age, oldest first (first 500)
-- Age = as_of date minus the SALE date. BizPilot does not have payment terms / due dates yet,
-- so an unpaid sale starts ageing on the day it was made.
-- Runs with the caller's permissions, so row level security still limits everything to the caller's business.
------------------------------------------------------------------
create or replace function public.receivables_aging(p_business_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql stable set search_path = public as $$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_as_of is null then raise exception 'Invalid date'; end if;

  with open_sales as (
    select s.id, s.sale_date, s.customer_id, coalesce(c.name, 'Walk-in / no customer') as customer, s.description,
           s.amount, s.amount_paid, round(s.amount - s.amount_paid, 2) as balance, s.payment_status,
           greatest(p_as_of - s.sale_date, 0) as days,
           case when p_as_of - s.sale_date <= 30 then 'd0_30' when p_as_of - s.sale_date <= 60 then 'd31_60'
                when p_as_of - s.sale_date <= 90 then 'd61_90' else 'd90_plus' end as bucket
    from sales s left join customers c on c.id = s.customer_id and c.business_id = s.business_id
    where s.business_id = p_business_id and s.payment_status <> 'paid' and s.amount - s.amount_paid > 0 and s.sale_date <= p_as_of)
  select jsonb_build_object(
    'as_of', p_as_of,
    'total', (select round(coalesce(sum(balance), 0), 2) from open_sales),
    'count', (select count(*) from open_sales),
    'buckets', jsonb_build_object(
      'd0_30',    (select jsonb_build_object('total', round(coalesce(sum(balance), 0), 2), 'count', count(*)) from open_sales where bucket = 'd0_30'),
      'd31_60',   (select jsonb_build_object('total', round(coalesce(sum(balance), 0), 2), 'count', count(*)) from open_sales where bucket = 'd31_60'),
      'd61_90',   (select jsonb_build_object('total', round(coalesce(sum(balance), 0), 2), 'count', count(*)) from open_sales where bucket = 'd61_90'),
      'd90_plus', (select jsonb_build_object('total', round(coalesce(sum(balance), 0), 2), 'count', count(*)) from open_sales where bucket = 'd90_plus')),
    'customers', (select coalesce(jsonb_agg(t order by t.total desc), '[]'::jsonb) from (
        select customer_id, customer as name, round(sum(balance), 2) as total, count(*) as count, max(days) as oldest_days,
               round(sum(balance) filter (where bucket = 'd0_30'), 2) as d0_30, round(sum(balance) filter (where bucket = 'd31_60'), 2) as d31_60,
               round(sum(balance) filter (where bucket = 'd61_90'), 2) as d61_90, round(sum(balance) filter (where bucket = 'd90_plus'), 2) as d90_plus
        from open_sales group by customer_id, customer) t),
    'sales', (select coalesce(jsonb_agg(t order by t.days desc, t.balance desc), '[]'::jsonb) from (
        select id, sale_date, customer, description, amount, amount_paid, balance, payment_status, days, bucket
        from open_sales order by days desc, balance desc limit 500) t)
  ) into res;
  return res;
end $$;

revoke all on function public.receivables_aging(uuid, date) from public, anon;
grant execute on function public.receivables_aging(uuid, date) to authenticated;
