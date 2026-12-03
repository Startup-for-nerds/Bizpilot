-- Smoke test for the scratch database: the sign-in stand-in works like Supabase's.
-- Owner A creates a business and a sale; outsider B sees nothing. Run after 00_supabase_stubs.sql and all migrations.
\set ON_ERROR_STOP 1
reset role;
delete from auth.users where email in ('smoke-owner@test.local', 'smoke-outsider@test.local');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'smoke-owner@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'smoke-outsider@test.local');

-- Owner A
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
select id as biz from public.create_business('Smoke Test Shop', 'Retail') \gset
select (public.create_sale(:'biz', null, current_date, 'Cash', 150, 0, null,
  '[{"name":"Test item","quantity":3,"unit_price":50}]'::jsonb)).amount as sale_amount;
select (public.list_sales(:'biz') -> 'totals' ->> 'count') as owner_sees_sales;

-- Outsider B
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false);
set role authenticated;
select count(*) as outsider_sees_sales from public.sales;
do $$ begin
  perform public.list_sales((select id from public.businesses where name = 'Smoke Test Shop' limit 1));
  raise exception 'FAIL: outsider could call list_sales';
exception when insufficient_privilege then raise notice 'ok: outsider refused by list_sales';
end $$;
reset role;
