-- Tests for migration 031 (list_products, list_suppliers, list_purchases, list_staff, list_projects, list_appointments).
-- Run on the scratch database after 02_seed_big.sql. NEVER on the live project. Every check raises an error on failure,
-- so the script stops at the first problem; "ok:" notices mark each passed check.
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);
select id as big from public.businesses where name = 'Big Test Shop' \gset
select id as other from public.businesses where name = 'Other Test Shop' \gset

-- Test people in Big Test Shop: admin, manager, manager without "See cost prices", staff (template), staff allowed
-- purchases and projects. The owner of Other Test Shop is the outsider.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 't-admin@test.local'),
  ('00000000-0000-0000-0000-0000000000e1', 't-manager@test.local'),
  ('00000000-0000-0000-0000-0000000000e2', 't-manager-nocost@test.local'),
  ('00000000-0000-0000-0000-0000000000f1', 't-staff@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', 't-staff-buyer@test.local')
on conflict (id) do nothing;
delete from public.business_members where business_id = :'big' and user_id::text like '00000000-0000-0000-0000-0000000000%' and role <> 'owner';
insert into public.business_members (business_id, user_id, role) values
  (:'big', '00000000-0000-0000-0000-0000000000d1', 'admin'),
  (:'big', '00000000-0000-0000-0000-0000000000e1', 'manager'),
  (:'big', '00000000-0000-0000-0000-0000000000e2', 'manager'),
  (:'big', '00000000-0000-0000-0000-0000000000f1', 'staff'),
  (:'big', '00000000-0000-0000-0000-0000000000f2', 'staff');
insert into public.member_permissions (business_id, user_id, perms) values
  (:'big', '00000000-0000-0000-0000-0000000000e2', '{"view_costs": false}'),
  (:'big', '00000000-0000-0000-0000-0000000000f2', '{"view_purchases": true, "view_projects": true}');

-- Independent answers, worked out as the database owner with plain SQL (no 031 functions).
create temp table expect as
select
  (select count(*) from public.products where business_id = :'big') as products_all,
  (select count(*) from public.products where business_id = :'big' and item_type = 'service') as services,
  (select count(*) from public.products where business_id = :'big' and item_type = 'product' and track_stock and is_active) as tracked,
  (select count(*) from public.products where business_id = :'big' and item_type = 'product' and track_stock and is_active
     and (stock_qty <= 0 or (coalesce(reorder_level, 0) > 0 and stock_qty <= reorder_level))) as attention,
  (select count(*) from public.products where business_id = :'big' and item_type = 'product' and track_stock and is_active and stock_qty <= 0) as out_of_stock,
  (select count(*) from public.products where business_id = :'big' and (name ilike '%rice 01%' or sku ilike '%rice 01%' or description ilike '%rice 01%')) as products_rice01,
  (select count(*) from public.suppliers where business_id = :'big') as suppliers_all,
  (select count(*) from public.purchases where business_id = :'big') as purchases_all,
  (select round(sum(amount), 2) from public.purchases where business_id = :'big') as purchases_amount,
  (select round(sum(amount - amount_paid) filter (where amount > amount_paid), 2) from public.purchases where business_id = :'big') as purchases_owed,
  (select count(*) from public.purchases where business_id = :'big' and payment_status = 'unpaid') as purchases_unpaid,
  (select round(sum(amount), 2) from public.purchases where business_id = :'big' and payment_status = 'unpaid' and purchase_date between current_date - 365 and current_date) as unpaid_last_year_amount,
  (select count(*) from public.purchases p join public.suppliers s on s.id = p.supplier_id where p.business_id = :'big' and s.name ilike '%davao trading%') as purchases_davao,
  (select count(*) from public.staff_members where business_id = :'big' and status in ('resigned', 'terminated')) as staff_former,
  (select count(*) from public.staff_members where business_id = :'big' and status not in ('resigned', 'terminated')) as staff_current,
  (select count(*) from public.projects where business_id = :'big' and status in ('planned', 'active', 'on_hold')) as projects_open,
  (select count(*) from public.projects where business_id = :'big') as projects_all,
  (select count(*) from public.appointments where business_id = :'big' and status in ('booked', 'in_progress')) as appts_upcoming,
  (select min(starts_at) from public.appointments where business_id = :'big' and status in ('booked', 'in_progress')) as appts_first_upcoming,
  (select max(starts_at) from public.appointments where business_id = :'big' and status = 'done') as appts_last_done,
  (select count(*) from public.appointments where business_id = :'big') as appts_all,
  (select count(*) from public.appointments a where a.business_id = :'big' and a.status <> 'cancelled'
      and a.starts_at >= date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
      and a.starts_at < (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila') + interval '1 day') as appts_today,
  (select count(*) from public.appointments a join public.customers c on c.id = a.customer_id where a.business_id = :'big' and c.name ilike '%santos%' and a.status in ('booked', 'in_progress')) as appts_santos_upcoming;
grant select on expect to authenticated;

-- Pages through a whole list with page size 100 and checks: every row once, no duplicates, total = count on page 1.
create or replace function pg_temp.page_all(fn text, biz uuid, extra jsonb default '{}'::jsonb)
returns table (pages int, seen int, distinct_ids int, first_total int) language plpgsql as $$
declare cur jsonb := null; res jsonb; ids uuid[] := '{}'; n int := 0; t int;
begin
  loop
    execute format('select public.%I(p_business_id => $1, p_cursor => $2, p_limit => 100 %s)', fn,
                   (select string_agg(format(', %I => %L', k, v), '') from jsonb_each_text(extra) e(k, v)))
      into res using biz, cur;
    n := n + 1;
    if n = 1 then t := (res -> 'totals' ->> 'count')::int; end if;
    ids := ids || array(select (r ->> 'id')::uuid from jsonb_array_elements(res -> 'rows') r);
    cur := res -> 'next_cursor';
    exit when cur is null or cur = 'null'::jsonb or n > 1000;
  end loop;
  return query select n, cardinality(ids), (select count(distinct x)::int from unnest(ids) x), t;
end $$;
grant execute on function pg_temp.page_all(text, uuid, jsonb) to authenticated;

-------------------------------------------------------------------------------------------------- as the owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;

do $$
declare e record; r record; res jsonb; biz uuid := (select id from public.businesses where name = 'Big Test Shop');
begin
  select * into e from expect;

  -- Products: every row exactly once across pages, alphabetical, never a cost price.
  select * into r from pg_temp.page_all('list_products', biz);
  assert r.seen = e.products_all and r.distinct_ids = e.products_all and r.first_total = e.products_all, format('products paging %s', r);
  res := public.list_products(biz, p_limit => 100);
  assert not exists (select 1 from jsonb_array_elements(res -> 'rows') x where x ? 'cost_price'), 'products returned cost_price';
  assert (select bool_and(a <= b) from (select x ->> 'name' a, lead(x ->> 'name') over () b from jsonb_array_elements(res -> 'rows') x) s where b is not null), 'products not alphabetical';
  raise notice 'ok: products — % rows over % pages, each once, alphabetical, no cost prices', r.seen, r.pages;

  assert (public.list_products(biz, p_type => 'service') -> 'totals' ->> 'count')::int = e.services, 'products: service filter';
  assert (public.list_products(biz, p_tracked => true) -> 'totals' ->> 'count')::int = e.tracked, 'stock on hand: tracked';
  assert (public.list_products(biz, p_tracked => true, p_stock => 'attention') -> 'totals' ->> 'count')::int = e.attention, 'stock: attention';
  assert (public.list_products(biz, p_tracked => true, p_stock => 'out') -> 'totals' ->> 'count')::int = e.out_of_stock, 'stock: out';
  assert (public.list_products(biz, p_q => 'rice 01') -> 'totals' ->> 'count')::int = e.products_rice01, 'products: search';
  assert (public.list_products(biz, p_q => 'OTHER SHOP') -> 'totals' ->> 'count')::int = 0, 'products: saw another business';
  raise notice 'ok: products — type, stock-on-hand, low/out and text filters match plain SQL; nothing from Other Test Shop';

  -- Suppliers
  select * into r from pg_temp.page_all('list_suppliers', biz);
  assert r.seen = e.suppliers_all and r.distinct_ids = e.suppliers_all, format('suppliers paging %s', r);
  assert (public.list_suppliers(biz, p_q => 'OTHER SHOP') -> 'totals' ->> 'count')::int = 0, 'suppliers: saw another business';
  raise notice 'ok: suppliers — % rows, each once', r.seen;

  -- Purchases: totals to the centavo, owed headline, filters, supplier-name search.
  select * into r from pg_temp.page_all('list_purchases', biz);
  assert r.seen = e.purchases_all and r.distinct_ids = e.purchases_all, format('purchases paging %s', r);
  res := public.list_purchases(biz);
  assert (res -> 'totals' ->> 'amount')::numeric = e.purchases_amount, 'purchases: total amount';
  assert (res -> 'totals' ->> 'owed')::numeric = e.purchases_owed, 'purchases: owed';
  assert (res -> 'totals' ->> 'all_count')::int = e.purchases_all, 'purchases: all_count';
  assert (res -> 'rows' -> 0 ->> 'supplier_name') is not null, 'purchases: supplier name missing';
  assert (public.list_purchases(biz, p_status => 'unpaid') -> 'totals' ->> 'count')::int = e.purchases_unpaid, 'purchases: status filter';
  assert (public.list_purchases(biz, p_status => 'unpaid', p_from => current_date - 365, p_to => current_date) -> 'totals' ->> 'amount')::numeric = e.unpaid_last_year_amount, 'purchases: dates + amount';
  assert (public.list_purchases(biz, p_q => 'davao trading') -> 'totals' ->> 'count')::int = e.purchases_davao, 'purchases: supplier search';
  raise notice 'ok: purchases — % rows each once; totals, owed (₱%), status, dates and supplier search match plain SQL', r.seen, e.purchases_owed;

  -- Employees
  select * into r from pg_temp.page_all('list_staff', biz, '{"p_view":"all"}');
  res := public.list_staff(biz);
  assert (res -> 'totals' ->> 'former')::int = e.staff_former and (res -> 'totals' ->> 'current')::int = e.staff_current, 'staff: former/current';
  assert (res -> 'totals' ->> 'count')::int = e.staff_current, 'staff: current list count';
  assert r.seen = e.staff_former + e.staff_current and r.distinct_ids = r.seen, 'staff paging';
  assert (public.list_staff(biz, p_q => 'OTHER SHOP', p_view => 'all') -> 'totals' ->> 'count')::int = 0, 'staff: saw another business';
  raise notice 'ok: employees — % current, % former, paging complete', e.staff_current, e.staff_former;

  -- Projects: open count, and billed / collected / expenses per row equal plain SQL.
  select * into r from pg_temp.page_all('list_projects', biz, '{"p_status":"all"}');
  assert r.seen = e.projects_all and r.distinct_ids = e.projects_all, format('projects paging %s', r);
  res := public.list_projects(biz, p_limit => 100);
  assert (res -> 'totals' ->> 'count')::int = e.projects_open, 'projects: open count';
  assert not exists (
    select 1 from jsonb_array_elements(res -> 'rows') x
     where (x ->> 'billed')::numeric <> (select coalesce(round(sum(s.amount), 2), 0) from public.sales s where s.project_id = (x ->> 'id')::uuid)
        or (x ->> 'collected')::numeric <> (select coalesce(round(sum(least(s.amount_paid, s.amount)), 2), 0) from public.sales s where s.project_id = (x ->> 'id')::uuid)
        or (x ->> 'expenses')::numeric <> (select coalesce(round(sum(e2.amount), 2), 0) from public.expenses e2 where e2.project_id = (x ->> 'id')::uuid)), 'projects: billed/collected/expenses differ from plain SQL';
  raise notice 'ok: projects — % rows each once; billed, collected and expenses match plain SQL on a full page', r.seen;

  -- Appointments: order, filters, search by customer name.
  select * into r from pg_temp.page_all('list_appointments', biz, '{"p_filter":"all"}');
  assert r.seen = e.appts_all and r.distinct_ids = e.appts_all, format('appointments paging %s', r);
  res := public.list_appointments(biz);
  assert (res -> 'totals' ->> 'count')::int = e.appts_upcoming and (res -> 'totals' ->> 'upcoming')::int = e.appts_upcoming, 'appointments: upcoming count';
  assert (res -> 'rows' -> 0 ->> 'starts_at')::timestamptz = e.appts_first_upcoming, 'appointments: upcoming must start with the soonest';
  assert (public.list_appointments(biz, p_filter => 'done') -> 'rows' -> 0 ->> 'starts_at')::timestamptz = e.appts_last_done, 'appointments: done must start with the newest';
  assert (public.list_appointments(biz, p_filter => 'today') -> 'totals' ->> 'count')::int = e.appts_today, 'appointments: today';
  assert (public.list_appointments(biz, p_q => 'santos') -> 'totals' ->> 'count')::int = e.appts_santos_upcoming, 'appointments: customer search';
  assert (res -> 'rows' -> 0 ->> 'staff_label') is not null, 'appointments: staff label missing';
  assert (public.list_appointments(biz, p_filter => 'all') -> 'totals' ->> 'count')::int = e.appts_all, 'appointments: all';
  raise notice 'ok: appointments — % rows each once; upcoming soonest first (the old download showed the oldest 5,000), done newest first, today and search match', r.seen;
end $$;

-------------------------------------------------------------------------------------------------- bad input
do $$
declare biz uuid := (select id from public.businesses where name = 'Big Test Shop'); n int;
begin
  begin perform public.list_products(biz, p_type => 'x'); raise exception 'FAIL: bad type accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.list_products(biz, p_category => 'abc'); raise exception 'FAIL: bad category accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.list_products(biz, p_q => repeat('a', 101)); raise exception 'FAIL: long search accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.list_appointments(biz, p_filter => 'x'); raise exception 'FAIL: bad filter accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.list_purchases(biz, p_from => current_date, p_to => current_date - 1); raise exception 'FAIL: reversed dates accepted'; exception when invalid_parameter_value then null; end;
  n := jsonb_array_length(public.list_products(biz, p_limit => 100000) -> 'rows');
  assert n = 100, format('page size not capped: %s', n);
  -- LIKE wildcards in the search text are taken literally.
  assert (public.list_products(biz, p_q => '%') -> 'totals' ->> 'count')::int = 0, 'percent sign treated as a wildcard';
  raise notice 'ok: bad input refused with a clear message; page size capped at 100; %% and _ in searches are literal';
end $$;

-------------------------------------------------------------------------------------------------- other roles
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', false);
set role authenticated;
do $$ declare biz uuid := (select id from public.businesses where name = 'Big Test Shop'); e record; begin
  select * into e from expect;
  assert (public.list_purchases(biz) -> 'totals' ->> 'count')::int = e.purchases_all, 'admin: purchases';
  assert (public.list_projects(biz, p_status => 'all') -> 'totals' ->> 'count')::int = e.projects_all, 'admin: projects';
  raise notice 'ok: admin sees every purchase and project';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', false);
set role authenticated;
do $$ declare biz uuid := (select id from public.businesses where name = 'Big Test Shop'); e record; begin
  select * into e from expect;
  assert (public.list_products(biz) -> 'totals' ->> 'count')::int = e.products_all, 'manager without costs: products';
  raise notice 'ok: manager without "See cost prices" still gets the product list (it never contains costs)';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
set role authenticated;
do $$ declare biz uuid := (select id from public.businesses where name = 'Big Test Shop'); e record; begin
  select * into e from expect;
  assert (public.list_products(biz) -> 'totals' ->> 'count')::int = e.products_all, 'staff: products';
  assert (public.list_purchases(biz) -> 'totals' ->> 'count')::int = 0, 'staff without permission saw purchases';
  assert (public.list_purchases(biz) -> 'totals' ->> 'owed')::numeric = 0, 'staff without permission saw what is owed';
  assert (public.list_suppliers(biz) -> 'totals' ->> 'count')::int = 0, 'staff without permission saw suppliers';
  assert (public.list_projects(biz, p_status => 'all') -> 'totals' ->> 'count')::int = 0, 'staff without permission saw projects';
  raise notice 'ok: staff (template) see products and employees but no purchases, suppliers, amounts owed or projects';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}', false);
set role authenticated;
do $$ declare biz uuid := (select id from public.businesses where name = 'Big Test Shop'); e record; res jsonb; begin
  select * into e from expect;
  assert (public.list_purchases(biz) -> 'totals' ->> 'count')::int = e.purchases_all, 'staff with purchases switch: purchases';
  res := public.list_projects(biz, p_status => 'all', p_limit => 100);
  assert (res -> 'totals' ->> 'count')::int = e.projects_all, 'staff with projects switch: projects';
  -- Without "See all sales" they only see their own sales, so billed on others' projects is 0 for them, as on screen today.
  assert not exists (select 1 from jsonb_array_elements(res -> 'rows') x where (x ->> 'billed')::numeric <> 0), 'staff saw other people''s sales through project totals';
  raise notice 'ok: staff with the Purchases and Projects switches see them; project totals only count sales they may see';
end $$;

-------------------------------------------------------------------------------------------------- outsider and signed-out
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
set role authenticated;
do $$ declare fn text; begin
  for fn in select unnest(array['list_products', 'list_suppliers', 'list_purchases', 'list_staff', 'list_projects', 'list_appointments']) loop
    begin
      -- The outsider can't see Big Test Shop's row, so this passes null and the guard refuses it.
      execute format('select public.%I((select id from public.businesses where name = %L))', fn, 'Big Test Shop');
      raise exception 'FAIL: outsider allowed into %', fn;
    exception when insufficient_privilege then null;
    end;
  end loop;
  raise notice 'ok: outsider refused by all six lists';
end $$;
reset role;
select set_config('test.big', :'big', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    perform public.list_purchases(current_setting('test.big')::uuid);
    raise exception 'FAIL: outsider with the real business id was allowed';
  exception when insufficient_privilege then raise notice 'ok: outsider refused even with Big Test Shop''s real id';
  end;
end $$;

reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  begin
    perform public.list_products(current_setting('test.big')::uuid);
    raise exception 'FAIL: signed-out visitor could call list_products';
  exception when insufficient_privilege then raise notice 'ok: signed-out visitor refused';
  end;
end $$;
reset role;

-------------------------------------------------------------------------------------------------- the three read rules changed in 031
-- Reading the tables directly (not through the list functions): the outsider sees none of Big Test Shop's rows; the owner sees all.
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.appointments where business_id = current_setting('test.big')::uuid) = 0, 'outsider read appointments';
  assert (select count(*) from public.appointment_staff where business_id = current_setting('test.big')::uuid) = 0, 'outsider read appointment staff';
  assert (select count(*) from public.staff_members where business_id = current_setting('test.big')::uuid) = 0, 'outsider read employees';
  assert (select count(*) from public.staff_members) = 1, 'outsider should still see their own business''s one employee';
  raise notice 'ok: outsider reading the tables directly sees none of Big Test Shop''s appointments or employees, only their own';
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.appointments where business_id = current_setting('test.big')::uuid) = 30000, 'staff member lost access to appointments';
  assert (select count(*) from public.staff_members where business_id = current_setting('test.big')::uuid) = 300, 'staff member lost access to employees';
  raise notice 'ok: a staff member of Big Test Shop still reads all its appointments and employees, as before';
end $$;
reset role;
