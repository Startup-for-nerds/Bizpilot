-- BizPilot migration 005 — Phase 0.2 (step 5): dashboard summary computed in the database (date-filtered), plus faster RLS reads and supporting indexes.
-- Run AFTER 004 (and 004b if you ever ran the stray expense migration). Supabase SQL Editor. Safe to re-run.
--
-- Why (measured on 535,000 sales / 100 businesses, largest business = 60,000 sales):
--   * "total of all sales" query: 16 ms without RLS, 278 ms with the old per-row RLS function, 19 ms after this migration.
--   * the dashboard no longer needs to download thousands of rows: dashboard_summary() returns ~2 KB of totals.

------------------------------------------------------------------
-- 1. RLS read policies: evaluate "which businesses am I in?" ONCE per query instead of once per row
------------------------------------------------------------------
create or replace function public.my_business_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select business_id from public.business_members where user_id = auth.uid()
$$;
revoke all on function public.my_business_ids() from public, anon;
grant execute on function public.my_business_ids() to authenticated;

do $$
declare r record;
begin
  for r in select * from (values
      ('sales',         'Members can view sales'),
      ('expenses',      'Members can view expenses'),
      ('customers',     'Members can view customers'),
      ('products',      'Members can view products'),
      ('categories',    'Members can view categories'),
      ('sale_items',    'Members can view sale items'),
      ('sale_payments', 'Members can view sale payments'),
      ('attachments',   'Members can view attachments')
    ) v(tbl, pol) loop
    execute format('drop policy if exists %I on public.%I', r.pol, r.tbl);
    execute format('create policy %I on public.%I for select using (business_id in (select public.my_business_ids()))', r.pol, r.tbl);
  end loop;
end $$;

------------------------------------------------------------------
-- 2. Indexes for the dashboard and reports
------------------------------------------------------------------
-- cash received per period (by payment date)
create index if not exists sale_payments_business_paid_idx on public.sale_payments (business_id, paid_at);
-- receivables: only the not-fully-paid sales are indexed (usually a small fraction)
create index if not exists sales_outstanding_idx on public.sales (business_id, sale_date desc) where payment_status <> 'paid';
-- expenses by category in a period
create index if not exists expenses_business_cat_date_idx on public.expenses (business_id, category_id, expense_date);

------------------------------------------------------------------
-- 3. dashboard_summary: all dashboard numbers for one business and date range, computed in the database
--    * SECURITY INVOKER (default): RLS still applies, plus an explicit membership check for a clear error
--    * Definitions (kept identical everywhere in the app):
--        sales.total        = sum of sale totals by SALE date            (revenue)
--        cash_received      = sum of payments by PAYMENT date            (cash actually collected)
--        outstanding        = unpaid balance of ALL sales to date        (receivables, not limited to the range)
--        expenses.total     = sum of expenses by EXPENSE date
--        cogs               = cost of goods sold: quantity x cost price of the sold items (cost is copied onto each sale item
--                             when the sale is made). Services and custom lines have no cost of goods, so they add 0.
--        gross_profit       = sales total - cogs
--        net_profit         = gross_profit - expenses                    (standard: revenue - COGS - operating expenses)
--        coverage_pct       = share of PRODUCT sales (by value) that had a cost price. Below 100% the profit is overstated,
--                             because those products are treated as costing nothing. null = no product sales in the period.
--                             (Do not also enter product purchases as expenses, or their cost is counted twice.)
------------------------------------------------------------------
create or replace function public.dashboard_summary(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  res jsonb;
  v_sales numeric;
  v_cogs numeric;
  v_exp numeric;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0) into v_sales from sales where business_id = p_business_id and sale_date between p_from and p_to;
  select coalesce(sum(amount), 0) into v_exp from expenses where business_id = p_business_id and expense_date between p_from and p_to;
  select coalesce(sum(i.quantity * i.unit_cost), 0) into v_cogs
    from sale_items i join sales s on s.id = i.sale_id and s.business_id = i.business_id
   where s.business_id = p_business_id and s.sale_date between p_from and p_to;

  select jsonb_build_object(
    'granularity', gran,
    'from', p_from, 'to', p_to,

    'sales', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*), 'discounts', round(coalesce(sum(discount_amount), 0), 2))
              from sales where business_id = p_business_id and sale_date between p_from and p_to),

    'cash_received', (select round(coalesce(sum(amount), 0), 2)
                      from sale_payments where business_id = p_business_id and paid_at between p_from and p_to),

    'outstanding', (select jsonb_build_object('total', round(coalesce(sum(amount - amount_paid), 0), 2), 'count', count(*))
                    from sales where business_id = p_business_id and payment_status <> 'paid'),

    'expenses', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*))
                 from expenses where business_id = p_business_id and expense_date between p_from and p_to),

    'gross_profit', (
      select jsonb_build_object(
        'cogs',   round(v_cogs, 2),
        'profit', round(v_sales - v_cogs, 2),
        'coverage_pct', case when coalesce(sum(case when i.item_type = 'product' then x.net end), 0) = 0 then null
                             else round(100 * coalesce(sum(case when i.item_type = 'product' and i.unit_cost is not null then x.net end), 0)
                                        / sum(case when i.item_type = 'product' then x.net end), 1) end,
        'missing_cost_items', count(*) filter (where i.item_type = 'product' and i.unit_cost is null))
      from sale_items i
      join sales s on s.id = i.sale_id and s.business_id = i.business_id
      cross join lateral (select i.line_total * s.amount / nullif(s.subtotal, 0) as net) x
      where s.business_id = p_business_id and s.sale_date between p_from and p_to),

    'net_profit', round(v_sales - v_cogs - v_exp, 2),

    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.k, 'sales', round(coalesce(sv.v, 0), 2), 'expenses', round(coalesce(ev.v, 0), 2)) order by d.k), '[]'::jsonb)
      from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
            from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) v
                 from sales where business_id = p_business_id and sale_date between p_from and p_to group by 1) sv on sv.k = d.k
      left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                 from expenses where business_id = p_business_id and expense_date between p_from and p_to group by 1) ev on ev.k = d.k),

    'top_items', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select i.item_name as name, round(sum(i.line_total), 2) as revenue, sum(i.quantity) as quantity
        from sale_items i join sales s on s.id = i.sale_id and s.business_id = i.business_id
        where s.business_id = p_business_id and s.sale_date between p_from and p_to
        group by i.item_name order by sum(i.line_total) desc limit 5) t),

    'top_expense_categories', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select coalesce(c.name, 'Uncategorized') as name, round(sum(e.amount), 2) as total
        from expenses e left join categories c on c.id = e.category_id and c.business_id = e.business_id
        where e.business_id = p_business_id and e.expense_date between p_from and p_to
        group by coalesce(c.name, 'Uncategorized') order by sum(e.amount) desc limit 5) t),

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
  return res;
end $$;

revoke all on function public.dashboard_summary(uuid, date, date) from public, anon;
grant execute on function public.dashboard_summary(uuid, date, date) to authenticated;
