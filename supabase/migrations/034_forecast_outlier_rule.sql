-- BizPilot migration 034 — the forecast refuses a weekday it has only seen sell once or twice.
-- Run AFTER 033. Safe to re-run. Replaces sales_forecast only; nothing else changes.
--
-- Why (found on the live project, 18 Nov 2026, owner approved the change the same evening)
--   The first run of 033 against real data projected PHP 10,000,138.33 for a Thursday. The arithmetic was right: one
--   Thursday in six carried a ~PHP 60M sale, and the average of six Thursdays is a sixth of it. The D-04 gate let it
--   through because six Thursdays HAD been seen. But an average over six days where only one sold anything is not a
--   forecast, it is one number divided by six, and showing it would cost the owner trust in every other figure on the
--   page (the reason D-04 exists at all).
--
-- The rule now distinguishes two things that migration 033 treated the same:
--   * a weekday the shop never sells on  -> project 0.00, and say so. A shop closed on Sundays genuinely takes
--     nothing on Sundays; that is knowledge, not missing data, and it should not be hidden behind "not enough data".
--   * a weekday that sold once or twice   -> no number. Too thin to mean anything, however many weeks have passed.
--
--   weeks_seen (how many of that weekday are in the window)   -> still the D-04 gate of 3
--   days_with_sales (how many of those actually sold)         -> 0 = confident zero, 1-2 = refuse, 3+ = project
--
-- Each day now carries `basis`, so a screen can say WHY a day has no number instead of showing a blank:
--   'ok'                   a real projection from 3 or more selling days
--   'closed'               the shop has never sold on this weekday; the 0.00 is meaningful
--   'too_few_selling_days' seen often enough, but sold on only 1 or 2 of them
--   'too_few_weeks'        fewer than 3 of this weekday in the window (the original D-04 gate)
--
-- total and daily_average add up only the days that carry a number, so a refused day never silently counts as zero.
--
-- Rules touched: Security.md 4, 7, 18 · Optimization.md 1, 10. No change to permissions, grants or row-level rules.

create or replace function public.sales_forecast(
  p_business_id uuid, p_days int default 7, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_days int := public.insight_guard(p_business_id, p_days, 31);
  v_today date := coalesce(p_today, current_date);
  v_window int := 56;              -- 8 weeks of history to average over
  v_min_history int := 28;         -- decision D-04: at least 4 weeks of history
  v_min_weekday int := 3;          -- decision D-04: at least 3 of the weekday being projected
  v_min_selling int := 3;          -- added 18 Nov: and at least 3 of those must actually have sold something
  v_first date;
  v_from date;
  v_history int;
  v_dow jsonb;
  v_days_out jsonb;
  v_total numeric;
  v_counted int;
begin
  select min(s.sale_date) into v_first from public.sales s where s.business_id = p_business_id;
  if v_first is null then
    return jsonb_build_object('enough_data', false, 'reason', 'no_sales', 'history_days', 0,
                              'needs_days', v_min_history, 'days', '[]'::jsonb);
  end if;

  v_from := greatest(v_first, v_today - (v_window - 1));
  v_history := (v_today - v_from) + 1;

  if v_history < v_min_history then
    return jsonb_build_object('enough_data', false, 'reason', 'not_enough_history', 'history_days', v_history,
                              'needs_days', v_min_history, 'from', v_from, 'to', v_today, 'days', '[]'::jsonb);
  end if;

  with calendar as (
    select d::date as day from generate_series(v_from, v_today, interval '1 day') d
  ), daily as (
    select c.day, extract(isodow from c.day)::int as dow, coalesce(sum(s.amount), 0)::numeric as total
      from calendar c
      left join public.sales s on s.business_id = p_business_id and s.sale_date = c.day
     group by c.day
  ), per_dow as (
    select dow,
           round(avg(total), 2) as avg_total,
           count(*)::int as n,
           count(*) filter (where total > 0)::int as n_sold
      from daily group by dow
  )
  select jsonb_object_agg(dow, jsonb_build_object('average', avg_total, 'days', n, 'sold', n_sold))
    into v_dow from per_dow;

  with future as (
    select d::date as day, extract(isodow from d)::int as dow
      from generate_series(v_today + 1, v_today + v_days, interval '1 day') d
  ), judged as (
    select f.day, f.dow,
           coalesce((v_dow -> f.dow::text ->> 'days')::int, 0) as weeks_seen,
           coalesce((v_dow -> f.dow::text ->> 'sold')::int, 0) as sold,
           (v_dow -> f.dow::text ->> 'average')::numeric as avg_total
      from future f
  ), decided as (
    select j.*,
           case when j.weeks_seen < v_min_weekday then 'too_few_weeks'
                when j.sold = 0 then 'closed'
                when j.sold < v_min_selling then 'too_few_selling_days'
                else 'ok' end as basis
      from judged j
  )
  select jsonb_agg(jsonb_build_object(
           'date', d.day,
           'weekday', d.dow,
           -- a number only for a weekday that sells and has been seen selling enough times, or a confident zero
           -- for one the shop has never sold on
           'projected', case when d.basis = 'ok' then d.avg_total
                             when d.basis = 'closed' then 0.00 end,
           'basis', d.basis,
           'weeks_seen', d.weeks_seen,
           'days_with_sales', d.sold
         ) order by d.day),
         sum(case when d.basis = 'ok' then d.avg_total when d.basis = 'closed' then 0 else 0 end),
         count(*) filter (where d.basis in ('ok', 'closed'))
    into v_days_out, v_total, v_counted
    from decided d;

  return jsonb_build_object(
    'enough_data', true,
    'reason', null,
    'history_days', v_history,
    'needs_days', v_min_history,
    'needs_weekday', v_min_weekday,
    'needs_selling_days', v_min_selling,
    'from', v_from,
    'to', v_today,
    'weekday_average', v_dow,
    'days', coalesce(v_days_out, '[]'::jsonb),
    -- total covers only the days that carry a number; days_counted says how many that was, so a screen can show
    -- "PHP 4,200 over 5 of the next 7 days" instead of implying the refused days were zero.
    'total', round(coalesce(v_total, 0), 2),
    'days_counted', coalesce(v_counted, 0),
    'days_asked', v_days,
    'daily_average', case when coalesce(v_counted, 0) > 0 then round(coalesce(v_total, 0) / v_counted, 2) else 0 end
  );
end $$;
revoke all on function public.sales_forecast(uuid, int, date) from public, anon;
grant execute on function public.sales_forecast(uuid, int, date) to authenticated;
