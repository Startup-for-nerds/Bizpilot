-- BizPilot migration 040 — a figure needs trading days, not just calendar days.
-- Run AFTER 039. Safe to re-run. Replaces only sales_forecast; stock_runout is untouched.
--
-- Found by running 039 against the live project rather than against test fixtures, which is the only reason either
-- of these surfaced. Both have one root cause: the function checks how dense each WEEKDAY is, and never whether the
-- business trades often enough for any of it to mean anything.
--
-- Problem 1 — mine, introduced by 039.
--   The live business "Calibrated" has 9 calendar days since its first sale and exactly ONE sale in them. 039 puts
--   it in the 'simple' tier, and the middle day of nine days where eight are zero is zero. So it would have shown
--   "Roughly, per day: PHP 0.00", with a range of PHP 0.00 to PHP 0.00, to a shop that has actually taken PHP 351.
--   That reads as a broken screen, and it is discouraging to exactly the new shop 039 was written to help.
--
-- Problem 2 — older, shipped in 037, already live before 039.
--   The live business "test business" has 15 sales spread over 50 days. In the 56-day window three weekdays have no
--   sales at all, so each is labelled 'closed' and gets a CONFIDENT PHP 0.00 — the screen says "Never sells on this
--   day". But that business is not closed on Mondays; it trades sporadically. 'closed' is an assertion about the
--   shop's habits, and it was being made from an absence of data.
--
-- The first attempt at this migration set a floor of 3 trading days, and its own test caught that being too weak:
-- a shop with 3 trading days in 10 still produced "Roughly, per day: PHP 0.00", because the middle of ten days
-- where seven are empty is still zero. Counting trading days was treating the symptom. The real statement is:
--
--   A MEDIAN OF ZERO IS NEVER PRESENTED AS A FIGURE.
--
-- It is one rule, it needs no threshold argued into existence, and it cannot be satisfied by a number that would
-- have displayed as PHP 0.00 anyway. In practice it means a "per day" figure is offered only to a business that
-- trades on more than half its days - which is exactly the condition under which "per day" describes anything.
--
-- Applied in both places:
--   a) The 'simple' tier gives a daily figure only when that figure is above zero. Otherwise mode 'none', and the
--      screen reports what was actually taken instead. One sale in nine days is one sale, not a daily rate.
--   b) A weekday is 'ok' only when its median is above zero. This also fixes a case that predates 039: a weekday
--      with exactly 3 selling days out of 8 passed D-16's bar, was marked 'ok', and projected PHP 0.00. It now
--      reads 'too_few_selling_days', which is what it is.
--   c) 'closed' may only be asserted when at least one weekday is established ('ok' by the rule above). A shop
--      trading Monday to Saturday for 8 weeks still gets its confident PHP 0.00 on Sunday, because six other
--      weekdays are established. A shop that trades 15 days in 50 establishes nothing, so its quiet Mondays read
--      as 'too_few_selling_days' - "only sold on 0 of 8" - instead of "never sells on this day".
--   d) If NO weekday is established, the weekday tier has nothing to say at all, so it falls back to mode 'none'
--      rather than returning a chart with no bars and a total of PHP 0.00.
--
-- The new reason 'too_few_selling_days' is deliberately distinct from 'not_enough_history'. They need different
-- words on screen: one is "wait a few more days", the other is "you have been open a while but have barely sold,
-- and we will not invent a rate from that". Telling a sporadic shop to wait would be wrong - waiting is not what
-- fixes it.
--
-- Everything else is untouched: the medians, the trend, the accuracy backtest, the permission checks, the grants.
--
-- Rules touched: Security.md 4, 7, 18 · Optimization.md 1, 10. This migration IS decision D-19; it refines D-18 and
-- D-04 and leaves D-16 and D-17 standing. No permission, grant or row-level rule changes.

create or replace function public.sales_forecast(
  p_business_id uuid, p_days int default 14, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_days int := public.insight_guard(p_business_id, p_days, 31);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;
  v_window int := 56;
  v_min_history int := 28;      -- D-04: the weekday method needs 4 weeks
  v_min_simple int := 7;        -- D-18: a plain daily figure needs one full week
  v_min_weekday int := 3;       -- D-04
  v_min_selling int := 3;       -- D-16, and now D-19: the same bar for the business as a whole
  v_first date;
  v_from date;
  v_hist_from date;
  v_daily jsonb;
  v_history int;
  v_mode text;
  v_dow jsonb;
  v_days_out jsonb;
  v_total numeric;
  v_counted int;
  v_trend numeric := 1;
  v_recent numeric;
  v_prior numeric;
  v_month_actual numeric;
  v_month_projected numeric;
  v_accuracy numeric;
  v_so_far jsonb;
  v_traded int;
  v_any_established boolean;
  v_simple numeric; v_simple_lo numeric; v_simple_hi numeric;
begin
  if not public.has_perm(p_business_id, 'view_reports') then
    raise exception 'You need the "See reports" permission to view analytics' using errcode = '42501';
  end if;
  if not public.has_perm(p_business_id, 'view_all_sales') then
    raise exception 'You need the "See all sales" permission, because a forecast covers the whole business'
      using errcode = '42501';
  end if;

  v_end := v_today - 1;                        -- today is a part-day and never counts as a whole one
  select min(s.sale_date) into v_first from public.sales s where s.business_id = p_business_id;
  if v_first is null or v_first > v_end then
    return jsonb_build_object('mode', 'none', 'enough_data', false, 'reason', 'no_sales', 'as_of', v_today,
                              'history_days', 0, 'needs_days', v_min_simple, 'days', '[]'::jsonb);
  end if;

  v_from := greatest(v_first, v_end - (v_window - 1));
  v_history := (v_end - v_from) + 1;
  v_hist_from := greatest(v_first, v_end - 83);

  -- The one pass. Everything below reads these rows rather than going back to the table.
  select jsonb_agg(jsonb_build_object('d', x.day, 'w', x.dow, 't', x.total) order by x.day)
    into v_daily
    from (select cal.day::date as day,
                 extract(isodow from cal.day)::int as dow,
                 coalesce(sum(s.amount), 0)::numeric as total
            from generate_series(v_hist_from, v_end, interval '1 day') cal(day)
            left join public.sales s
              on s.business_id = p_business_id and s.sale_date = cal.day::date
           group by cal.day) x;

  -- What has actually happened. Available from the very first sale, in every mode, because it is a description of
  -- the past and cannot be wrong about the future.
  with daily as (
    select (e->>'d')::date as day, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
     where (e->>'d')::date >= v_from
  )
  select jsonb_build_object(
           'days_traded', count(*) filter (where total > 0),
           'days_counted', count(*),
           'total', round(coalesce(sum(total), 0), 2),
           'typical_day', round(coalesce(percentile_cont(0.5) within group (order by total), 0)::numeric, 2),
           'best_date', (select d2.day from daily d2 order by d2.total desc, d2.day limit 1),
           'best_amount', round(coalesce((select d2.total from daily d2 order by d2.total desc, d2.day limit 1), 0), 2))
    into v_so_far from daily;

  v_traded := (v_so_far ->> 'days_traded')::int;

  v_mode := case when v_history >= v_min_history then 'weekday'
                 when v_history >= v_min_simple then 'simple'
                 else 'none' end;

  -- D-19 (a): work the figure out BEFORE deciding whether to offer it, because the figure itself is the test.
  -- The middle day, and the middle half of the spread around it. Quartiles rather than lowest and highest,
  -- because with 10 days one closed Sunday would otherwise drag the bottom of the range to zero and make the
  -- range look far wider than the trading actually is.
  if v_mode = 'simple' then
    with daily as (
      select (e->>'t')::numeric as total from jsonb_array_elements(v_daily) e
       where (e->>'d')::date >= v_from
    )
    select round(percentile_cont(0.5) within group (order by total)::numeric, 2),
           round(percentile_cont(0.25) within group (order by total)::numeric, 2),
           round(percentile_cont(0.75) within group (order by total)::numeric, 2)
      into v_simple, v_simple_lo, v_simple_hi from daily;

    -- A median of zero means most days take nothing, so "per day" describes nothing. Showing PHP 0.00 would be
    -- the worst available answer: it looks like a figure, so it reads as a broken screen rather than as a refusal.
    if coalesce(v_simple, 0) <= 0 then
      v_mode := 'none';
    end if;
  end if;

  ------------------------------------------------------------------
  -- Nothing worth saying about the future yet
  ------------------------------------------------------------------
  if v_mode = 'none' then
    return jsonb_build_object(
      'mode', 'none', 'enough_data', false,
      -- Two different situations, two different sentences on screen. "Wait a few more days" is wrong advice for a
      -- shop that has been open three weeks and sold twice; waiting is not what fixes that.
      'reason', case when v_history >= v_min_simple
                     then 'too_few_selling_days' else 'not_enough_history' end,
      'as_of', v_today, 'from', v_from, 'to', v_end,
      'history_days', v_history, 'needs_days', v_min_simple,
      'days_traded', v_traded, 'needs_selling_days', v_min_selling,
      'days_to_go', greatest(v_min_simple - v_history, 0),
      'weekday_needs_days', v_min_history,
      'weekday_in_days', greatest(v_min_history - v_history, 0),
      'so_far', v_so_far, 'days', '[]'::jsonb);
  end if;

  ------------------------------------------------------------------
  -- One week to four: one figure a day, and say what it rests on
  ------------------------------------------------------------------
  if v_mode = 'simple' then
    -- v_simple, v_simple_lo and v_simple_hi were worked out above and have already passed the above-zero test.
    select jsonb_agg(jsonb_build_object(
             'date', d::date, 'weekday', extract(isodow from d)::int,
             'projected', v_simple, 'low', v_simple_lo, 'high', v_simple_hi,
             'basis', 'simple',
             -- named so the screen cannot accidentally present this as the weekday method
             'weeks_seen', null, 'days_with_sales', null) order by d)
      into v_days_out
      from generate_series(v_today, v_today + v_days - 1, interval '1 day') d;

    select coalesce(sum(s.amount), 0) into v_month_actual
      from public.sales s
     where s.business_id = p_business_id
       and s.sale_date between date_trunc('month', v_today)::date and v_today;

    v_month_projected := v_simple * greatest(
      (date_trunc('month', v_today) + interval '1 month - 1 day')::date - v_today, 0);

    return jsonb_build_object(
      'mode', 'simple', 'enough_data', true, 'reason', null,
      'as_of', v_today, 'from', v_from, 'to', v_end,
      'history_days', v_history, 'needs_days', v_min_simple,
      'days_traded', v_traded, 'needs_selling_days', v_min_selling,
      'weekday_needs_days', v_min_history,
      'weekday_in_days', greatest(v_min_history - v_history, 0),   -- until day-by-day patterns begin
      'so_far', v_so_far,
      'simple_daily', v_simple, 'simple_low', v_simple_lo, 'simple_high', v_simple_hi,
      'days', coalesce(v_days_out, '[]'::jsonb),
      'total', round(v_simple * v_days, 2), 'days_counted', v_days, 'days_asked', v_days,
      'daily_average', v_simple,
      'month_actual_so_far', round(v_month_actual, 2),
      'month_projected_rest', round(v_month_projected, 2),
      'month_total', round(v_month_actual + v_month_projected, 2),
      -- a trend needs two periods to compare and an accuracy figure needs weeks to check against; neither exists yet
      'trend', null, 'usually_within_percent', null);
  end if;

  ------------------------------------------------------------------
  -- Four weeks and over: the weekday method
  ------------------------------------------------------------------
  with daily as (
    select (e->>'d')::date as day, (e->>'w')::int as dow, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
  )
  select (select percentile_cont(0.5) within group (order by d.total)::numeric
            from daily d where d.day between v_end - 27 and v_end),
         (select percentile_cont(0.5) within group (order by d.total)::numeric
            from daily d where d.day between v_end - 55 and v_end - 28)
    into v_recent, v_prior;
  if v_first <= v_end - 55 and v_prior > 0 then
    v_trend := least(greatest(v_recent / v_prior, 0.7), 1.3);
  end if;

  with daily as (
    select (e->>'d')::date as day, (e->>'w')::int as dow, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
     where (e->>'d')::date >= v_from
  ), per_dow as (
    select dow,
           round(percentile_cont(0.5) within group (order by total)::numeric, 2) as mid,
           round(min(total), 2) as lo,
           round(max(total), 2) as hi,
           count(*)::int as n,
           count(*) filter (where total > 0)::int as n_sold
      from daily group by dow
  )
  select jsonb_object_agg(dow, jsonb_build_object('median', mid, 'low', lo, 'high', hi, 'days', n, 'sold', n_sold))
    into v_dow from per_dow;

  -- D-19 (b): is this shop established enough for 'closed' to mean anything? 'closed' says "never sells on this
  -- day", which is a claim about the shop's habits. A shop trading Mon-Sat for 8 weeks has six established
  -- weekdays, so its silent Sunday really is a closed Sunday. A shop that traded 15 days out of 50 has established
  -- nothing, and its silent Mondays mean only that it barely trades.
  -- "Established" is the same test the 'ok' basis uses below: enough selling days AND a median above zero. The
  -- second half matters - a weekday with 3 selling days out of 8 clears D-16's bar but still has a median of zero,
  -- and before 040 it was marked 'ok' and projected PHP 0.00.
  select coalesce(bool_or((v ->> 'sold')::int >= v_min_selling and (v ->> 'median')::numeric > 0), false)
    into v_any_established
    from jsonb_each(coalesce(v_dow, '{}'::jsonb)) as t(k, v);

  -- D-19 (c): with no established weekday there is nothing to draw, so say so rather than returning an empty chart
  -- and a total of PHP 0.00.
  if not v_any_established then
    return jsonb_build_object(
      'mode', 'none', 'enough_data', false, 'reason', 'too_few_selling_days',
      'as_of', v_today, 'from', v_from, 'to', v_end,
      'history_days', v_history, 'needs_days', v_min_simple,
      'days_traded', v_traded, 'needs_selling_days', v_min_selling,
      'days_to_go', 0, 'weekday_needs_days', v_min_history, 'weekday_in_days', 0,
      'so_far', v_so_far, 'days', '[]'::jsonb);
  end if;

  with future as (
    select d::date as day, extract(isodow from d)::int as dow
      from generate_series(v_today, v_today + v_days - 1, interval '1 day') d
  ), decided as (
    select f.day, f.dow,
           coalesce((v_dow -> f.dow::text ->> 'days')::int, 0) as weeks_seen,
           coalesce((v_dow -> f.dow::text ->> 'sold')::int, 0) as sold,
           (v_dow -> f.dow::text ->> 'median')::numeric as mid,
           (v_dow -> f.dow::text ->> 'low')::numeric as lo,
           (v_dow -> f.dow::text ->> 'high')::numeric as hi
      from future f
  ), judged as (
    select d.*,
           case when d.weeks_seen < v_min_weekday then 'too_few_weeks'
                -- 'closed' is only reachable because v_any_established is true above
                when d.sold = 0 then 'closed'
                when d.sold < v_min_selling then 'too_few_selling_days'
                -- D-19 (b): a median of zero is never a figure. 3 selling days out of 8 clears D-16 but still
                -- leaves the middle day empty, and PHP 0.00 presented as a projection reads as a broken screen.
                when coalesce(d.mid, 0) <= 0 then 'too_few_selling_days'
                else 'ok' end as basis
      from decided d
  )
  select jsonb_agg(jsonb_build_object(
           'date', j.day, 'weekday', j.dow,
           'projected', case when j.basis = 'ok' then round(j.mid * v_trend, 2)
                             when j.basis = 'closed' then 0.00 end,
           'low',  case when j.basis = 'ok' then round(j.lo * v_trend, 2) end,
           'high', case when j.basis = 'ok' then round(j.hi * v_trend, 2) end,
           'basis', j.basis, 'weeks_seen', j.weeks_seen, 'days_with_sales', j.sold
         ) order by j.day),
         sum(case when j.basis = 'ok' then round(j.mid * v_trend, 2) else 0 end),
         count(*) filter (where j.basis in ('ok', 'closed'))
    into v_days_out, v_total, v_counted
    from judged j;

  select coalesce(sum(s.amount), 0) into v_month_actual
    from public.sales s
   where s.business_id = p_business_id
     and s.sale_date between date_trunc('month', v_today)::date and v_today;

  with rest as (
    select d::date as day, extract(isodow from d)::int as dow
      from generate_series(v_today + 1, (date_trunc('month', v_today) + interval '1 month - 1 day')::date,
                           interval '1 day') d
  )
  select coalesce(sum(case when coalesce((v_dow -> r.dow::text ->> 'sold')::int, 0) >= v_min_selling
                           then (v_dow -> r.dow::text ->> 'median')::numeric * v_trend
                           else 0 end), 0)
    into v_month_projected from rest r;

  with daily as (
    select (e->>'d')::date as day, (e->>'w')::int as dow, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
  ), weeks as (
    select k, v_end - (k * 7) + 1 as w_start, v_end - ((k - 1) * 7) as w_end
      from generate_series(1, 4) k
     where v_end - (k * 7) + 1 >= v_first + 56
  ), bt as (
    select w.k, w.w_start, w.w_end, g::date as day, extract(isodow from g)::int as dow
      from weeks w, generate_series(w.w_start, w.w_end, interval '1 day') g
  ), projected as (
    select b.k,
           sum((select percentile_cont(0.5) within group (order by d.total)::numeric
                  from daily d
                 where d.dow = b.dow and d.day between b.w_start - 56 and b.w_start - 1)) as projected
      from bt b group by b.k
  ), actual as (
    select w.k, coalesce(sum(d.total), 0) as actual
      from weeks w left join daily d on d.day between w.w_start and w.w_end
     group by w.k
  )
  select round(avg(abs(a.actual - p.projected) / nullif(a.actual, 0)) * 100, 1)
    into v_accuracy
    from actual a join projected p using (k)
   where a.actual > 0;

  return jsonb_build_object(
    'mode', 'weekday',
    'enough_data', true, 'reason', null, 'as_of', v_today,
    'history_days', v_history, 'needs_days', v_min_history,
    'needs_weekday', v_min_weekday, 'needs_selling_days', v_min_selling,
    'days_traded', v_traded,
    'from', v_from, 'to', v_end, 'trend', round(v_trend, 4),
    'so_far', v_so_far,
    'weekday_median', v_dow,
    'days', coalesce(v_days_out, '[]'::jsonb),
    'total', round(coalesce(v_total, 0), 2),
    'days_counted', coalesce(v_counted, 0), 'days_asked', v_days,
    'daily_average', case when coalesce(v_counted, 0) > 0 then round(coalesce(v_total, 0) / v_counted, 2) else 0 end,
    'month_actual_so_far', round(v_month_actual, 2),
    'month_projected_rest', round(v_month_projected, 2),
    'month_total', round(v_month_actual + v_month_projected, 2),
    'usually_within_percent', v_accuracy);
end $$;
revoke all on function public.sales_forecast(uuid, int, date) from public, anon;
grant execute on function public.sales_forecast(uuid, int, date) to authenticated;
