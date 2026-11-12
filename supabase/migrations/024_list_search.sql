-- 024_list_search.sql
-- Server-side search, filters, totals and paging for every list screen (Performance.md §2.4).
-- The tiny text and amount helpers have no SET clause on purpose: that lets Postgres inline them into each
-- query (with a SET clause they run as a separate call per row, about 10x slower on a 60,000-sale business).
-- They read no tables, so the search_path cannot change what they do.
--
-- Each function returns one page as jsonb: { rows: [...], next: <cursor or null>, total: <count>, amount: <sum> }.
-- Totals (and any extra figures) are computed over the whole filtered set, and only for the first page.
-- Paging is keyset (cursor) based, so page 100 is as fast as page 1.
--
-- Security (Security.md): the functions run as the calling user (SECURITY INVOKER), so row-level security
-- still applies on top of the explicit sign-in and membership checks. Inputs are validated and the search
-- text is escaped before it is used in a LIKE pattern. Execute is granted to signed-in users only.
--
-- Run after 023. Safe to re-run.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------- helpers

-- '%term%' with LIKE wildcards escaped; null when the term is empty. Search text is capped at 100 characters.
create or replace function public._search_pattern(p_q text)
returns text language sql immutable as $$
  select case when nullif(btrim(coalesce(p_q, '')), '') is null then null
    else '%' || replace(replace(replace(left(btrim(p_q), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%' end
$$;

-- A search term read as an amount ("1500", "1,500.50", "₱1500", "php 1500"), as plain digits; null otherwise.
-- Mirrors lib/search.ts parseAmountTerm.
create or replace function public._search_amount(p_q text)
returns text language sql immutable as $$
  select case when t ~ '^\d{1,12}(\.\d{0,2})?$' then t end
  from (select regexp_replace(regexp_replace(coalesce(p_q, ''), '[₱\s,]', '', 'g'), '^php', '', 'i') as t) x
$$;

-- Does an amount match a typed number? Equal to it, or the number appears inside the plain amount
-- (so "150" finds ₱150.00 and ₱1,500.00). Mirrors lib/search.ts amountMatches. Money columns are numeric(14,2),
-- so value::text is already the plain two-decimal form. Callers pass the number and the LIKE pattern once.
create or replace function public._amount_matches(p_value numeric, p_num numeric, p_like text)
returns boolean language sql immutable as $$
  select p_value = p_num or p_value::text like p_like
$$;

create or replace function public._search_guard(p_business_id uuid)
returns void language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_business_id is null or not public.is_business_member(p_business_id) then
    raise exception 'You are not a member of this business' using errcode = '42501';
  end if;
end $$;

create or replace function public._page_limit(p_limit int)
returns int language sql immutable as $$ select least(greatest(coalesce(p_limit, 50), 1), 100) $$;

-- ---------------------------------------------------------------- indexes for keyset paging and text search

create index if not exists sales_business_date_id_idx on public.sales (business_id, sale_date desc, id desc);
create index if not exists expenses_business_date_id_idx on public.expenses (business_id, expense_date desc, id desc);
create index if not exists purchases_business_date_id_idx on public.purchases (business_id, purchase_date desc, id desc);
create index if not exists projects_business_created_id_idx on public.projects (business_id, created_at desc, id desc);
create index if not exists products_business_name_id_idx on public.products (business_id, name, id);
create index if not exists customers_business_name_id_idx on public.customers (business_id, name, id);
create index if not exists sales_description_trgm_idx on public.sales using gin (description extensions.gin_trgm_ops);
create index if not exists expenses_description_trgm_idx on public.expenses using gin (description extensions.gin_trgm_ops);
create index if not exists customers_name_trgm_idx on public.customers using gin (name extensions.gin_trgm_ops);
create index if not exists products_name_trgm_idx on public.products using gin (name extensions.gin_trgm_ops);

-- ---------------------------------------------------------------- sales

create or replace function public.search_sales(
  p_business_id uuid, p_q text default null, p_status text default null, p_from date default null, p_to date default null,
  p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  amt text := public._search_amount(p_q);
  amt_n numeric := public._search_amount(p_q)::numeric;
  amt_like text := '%' || public._search_amount(p_q) || '%';
  lim int := public._page_limit(p_limit);
  a_date date := (p_after ->> 'd')::date;
  a_id uuid := (p_after ->> 'id')::uuid;
  cust uuid[];
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if p_status is not null and p_status not in ('paid', 'partial', 'unpaid', 'owing') then raise exception 'Invalid payment status'; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'The From date must be on or before the To date'; end if;
  if pat is not null then
    select coalesce(array_agg(c.id), '{}') into cust from (
      select id from customers where business_id = p_business_id and name ilike pat limit 500) c;
  end if;

  with f as not materialized (
    select s.* from sales s
    where s.business_id = p_business_id
      and (p_status is null or (p_status = 'owing' and s.payment_status <> 'paid') or s.payment_status = p_status)
      and (p_from is null or s.sale_date >= p_from) and (p_to is null or s.sale_date <= p_to)
      and (pat is null or s.description ilike pat or s.customer_id = any(cust)
           or (amt is not null and (public._amount_matches(s.amount, amt_n, amt_like) or public._amount_matches(s.amount_paid, amt_n, amt_like) or public._amount_matches(s.amount - s.amount_paid, amt_n, amt_like))))),
  pg as (
    select f.* from f where p_after is null or (f.sale_date, f.id) < (a_date, a_id)
    order by f.sale_date desc, f.id desc limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', pg.id, 'sale_date', pg.sale_date, 'description', pg.description, 'amount', pg.amount, 'amount_paid', pg.amount_paid,
        'subtotal', pg.subtotal, 'discount_amount', pg.discount_amount, 'payment_status', pg.payment_status, 'payment_method', pg.payment_method,
        'customer_id', pg.customer_id, 'customer_name', c.name, 'staff_id', pg.staff_id, 'project_id', pg.project_id,
        'notes', pg.notes, 'created_at', pg.created_at, 'updated_at', pg.updated_at) order by pg.sale_date desc, pg.id desc)
      from (select * from pg order by sale_date desc, id desc limit lim) pg
      left join customers c on c.id = pg.customer_id and c.business_id = pg.business_id), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('d', x.sale_date, 'id', x.id) from (select * from pg order by sale_date desc, id desc offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then (select jsonb_build_object('total', count(*), 'amount', round(coalesce(sum(amount), 0), 2)) from f) else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- expenses

create or replace function public.search_expenses(
  p_business_id uuid, p_q text default null, p_category text default null, p_method text default null,
  p_from date default null, p_to date default null, p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  amt text := public._search_amount(p_q);
  amt_n numeric := public._search_amount(p_q)::numeric;
  amt_like text := '%' || public._search_amount(p_q) || '%';
  lim int := public._page_limit(p_limit);
  a_date date := (p_after ->> 'd')::date;
  a_id uuid := (p_after ->> 'id')::uuid;
  cat_id uuid;
  cats uuid[];
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if p_category is not null and p_category <> 'none' then cat_id := p_category::uuid; end if;
  if p_method is not null and length(p_method) > 40 then raise exception 'Invalid payment method'; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'The From date must be on or before the To date'; end if;
  if pat is not null then
    select coalesce(array_agg(id), '{}') into cats from categories where business_id = p_business_id and kind = 'expense' and name ilike pat;
  end if;

  with f as not materialized (
    select e.* from expenses e
    where e.business_id = p_business_id
      and (p_category is null or (p_category = 'none' and e.category_id is null and nullif(btrim(coalesce(e.category, '')), '') is null) or e.category_id = cat_id)
      and (p_method is null or e.payment_method = p_method)
      and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to)
      and (pat is null or e.description ilike pat or e.vendor ilike pat or e.notes ilike pat or e.category ilike pat
           or e.category_id = any(cats) or (amt is not null and public._amount_matches(e.amount, amt_n, amt_like)))),
  pg as (
    select f.* from f where p_after is null or (f.expense_date, f.id) < (a_date, a_id)
    order by f.expense_date desc, f.id desc limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by'
        || jsonb_build_object('category_name', coalesce(c.name, nullif(btrim(coalesce(pg.category, '')), ''), 'Uncategorized'))
        order by pg.expense_date desc, pg.id desc)
      from (select * from pg order by expense_date desc, id desc limit lim) pg
      left join categories c on c.id = pg.category_id and c.business_id = pg.business_id), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('d', x.expense_date, 'id', x.id) from (select * from pg order by expense_date desc, id desc offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then (select jsonb_build_object('total', count(*), 'amount', round(coalesce(sum(amount), 0), 2)) from f) else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- products and services (also the stock list)

create or replace function public.search_products(
  p_business_id uuid, p_q text default null, p_type text default null, p_active boolean default null, p_category text default null,
  p_tracked boolean default false, p_stock text default null, p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  amt text := public._search_amount(p_q);
  amt_n numeric := public._search_amount(p_q)::numeric;
  amt_like text := '%' || public._search_amount(p_q) || '%';
  lim int := public._page_limit(p_limit);
  a_name text := p_after ->> 'n';
  a_id uuid := (p_after ->> 'id')::uuid;
  cat_id uuid;
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if p_type is not null and p_type not in ('product', 'service') then raise exception 'Invalid item type'; end if;
  if p_stock is not null and p_stock not in ('attention', 'low', 'out', 'ok') then raise exception 'Invalid stock filter'; end if;
  if p_category is not null and p_category <> 'none' then cat_id := p_category::uuid; end if;

  -- Stock state, as lib/inventory.ts stockState: out = nothing on hand; low = at or below a reorder level above zero.
  with f as not materialized (
    select p.*, case when coalesce(p.stock_qty, 0) <= 0 then 'out'
                     when coalesce(p.reorder_level, 0) > 0 and p.stock_qty <= p.reorder_level then 'low' else 'ok' end as stock_state
    from products p
    where p.business_id = p_business_id
      and (p_type is null or p.item_type = p_type)
      and (p_active is null or p.is_active = p_active)
      and (p_category is null or (p_category = 'none' and p.category_id is null) or p.category_id = cat_id)
      and (not coalesce(p_tracked, false) or (p.item_type = 'product' and p.track_stock and p.is_active))
      and (pat is null or p.name ilike pat or p.sku ilike pat or p.description ilike pat
           or (amt is not null and (public._amount_matches(p.selling_price, amt_n, amt_like) or public._amount_matches(p.cost_price, amt_n, amt_like))))),
  f2 as not materialized (select * from f where p_stock is null or (p_stock = 'attention' and stock_state <> 'ok') or stock_state = p_stock),
  pg as (
    select f2.* from f2 where p_after is null or (f2.name, f2.id) > (a_name, a_id)
    order by f2.name, f2.id limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by' order by pg.name, pg.id)
      from (select * from pg order by name, id limit lim) pg), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('n', x.name, 'id', x.id) from (select * from pg order by name, id offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then (select jsonb_build_object('total', count(*)) from f2) else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- customers (with sales count, spent and owed)

create or replace function public.search_customers(
  p_business_id uuid, p_q text default null, p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  lim int := public._page_limit(p_limit);
  a_name text := p_after ->> 'n';
  a_id uuid := (p_after ->> 'id')::uuid;
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  with f as not materialized (
    select c.* from customers c
    where c.business_id = p_business_id
      and (pat is null or c.name ilike pat or c.email ilike pat or c.phone ilike pat or c.address ilike pat or c.notes ilike pat)),
  pg as (
    select f.* from f where p_after is null or (f.name, f.id) > (a_name, a_id)
    order by f.name, f.id limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by'
        || jsonb_build_object('sales_count', st.n, 'spent', st.spent, 'owed', st.owed) order by pg.name, pg.id)
      from (select * from pg order by name, id limit lim) pg
      cross join lateral (
        select count(*) as n, round(coalesce(sum(s.amount), 0), 2) as spent, round(coalesce(sum(s.amount - s.amount_paid), 0), 2) as owed
        from sales s where s.business_id = p_business_id and s.customer_id = pg.id) st), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('n', x.name, 'id', x.id) from (select * from pg order by name, id offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then (select jsonb_build_object('total', count(*)) from f) else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- supplier purchases

create or replace function public.search_purchases(
  p_business_id uuid, p_q text default null, p_status text default null, p_from date default null, p_to date default null,
  p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  amt text := public._search_amount(p_q);
  amt_n numeric := public._search_amount(p_q)::numeric;
  amt_like text := '%' || public._search_amount(p_q) || '%';
  lim int := public._page_limit(p_limit);
  a_date date := (p_after ->> 'd')::date;
  a_id uuid := (p_after ->> 'id')::uuid;
  sup uuid[];
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if p_status is not null and p_status not in ('paid', 'partial', 'unpaid') then raise exception 'Invalid payment status'; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'The From date must be on or before the To date'; end if;
  if pat is not null then
    select coalesce(array_agg(id), '{}') into sup from suppliers where business_id = p_business_id and name ilike pat;
  end if;

  with f as not materialized (
    select p.* from purchases p
    where p.business_id = p_business_id
      and (p_status is null or p.payment_status = p_status)
      and (p_from is null or p.purchase_date >= p_from) and (p_to is null or p.purchase_date <= p_to)
      and (pat is null or p.reference ilike pat or p.description ilike pat or p.supplier_id = any(sup)
           or (amt is not null and (public._amount_matches(p.amount, amt_n, amt_like) or public._amount_matches(p.amount_paid, amt_n, amt_like) or public._amount_matches(p.amount - p.amount_paid, amt_n, amt_like))))),
  pg as (
    select f.* from f where p_after is null or (f.purchase_date, f.id) < (a_date, a_id)
    order by f.purchase_date desc, f.id desc limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by' || jsonb_build_object('supplier_name', s.name)
        order by pg.purchase_date desc, pg.id desc)
      from (select * from pg order by purchase_date desc, id desc limit lim) pg
      left join suppliers s on s.id = pg.supplier_id and s.business_id = pg.business_id), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('d', x.purchase_date, 'id', x.id) from (select * from pg order by purchase_date desc, id desc offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then
      (select jsonb_build_object('total', count(*), 'amount', round(coalesce(sum(amount), 0), 2)) from f)
      -- What the business owes all its suppliers, regardless of filters (the headline on the Purchases tab).
      || (select jsonb_build_object('owed', round(coalesce(sum(amount - amount_paid) filter (where amount > amount_paid), 0), 2),
                                    'owed_count', count(*) filter (where amount > amount_paid), 'all_count', count(*))
          from purchases where business_id = p_business_id)
    else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- suppliers

create or replace function public.search_suppliers(
  p_business_id uuid, p_q text default null, p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  lim int := public._page_limit(p_limit);
  a_name text := p_after ->> 'n';
  a_id uuid := (p_after ->> 'id')::uuid;
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  with f as not materialized (
    select s.* from suppliers s
    where s.business_id = p_business_id
      and (pat is null or s.name ilike pat or s.contact_person ilike pat or s.phone ilike pat or s.email ilike pat)),
  pg as (
    select f.* from f where p_after is null or (f.name, f.id) > (a_name, a_id)
    order by f.name, f.id limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by' order by pg.name, pg.id)
      from (select * from pg order by name, id limit lim) pg), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('n', x.name, 'id', x.id) from (select * from pg order by name, id offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then (select jsonb_build_object('total', count(*)) from f) else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- employees

create or replace function public.search_staff(
  p_business_id uuid, p_q text default null, p_view text default 'current', p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  lim int := public._page_limit(p_limit);
  a_name text := p_after ->> 'n';
  a_id uuid := (p_after ->> 'id')::uuid;
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if coalesce(p_view, 'current') not in ('current', 'former', 'all') then raise exception 'Invalid employee filter'; end if;
  with f as not materialized (
    select m.* from staff_members m
    where m.business_id = p_business_id
      and (coalesce(p_view, 'current') = 'all' or (p_view = 'former') = (m.status in ('resigned', 'terminated')))
      and (pat is null or m.name ilike pat or m.title ilike pat or m.phone ilike pat)),
  pg as (
    select f.* from f where p_after is null or (f.name, f.id) > (a_name, a_id)
    order by f.name, f.id limit lim + 1)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by' order by pg.name, pg.id)
      from (select * from pg order by name, id limit lim) pg), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('n', x.name, 'id', x.id) from (select * from pg order by name, id offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then
      (select jsonb_build_object('total', count(*)) from f)
      || (select jsonb_build_object('former', count(*) filter (where status in ('resigned', 'terminated')), 'current', count(*) filter (where status not in ('resigned', 'terminated')))
          from staff_members where business_id = p_business_id)
    else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- projects (with billed, collected and expenses)

create or replace function public.search_projects(
  p_business_id uuid, p_q text default null, p_status text default 'open', p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  lim int := public._page_limit(p_limit);
  a_ts timestamptz := (p_after ->> 't')::timestamptz;
  a_id uuid := (p_after ->> 'id')::uuid;
  cust uuid[];
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if coalesce(p_status, 'open') not in ('open', 'all', 'planned', 'active', 'on_hold', 'completed', 'cancelled') then raise exception 'Invalid project status'; end if;
  if pat is not null then
    select coalesce(array_agg(id), '{}') into cust from customers where business_id = p_business_id and name ilike pat;
  end if;
  with f as not materialized (
    select p.* from projects p
    where p.business_id = p_business_id
      and (coalesce(p_status, 'open') = 'all' or (coalesce(p_status, 'open') = 'open' and p.status in ('planned', 'active', 'on_hold')) or p.status = p_status)
      and (pat is null or p.name ilike pat or p.customer_id = any(cust))),
  pg as (
    select f.* from f where p_after is null or (f.created_at, f.id) < (a_ts, a_id)
    order by f.created_at desc, f.id desc limit lim + 1)
  select jsonb_build_object(
    -- Same basis as lib/projects.ts: billed = sale amounts on the project; collected is capped at each sale's amount.
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'business_id' - 'created_by'
        || jsonb_build_object('customer_name', c.name, 'billed', sb.billed, 'collected', sb.collected, 'sales_count', sb.n, 'expenses', ex.total)
        order by pg.created_at desc, pg.id desc)
      from (select * from pg order by created_at desc, id desc limit lim) pg
      left join customers c on c.id = pg.customer_id and c.business_id = pg.business_id
      cross join lateral (select count(*) as n, round(coalesce(sum(s.amount), 0), 2) as billed, round(coalesce(sum(least(s.amount_paid, s.amount)), 0), 2) as collected
                          from sales s where s.business_id = p_business_id and s.project_id = pg.id) sb
      cross join lateral (select round(coalesce(sum(e.amount), 0), 2) as total from expenses e where e.business_id = p_business_id and e.project_id = pg.id) ex), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('t', x.created_at, 'id', x.id) from (select * from pg order by created_at desc, id desc offset lim - 1 limit 1) x) end from pg),
    'total', null) || case when p_after is null then
      (select jsonb_build_object('total', count(*)) from f) || (select jsonb_build_object('all_count', count(*)) from projects where business_id = p_business_id)
    else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- appointments

create or replace function public.search_appointments(
  p_business_id uuid, p_q text default null, p_filter text default 'upcoming', p_after jsonb default null, p_limit int default 50)
returns jsonb language plpgsql stable set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  pat text := public._search_pattern(p_q);
  lim int := public._page_limit(p_limit);
  flt text := coalesce(p_filter, 'upcoming');
  newest_first boolean := coalesce(p_filter, 'upcoming') in ('done', 'cancelled');
  a_ts timestamptz := (p_after ->> 't')::timestamptz;
  a_id uuid := (p_after ->> 'id')::uuid;
  day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  cust uuid[];
  staff uuid[];
  res jsonb;
begin
  perform public._search_guard(p_business_id);
  if flt not in ('upcoming', 'today', 'done', 'cancelled', 'all') then raise exception 'Invalid appointment filter'; end if;
  if pat is not null then
    select coalesce(array_agg(id), '{}') into cust from customers where business_id = p_business_id and name ilike pat;
    select coalesce(array_agg(id), '{}') into staff from staff_members where business_id = p_business_id and name ilike pat;
  end if;
  with f as not materialized (
    select a.* from appointments a
    where a.business_id = p_business_id
      and (flt = 'all'
        or (flt = 'upcoming' and a.status in ('booked', 'in_progress'))
        or (flt = 'today' and a.status <> 'cancelled' and a.starts_at >= day_start and a.starts_at < day_start + interval '1 day')
        or (flt in ('done', 'cancelled') and a.status = flt))
      and (pat is null or a.service_name ilike pat or a.customer_id = any(cust) or a.staff_id = any(staff)
           or exists (select 1 from appointment_staff l where l.appointment_id = a.id and l.business_id = a.business_id and l.staff_id = any(staff)))),
  pg as (
    select f.* from f
    where p_after is null or (newest_first and (f.starts_at, f.id) < (a_ts, a_id)) or (not newest_first and (f.starts_at, f.id) > (a_ts, a_id))
    order by case when newest_first then f.starts_at end desc, case when newest_first then f.id end desc,
             case when not newest_first then f.starts_at end, case when not newest_first then f.id end
    limit lim + 1),
  pg1 as (
    select * from pg
    order by case when newest_first then starts_at end desc, case when newest_first then id end desc,
             case when not newest_first then starts_at end, case when not newest_first then id end
    limit lim)
  select jsonb_build_object(
    -- staff_label as the screen shows it: the main employee first, then the others; shares only when there are several.
    'rows', coalesce((select jsonb_agg(to_jsonb(pg1) - 'business_id' - 'created_by'
        || jsonb_build_object('customer_name', c.name, 'staff_label', coalesce(sl.label, 'Unassigned'))
        order by case when newest_first then pg1.starts_at end desc, case when newest_first then pg1.id end desc,
                 case when not newest_first then pg1.starts_at end, case when not newest_first then pg1.id end)
      from pg1
      left join customers c on c.id = pg1.customer_id and c.business_id = pg1.business_id
      left join lateral (
        select string_agg(coalesce(m.name, 'Former employee') || case when cnt > 1 and x.share is not null then ' ' || trim(to_char(x.share, 'FM990.##')) || '%' else '' end, ', ' order by x.main desc, m.name) as label
        from (select ids.staff_id, ids.main, l.share_percent as share, count(*) over () as cnt
              from (select pg1.staff_id, true as main where pg1.staff_id is not null
                    union select l2.staff_id, false from appointment_staff l2 where l2.appointment_id = pg1.id and l2.business_id = pg1.business_id and l2.staff_id is distinct from pg1.staff_id) ids
              left join appointment_staff l on l.appointment_id = pg1.id and l.staff_id = ids.staff_id) x
        left join staff_members m on m.id = x.staff_id and m.business_id = pg1.business_id) sl on true), '[]'::jsonb),
    'next', (select case when count(*) > lim then
        (select jsonb_build_object('t', x.starts_at, 'id', x.id) from (
          select * from pg1 order by case when newest_first then starts_at end, case when newest_first then id end,
                                      case when not newest_first then starts_at end desc, case when not newest_first then id end desc limit 1) x) end from pg),
    'total', null) || case when p_after is null then
      (select jsonb_build_object('total', count(*)) from f)
      || (select jsonb_build_object('upcoming', count(*)) from appointments where business_id = p_business_id and status in ('booked', 'in_progress'))
    else '{}'::jsonb end
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------- permissions

revoke execute on function public._search_pattern(text), public._search_amount(text), public._amount_matches(numeric, numeric, text),
  public._search_guard(uuid), public._page_limit(int) from public, anon;
grant execute on function public._search_pattern(text), public._search_amount(text), public._amount_matches(numeric, numeric, text),
  public._search_guard(uuid), public._page_limit(int) to authenticated;

revoke execute on function public.search_sales(uuid, text, text, date, date, jsonb, int) from public, anon;
revoke execute on function public.search_expenses(uuid, text, text, text, date, date, jsonb, int) from public, anon;
revoke execute on function public.search_products(uuid, text, text, boolean, text, boolean, text, jsonb, int) from public, anon;
revoke execute on function public.search_customers(uuid, text, jsonb, int) from public, anon;
revoke execute on function public.search_purchases(uuid, text, text, date, date, jsonb, int) from public, anon;
revoke execute on function public.search_suppliers(uuid, text, jsonb, int) from public, anon;
revoke execute on function public.search_staff(uuid, text, text, jsonb, int) from public, anon;
revoke execute on function public.search_projects(uuid, text, text, jsonb, int) from public, anon;
revoke execute on function public.search_appointments(uuid, text, text, jsonb, int) from public, anon;

grant execute on function public.search_sales(uuid, text, text, date, date, jsonb, int) to authenticated;
grant execute on function public.search_expenses(uuid, text, text, text, date, date, jsonb, int) to authenticated;
grant execute on function public.search_products(uuid, text, text, boolean, text, boolean, text, jsonb, int) to authenticated;
grant execute on function public.search_customers(uuid, text, jsonb, int) to authenticated;
grant execute on function public.search_purchases(uuid, text, text, date, date, jsonb, int) to authenticated;
grant execute on function public.search_suppliers(uuid, text, jsonb, int) to authenticated;
grant execute on function public.search_staff(uuid, text, text, jsonb, int) to authenticated;
grant execute on function public.search_projects(uuid, text, text, jsonb, int) to authenticated;
grant execute on function public.search_appointments(uuid, text, text, jsonb, int) to authenticated;
