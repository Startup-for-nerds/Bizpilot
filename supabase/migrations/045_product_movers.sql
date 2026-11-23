-- BizPilot migration 045 — which products are speeding up, and which are dying.
-- Run AFTER 042. Safe to re-run. Adds one function; changes nothing that exists.
--
-- Analytics 3 of the six planned for launch (PROJECT_ROADMAP.md, Stage 2). Serves retail and cafes equally: an
-- owner wants to know what to make more of and what to stop buying, and today they can only find that by reading
-- the Top sellers report and remembering what it said four weeks ago.
--
-- WHAT IT COMPARES
--   The last 28 complete days against the 28 before them. 56 days in all, the same window the sales forecast uses,
--   so the two screens never disagree about what "recently" means. Today is excluded: it is a part-day, and a
--   half-finished Monday would make every item look like it is falling.
--
-- WHERE THE NUMBERS COME FROM
--   `sale_items`, not `stock_movements`. This is a deliberate departure from D-17, which sends days-of-stock-left
--   to the movements table, and the two are asking different questions. Stock depletion is about what left the
--   shelf, so a dish has to be counted through its ingredients. Popularity is about what a customer chose to buy,
--   so a dish has to be counted as itself - an owner asking "is the sisig selling?" does not want an answer about
--   pork belly. Line items with no product (one-off custom lines) are left out: there is nothing to reorder or
--   put back on the menu.
--
-- WHEN IT REFUSES TO ANSWER, which is the part that matters
--   Every rule here exists because of a specific way this could lie to an owner.
--
--   1. An item must have sold on at least 3 separate days in BOTH windows before any trend is claimed. This is
--      D-16's bar - three examples - applied per item. Two sales four weeks apart are not a pattern, and an owner
--      who reorders on the strength of one is worse off than an owner who was told nothing.
--
--   2. A single large order may not decide the verdict. This is the failure that has already bitten this project
--      twice: one freak sale once projected PHP 10,000,138.33 for a Thursday. So if more than HALF of a window's
--      quantity came from one line, no trend is claimed; the item reads "one large order accounts for this",
--      which is the honest statement. A shop that genuinely sells in bulk every week is unaffected, because its
--      orders are many and no single one is half the window.
--
--      An earlier draft instead re-ran the comparison with each window's biggest line removed and asked whether
--      the two runs agreed. That is worse, and the tests below are what showed it: trimming the prior window as
--      well distorts a window that had no outlier at all, so a shop selling 3 sacks of rice a week every week
--      came out as "one large order" when nothing of the sort had happened.
--
--   3. An item needs a real change to be called anything but steady. 25% either way. Below that the wording would
--      be more confident than the arithmetic - a move from 20 units to 23 is noise, not a trend.
--
-- Everything else is described rather than judged. An item that sold before and has now stopped is 'stopped'; one
-- with no earlier sales is 'new' and gets no trend, because there is nothing to compare it against. An item that
-- sold in neither window is left out entirely - "days of stock left" already lists dead stock, and repeating it
-- here would bury the items the owner can actually act on.
--
-- Permissions: the same two the forecast needs. This reads every sale in the business, so "See all sales" is not
-- optional - a cashier who may only see their own sales must not be able to read the shop's whole order book one
-- product at a time.
--
-- Rules touched: Security.md 4, 7, 18 · Optimization.md 1, 10. This migration IS decision D-24. D-16's three-
-- example bar is reused; D-17 is deliberately NOT followed, for the reason given above.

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
    -- One pass over the 56 days. The sales index (business_id, sale_date) picks the window, then each sale's
    -- items come off sale_items_sale_idx.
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
           max(quantity)::numeric            as biggest_line
      from lines group by product_id, is_recent
  ), joined as (
    select p.id, p.name, p.unit,
           coalesce(r.qty, 0)          as recent_qty,
           coalesce(r.revenue, 0)      as recent_revenue,
           coalesce(r.selling_days, 0) as recent_days,
           coalesce(r.biggest_line, 0) as recent_biggest,
           coalesce(o.qty, 0)          as prior_qty,
           coalesce(o.selling_days, 0) as prior_days,
           coalesce(o.biggest_line, 0) as prior_biggest
      from public.products p
      left join per_window r on r.product_id = p.id and r.is_recent
      left join per_window o on o.product_id = p.id and not o.is_recent
     where p.business_id = p_business_id and p.is_active
       and (r.product_id is not null or o.product_id is not null)
  ), measured as (
    select j.*,
           case when j.prior_qty > 0 then (j.recent_qty - j.prior_qty) / j.prior_qty end as change_all
      from joined j
  ), judged as (
    select m.*,
           case
             when m.recent_qty = 0 and m.prior_qty > 0 then 'stopped'
             when m.prior_qty = 0 and m.recent_qty > 0 then 'new'
             when m.recent_days < v_min_days or m.prior_days < v_min_days then 'too_few_sales'
             when m.change_all is null then 'too_few_sales'
             -- Rule 2: more than half of a window came from one line, so the comparison is really about that one
             -- order and not about the item. Checked before the thresholds, because it outranks them.
             when m.recent_biggest > m.recent_qty * v_dominant
               or m.prior_biggest  > m.prior_qty  * v_dominant then 'one_off'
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
     -- What the owner came for first: the movers, loudest change at the top. Then what has stopped, which is money
     -- sitting on a shelf. Steady and new follow; the two "we cannot say" groups go last.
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
           -- only where a trend was actually claimed; a percentage beside "we cannot say" would be read as one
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
    'window_days', v_window, 'needs_days', v_min_days,
    'move_percent', round(v_move * 100, 0),
    'rising', coalesce(v_rising, 0), 'falling', coalesce(v_falling, 0), 'steady', coalesce(v_steady, 0),
    'new_items', coalesce(v_new, 0), 'stopped', coalesce(v_stopped, 0),
    'too_few_sales', coalesce(v_thin, 0), 'one_off', coalesce(v_oneoff, 0),
    'items', coalesce(v_items, '[]'::jsonb));
end $$;
revoke all on function public.product_movers(uuid, int, date) from public, anon;
grant execute on function public.product_movers(uuid, int, date) to authenticated;
