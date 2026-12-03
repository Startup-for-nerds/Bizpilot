-- What sign-in stops downloading in paging step 2, part 2 (Big Test Shop, owner): the same queries lib/useBusinessTable.ts
-- sent for sales, expenses, purchases and sale credits (whole table, up to 5,000 rows each).
\set ON_ERROR_STOP 1
reset role;
select set_config('test.big', (select id::text from public.businesses where name = 'Big Test Shop'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
\timing on
select 'sales' as tbl, count(*) as rows_sent, pg_size_pretty(sum(octet_length(j::text))::bigint) as size from (select to_jsonb(s) j from (select * from public.sales where business_id = current_setting('test.big')::uuid order by sale_date desc limit 5000) s) x;
select 'expenses', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (select to_jsonb(s) j from (select * from public.expenses where business_id = current_setting('test.big')::uuid order by created_at desc limit 5000) s) x;
select 'purchases', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (select to_jsonb(s) j from (select * from public.purchases where business_id = current_setting('test.big')::uuid order by purchase_date desc limit 5000) s) x;
select 'sale_staff', count(*), pg_size_pretty(sum(octet_length(j::text))::bigint) from (select to_jsonb(s) j from (select * from public.sale_staff where business_id = current_setting('test.big')::uuid order by created_at desc limit 5000) s) x;
\timing off
reset role;
