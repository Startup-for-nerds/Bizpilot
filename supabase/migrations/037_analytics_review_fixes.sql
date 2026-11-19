-- BizPilot migration 037 — the review fixes for 033/034, and the groundwork the build brief asks for.
-- Run AFTER 036. Safe to re-run.
--
-- Answers every finding in docs/REVIEW_ANALYTICS_033_034.md (19 Nov 2026) and brings both functions up to
-- docs/ANALYTICS_BUILD_BRIEF.md §3 and §4 steps 0, 1 and 2. 033 and 034 are already on the live project and are
-- therefore left untouched (Agents.md §3: never edit an applied migration).
--
--   Review finding                                   Fixed here by
--   1 staff see a part-forecast as if it were whole  sales_forecast now needs view_reports AND view_all_sales
--   2 today counted as a whole day                   every window now ends YESTERDAY
--   3 one huge sale still skews a weekday            the median replaces the average
--   4 oversold stock gives a date in the past        stock at 0 or less returns status 'out_now', no date
--   5 dead stock looks like a new item               a separate status 'not_selling'
--   6 "today" defaulted to UTC                       manila_today(), per the brief
--
-- Also from the brief: sales.sold_at with a trigger and a backfill (step 0), and the trend factor, usual range,
-- month figure and accuracy check the forecast was missing (step 1).
--
-- Names: sales_forecast and stock_runout keep their names. The brief suggests forecast_sales but says the names are
-- only suggestions, and renaming would leave a dead sales_forecast behind on the live project for no gain.
--
-- Rules touched: Security.md 4, 7, 15, 18, 26, 34 · Optimization.md 1, 2, 8, 10. Decisions D-04, D-13, D-16, D-17.

------------------------------------------------------------------
-- 1. Manila's date (review finding 6)
------------------------------------------------------------------
-- current_date is UTC on Supabase, so between midnight and 8am Manila it still reads as yesterday. Every analytic
-- uses this instead. The app should still pass the shop's own date, but the default must be right on its own.
create or replace function public.manila_today()
returns date language sql stable security invoker set search_path = '' as $$
  select (now() at time zone 'Asia/Manila')::date
$$;
revoke all on function public.manila_today() from public, anon;
grant execute on function public.manila_today() to authenticated;

------------------------------------------------------------------
-- 2. The time a sale happened (brief step 0)
------------------------------------------------------------------
-- The brief asks for sales.sold_at (timestamptz), not the sale_time (time) column migration 033 added. sold_at keeps
-- the date and the zone together, which is what busiest-hours and the Stage 3 POS imports both need.
alter table public.sales add column if not exists sold_at timestamptz;

comment on column public.sales.sold_at is
  'When the sale actually happened. Set automatically for a sale recorded today (Manila); left empty for a back-dated '
  'sale, because the time is not known, and for imported rows until Stage 3 fills it from the other system. Rows '
  'without it are simply left out of the busiest-hours count.';

-- Drop the unused sale_time column from 033, but only if nothing ever wrote to it. Nothing does: 033 added the column
-- and no code sets it. The guard means this migration can never destroy data even if that changes.
-- The inner query is run through execute so it is only parsed once the column is known to exist. Written as one
-- condition it fails on the second run, because Postgres plans the whole expression and sale_time is gone by then.
do $$
declare v_has_data boolean;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'sales' and column_name = 'sale_time') then
    execute 'select exists (select 1 from public.sales where sale_time is not null)' into v_has_data;
    if not v_has_data then
      alter table public.sales drop column sale_time;
      raise notice '037: dropped the unused sales.sale_time column from migration 033 (it held no data)';
    else
      raise notice '037: kept sales.sale_time because it holds data; nothing was destroyed';
    end if;
  end if;
end $$;

-- A sale recorded for today gets the current time; a back-dated one is left empty. Done in a trigger so create_sale
-- and every other path are covered without touching them.
create or replace function public.set_sold_at()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.sold_at is null and new.sale_date = (now() at time zone 'Asia/Manila')::date then
    new.sold_at := now();
  end if;
  return new;
end $$;

drop trigger if exists sales_set_sold_at on public.sales;
create trigger sales_set_sold_at before insert on public.sales
  for each row execute function public.set_sold_at();

-- Backfill, once: only where the sale was entered on the day it happened, so created_at is a believable time for it.
-- Anything else stays empty rather than being given an invented time.
update public.sales
   set sold_at = created_at
 where sold_at is null
   and sale_date = (created_at at time zone 'Asia/Manila')::date;

------------------------------------------------------------------
-- 3. Projected sales — rewritten
------------------------------------------------------------------
-- What changed from 033/034, and why each one matters:
--
-- * Permissions (finding 1). Both functions ran as the signed-in person, so row-level security quietly narrowed the
--   forecast to that person's own sales. A cashier saw "PHP 100 a day" and had no way to know it was their slice and
--   not the shop's. A part-figure presented as the whole is worse than no figure, so this now refuses outright.
--
-- * The window ends yesterday (finding 2). Today is a part-day: counting it as a whole one drags every average down,
--   by 12.5% in the review's example and more the earlier in the day you look. "Today so far" belongs on the screen
--   as its own number, not mixed into the history.
--
-- * The median, not the average (finding 3). Migration 034 stopped a freak sale on a weekday that had only sold once
--   or twice, but left the case where the weekday sells every week and one of those days is enormous: eight ordinary
--   Thursdays plus one PHP 60M order still averaged PHP 7.5M. The median of those nine days is the ordinary Thursday.
--   This is the real fix; 034's gate stays because it answers a different question (too little to go on at all).
--
-- * Trend, range, month and accuracy (brief step 1). The forecast now multiplies by how the last 28 days compare with
--   the 28 before, limited to 0.7-1.3 so one odd month cannot run away with it, and reports how far out the same
--   method would have been over the last 4 full weeks. That last figure is the honest test of the whole method: if it
--   cannot predict weeks that already happened, it should not be trusted about next week either.
create or replace function public.sales_forecast(
  p_business_id uuid, p_days int default 14, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_days int := public.insight_guard(p_business_id, p_days, 31);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;                       -- the last COMPLETE day: yesterday
  v_window int := 56;               -- 8 weeks of history
  v_min_history int := 28;          -- D-04: at least 4 weeks
  v_min_weekday int := 3;           -- D-04: at least 3 of that weekday
  v_min_selling int := 3;           -- D-16: and at least 3 of those must have sold
  v_first date;
  v_from date;
  v_hist_from date;   -- start of the one pass: far enough back for the accuracy check's training window
  v_daily jsonb;      -- the daily totals, gathered once and reused by every step below
  v_history int;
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
begin
  -- Finding 1: analytics is a report, and a sales forecast built under row-level security would silently cover only
  -- part of the business. Refuse rather than mislead. has_perm already lets owners and admins through.
  if not public.has_perm(p_business_id, 'view_reports') then
    raise exception 'You need the "See reports" permission to view analytics' using errcode = '42501';
  end if;
  if not public.has_perm(p_business_id, 'view_all_sales') then
    raise exception 'You need the "See all sales" permission, because a forecast covers the whole business'
      using errcode = '42501';
  end if;

  v_end := v_today - 1;   -- finding 2
  select min(s.sale_date) into v_first from public.sales s where s.business_id = p_business_id;
  if v_first is null or v_first > v_end then
    return jsonb_build_object('enough_data', false, 'reason', 'no_sales', 'history_days', 0,
                              'needs_days', v_min_history, 'as_of', v_today, 'days', '[]'::jsonb);
  end if;

  v_from := greatest(v_first, v_end - (v_window - 1));
  v_history := (v_end - v_from) + 1;

  if v_history < v_min_history then
    return jsonb_build_object('enough_data', false, 'reason', 'not_enough_history', 'history_days', v_history,
                              'needs_days', v_min_history, 'days_to_go', v_min_history - v_history,
                              'as_of', v_today, 'from', v_from, 'to', v_end, 'days', '[]'::jsonb);
  end if;

  -- Every figure below comes from the same one pass over the sales table. The daily totals are gathered once, into
  -- v_daily, and every later step reads them from there instead of going back to the table.
  --
  -- This matters more than it looks. Written the obvious way, the accuracy check re-derived a weekday median straight
  -- from `sales` for each of 4 weeks x 7 days, so one call ran 28 separate 56-day scans and took 1.8 SECONDS on
  -- 60,000 sales - far past the 200 ms the Insights tab needs (Optimization.md rule 7). Gathering once and working
  -- over roughly 84 rows in memory brings the same answer back in milliseconds.
  --
  -- The range starts 83 days before the last complete day, because the oldest thing anything needs is the training
  -- window for the fourth week back: (v_end - 27) - 56.
  v_hist_from := greatest(v_first, v_end - 83);

  select jsonb_agg(jsonb_build_object('d', x.day, 'w', x.dow, 't', x.total) order by x.day)
    into v_daily
    from (select cal.day::date as day,
                 extract(isodow from cal.day)::int as dow,
                 coalesce(sum(s.amount), 0)::numeric as total
            from generate_series(v_hist_from, v_end, interval '1 day') cal(day)
            left join public.sales s
              on s.business_id = p_business_id and s.sale_date = cal.day::date
           group by cal.day) x;

  -- Trend: the last 28 complete days against the 28 before them, held between 0.7 and 1.3 (brief step 1).
  --
  -- Compared as the MIDDLE day of each period, not the total. Totals have the same weakness as the average the
  -- median replaced below: one PHP 60M order in the recent period sends the ratio through the roof, and although the
  -- 0.7-1.3 clamp stops it becoming absurd, it still pins the trend at 1.3 and lifts every projection by 30% off the
  -- back of a single day. Comparing typical days answers the question actually being asked - is business picking up
  -- or slowing down - and one freak day cannot move it.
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

  -- The median, lowest and highest per weekday, over the last 8 weeks only.
  with daily as (
    select (e->>'d')::date as day, (e->>'w')::int as dow, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
     where (e->>'d')::date >= v_from
  ), per_dow as (
    select dow,
           round(percentile_cont(0.5) within group (order by total)::numeric, 2) as mid,  -- finding 3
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
           'date', j.day,
           'weekday', j.dow,
           'projected', case when j.basis = 'ok' then round(j.mid * v_trend, 2)
                             when j.basis = 'closed' then 0.00 end,
           'low',  case when j.basis = 'ok' then round(j.lo * v_trend, 2) end,
           'high', case when j.basis = 'ok' then round(j.hi * v_trend, 2) end,
           'basis', j.basis,
           'weeks_seen', j.weeks_seen,
           'days_with_sales', j.sold
         ) order by j.day),
         sum(case when j.basis = 'ok' then round(j.mid * v_trend, 2) else 0 end),
         count(*) filter (where j.basis in ('ok', 'closed'))
    into v_days_out, v_total, v_counted
    from judged j;

  -- This month: what has actually been taken so far (today included), plus the projection for the days still to come.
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

  -- How far out this same method would have been over the last 4 complete weeks. For each week, the weekday medians
  -- are built only from the 56 days BEFORE that week, so the check never sees the answer it is predicting. All of it
  -- reads v_daily, so no part of this goes back to the sales table.
  with daily as (
    select (e->>'d')::date as day, (e->>'w')::int as dow, (e->>'t')::numeric as total
      from jsonb_array_elements(v_daily) e
  ), weeks as (
    select k, v_end - (k * 7) + 1 as w_start, v_end - ((k - 1) * 7) as w_end
      from generate_series(1, 4) k
     where v_end - (k * 7) + 1 >= v_first + 56     -- only weeks with a full training window behind them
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
    'enough_data', true,
    'reason', null,
    'as_of', v_today,
    'history_days', v_history,
    'needs_days', v_min_history,
    'needs_weekday', v_min_weekday,
    'needs_selling_days', v_min_selling,
    'from', v_from,
    'to', v_end,                                   -- yesterday: the last complete day
    'trend', round(v_trend, 4),
    'weekday_median', v_dow,
    'days', coalesce(v_days_out, '[]'::jsonb),
    'total', round(coalesce(v_total, 0), 2),
    'days_counted', coalesce(v_counted, 0),
    'days_asked', v_days,
    'daily_average', case when coalesce(v_counted, 0) > 0 then round(coalesce(v_total, 0) / v_counted, 2) else 0 end,
    'month_actual_so_far', round(v_month_actual, 2),
    'month_projected_rest', round(v_month_projected, 2),
    'month_total', round(v_month_actual + v_month_projected, 2),
    -- null until 4 complete weeks can be checked against a full training window; the screen shows nothing rather
    -- than a reassuring number it has not earned.
    'usually_within_percent', v_accuracy
  );
end $$;
revoke all on function public.sales_forecast(uuid, int, date) from public, anon;
grant execute on function public.sales_forecast(uuid, int, date) to authenticated;

------------------------------------------------------------------
-- 4. Days of stock left — rewritten
------------------------------------------------------------------
-- Findings 2, 4, 5 and 6. Every item now carries a status instead of a bare enough_data flag, because "no number"
-- had four different meanings and the screen could not tell them apart:
--
--   'ok'               a real figure: days left and a run-out date
--   'out_now'          stock is 0 or below. Finding 4: dividing a negative stock by a daily rate produced a run-out
--                      date in the PAST, which read as though the shop had already failed to reorder on time
--   'not_selling'      the item has sold before, but not once in the last 28 days. Finding 5: this used to look
--                      identical to a brand-new item, so the screen would say "still gathering history" about stock
--                      that is actually dead - the very thing the dead-stock analytic exists to surface
--   'not_enough_data'  genuinely new: under 14 days since its first sale (D-04)
--
-- Quantities only: no cost, price or stock value is read or returned, so no view_costs permission is involved.
create or replace function public.stock_runout(
  p_business_id uuid, p_limit int default 50, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.insight_guard(p_business_id, p_limit, 200);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;
  v_window int := 28;
  v_min_days int := 14;
  v_from date;
  v_items jsonb;
  v_ok int; v_out int; v_idle int; v_new int;
begin
  -- Deliberately NO view_reports check here, unlike sales_forecast. The brief (§3) and the review both put stock
  -- quantities outside the reports permission: they are not money and not secret, and anyone who can open Products
  -- already sees stock on hand. The person this answer is most useful to is the stock clerk doing the reordering,
  -- who may well have "Manage stock" and not "See reports"; gating it would lock out exactly the right reader.
  -- The Insights TAB still needs view_reports - that is the screen's job, not this function's.
  --
  -- The module must be on, though: without inventory there is nothing to run out of.
  if not coalesce((select (b.modules ->> 'inventory')::boolean from public.businesses b where b.id = p_business_id), false) then
    raise exception 'The inventory module is off for this business' using errcode = '42501';
  end if;

  v_end := v_today - 1;                     -- finding 2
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
    -- has this item EVER moved, even before the window? This is what separates dead stock from a new item.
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
           -- Worked out whenever there is enough history, INCLUDING for an item that has run out. "You are selling 5
           -- a day and you have none left" is the most useful thing this function can say about an empty shelf, and
           -- it is what decides how urgently to reorder. Only days_left and the run-out date need stock in hand.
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
    -- most urgent first: running out soonest, then out of stock, then everything else
    select * from scored
     order by case status when 'ok' then 0 when 'out_now' then 1 when 'not_selling' then 2 else 3 end,
              case when status = 'ok' then stock_qty / daily_use end asc nulls last,
              name
     limit v_limit
  )
  select jsonb_agg(jsonb_build_object(
           'product_id', s.id,
           'name', s.name,
           'unit', s.unit,
           'stock_qty', s.stock_qty,
           'reorder_level', s.reorder_level,
           'daily_use', s.daily_use,
           'days_left', case when s.status = 'ok' then floor(s.stock_qty / s.daily_use)::int
                             when s.status = 'out_now' then 0 end,
           -- finding 4: no run-out date for something already out; 0 days left says it plainly
           'runout_date', case when s.status = 'ok' then v_today + floor(s.stock_qty / s.daily_use)::int end,
           'days_of_data', s.days_of_data,
           'status', s.status,
           'below_reorder_level', (s.reorder_level is not null and s.stock_qty <= s.reorder_level)
         ) order by case s.status when 'ok' then 0 when 'out_now' then 1 when 'not_selling' then 2 else 3 end,
                    case when s.status = 'ok' then s.stock_qty / s.daily_use end asc nulls last,
                    s.name),
         max(t.c_ok), max(t.c_out), max(t.c_idle), max(t.c_new)
    into v_items, v_ok, v_out, v_idle, v_new
    from page s cross join totals t;

  return jsonb_build_object(
    'as_of', v_today,
    'counted_to', v_end,
    'window_days', v_window,
    'needs_days', v_min_days,
    'counted', coalesce(v_ok, 0),
    'out_of_stock', coalesce(v_out, 0),
    'not_selling', coalesce(v_idle, 0),
    'still_gathering', coalesce(v_new, 0),
    'items', coalesce(v_items, '[]'::jsonb)
  );
end $$;
revoke all on function public.stock_runout(uuid, int, date) from public, anon;
grant execute on function public.stock_runout(uuid, int, date) to authenticated;
