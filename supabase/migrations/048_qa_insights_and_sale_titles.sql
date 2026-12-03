-- BizPilot migration 048 — live QA findings 8, 9, 10, 12, 16 and 20 (docs/reviews/2026-12-02-live-qa-break-test.md).
-- Safe to re-run: the three functions are `create or replace`, and their grants are restated in full.
--
--   1. stock_runout    an item with no sales for 14 days is "not selling", not "runs out in 5 days"        (8)
--   2. product_movers  the same 14-day rule ("stopped", not "slowing down -78%"), and a trend that one large
--                      order alone produces is reported as "one large order"                               (9, 10)
--   3. create_sale     sale titles group repeated items ("Caffe Latte ×2"); a quantity that is too large or
--                      has more than 3 decimals gets its own message before anything is written           (12, 16, 20)
--
-- Undo: re-run the definitions from 042 (stock_runout), 045 (product_movers) and 015 (create_sale).
-- Tested on a scratch Postgres 17 (supabase/tests/22_test_048_qa.sql), never on the live project.


------------------------------------------------------------------------------------------------------------------
-- 1. Days of stock left: an item that stopped selling is not running out
------------------------------------------------------------------------------------------------------------------
-- WHY. The rate is the last 28 days' use spread over 28 days. A cake dropped from the menu three weeks ago still has
-- five days of sales in that window, so it got a rate, a run-out date "in 5 days", the "Running out" label and a place
-- in the Overview's restock count. Nobody restocks an item they have stopped selling.
-- WHAT. If an item's last sale (or last use in a dish) is 14 or more days before the last counted day, it is
-- 'not_selling', the same status dead stock already has, so every screen already words it and leaves it out of the
-- restock count. Each item now also carries 'last_sold', so the screen can say when.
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
  v_idle_days int := 14;        -- migration 048: no sale for this long means the item is not selling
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
           min(m.movement_date) as first_use,
           max(m.movement_date) filter (where m.movement_type in ('sale', 'recipe_use')) as last_use
      from public.stock_movements m
      join stocked s on s.id = m.product_id
     where m.business_id = p_business_id
       and m.movement_type in ('sale', 'recipe_use', 'sale_return')
       and m.movement_date between v_from and v_end
     group by m.product_id
  ), ever as (
    select m.product_id, max(m.movement_date) as last_before
      from public.stock_movements m
      join stocked s on s.id = m.product_id
     where m.business_id = p_business_id
       and m.movement_type in ('sale', 'recipe_use')
       and m.movement_date < v_from
     group by m.product_id
  ), rated as (
    select p.id, p.name, p.unit, p.stock_qty, p.reorder_level,
           coalesce(u.qty_used, 0) as qty_used,
           -- Review finding 2 (042): an item already selling before the window is rated over all 28 days.
           case when e.product_id is not null then v_window
                when u.first_use is null then 0
                else (v_end - u.first_use) + 1 end as days_of_data,
           (e.product_id is not null) as sold_before,
           coalesce(u.last_use, e.last_before) as last_sold
      from stocked p
      left join used u on u.product_id = p.id
      left join ever e on e.product_id = p.id
  ), scored as (
    select r.*,
           case when r.stock_qty <= 0                                   then 'out_now'
                when r.qty_used <= 0 and r.sold_before                  then 'not_selling'
                when r.last_sold is not null
                 and r.last_sold <= v_end - v_idle_days                 then 'not_selling'
                when r.days_of_data < v_min_days or r.qty_used <= 0     then 'not_enough_data'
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
    -- Review finding 1 (042): out of stock comes first.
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
           'last_sold', s.last_sold,
           'below_reorder_level', (s.reorder_level is not null and s.stock_qty <= s.reorder_level)
         ) order by case s.status when 'out_now' then 0 when 'ok' then 1 when 'not_selling' then 2 else 3 end,
                    case when s.status = 'ok' then s.stock_qty / s.daily_use end asc nulls last,
                    s.name),
         max(t.c_ok), max(t.c_out), max(t.c_idle), max(t.c_new)
    into v_items, v_ok, v_out, v_idle, v_new
    from page s cross join totals t;

  return jsonb_build_object(
    'as_of', v_today, 'counted_to', v_end,
    'window_days', v_window, 'needs_days', v_min_days, 'idle_days', v_idle_days,
    'counted', coalesce(v_ok, 0), 'out_of_stock', coalesce(v_out, 0),
    'not_selling', coalesce(v_idle, 0), 'still_gathering', coalesce(v_new, 0),
    'items', coalesce(v_items, '[]'::jsonb));
end $$;
revoke all on function public.stock_runout(uuid, int, date) from public, anon;
grant execute on function public.stock_runout(uuid, int, date) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 2. Fast and slow movers: stopped items, and trends that are really one order
------------------------------------------------------------------------------------------------------------------
-- WHY (finding 10). "Stopped" needed a completely empty 4 weeks. A cake dropped 3 weeks ago still had 5 selling days
-- in the window, so it read "Slowing down -78%". WHAT: the 14-day rule from section 1. An item whose last sale is 14
-- or more days old is 'stopped', and 'last_sold' says when.
--
-- WHY (finding 9). One parish order of 120 plates was 29% of Chicken Adobo Rice's 4 weeks. The 045 rule only steps in
-- above half a window, so the item read "Selling faster +64%"; without that one order it is +17%, steady.
-- WHAT. When a trend is claimed, and the window that drives it (the recent one for a rise, the earlier one for a fall)
-- has a single line that is over 20% of it AND at least 5 times that window's usual (median) line, the change is
-- worked out again with that line taken out of THAT window only. If the trend no longer clears 25%, the verdict is
-- 'one_off'. 045 rejected trimming both windows of every item, because that flagged a rice shop selling 3 sacks every
-- week. Here only a claimed trend is re-checked, and only for a line far bigger than the item's normal order, so a
-- steady rice shop still reads "Steady" and one that grows from 3-sack to 4-sack orders still reads "Selling faster"
-- (both tested).
create or replace function public.product_movers(
  p_business_id uuid, p_limit int default 50, p_today date default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.insight_guard(p_business_id, p_limit, 200);
  v_today date := coalesce(p_today, public.manila_today());
  v_end date;
  v_window int := 28;           -- each half; 56 days in all, matching sales_forecast
  v_min_days int := 3;          -- D-16: three examples, per item, per window
  v_move numeric := 0.25;       -- below this the wording would outrun the arithmetic
  v_dominant numeric := 0.5;    -- one line being more than this much of a window means the window is that line
  v_large numeric := 0.2;       -- migration 048: a line this share of a window, and
  v_outlier numeric := 5;       -- this many times the window's median line, is checked for making the trend alone
  v_idle_days int := 14;        -- migration 048: no sale for this long means the item has stopped
  v_recent_from date;
  v_prior_from date;
  v_items jsonb;
  v_rising int; v_falling int; v_steady int; v_new int; v_stopped int; v_thin int; v_oneoff int;
begin
  if not public.has_perm(p_business_id, 'view_reports') then
    raise exception 'You need the "See reports" permission to view analytics' using errcode = '42501';
  end if;
  if not public.has_perm(p_business_id, 'view_all_sales') then
    raise exception 'You need the "See all sales" permission, because this covers every sale in the business'
      using errcode = '42501';
  end if;

  v_end := v_today - 1;                        -- today is a part-day and never counts as a whole one
  v_recent_from := v_end - (v_window - 1);
  v_prior_from  := v_end - (v_window * 2 - 1);

  with lines as (
    select si.product_id,
           s.sale_date >= v_recent_from as is_recent,
           s.sale_date,
           si.quantity,
           si.line_total
      from public.sales s
      join public.sale_items si on si.sale_id = s.id and si.business_id = s.business_id
     where s.business_id = p_business_id
       and s.sale_date between v_prior_from and v_end
       and si.product_id is not null
  ), per_window as (
    select product_id, is_recent,
           sum(quantity)::numeric            as qty,
           sum(line_total)::numeric          as revenue,
           count(distinct sale_date)::int    as selling_days,
           max(quantity)::numeric            as biggest_line,
           (percentile_cont(0.5) within group (order by quantity))::numeric as median_line,
           max(sale_date)                    as last_day
      from lines group by product_id, is_recent
  ), joined as (
    select p.id, p.name, p.unit,
           coalesce(r.qty, 0)          as recent_qty,
           coalesce(r.revenue, 0)      as recent_revenue,
           coalesce(r.selling_days, 0) as recent_days,
           coalesce(r.biggest_line, 0) as recent_biggest,
           coalesce(o.qty, 0)          as prior_qty,
           coalesce(o.selling_days, 0) as prior_days,
           coalesce(o.biggest_line, 0) as prior_biggest,
           coalesce(r.median_line, 0)  as recent_median,
           coalesce(o.median_line, 0)  as prior_median,
           coalesce(r.last_day, o.last_day) as last_sold
      from public.products p
      left join per_window r on r.product_id = p.id and r.is_recent
      left join per_window o on o.product_id = p.id and not o.is_recent
     where p.business_id = p_business_id and p.is_active
       and (r.product_id is not null or o.product_id is not null)
  ), measured as (
    select j.*,
           case when j.prior_qty > 0 then (j.recent_qty - j.prior_qty) / j.prior_qty end as change_all,
           -- the rise without the recent window's biggest line
           case when j.prior_qty > 0 then (j.recent_qty - j.recent_biggest - j.prior_qty) / j.prior_qty end
             as change_wo_recent,
           -- the fall without the earlier window's biggest line
           case when j.prior_qty - j.prior_biggest > 0
                then (j.recent_qty - (j.prior_qty - j.prior_biggest)) / (j.prior_qty - j.prior_biggest) end
             as change_wo_prior
      from joined j
  ), judged as (
    select m.*,
           case
             when m.recent_qty = 0 and m.prior_qty > 0 then 'stopped'
             when m.last_sold <= v_end - v_idle_days then 'stopped'
             when m.prior_qty = 0 and m.recent_qty > 0 then 'new'
             when m.recent_days < v_min_days or m.prior_days < v_min_days then 'too_few_sales'
             when m.change_all is null then 'too_few_sales'
             -- Rule 2 (045): more than half of a window came from one line.
             when m.recent_biggest > m.recent_qty * v_dominant
               or m.prior_biggest  > m.prior_qty  * v_dominant then 'one_off'
             -- Rule 2b (048): the trend disappears once the one large line behind it is set aside.
             when m.change_all >= v_move and m.recent_biggest > m.recent_qty * v_large
              and m.recent_biggest >= m.recent_median * v_outlier
              and m.change_wo_recent < v_move then 'one_off'
             when m.change_all <= -v_move and m.prior_biggest > m.prior_qty * v_large
              and m.prior_biggest >= m.prior_median * v_outlier
              and coalesce(m.change_wo_prior, 0) > -v_move then 'one_off'
             when abs(m.change_all) < v_move then 'steady'
             when m.change_all > 0 then 'rising' else 'falling'
           end as status
      from measured m
  ), totals as (
    select count(*) filter (where status = 'rising')::int        as c_rising,
           count(*) filter (where status = 'falling')::int       as c_falling,
           count(*) filter (where status = 'steady')::int        as c_steady,
           count(*) filter (where status = 'new')::int           as c_new,
           count(*) filter (where status = 'stopped')::int       as c_stopped,
           count(*) filter (where status = 'too_few_sales')::int as c_thin,
           count(*) filter (where status = 'one_off')::int       as c_oneoff
      from judged
  ), page as (
    select * from judged
     order by case status when 'rising' then 0 when 'falling' then 1 when 'stopped' then 2
                          when 'new' then 3 when 'steady' then 4 when 'one_off' then 5 else 6 end,
              case when status in ('rising', 'falling') then abs(change_all) end desc nulls last,
              recent_qty desc, name
     limit v_limit
  )
  select jsonb_agg(jsonb_build_object(
           'product_id', g.id, 'name', g.name, 'unit', g.unit,
           'status', g.status,
           'recent_qty', round(g.recent_qty, 3),
           'prior_qty', round(g.prior_qty, 3),
           'recent_revenue', round(g.recent_revenue, 2),
           'recent_days', g.recent_days,
           'prior_days', g.prior_days,
           'last_sold', g.last_sold,
           -- for 'one_off' only: the order the verdict is about, and which 4 weeks it fell in
           'big_order_qty', case when g.status = 'one_off' then
                              case when g.recent_biggest / nullif(g.recent_qty, 0)
                                        >= coalesce(g.prior_biggest / nullif(g.prior_qty, 0), 0)
                                   then round(g.recent_biggest, 3) else round(g.prior_biggest, 3) end end,
           'big_order_recent', case when g.status = 'one_off' then
                                 g.recent_biggest / nullif(g.recent_qty, 0)
                                   >= coalesce(g.prior_biggest / nullif(g.prior_qty, 0), 0) end,
           'change_percent', case when g.status in ('rising', 'falling', 'steady')
                                  then round(g.change_all * 100, 1) end
         ) order by case g.status when 'rising' then 0 when 'falling' then 1 when 'stopped' then 2
                                  when 'new' then 3 when 'steady' then 4 when 'one_off' then 5 else 6 end,
                    case when g.status in ('rising', 'falling') then abs(g.change_all) end desc nulls last,
                    g.recent_qty desc, g.name),
         max(t.c_rising), max(t.c_falling), max(t.c_steady),
         max(t.c_new), max(t.c_stopped), max(t.c_thin), max(t.c_oneoff)
    into v_items, v_rising, v_falling, v_steady, v_new, v_stopped, v_thin, v_oneoff
    from page g cross join totals t;

  return jsonb_build_object(
    'as_of', v_today, 'counted_to', v_end,
    'recent_from', v_recent_from, 'prior_from', v_prior_from,
    'window_days', v_window, 'needs_days', v_min_days, 'idle_days', v_idle_days,
    'move_percent', round(v_move * 100, 0),
    'rising', coalesce(v_rising, 0), 'falling', coalesce(v_falling, 0), 'steady', coalesce(v_steady, 0),
    'new_items', coalesce(v_new, 0), 'stopped', coalesce(v_stopped, 0),
    'too_few_sales', coalesce(v_thin, 0), 'one_off', coalesce(v_oneoff, 0),
    'items', coalesce(v_items, '[]'::jsonb));
end $$;
revoke all on function public.product_movers(uuid, int, date) from public, anon;
grant execute on function public.product_movers(uuid, int, date) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 3. create_sale: grouped titles, and quantity messages that say what is wrong
------------------------------------------------------------------------------------------------------------------
-- WHY. (12) Two lines of the same item gave the title "Caffe Latte, Caffe Latte". (20) A quantity of 1,000,001 was
-- refused with the MONEY message, because the sale header (whose total is quantity x price) is written before the
-- line and trips the ₱100,000,000 check first. (16) 0.0004 passed the "> 0" check, then rounded to 0.000 in the
-- numeric(12,3) column and failed its check constraint with a generic message.
-- WHAT. Every line's quantity is checked up front: at most 1,000,000, and at most 3 decimal places. The title lists
-- each item once, in the order first entered, with "×n" when the total quantity is not 1 ("Caffe Latte ×2"), then
-- "+n more" past three items. Everything else is exactly as in migration 015.
create or replace function public.create_sale(
  p_business_id uuid, p_customer_id uuid, p_sale_date date, p_payment_method text,
  p_amount_paid numeric, p_discount numeric, p_notes text, p_items jsonb
) returns public.sales
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  it jsonb; prod public.products;
  v_name text; v_type text; v_cost numeric; v_qty numeric; v_price numeric; v_disc numeric; v_line numeric;
  subtotal numeric := 0; total numeric; n int := 0; names text[] := '{}'; summary text;
  s public.sales; r record; v_use numeric; v_bal numeric;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to the sale'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if v_qty > 1000000 then raise exception 'A quantity can be at most 1,000,000. Check for a typing mistake'; end if;
    if v_qty <> round(v_qty, 3) then raise exception 'A quantity can have at most 3 decimal places, for example 0.125'; end if;
    if v_price is null or v_price < 0 then raise exception 'Unit price cannot be negative'; end if;
    v_line := round(v_qty * v_price, 2);
    if v_disc < 0 or v_disc > v_line then raise exception 'Line discount must be between 0 and the line amount'; end if;
    subtotal := subtotal + (v_line - v_disc);
  end loop;
  if p_discount is null or p_discount < 0 or p_discount > subtotal then raise exception 'Sale discount must be between 0 and the subtotal'; end if;
  total := subtotal - p_discount;
  if total <= 0 then raise exception 'Sale total must be greater than zero'; end if;
  if p_amount_paid is null or p_amount_paid < 0 or p_amount_paid > total then raise exception 'Amount received must be between 0 and the sale total'; end if;

  -- The title: each item once, first-entered order, "×n" when its total quantity is not 1.
  select array_agg(g.label order by g.first_pos), count(*)::int
    into names, n
    from (
      select min(x.pos) as first_pos,
             x.label_name || case when sum(x.qty) <> 1 then ' ×' || trim_scale(sum(x.qty))::text else '' end as label
        from (
          select e.pos,
                 (e.item->>'quantity')::numeric as qty,
                 coalesce(case when nullif(e.item->>'product_id', '') is not null
                               then (select p.name from public.products p
                                      where p.id = (e.item->>'product_id')::uuid and p.business_id = p_business_id)
                               else nullif(trim(e.item->>'name'), '') end, 'Item') as label_name
            from jsonb_array_elements(p_items) with ordinality as e(item, pos)
        ) x
       group by x.label_name
    ) g;
  summary := array_to_string(names[1:3], ', ') || case when n > 3 then format(' +%s more', n - 3) else '' end;

  insert into public.sales (business_id, customer_id, sale_date, description, subtotal, discount_amount, amount,
                            payment_method, notes, created_by)
  values (p_business_id, p_customer_id, coalesce(p_sale_date, current_date), summary, subtotal, p_discount, total,
          coalesce(nullif(trim(p_payment_method), ''), 'Cash'), nullif(trim(p_notes), ''), uid)
  returning * into s;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    prod := null;
    if nullif(it->>'product_id', '') is not null then
      select * into prod from public.products where id = (it->>'product_id')::uuid and business_id = p_business_id for update;
      if not found then raise exception 'A selected product or service was not found in this business'; end if;
      v_name := prod.name; v_type := prod.item_type; v_cost := prod.cost_price;
    else
      v_name := trim(coalesce(it->>'name', '')); v_type := 'custom'; v_cost := null;
      if v_name = '' then raise exception 'Custom items need a name'; end if;
    end if;
    insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost, discount_amount)
    values (p_business_id, s.id, prod.id, v_name, v_type, v_qty, v_price, v_cost, v_disc);

    -- stock-tracked product: take the quantity out of stock (negative stock is allowed and shown as a warning)
    if prod.id is not null and prod.track_stock then
      perform set_config('app.stock_write', 'on', true);
      update public.products set stock_qty = stock_qty - v_qty where id = prod.id returning stock_qty into prod.stock_qty;
      perform set_config('app.stock_write', 'off', true);
      insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
      values (p_business_id, prod.id, 'sale', -v_qty, prod.stock_qty, s.id, s.sale_date, 'Sale', uid);
    end if;

    -- a dish with a recipe (and not stocked as a finished item): take its ingredients out of stock
    if prod.id is not null and prod.is_dish and not prod.track_stock then
      for r in
        select l.ingredient_id, l.quantity, i.name as ingredient_name from public.recipe_lines l
        join public.products i on i.id = l.ingredient_id and i.business_id = l.business_id and i.track_stock
        where l.product_id = prod.id order by l.ingredient_id
      loop
        v_use := round(v_qty * r.quantity / prod.recipe_yield, 6);
        if v_use <> 0 then
          perform set_config('app.stock_write', 'on', true);
          update public.products set stock_qty = stock_qty - v_use where id = r.ingredient_id returning stock_qty into v_bal;
          perform set_config('app.stock_write', 'off', true);
          insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
          values (p_business_id, r.ingredient_id, 'recipe_use', -v_use, v_bal, s.id, s.sale_date, 'Used in ' || prod.name, uid);
        end if;
      end loop;
    end if;
  end loop;

  if p_amount_paid > 0 then
    insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
    values (p_business_id, s.id, p_amount_paid, coalesce(nullif(trim(p_payment_method), ''), 'Cash'), coalesce(p_sale_date, current_date), uid);
  end if;

  select * into s from public.sales where id = s.id;
  return s;
end $$;
