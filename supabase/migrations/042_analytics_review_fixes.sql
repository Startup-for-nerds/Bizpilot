-- BizPilot migration 042 — fixes from the 21-22 Nov 2026 reviews of the analytics branch.
-- Run AFTER 041. Safe to re-run. Replaces sales_forecast and stock_runout; nothing else changes.
--
-- First written as 040 on 21 Nov. Kirk's own 040 (trading days, D-19) and 041 (history beside the forecast) arrived
-- the same night, so on 23 Nov this was renumbered to 042 and its forecast changes were carried onto 041's function
-- by a three-way merge. Everything 040 and 041 do still holds; this adds:
--
--   Review finding                                           Fixed here by
--   1 out-of-stock items fall off the 50-item page           'out_now' now sorts FIRST, before the run-out list
--   2 a long-standing slow seller looks fast                 an item that sold before the window is measured over
--                                                            the whole 28 days, not from its latest sale
--   4 the month total leaves out the rest of today           today adds whatever its usual figure still exceeds
--                                                            what has been taken so far (never below zero)
--   6 a shop on its first day is told "no sales yet"         a separate reason, 'first_day'
--   UI "Steady against last month" with no last month        'trend' is null unless an earlier 4 weeks exists
--
-- Rules touched: Security.md 4, 7, 18 · Optimization.md 1, 10. Decisions D-04, D-13, D-16, D-17, D-18, D-19. No
-- permission, grant or row-level rule changes; both functions stay SECURITY INVOKER with the same permission checks.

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
  v_trend_known boolean := false;   -- UI review: no trend is reported without an earlier 4 weeks to compare
  v_recent numeric;
  v_prior numeric;
  v_month_actual numeric;
  v_today_actual numeric;
  v_today_usual numeric;
  v_month_projected numeric;
  v_accuracy numeric;
  v_so_far jsonb;
  v_traded int;
  v_any_established boolean;
  v_hist_out jsonb;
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

  -- Review finding 6: sales recorded only today used to come back as 'no_sales', so a shop on its first day was told
  -- it had recorded nothing. It has; today just is not a complete day yet.
  if v_first = v_today then
    return jsonb_build_object('mode', 'none', 'enough_data', false, 'reason', 'first_day', 'as_of', v_today,
                              'history_days', 0, 'needs_days', v_min_simple, 'days_to_go', v_min_simple,
                              'weekday_needs_days', v_min_history, 'weekday_in_days', v_min_history,
                              'days', '[]'::jsonb, 'history', '[]'::jsonb);
  end if;
  if v_first is null or v_first > v_end then
    return jsonb_build_object('mode', 'none', 'enough_data', false, 'reason', 'no_sales', 'as_of', v_today,
                              'history_days', 0, 'needs_days', v_min_simple, 'days', '[]'::jsonb,
                              'history', '[]'::jsonb);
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

  -- What actually happened, day by day, for the chart to draw beside the projection. Read straight off v_daily,
  -- so this costs nothing: the rows are already in memory from the single pass above. Capped at the same 8 weeks
  -- the forecast itself looks at, so the screen never shows history the figures were not drawn from.
  select jsonb_agg(jsonb_build_object('date', (e->>'d')::date, 'total', round((e->>'t')::numeric, 2))
                   order by (e->>'d')::date)
    into v_hist_out
    from jsonb_array_elements(v_daily) e
   where (e->>'d')::date >= v_end - (v_window - 1);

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
      'so_far', v_so_far, 'history', coalesce(v_hist_out, '[]'::jsonb), 'days', '[]'::jsonb);
  end if;

  -- This month so far (today included), and today on its own, for the month figure (both modes below; not
  -- needed under a week, so it is not run there).
  select coalesce(sum(s.amount), 0),
         coalesce(sum(s.amount) filter (where s.sale_date = v_today), 0)
    into v_month_actual, v_today_actual
    from public.sales s
   where s.business_id = p_business_id
     and s.sale_date between date_trunc('month', v_today)::date and v_today;

  if v_mode = 'simple' then
    -- v_simple, v_simple_lo and v_simple_hi were worked out above and have already passed the above-zero test.
    select jsonb_agg(jsonb_build_object(
             'date', d::date, 'weekday', extract(isodow from d)::int,
             'projected', v_simple, 'low', v_simple_lo, 'high', v_simple_hi,
             'basis', 'simple', 'weeks_seen', null, 'days_with_sales', null) order by d)
      into v_days_out
      from generate_series(v_today, v_today + v_days - 1, interval '1 day') d;

    -- Review finding 4: the rest of the month is the days after today PLUS whatever today's usual figure still
    -- exceeds what has been taken today. Never below zero, so a big morning is not taken back off the month.
    v_month_projected := v_simple * greatest(
      (date_trunc('month', v_today) + interval '1 month - 1 day')::date - v_today, 0)
      + greatest(v_simple - v_today_actual, 0);

    return jsonb_build_object(
      'mode', 'simple', 'enough_data', true, 'reason', null,
      'as_of', v_today, 'from', v_from, 'to', v_end,
      'history_days', v_history, 'needs_days', v_min_simple,
      'days_traded', v_traded, 'needs_selling_days', v_min_selling,
      'weekday_needs_days', v_min_history,
      'weekday_in_days', greatest(v_min_history - v_history, 0),   -- until day-by-day patterns begin
      'so_far', v_so_far, 'history', coalesce(v_hist_out, '[]'::jsonb),
      'simple_daily', v_simple, 'simple_low', v_simple_lo, 'simple_high', v_simple_hi,
      'days', coalesce(v_days_out, '[]'::jsonb),
      'total', round(v_simple * v_days, 2), 'days_counted', v_days, 'days_asked', v_days,
      'daily_average', v_simple,
      'month_actual_so_far', round(v_month_actual, 2),
      'month_projected_rest', round(v_month_projected, 2),
      'month_total', round(v_month_actual + v_month_projected, 2),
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
    v_trend_known := true;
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
      'so_far', v_so_far, 'history', coalesce(v_hist_out, '[]'::jsonb), 'days', '[]'::jsonb);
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

  -- Today's usual figure, under the same gate as any other day: a weekday that has sold on fewer than 3 of its days
  -- adds nothing.
  v_today_usual := case
    when coalesce((v_dow -> extract(isodow from v_today)::int::text ->> 'sold')::int, 0) >= v_min_selling
    then (v_dow -> extract(isodow from v_today)::int::text ->> 'median')::numeric * v_trend
    else 0 end;

  with rest as (
    select d::date as day, extract(isodow from d)::int as dow
      from generate_series(v_today + 1, (date_trunc('month', v_today) + interval '1 month - 1 day')::date,
                           interval '1 day') d
  )
  select coalesce(sum(case when coalesce((v_dow -> r.dow::text ->> 'sold')::int, 0) >= v_min_selling
                           then (v_dow -> r.dow::text ->> 'median')::numeric * v_trend
                           else 0 end), 0)
         + greatest(v_today_usual - v_today_actual, 0)        -- review finding 4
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
  -- The AVERAGE miss over up to 4 weeks. The screen words it as "off by about X% on average" (review finding 8),
  -- not "usually within", because one bad week is averaged in rather than ruled out.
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
    -- null, not 1, when there was nothing to compare: the screen used to say "Steady against last month" for a shop
    -- with no last month (UI review, 21 Nov 2026). The projections still use 1, i.e. no adjustment.
    'from', v_from, 'to', v_end, 'trend', case when v_trend_known then round(v_trend, 4) end,
    'so_far', v_so_far, 'history', coalesce(v_hist_out, '[]'::jsonb),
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
-- Days of stock left
------------------------------------------------------------------
create or replace function public.stock_runout(
  p_business_id uuid, p_limit int default 50, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.insight_guard(p_business_id, p_limit, 200);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;
  v_window int := 28;
  v_min_days int := 7;          -- D-18 (migration 039)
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
           -- Review finding 2: an item that was already selling before the window has been on sale for the whole
           -- window, so its rate is spread over all 28 days. Counting from its latest sale made a slow seller that
           -- happened to sell last week look 3-4 times faster than it is. Only a genuinely new item counts from its
           -- first sale.
           case when e.product_id is not null then v_window
                when u.first_use is null then 0
                else (v_end - u.first_use) + 1 end as days_of_data,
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
    -- Review finding 1: out of stock comes FIRST. It used to sort after every item with a run-out date, so a shop with
    -- 50 or more selling items never got its empty shelves back from the 50-item page.
    select * from scored
     order by case status when 'out_now' then 0 when 'ok' then 1 when 'not_selling' then 2 else 3 end,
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
         ) order by case s.status when 'out_now' then 0 when 'ok' then 1 when 'not_selling' then 2 else 3 end,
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
