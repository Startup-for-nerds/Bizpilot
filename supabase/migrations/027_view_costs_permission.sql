-- BizPilot migration 027 — the tenth permission: "See cost prices and profit" (key: view_costs).
-- Run AFTER 026. Safe to re-run. If an older migration is ever re-run, run 027 (and 026) again afterwards.
--
-- IMPORTANT: run this together with the app version that ships with it. After this migration the app can no longer
-- read cost columns directly, so an older copy of the app will show errors on Products, sale details and Stock history.
--
-- HOW IT WORKS
--   * Template: owner, admin and manager have it ON; staff have it OFF. Owner/admin can switch it per person (Settings → Team).
--   * Where costs live: products.cost_price, sale_items.unit_cost, stock_movements.unit_cost (purchase costs already need
--     "Purchases and suppliers"). Nobody reads those three columns directly any more: the database takes away the right to
--     select them, and hands costs out only through functions that check the permission.
--   * Without the permission a person still sees selling prices, their sales and stock quantities, but no cost prices, no
--     stock value, no dish costs and no profit. They CAN type a cost when adding stock or a new product (it is saved), but
--     cannot read it back. Editing a product without the permission leaves its cost untouched.
--   * Profit report: refused without the permission. Overview: profit figures come back empty with costs_hidden = true.
--   * Saved report history holds profit, so reading or saving it also needs the permission.
--   * Recipes are costing, so saving a recipe needs the permission (new function save_recipe; set_recipe is no longer callable directly).
--   * Scheduled jobs (no signed-in user) keep seeing costs, so automatic reports are unchanged.
--   * NEW COLUMNS: if a later migration adds a column to products, sale_items or stock_movements, it must also
--     "grant select (new_column) on <table> to authenticated", or the app will not be able to read it.

------------------------------------------------------------------
-- 1. The new permission key
------------------------------------------------------------------
create or replace function public.permission_keys()
returns text[] language sql immutable set search_path = '' as $$
  select array['view_all_sales','record_sales','view_expenses','view_reports','view_purchases','manage_stock','view_pay','manage_employees','view_projects','view_costs']
$$;

-- May the caller see costs in this business? True for scheduled jobs / the SQL editor (no signed-in user).
create or replace function public.can_view_costs(p_business_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is null or public.has_perm(p_business_id, 'view_costs')
$$;
revoke all on function public.can_view_costs(uuid) from public, anon;
grant execute on function public.can_view_costs(uuid) to authenticated;

------------------------------------------------------------------
-- 2. Cost columns can no longer be selected directly
------------------------------------------------------------------
revoke select on public.products from anon, authenticated;
grant select (id, business_id, category_id, item_type, name, description, sku, unit, selling_price, is_active, created_by, created_at, updated_at,
              track_stock, stock_qty, reorder_level, is_dish, recipe_yield, default_duration_minutes)
  on public.products to authenticated;

revoke select on public.sale_items from anon, authenticated;
grant select (id, business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, discount_amount, line_total, created_at)
  on public.sale_items to authenticated;

revoke select on public.stock_movements from anon, authenticated;
grant select (id, business_id, product_id, movement_type, quantity, balance_after, supplier_id, sale_id, movement_date, note, created_by, created_at, purchase_id)
  on public.stock_movements to authenticated;

------------------------------------------------------------------
-- 3. Costs are handed out by functions that check the permission
------------------------------------------------------------------
-- For the screens: product cost prices and the unit cost of recent stock-in entries.
create or replace function public.cost_data(p_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if not public.has_perm(p_business_id, 'view_costs') then return jsonb_build_object('hidden', true); end if;
  return jsonb_build_object(
    'hidden', false,
    'products', coalesce((select jsonb_object_agg(p.id, p.cost_price) from public.products p where p.business_id = p_business_id and p.cost_price is not null), '{}'::jsonb),
    'movements', coalesce((select jsonb_object_agg(m.id, m.unit_cost) from (
        select sm.id, sm.unit_cost from public.stock_movements sm
         where sm.business_id = p_business_id and sm.unit_cost is not null order by sm.created_at desc limit 5000) m), '{}'::jsonb));
end $$;
revoke all on function public.cost_data(uuid) from public, anon;
grant execute on function public.cost_data(uuid) to authenticated;

-- For the report functions: the cost of each sale line in a period (empty without the permission).
create or replace function public.visible_item_costs(p_business_id uuid, p_from date, p_to date)
returns table (sale_item_id uuid, unit_cost numeric)
language sql stable security definer set search_path = '' as $$
  select i.id, i.unit_cost
    from public.sale_items i join public.sales s on s.id = i.sale_id and s.business_id = i.business_id
   where i.business_id = p_business_id and s.sale_date between p_from and p_to
     and (auth.uid() is null or public.is_business_member(p_business_id))
     and public.can_view_costs(p_business_id)
$$;
revoke all on function public.visible_item_costs(uuid, date, date) from public, anon;
grant execute on function public.visible_item_costs(uuid, date, date) to authenticated;

-- Editing a product from the app without the permission never changes (or wipes) its cost price.
-- Stock-in, purchases and recipes still update costs: they run inside database functions.
create or replace function public.guard_product_cost()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon') and new.cost_price is distinct from old.cost_price
     and not public.has_perm(new.business_id, 'view_costs') then
    new.cost_price := old.cost_price;
  end if;
  return new;
end $$;
revoke all on function public.guard_product_cost() from public, anon, authenticated;
drop trigger if exists products_guard_cost on public.products;
create trigger products_guard_cost before update on public.products for each row execute function public.guard_product_cost();

------------------------------------------------------------------
-- 4. Recipes: saving needs the permission, and no longer returns the dish cost to the caller
------------------------------------------------------------------
create or replace function public.save_recipe(p_business_id uuid, p_product_id uuid, p_yield numeric, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if not public.has_perm(p_business_id, 'view_costs') then
    raise exception 'Recipes and dish costs need the "See cost prices and profit" permission' using errcode = '42501'; end if;
  perform public.set_recipe(p_business_id, p_product_id, p_yield, p_lines);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.save_recipe(uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function public.save_recipe(uuid, uuid, numeric, jsonb) to authenticated;
revoke all on function public.set_recipe(uuid, uuid, numeric, jsonb) from public, anon, authenticated;

------------------------------------------------------------------
-- 5. Reports
------------------------------------------------------------------
-- Overview numbers: same calculation as before; costs now come through visible_item_costs().
CREATE OR REPLACE FUNCTION public.dashboard_summary(p_business_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $fn$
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
    from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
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
      from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i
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
        from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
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
  -- People without "See cost prices and profit" get no cost or profit figures (the screens hide those tiles).
  if not public.can_view_costs(p_business_id) then
    res := res || jsonb_build_object('gross_profit', jsonb_build_object('cogs', 0, 'profit', 0, 'coverage_pct', null, 'missing_cost_items', 0),
                                     'net_profit', 0, 'costs_hidden', true);
  end if;
  return res;
end $fn$;

-- Profit report: same calculation as before; refused without the permission.
CREATE OR REPLACE FUNCTION public.profit_report(p_business_id uuid, p_from date, p_to date, p_detail boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $fn$
declare
  gran text;
  v_sales numeric; v_disc numeric; v_cogs numeric; v_exp numeric;
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if not public.can_view_costs(p_business_id) then raise exception 'You do not have permission to see cost prices and profit' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0), coalesce(sum(discount_amount), 0) into v_sales, v_disc
    from sales where business_id = p_business_id and sale_date between p_from and p_to;
  select coalesce(sum(amount), 0) into v_exp
    from expenses where business_id = p_business_id and expense_date between p_from and p_to;
  select coalesce(sum(i.quantity * i.unit_cost), 0) into v_cogs
    from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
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
      from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i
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
                   from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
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
          from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i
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
end $fn$;

-- A saved report contains profit, so reading the report history and saving a report both need the permission.
drop policy if exists "Saved reports need permission" on public.report_runs;
create policy "Saved reports need permission" on public.report_runs for select
  using (business_id in (select public.my_perm_businesses('view_reports')) and business_id in (select public.my_perm_businesses('view_costs')));

drop policy if exists "Saved reports: add with permission" on public.report_runs;
create policy "Saved reports: add with permission" on public.report_runs for insert to authenticated
  with check (public.has_perm(business_id, 'view_reports') and public.has_perm(business_id, 'view_all_sales') and public.has_perm(business_id, 'view_expenses')
              and public.has_perm(business_id, 'view_costs')
              and trigger = 'manual' and status = 'generated' and created_by = auth.uid() and schedule_id is null);
