-- "Before" numbers for paging step 2, part 1: what the app downloads today for the seven lists (the same queries
-- lib/useBusinessTable.ts sends: whole table, newest/alphabetical, up to 5,000 rows), signed in as Big Test Shop's owner.
-- Size is the JSON the browser would receive (before compression).
\set ON_ERROR_STOP 1
reset role;
select id as big from public.businesses where name = 'Big Test Shop' \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
\timing on
select 'products' as list, count(*) as rows_sent, pg_size_pretty(sum(octet_length(j::text))::bigint) as size from (
  select to_jsonb(p) j from (select id, business_id, category_id, item_type, name, description, sku, unit, selling_price, is_active, created_by, created_at, updated_at,
         track_stock, stock_qty, reorder_level, is_dish, recipe_yield, default_duration_minutes from public.products where business_id = :'big' order by name limit 5000) p) x;
select 'purchases', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (
  select to_jsonb(p) j from (select * from public.purchases where business_id = :'big' order by purchase_date desc limit 5000) p) x;
select 'suppliers', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (
  select to_jsonb(p) j from (select * from public.suppliers where business_id = :'big' order by name limit 5000) p) x;
select 'staff', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (
  select to_jsonb(p) j from (select * from public.staff_members where business_id = :'big' order by name limit 5000) p) x;
select 'projects', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (
  select to_jsonb(p) j from (select * from public.projects where business_id = :'big' order by created_at desc limit 5000) p) x;
select 'appointments', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (
  select to_jsonb(p) j from (select * from public.appointments where business_id = :'big' order by starts_at limit 5000) p) x;
\timing off
-- What the 5,000-row cap hides: rows that exist but are never downloaded, so search on the phone cannot find them.
select (select count(*) from public.purchases where business_id = :'big') - 5000 as purchases_never_downloaded,
       (select count(*) from public.products where business_id = :'big') - 5000 as products_never_downloaded,
       (select count(*) from public.appointments where business_id = :'big') - 5000 as appointments_never_downloaded;
reset role;
