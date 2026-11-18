-- BizPilot migration 033 — Analytics part 1: projected sales and days of stock left.
-- Run AFTER 032. Safe to re-run. Only adds one column, two indexes and two functions; the app version before this keeps working.
--
-- What this adds (Stage 2 of PROJECT_ROADMAP.md, decisions D-01, D-04 and D-05 in Changelog.md):
--   sales_forecast(business, days, today)   Projected sales for the next few days, from this business's own
--                                           day-of-week pattern over the last 8 weeks.
--   stock_runout(business, limit, today)    How many days of stock each item has left, and the date it runs out,
--                                           from what selling actually took out of stock over the last 4 weeks.
--   sales.sale_time                         The time of day a sale happened (owner's answer 7, 16 Nov). Nothing fills
--                                           it in yet; "busiest hours" needs it, and it must start collecting now so
--                                           there is history to show later. Old sales keep NULL and are simply not counted.
--
-- The "not enough data yet" rule (decision D-04, owner accepted 16 Nov). A forecast on thin history is worse than no
-- forecast, because one bad reorder suggestion loses a customer for good. So:
--   * Projected sales need at least 28 days of history AND at least 3 earlier examples of the weekday being projected.
--     A day that misses only the second test is returned with projected = null, so the screen can show the rest.
--   * Days of stock left needs at least 14 days of sales history for that item. Items below that come back with
--     enough_data = false and no number, never a guess.
--
-- Both functions are SECURITY INVOKER, so the caller's own row-level rules and permission switches apply exactly as on
-- every other screen: a person who may only see their own sales gets a forecast built from their own sales.
-- Neither function reads a cost, a price or a stock value, so neither needs the "See cost prices and profit" switch
-- from migration 027 and neither can leak one. Days of stock left is a quantity, and it is useful to a stock clerk.
--
-- Rules touched: Security.md 4, 7, 15, 18, 28 · Optimization.md 1, 2, 8, 10.

------------------------------------------------------------------
-- 0. Time of day on a sale, and the indexes the two functions need
------------------------------------------------------------------
-- sales is not one of the three tables whose cost columns migration 027 revoked (products, sale_items,
-- stock_movements), so a new column here needs no extra grant: authenticated already has table-level SELECT on sales.
alter table public.sales add column if not exists sale_time time;

comment on column public.sales.sale_time is
  'Local time of day (Asia/Manila) the sale was recorded. Null for sales made before migration 033 and for imported '
  'rows that carry no time. Used by the busiest-hours analytics; rows without it are left out of that count.';

-- Daily totals per business over a date range (sales_forecast).
create index if not exists sales_business_date_idx on public.sales (business_id, sale_date);
-- What left stock, per item, over a date range (stock_runout).
create index if not exists stock_movements_usage_idx
  on public.stock_movements (business_id, product_id, movement_date)
  where movement_type in ('sale', 'recipe_use', 'sale_return');

------------------------------------------------------------------
-- 0b. Finish decision D-12 on stock_movements
------------------------------------------------------------------
-- D-12 (Changelog.md, 16 Nov) replaced the per-row membership test in the read rules with the "once per query" form,
-- measured at 506 ms -> 38 ms on the Appointments page. Migrations 031 and 032 converted products, sales and
-- sale_items; stock_movements was missed and is still on the per-row form. It is the table stock_runout reads, and
-- the query plan shows is_business_member() being called for every one of the 63,000 movement rows it touches, which
-- is where ~250 ms of a ~290 ms call goes.
--
-- THIS IS THE SAME RULE, WRITTEN DIFFERENTLY, NOT A WEAKER ONE (Agents.md §2 rule 2, Security.md 4 and 23):
--   is_business_member(business_id)  is true exactly when  business_id is one of my_business_ids().
-- my_business_ids() returns the businesses this caller belongs to and nothing else, so the set of visible rows is
-- identical; Postgres can simply work the set out once per query instead of once per row. The access test in
-- supabase/tests/09_test_033_analytics.sql runs owner, staff, another business's owner and a signed-out visitor
-- against this table before and after, and the rows each one can see do not change.
drop policy if exists "Members can view stock movements" on public.stock_movements;
create policy "Members can view stock movements" on public.stock_movements
  for select using (business_id in (select public.my_business_ids()));

------------------------------------------------------------------
-- 1. Shared guard
------------------------------------------------------------------
-- Same shape as list_guard (migration 031): signed in, a member of this business, and a sane limit.
create or replace function public.insight_guard(p_business_id uuid, p_days int, p_max int)
returns int language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_business_id is null or not public.is_business_member(p_business_id) then
    raise exception 'You are not a member of this business' using errcode = '42501';
  end if;
  -- Security.md 34 as decision D-10 keeps it: a whole number, at least 1, with an upper limit.
  return least(greatest(coalesce(p_days, 7), 1), p_max);
end $$;
revoke all on function public.insight_guard(uuid, int, int) from public, anon;
grant execute on function public.insight_guard(uuid, int, int) to authenticated;

------------------------------------------------------------------
-- 2. Projected sales
------------------------------------------------------------------
-- How it works, in plain words: look at the last 8 weeks. Work out what an average Monday took, an average Tuesday,
-- and so on, counting days with no sales as zero so a quiet day is not hidden. Project each coming day as its own
-- weekday's average. A business that sells far more on Saturdays sees that in the forecast.
--
-- p_today lets the app pass the shop's own date (Asia/Manila), because the database's current_date is UTC and would
-- roll over at 8am local time.
--
-- Returns:
--   { enough_data, reason, history_days, needs_days, from, to, weekday_average: [...7],
--     days: [{ date, weekday, projected, weeks_seen, days_with_sales }], total, daily_average }
-- projected is null for a day with fewer than 3 earlier examples of that weekday; total adds up only the days that
-- have a number.
--
-- weeks_seen counts how many times that weekday appears in the window; days_with_sales counts how many of those
-- actually sold something. The two differ, and the screen should show both, because they mean different things:
--   * A shop closed every Sunday has weeks_seen 8, days_with_sales 0, and projects 0.00. That is correct, not missing
--     data: the shop really does take nothing on Sundays, and the D-04 gate is about how many Sundays we have seen.
--   * A shop that sold on one Wednesday out of eight projects one eighth of that day's takings. Honest arithmetic, but
--     a thin basis, so the screen can warn on a low days_with_sales rather than present it as a firm number.
create or replace function public.sales_forecast(
  p_business_id uuid, p_days int default 7, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_days int := public.insight_guard(p_business_id, p_days, 31);
  v_today date := coalesce(p_today, current_date);
  v_window int := 56;              -- 8 weeks of history to average over
  v_min_history int := 28;         -- decision D-04: at least 4 weeks
  v_min_weekday int := 3;          -- decision D-04: at least 3 of that weekday
  v_first date;
  v_from date;
  v_history int;
  v_dow jsonb;
  v_days_out jsonb;
  v_total numeric;
begin
  -- The first sale this caller can see. Nothing before it counts as a quiet day: the business did not exist yet.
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

  -- One pass: every date in the window, with that day's takings (0 when nothing was sold), then averaged per weekday.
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
           count(*)::int as n,                                  -- how many of that weekday are in the window
           count(*) filter (where total > 0)::int as n_sold     -- how many of those actually sold something
      from daily group by dow
  )
  select jsonb_object_agg(dow, jsonb_build_object('average', avg_total, 'days', n, 'sold', n_sold))
    into v_dow from per_dow;

  -- Project each of the next v_days days from its own weekday's average.
  with future as (
    select d::date as day, extract(isodow from d)::int as dow
      from generate_series(v_today + 1, v_today + v_days, interval '1 day') d
  )
  select jsonb_agg(jsonb_build_object(
           'date', f.day,
           'weekday', f.dow,
           'projected', case when coalesce((v_dow -> f.dow::text ->> 'days')::int, 0) >= v_min_weekday
                             then (v_dow -> f.dow::text ->> 'average')::numeric end,
           'weeks_seen', coalesce((v_dow -> f.dow::text ->> 'days')::int, 0),
           'days_with_sales', coalesce((v_dow -> f.dow::text ->> 'sold')::int, 0)
         ) order by f.day),
         sum(case when coalesce((v_dow -> f.dow::text ->> 'days')::int, 0) >= v_min_weekday
                  then (v_dow -> f.dow::text ->> 'average')::numeric else 0 end)
    into v_days_out, v_total
    from future f;

  return jsonb_build_object(
    'enough_data', true,
    'reason', null,
    'history_days', v_history,
    'needs_days', v_min_history,
    'needs_weekday', v_min_weekday,
    'from', v_from,
    'to', v_today,
    'weekday_average', v_dow,
    'days', coalesce(v_days_out, '[]'::jsonb),
    'total', round(coalesce(v_total, 0), 2),
    'daily_average', case when v_days > 0 then round(coalesce(v_total, 0) / v_days, 2) else 0 end
  );
end $$;
revoke all on function public.sales_forecast(uuid, int, date) from public, anon;
grant execute on function public.sales_forecast(uuid, int, date) to authenticated;

------------------------------------------------------------------
-- 3. Days of stock left
------------------------------------------------------------------
-- Usage comes from stock_movements, not from sale_items, because that is what actually left the shelf: a sold product
-- writes a 'sale' row and a sold dish writes a 'recipe_use' row for each ingredient (create_sale, migration 014/015).
-- Reading the movements therefore covers dishes and their ingredients without repeating the recipe arithmetic, and a
-- returned item ('sale_return', a positive quantity) correctly reduces the usage figure.
-- Deliberately left out: 'stock_in', 'adjustment' and 'damaged' are not demand, so they must not drive a run-out date.
--
-- No cost, price or stock value is read or returned, so this needs no "See cost prices and profit" permission.
--
-- Returns:
--   { as_of, window_days, needs_days, counted, skipped,
--     items: [{ product_id, name, unit, stock_qty, reorder_level, daily_use, days_left, runout_date,
--               days_of_data, enough_data }] }
-- Most urgent first. Items still gathering history come last, with enough_data = false and no numbers.
create or replace function public.stock_runout(
  p_business_id uuid, p_limit int default 50, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.insight_guard(p_business_id, p_limit, 200);
  v_today date := coalesce(p_today, current_date);
  v_window int := 28;        -- average usage over the last 4 weeks
  v_min_days int := 14;      -- decision D-04: an item needs 14 days of sales history
  v_from date := v_today - (v_window - 1);
  v_items jsonb;
  v_counted int;
  v_skipped int;
begin
  with stocked as (
    -- The items this can be about at all. Named first so the movement scan below only groups rows that belong to one
    -- of them, instead of every movement the business ever made (Optimization.md rules 8 and 10).
    select p.id, p.name, p.unit, p.stock_qty, p.reorder_level
      from public.products p
     where p.business_id = p_business_id
       and p.is_active
       and p.track_stock
  ), used as (
    -- One grouped pass over the movements in the window: no per-product query (Optimization.md rule 1).
    select m.product_id,
           -sum(m.quantity)::numeric as qty_used,   -- sale and recipe_use are negative; sale_return is positive
           min(m.movement_date) as first_use
      from public.stock_movements m
      join stocked s on s.id = m.product_id
     where m.business_id = p_business_id
       and m.movement_type in ('sale', 'recipe_use', 'sale_return')
       and m.movement_date between v_from and v_today
     group by m.product_id
  ), rated as (
    select p.id, p.name, p.unit, p.stock_qty, p.reorder_level,
           coalesce(u.qty_used, 0) as qty_used,
           -- Days of history for THIS item, counted from its first movement inside the window. An item that has sold
           -- for years hits the window start and reports the full 28; an item first sold 10 days ago reports 10 and is
           -- held back by the 14-day rule below. (first_use is already >= v_from, so it is used directly: taking the
           -- earlier of the two would hand every new item the full window and defeat decision D-04.)
           case when u.first_use is null then 0 else (v_today - u.first_use) + 1 end as days_of_data
      from stocked p
      left join used u on u.product_id = p.id
  ), scored as (
    select r.*,
           (r.days_of_data >= v_min_days and r.qty_used > 0) as enough,
           case when r.days_of_data >= v_min_days and r.qty_used > 0
                then round(r.qty_used / r.days_of_data, 4) end as daily_use
      from rated r
  ), totals as (
    -- Counted over EVERY tracked item, not only the page returned, so the screen can say "showing 50 of 2,400"
    -- and "120 still gathering history" truthfully.
    select count(*) filter (where enough)::int as c_ok,
           count(*) filter (where not enough)::int as c_new
      from scored
  ), page as (
    select * from scored
     order by enough desc,
              case when enough then stock_qty / daily_use end asc nulls last,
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
           'days_left', case when s.enough then floor(s.stock_qty / s.daily_use)::int end,
           'runout_date', case when s.enough then v_today + floor(s.stock_qty / s.daily_use)::int end,
           'days_of_data', s.days_of_data,
           'enough_data', s.enough
         ) order by s.enough desc,
                    case when s.enough then s.stock_qty / s.daily_use end asc nulls last,
                    s.name),
         max(t.c_ok), max(t.c_new)
    into v_items, v_counted, v_skipped
    from page s cross join totals t;

  return jsonb_build_object(
    'as_of', v_today,
    'window_days', v_window,
    'needs_days', v_min_days,
    'counted', coalesce(v_counted, 0),
    'skipped', coalesce(v_skipped, 0),
    'items', coalesce(v_items, '[]'::jsonb)
  );
end $$;
revoke all on function public.stock_runout(uuid, int, date) from public, anon;
grant execute on function public.stock_runout(uuid, int, date) to authenticated;
