-- "After" numbers for migration 031: one page (10 rows, as the screens ask) for each list, signed in as the owner of
-- Big Test Shop. Each call runs 5 times; the median time and the page size in bytes are reported.
\set ON_ERROR_STOP 1
reset role;
select set_config('test.big', (select id::text from public.businesses where name = 'Big Test Shop'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;

create or replace function pg_temp.bench(label text, sql text) returns table (what text, median_ms numeric, page_bytes int) language plpgsql as $$
declare t0 timestamptz; ms numeric[] := '{}'; res jsonb;
begin
  for i in 1..5 loop
    t0 := clock_timestamp();
    execute sql into res;
    ms := ms || round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  end loop;
  return query select label, (select percentile_cont(0.5) within group (order by x) from unnest(ms) x)::numeric, octet_length(res::text);
end $$;

-- A cursor deep into each list (after row 15,000 of purchases, 25,000 of appointments, 5,000 of products).
select (select jsonb_build_object('d', purchase_date, 'id', id) from public.purchases where business_id = current_setting('test.big')::uuid order by purchase_date desc, id desc offset 14999 limit 1)::text as purchases_deep \gset
select (select jsonb_build_object('t', starts_at, 'id', id) from public.appointments where business_id = current_setting('test.big')::uuid order by starts_at, id offset 24999 limit 1)::text as appts_deep \gset
select (select jsonb_build_object('n', name, 'id', id) from public.products where business_id = current_setting('test.big')::uuid order by name, id offset 4999 limit 1)::text as products_deep \gset

select * from pg_temp.bench('products, first page', $q$select public.list_products(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('products, search "rice 01"', $q$select public.list_products(current_setting('test.big')::uuid, p_q => 'rice 01', p_limit => 10)$q$)
union all select * from pg_temp.bench('products, page after row 5,000', format($q$select public.list_products(current_setting('test.big')::uuid, p_cursor => %L, p_limit => 10)$q$, :'products_deep'))
union all select * from pg_temp.bench('stock on hand, needs attention', $q$select public.list_products(current_setting('test.big')::uuid, p_tracked => true, p_stock => 'attention', p_limit => 10)$q$)
union all select * from pg_temp.bench('suppliers, first page', $q$select public.list_suppliers(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('purchases, first page', $q$select public.list_purchases(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('purchases, search "davao"', $q$select public.list_purchases(current_setting('test.big')::uuid, p_q => 'davao', p_limit => 10)$q$)
union all select * from pg_temp.bench('purchases, page after row 15,000', format($q$select public.list_purchases(current_setting('test.big')::uuid, p_cursor => %L, p_limit => 10)$q$, :'purchases_deep'))
union all select * from pg_temp.bench('employees, first page', $q$select public.list_staff(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('projects, first page (open)', $q$select public.list_projects(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('projects, search "santos"', $q$select public.list_projects(current_setting('test.big')::uuid, p_q => 'santos', p_status => 'all', p_limit => 10)$q$)
union all select * from pg_temp.bench('appointments, upcoming', $q$select public.list_appointments(current_setting('test.big')::uuid, p_limit => 10)$q$)
union all select * from pg_temp.bench('appointments, search "santos"', $q$select public.list_appointments(current_setting('test.big')::uuid, p_q => 'santos', p_limit => 10)$q$)
union all select * from pg_temp.bench('appointments, page after row 25,000', format($q$select public.list_appointments(current_setting('test.big')::uuid, p_filter => 'all', p_cursor => %L, p_limit => 10)$q$, :'appts_deep'));
reset role;
