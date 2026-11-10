-- BizPilot Phase 0.3: profit report.
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-005.
--
-- profit_report(business, from, to, detail) returns one JSON document:
--   summary   sales, discounts, cogs, gross_profit, expenses, net_profit, margins, cost coverage
--   series    per day (ranges up to 92 days) or per month: sales, cogs, expenses, gross, net
--   items     profit per product / service (discounts shared across lines in proportion to line value)
--   expense_categories
-- Definitions are the same as the dashboard (migration 005):
--   sales = sale totals by sale date; cogs = quantity x cost price copied onto each sale item;
--   gross profit = sales - cogs; net profit = gross profit - expenses (by expense date).
-- Services and custom lines have no cost of goods (0). Products sold without a cost price count as 0 cost and are
-- reported in missing_cost_items / coverage_pct, because profit is then overstated.
-- Runs with the caller's permissions, so row level security still limits everything to the caller's business.
------------------------------------------------------------------
create or replace function public.profit_report(p_business_id uuid, p_from date, p_to date, p_detail boolean default true)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  v_sales numeric; v_disc numeric; v_cogs numeric; v_exp numeric;
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0), coalesce(sum(discount_amount), 0) into v_sales, v_disc
    from sales where business_id = p_business_id and sale_date between p_from and p_to;
  select coalesce(sum(amount), 0) into v_exp
    from expenses where business_id = p_business_id and expense_date between p_from and p_to;
  select coalesce(sum(i.quantity * i.unit_cost), 0) into v_cogs
    from sale_items i join sales s on s.id = i.sale_id and s.business_id = i.business_id
   where s.business_id = p_business_id and s.sale_date between p_from and p_to;

  res := jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', (
      select jsonb_build_object(
        'sales', round(v_sales, 2), 'discounts', round(v_disc, 2), 'cogs', round(v_cogs, 2),
        'gross_profit', round(v_sales - v_cogs, 2),
        'expenses', round(v_exp, 2),
        'net_profit', round(v_sales - v_cogs - v_exp, 2),
        'gross_margin_pct', case when v_sales = 0 then null else round(100 * (v_sales - v_cogs) / v_sales, 1) end,
        'net_margin_pct',   case when v_sales = 0 then null else round(100 * (v_sales - v_cogs - v_exp) / v_sales, 1) end,
        'coverage_pct', case when coalesce(sum(case when i.item_type = 'product' then x.net end), 0) = 0 then null
                             else round(100 * coalesce(sum(case when i.item_type = 'product' and i.unit_cost is not null then x.net end), 0)
                                        / sum(case when i.item_type = 'product' then x.net end), 1) end,
        'missing_cost_items', count(*) filter (where i.item_type = 'product' and i.unit_cost is null))
      from sale_items i
      join sales s on s.id = i.sale_id and s.business_id = i.business_id
      cross join lateral (select i.line_total * s.amount / nullif(s.subtotal, 0) as net) x
      where s.business_id = p_business_id and s.sale_date between p_from and p_to));

  if p_detail then
    res := res || jsonb_build_object(
      'series', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'day', d.k, 'sales', round(coalesce(sv.v, 0), 2), 'cogs', round(coalesce(cv.v, 0), 2), 'expenses', round(coalesce(ev.v, 0), 2),
                 'gross', round(coalesce(sv.v, 0) - coalesce(cv.v, 0), 2),
                 'net', round(coalesce(sv.v, 0) - coalesce(cv.v, 0) - coalesce(ev.v, 0), 2)) order by d.k), '[]'::jsonb)
        from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
              from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
        left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) v
                   from sales where business_id = p_business_id and sale_date between p_from and p_to group by 1) sv on sv.k = d.k
        left join (select case when gran = 'day' then s.sale_date else date_trunc('month', s.sale_date)::date end as k, sum(i.quantity * i.unit_cost) v
                   from sale_items i join sales s on s.id = i.sale_id and s.business_id = i.business_id
                   where s.business_id = p_business_id and s.sale_date between p_from and p_to group by 1) cv on cv.k = d.k
        left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                   from expenses where business_id = p_business_id and expense_date between p_from and p_to group by 1) ev on ev.k = d.k),

      'items', (
        select coalesce(jsonb_agg(t order by t.profit desc), '[]'::jsonb) from (
          select i.item_name as name, i.item_type,
                 sum(i.quantity) as quantity,
                 round(sum(x.net), 2) as revenue,
                 round(sum(i.quantity * coalesce(i.unit_cost, 0)), 2) as cogs,
                 round(sum(x.net) - sum(i.quantity * coalesce(i.unit_cost, 0)), 2) as profit,
                 case when sum(x.net) = 0 then null else round(100 * (sum(x.net) - sum(i.quantity * coalesce(i.unit_cost, 0))) / sum(x.net), 1) end as margin_pct,
                 count(*) filter (where i.item_type = 'product' and i.unit_cost is null) as missing_cost_lines
          from sale_items i
          join sales s on s.id = i.sale_id and s.business_id = i.business_id
          cross join lateral (select coalesce(i.line_total * s.amount / nullif(s.subtotal, 0), 0) as net) x
          where s.business_id = p_business_id and s.sale_date between p_from and p_to
          group by i.item_name, i.item_type
          order by sum(x.net) - sum(i.quantity * coalesce(i.unit_cost, 0)) desc limit 100) t),

      'expense_categories', (
        select coalesce(jsonb_agg(t), '[]'::jsonb) from (
          select coalesce(c.name, 'Uncategorized') as name, round(sum(e.amount), 2) as total
          from expenses e left join categories c on c.id = e.category_id and c.business_id = e.business_id
          where e.business_id = p_business_id and e.expense_date between p_from and p_to
          group by coalesce(c.name, 'Uncategorized') order by sum(e.amount) desc) t));
  end if;
  return res;
end $$;

revoke all on function public.profit_report(uuid, date, date, boolean) from public, anon;
grant execute on function public.profit_report(uuid, date, date, boolean) to authenticated;
