-- 043: the Profit report and the Overview read each period's sale lines once instead of 3-4 times. Safe to re-run.
-- Changes no data, no table and no permission.
--
-- Why (measured 23 Nov 2026 on the scratch database, supabase/tests/19_test_043_read_lines_once.sql):
-- every statement in profit_report and dashboard_summary read ALL of the business's sale lines, not only the period's,
-- and joined them to visible_item_costs(). profit_report does that 4 times with detail and twice without, so opening
-- Reports (4 calls) read the whole sale_items table about 10 times; the Overview (2 calls) about 6 times. With 60,000
-- sales and 80,000 lines that cost ~400 ms for this month's Profit report and ~2 s for a year.
--
-- What changed: the period's sales, sale lines (with their visible cost) and expenses are each read once, in a
-- MATERIALIZED step, and every figure is built from those. Same formulas, same rounding, same fields.
-- One small, deliberate difference: entries that tie (items with the same profit, top sellers with the same revenue,
-- expense categories with the same total) are now listed in name order. Before, their order was whatever the
-- database happened to return. The test compares every field with the old functions' output to the cent.
--
-- Security.md rules 4, 7, 14, 18, 23: same membership and "See cost prices and profit" checks first, same SECURITY
-- INVOKER mode, so row-level security still decides which sales and lines a person sees (staff without "See all
-- sales" still get figures for their own sales only). Costs still come only through visible_item_costs(). No SQL
-- built from text; same grants.
-- Undo: re-run the profit_report body from 027 and the dashboard_summary body from 036.

------------------------------------------------------------------
-- 1. Profit report
------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profit_report(p_business_id uuid, p_from date, p_to date, p_detail boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $fn$
declare
  gran text;
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if not public.can_view_costs(p_business_id) then raise exception 'You do not have permission to see cost prices and profit' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  with
  s as materialized (
    select id, business_id, sale_date, amount, discount_amount, subtotal
      from sales where business_id = p_business_id and sale_date between p_from and p_to),
  l as materialized (
    select si.item_name, si.item_type, si.quantity, vc.unit_cost, s.sale_date,
           si.line_total * s.amount / nullif(s.subtotal, 0) as net
      from s join public.sale_items si on si.sale_id = s.id and si.business_id = s.business_id
      left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id),
  e as materialized (
    select expense_date, amount, category_id
      from expenses where business_id = p_business_id and expense_date between p_from and p_to),
  t as (
    select (select coalesce(sum(amount), 0) from s) as v_sales, (select coalesce(sum(discount_amount), 0) from s) as v_disc,
           (select coalesce(sum(quantity * unit_cost), 0) from l) as v_cogs, (select coalesce(sum(amount), 0) from e) as v_exp)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', (
      select jsonb_build_object(
        'sales', round(v_sales, 2), 'discounts', round(v_disc, 2), 'cogs', round(v_cogs, 2),
        'gross_profit', round(v_sales - v_cogs, 2),
        'expenses', round(v_exp, 2),
        'net_profit', round(v_sales - v_cogs - v_exp, 2),
        'gross_margin_pct', case when v_sales = 0 then null else round(100 * (v_sales - v_cogs) / v_sales, 1) end,
        'net_margin_pct',   case when v_sales = 0 then null else round(100 * (v_sales - v_cogs - v_exp) / v_sales, 1) end,
        'coverage_pct', (select case when coalesce(sum(case when item_type = 'product' then net end), 0) = 0 then null
                                     else round(100 * coalesce(sum(case when item_type = 'product' and unit_cost is not null then net end), 0)
                                                / sum(case when item_type = 'product' then net end), 1) end from l),
        'missing_cost_items', (select count(*) filter (where item_type = 'product' and unit_cost is null) from l))
      from t))
  || case when not p_detail then '{}'::jsonb else jsonb_build_object(
      'series', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'day', d.k, 'sales', round(coalesce(sv.v, 0), 2), 'cogs', round(coalesce(cv.v, 0), 2), 'expenses', round(coalesce(ev.v, 0), 2),
                 'gross', round(coalesce(sv.v, 0) - coalesce(cv.v, 0), 2),
                 'net', round(coalesce(sv.v, 0) - coalesce(cv.v, 0) - coalesce(ev.v, 0), 2)) order by d.k), '[]'::jsonb)
        from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
              from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
        left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) v
                     from s group by 1) sv on sv.k = d.k
        left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(quantity * unit_cost) v
                     from l group by 1) cv on cv.k = d.k
        left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                     from e group by 1) ev on ev.k = d.k),

      'items', (
        select coalesce(jsonb_agg(t order by t.profit desc, t.name), '[]'::jsonb) from (
          select item_name as name, item_type,
                 sum(quantity) as quantity,
                 round(sum(coalesce(net, 0)), 2) as revenue,
                 round(sum(quantity * coalesce(unit_cost, 0)), 2) as cogs,
                 round(sum(coalesce(net, 0)) - sum(quantity * coalesce(unit_cost, 0)), 2) as profit,
                 case when sum(coalesce(net, 0)) = 0 then null
                      else round(100 * (sum(coalesce(net, 0)) - sum(quantity * coalesce(unit_cost, 0))) / sum(coalesce(net, 0)), 1) end as margin_pct,
                 count(*) filter (where item_type = 'product' and unit_cost is null) as missing_cost_lines
            from l
           group by item_name, item_type
           order by sum(coalesce(net, 0)) - sum(quantity * coalesce(unit_cost, 0)) desc, item_name limit 100) t),

      'expense_categories', (
        select coalesce(jsonb_agg(t), '[]'::jsonb) from (
          select coalesce(c.name, 'Uncategorized') as name, round(sum(e.amount), 2) as total
            from e left join categories c on c.id = e.category_id and c.business_id = p_business_id
           group by coalesce(c.name, 'Uncategorized') order by sum(e.amount) desc, coalesce(c.name, 'Uncategorized')) t)) end
  into res;
  return res;
end $fn$;

revoke all on function public.profit_report(uuid, date, date, boolean) from public, anon;
grant execute on function public.profit_report(uuid, date, date, boolean) to authenticated;

------------------------------------------------------------------
-- 2. Overview numbers
------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dashboard_summary(p_business_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $fn$
declare
  gran text;
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  with
  s as materialized (
    select id, business_id, sale_date, amount, discount_amount, subtotal
      from sales where business_id = p_business_id and sale_date between p_from and p_to),
  l as materialized (
    select si.item_name, si.item_type, si.quantity, vc.unit_cost,
           si.line_total * s.amount / nullif(s.subtotal, 0) as net
      from s join public.sale_items si on si.sale_id = s.id and si.business_id = s.business_id
      left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id),
  e as materialized (
    select expense_date, amount, category_id
      from expenses where business_id = p_business_id and expense_date between p_from and p_to),
  t as (
    select (select coalesce(sum(amount), 0) from s) as v_sales,
           (select coalesce(sum(quantity * unit_cost), 0) from l) as v_cogs,
           (select coalesce(sum(amount), 0) from e) as v_exp)
  select jsonb_build_object(
    'granularity', gran,
    'from', p_from, 'to', p_to,

    'sales', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*), 'discounts', round(coalesce(sum(discount_amount), 0), 2))
              from s),

    'cash_received', (select round(coalesce(sum(amount), 0), 2)
                      from sale_payments where business_id = p_business_id and paid_at between p_from and p_to),

    'outstanding', (select jsonb_build_object('total', round(coalesce(sum(amount - amount_paid), 0), 2), 'count', count(*))
                    from sales where business_id = p_business_id and payment_status <> 'paid'),

    'expenses', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*)) from e),

    'gross_profit', (
      select jsonb_build_object(
        'cogs',   round(v_cogs, 2),
        'profit', round(v_sales - v_cogs, 2),
        'coverage_pct', (select case when coalesce(sum(case when item_type = 'product' then net end), 0) = 0 then null
                                     else round(100 * coalesce(sum(case when item_type = 'product' and unit_cost is not null then net end), 0)
                                                / sum(case when item_type = 'product' then net end), 1) end from l),
        'missing_cost_items', (select count(*) filter (where item_type = 'product' and unit_cost is null) from l))
      from t),

    'net_profit', (select round(v_sales - v_cogs - v_exp, 2) from t),

    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.k, 'sales', round(coalesce(sv.v, 0), 2), 'expenses', round(coalesce(ev.v, 0), 2)) order by d.k), '[]'::jsonb)
      from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
            from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) v
                   from s group by 1) sv on sv.k = d.k
      left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                   from e group by 1) ev on ev.k = d.k),

    'top_items', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select item_name as name, round(sum(coalesce(net, 0)), 2) as revenue, sum(quantity) as quantity
          from l
         group by item_name order by sum(coalesce(net, 0)) desc, item_name limit 5) t),

    'top_expense_categories', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select coalesce(c.name, 'Uncategorized') as name, round(sum(e.amount), 2) as total
          from e left join categories c on c.id = e.category_id and c.business_id = p_business_id
         group by coalesce(c.name, 'Uncategorized') order by sum(e.amount) desc, coalesce(c.name, 'Uncategorized') limit 5) t),

    'recent_sales', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select id, description, amount, sale_date, payment_status from sales
        where business_id = p_business_id order by sale_date desc, created_at desc limit 5) t),

    'recent_expenses', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select e.id, e.description, e.amount, e.expense_date, coalesce(c.name, 'Uncategorized') as category
        from expenses e left join categories c on c.id = e.category_id and c.business_id = e.business_id
        where e.business_id = p_business_id order by e.expense_date desc, e.created_at desc limit 5) t)
  ) into res;
  -- People without "See cost prices and profit" get no cost or profit figures (the screens hide those tiles).
  if not public.can_view_costs(p_business_id) then
    res := res || jsonb_build_object('gross_profit', jsonb_build_object('cogs', 0, 'profit', 0, 'coverage_pct', null, 'missing_cost_items', 0),
                                     'net_profit', 0, 'costs_hidden', true);
  end if;
  return res;
end $fn$;

revoke all on function public.dashboard_summary(uuid, date, date) from public, anon;
grant execute on function public.dashboard_summary(uuid, date, date) to authenticated;
