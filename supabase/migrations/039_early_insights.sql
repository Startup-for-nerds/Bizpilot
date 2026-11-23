-- BizPilot migration 039 — something useful before 4 weeks of trading.
-- Run AFTER 037. Safe to re-run.
-- (038 is left for the role screens, per docs/superpowers/specs/2026-11-20-role-screens-design.md on branch
--  docs/role-screens-and-start-card. No migration file exists there yet, so 038 was technically free; taking a
--  free-looking number anyway is how the two 024s in the Changelog's Mistakes table happened.)
--
-- The problem this fixes
--   Decision D-04 refuses a forecast under 28 days of history, and 037 refuses a weekday until it has sold on three
--   of them. Both rules are right, and both were written against a real failure: the live project once projected
--   PHP 10,000,138.33 for a Thursday off a single freak sale. But together they produce a cliff. A cafe that starts
--   using BizPilot today sees an empty Insights tab until January. The feature it was sold on does nothing for two
--   months, which is its own kind of dishonesty.
--
-- What changes: one cliff becomes three steps. The safety comes from saying plainly what each figure rests on, not
-- from withholding it.
--
--   mode 'none'     under 7 days of history. No forward figure at all, but the screen can now show what HAS
--                   happened: days traded, total taken, best day so far, typical day. That is arithmetic on the
--                   past, not a claim about the future, so it carries no risk of being wrong.
--   mode 'simple'   7 to 27 days. One figure for every day - the middle day of the history so far - with the
--                   spread around it, and a note saying how many days it rests on and when day-by-day patterns
--                   begin. No weekday pattern is claimed, because 2 Saturdays is not a pattern.
--   mode 'weekday'  28 days and over. Exactly what 033, 034 and 037 already do. Unchanged.
--
-- Why 7 days for the middle step: a week covers every weekday once, so the figure is not skewed by happening to
-- start on a Monday. Under that there is nothing a median can usefully smooth.
--
-- Days of stock left drops from 14 days to 7 for the same reason, and with better justification: it is not a
-- forecast at all, just rate x quantity. Selling 5 a day for a week and holding 20 means 4 days left, and that
-- arithmetic does not improve much between day 7 and day 14. The 14 was caution borrowed from the sales forecast,
-- where it belonged, rather than reasoned about here.
--
-- Everything protective stays: the median still ignores a freak sale, a weekday that has sold once or twice still
-- gets no figure in weekday mode, an item with no stock still gets no run-out date, and today is still never
-- counted as a whole day.
--
-- Rules touched: Security.md 4, 7, 18 · Optimization.md 1, 10. This migration IS decision D-18; it refines D-04 and
-- leaves D-16 and D-17 standing. No permission, grant or row-level rule changes.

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
  v_min_simple int := 7;        -- new: a plain daily figure needs one full week
  v_min_weekday int := 3;       -- D-04
  v_min_selling int := 3;       -- D-16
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

  v_mode := case when v_history >= v_min_history then 'weekday'
                 when v_history >= v_min_simple then 'simple'
                 else 'none' end;

  ------------------------------------------------------------------
  -- Under a week: nothing forward-looking, but say what is there
  ------------------------------------------------------------------
  if v_mode = 'none' then
    return jsonb_build_object(
      'mode', 'none', 'enough_data', false, 'reason', 'not_enough_history',
      'as_of', v_today, 'from', v_from, 'to', v_end,
      'history_days', v_history, 'needs_days', v_min_simple,
      'days_to_go', v_min_simple - v_history,
      'weekday_needs_days', v_min_history,
      'weekday_in_days', v_min_history - v_history,
      'so_far', v_so_far, 'days', '[]'::jsonb);
  end if;

  ------------------------------------------------------------------
  -- One week to four: one figure a day, and say what it rests on
  ------------------------------------------------------------------
  if v_mode = 'simple' then
    -- The middle day, and the middle half of the spread around it. Quartiles rather than lowest and highest,
    -- because with 10 days one closed Sunday would otherwise drag the bottom of the range to zero and make it
    -- look far wider than the trading actually is.
    with daily as (
      select (e->>'t')::numeric as total from jsonb_array_elements(v_daily) e
       where (e->>'d')::date >= v_from
    )
    select round(percentile_cont(0.5) within group (order by total)::numeric, 2),
           round(percentile_cont(0.25) within group (order by total)::numeric, 2),
           round(percentile_cont(0.75) within group (order by total)::numeric, 2)
      into v_simple, v_simple_lo, v_simple_hi from daily;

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
      'weekday_needs_days', v_min_history,
      'weekday_in_days', v_min_history - v_history,     -- how long until day-by-day patterns begin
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
  -- Four weeks and over: the weekday method, unchanged from 037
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
                when d.sold = 0 then 'closed'
                when d.sold < v_min_selling then 'too_few_selling_days'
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

------------------------------------------------------------------
-- Days of stock left: 14 days becomes 7
------------------------------------------------------------------
-- This is not a forecast, it is rate x quantity, and that arithmetic barely improves between day 7 and day 14. The
-- 14 was caution carried over from the sales forecast, where it is earned, rather than reasoned about here. A week
-- of selling is enough to say "you have four days left", and a shop that has just opened needs that answer most.
-- Everything else is untouched: no stock still means no run-out date, and dead stock is still told from new stock.
create or replace function public.stock_runout(
  p_business_id uuid, p_limit int default 50, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.insight_guard(p_business_id, p_limit, 200);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;
  v_window int := 28;
  v_min_days int := 7;          -- was 14 (migration 037); see the note above
  v_from date;
  v_items jsonb;
  v_ok int; v_out int; v_idle int; v_new int;
begin
  if not coalesce((select (b.modules ->> 'inventory')::boolean from public.businesses b where b.id = p_business_id), false) then
    raise exception 'The inventory module is off for this business' using errcode = '42501';
  end if;

  v_end := v_today - 1;
  v_from := v_end - (v_window - 1);

  with stocked as (
    select p.id, p.name, p.unit, p.stock_qty, p.reorder_level
      from public.products p
     where p.business_id = p_business_id and p.is_active and p.track_stock
  ), used as (
    select m.product_id,
           -sum(m.quantity)::numeric as qty_used,
           min(m.movement_date) as first_use
      from public.stock_movements m
      join stocked s on s.id = m.product_id
     where m.business_id = p_business_id
       and m.movement_type in ('sale', 'recipe_use', 'sale_return')
       and m.movement_date between v_from and v_end
     group by m.product_id
  ), ever as (
    select distinct m.product_id
      from public.stock_movements m
      join stocked s on s.id = m.product_id
     where m.business_id = p_business_id
       and m.movement_type in ('sale', 'recipe_use')
       and m.movement_date < v_from
  ), rated as (
    select p.id, p.name, p.unit, p.stock_qty, p.reorder_level,
           coalesce(u.qty_used, 0) as qty_used,
           case when u.first_use is null then 0 else (v_end - u.first_use) + 1 end as days_of_data,
           (e.product_id is not null) as sold_before
      from stocked p
      left join used u on u.product_id = p.id
      left join ever e on e.product_id = p.id
  ), scored as (
    select r.*,
           case when r.stock_qty <= 0                              then 'out_now'
                when r.qty_used <= 0 and r.sold_before             then 'not_selling'
                when r.days_of_data < v_min_days or r.qty_used <= 0 then 'not_enough_data'
                else 'ok' end as status,
           case when r.days_of_data >= v_min_days and r.qty_used > 0
                then round(r.qty_used / r.days_of_data, 4) end as daily_use
      from rated r
  ), totals as (
    select count(*) filter (where status = 'ok')::int as c_ok,
           count(*) filter (where status = 'out_now')::int as c_out,
           count(*) filter (where status = 'not_selling')::int as c_idle,
           count(*) filter (where status = 'not_enough_data')::int as c_new
      from scored
  ), page as (
    select * from scored
     order by case status when 'ok' then 0 when 'out_now' then 1 when 'not_selling' then 2 else 3 end,
              case when status = 'ok' then stock_qty / daily_use end asc nulls last,
              name
     limit v_limit
  )
  select jsonb_agg(jsonb_build_object(
           'product_id', s.id, 'name', s.name, 'unit', s.unit,
           'stock_qty', s.stock_qty, 'reorder_level', s.reorder_level,
           'daily_use', s.daily_use,
           'days_left', case when s.status = 'ok' then floor(s.stock_qty / s.daily_use)::int
                             when s.status = 'out_now' then 0 end,
           'runout_date', case when s.status = 'ok' then v_today + floor(s.stock_qty / s.daily_use)::int end,
           'days_of_data', s.days_of_data, 'status', s.status,
           'below_reorder_level', (s.reorder_level is not null and s.stock_qty <= s.reorder_level)
         ) order by case s.status when 'ok' then 0 when 'out_now' then 1 when 'not_selling' then 2 else 3 end,
                    case when s.status = 'ok' then s.stock_qty / s.daily_use end asc nulls last,
                    s.name),
         max(t.c_ok), max(t.c_out), max(t.c_idle), max(t.c_new)
    into v_items, v_ok, v_out, v_idle, v_new
    from page s cross join totals t;

  return jsonb_build_object(
    'as_of', v_today, 'counted_to', v_end,
    'window_days', v_window, 'needs_days', v_min_days,
    'counted', coalesce(v_ok, 0), 'out_of_stock', coalesce(v_out, 0),
    'not_selling', coalesce(v_idle, 0), 'still_gathering', coalesce(v_new, 0),
    'items', coalesce(v_items, '[]'::jsonb));
end $$;
revoke all on function public.stock_runout(uuid, int, date) from public, anon;
grant execute on function public.stock_runout(uuid, int, date) to authenticated;
