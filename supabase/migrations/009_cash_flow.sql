-- BizPilot Phase 0.3: cash flow summary ("money in vs money out").
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-008.
--
-- cash_flow(business, from, to) returns one JSON document:
--   summary   cash_in (payments received), cash_out (expenses paid), net_cash_flow, payment/expense counts
--   series    per day (ranges up to 92 days) or per month: cash_in, cash_out, net, running_net (cumulative within the period)
--   by_method money in and out per payment method (Cash, GCash, ...)
--   sales_on_credit  value of sales made in the period that is still unpaid (sales that have not turned into cash yet)
-- Definitions: cash in = payments by the date they were received (sale_payments.paid_at), so a sale paid later counts
-- when it is paid. Cash out = expenses by expense date (BizPilot treats an expense as paid on its date).
-- This is a cash movement summary: BizPilot does not track account balances, so there is no opening or closing balance.
-- Runs with the caller's permissions, so row level security still limits everything to the caller's business.
------------------------------------------------------------------
create or replace function public.cash_flow(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  v_in numeric; v_out numeric; v_in_n int; v_out_n int;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0), count(*) into v_in, v_in_n
    from sale_payments where business_id = p_business_id and paid_at between p_from and p_to;
  select coalesce(sum(amount), 0), count(*) into v_out, v_out_n
    from expenses where business_id = p_business_id and expense_date between p_from and p_to;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', jsonb_build_object('cash_in', round(v_in, 2), 'cash_out', round(v_out, 2), 'net_cash_flow', round(v_in - v_out, 2),
                                  'payments_count', v_in_n, 'expenses_count', v_out_n),
    'sales_on_credit', (select round(coalesce(sum(amount - amount_paid), 0), 2) from sales
                        where business_id = p_business_id and sale_date between p_from and p_to and amount - amount_paid > 0),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', x.k, 'cash_in', x.i, 'cash_out', x.o, 'net', x.i - x.o,
                                                   'running_net', x.run) order by x.k), '[]'::jsonb)
      from (
        select z.k, z.i, z.o, sum(z.i - z.o) over (order by z.k) as run from (
        select d.k, round(coalesce(pi.v, 0), 2) as i, round(coalesce(eo.v, 0), 2) as o
        from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
              from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
        left join (select case when gran = 'day' then paid_at else date_trunc('month', paid_at)::date end as k, sum(amount) v
                   from sale_payments where business_id = p_business_id and paid_at between p_from and p_to group by 1) pi on pi.k = d.k
        left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                   from expenses where business_id = p_business_id and expense_date between p_from and p_to group by 1) eo on eo.k = d.k) z) x),
    'by_method', (
      select coalesce(jsonb_agg(t order by t.cash_in + t.cash_out desc), '[]'::jsonb) from (
        select m as method, round(coalesce(sum(i), 0), 2) as cash_in, round(coalesce(sum(o), 0), 2) as cash_out from (
          select coalesce(nullif(trim(method), ''), 'Other') as m, amount as i, 0::numeric as o
            from sale_payments where business_id = p_business_id and paid_at between p_from and p_to
          union all
          select coalesce(nullif(trim(payment_method), ''), 'Other'), 0, amount
            from expenses where business_id = p_business_id and expense_date between p_from and p_to) u
        group by m) t));
end $$;

revoke all on function public.cash_flow(uuid, date, date) from public, anon;
grant execute on function public.cash_flow(uuid, date, date) to authenticated;
