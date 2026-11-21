-- Tests for migration 033 (projected sales, days of stock left, and the D-12 conversion on stock_movements).
-- Run on a SCRATCH database only, never on the live project (Agents.md §10, Security.md attack-test note).
--
-- Order: 00_supabase_stubs.sql -> migrations 001..033 -> 02_seed_big.sql -> this file.
--
-- What it proves:
--   A. The "once per query" read rule on stock_movements lets each person see EXACTLY the same rows as the per-row
--      form it replaced: the owner sees their own business, another business's owner sees only theirs, a signed-out
--      visitor sees none. This is the check that the rewrite in 033 §0b is a rewording, not a weakening.
--   B. The D-04 "not enough data yet" rules hold: no forecast under 28 days of history, no run-out date under 7 days
--      of sales for that item.
--      (That second figure was 14 when this file was written. Migration 039 lowered it to 7, because days of stock
--      left is rate x quantity rather than a forecast, and that arithmetic barely improves between day 7 and day 14.
--      The "B too new" fixture below was shortened to match, so it still tests a genuine refusal.)
--   C. stock_runout's arithmetic, including dish ingredients (recipe_use) and returns (sale_return).
--   D. Neither function exposes a cost, so the migration-027 permission is not needed and cannot leak.

\set ON_ERROR_STOP on
\set owner_a  '00000000-0000-0000-0000-00000000000a'
\set owner_c  '00000000-0000-0000-0000-00000000000c'

\echo ''
\echo '############ A. stock_movements: who can see what ############'

set role postgres;
select id as biz_a from public.businesses where name = 'Big Test Shop' \gset
select id as biz_c from public.businesses where name = 'Other Test Shop' \gset

-- A known movement in each business, so there is something to see or be refused.
select set_config('app.stock_write', 'on', false);
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_a', p.id, 'adjustment', 7, 7, current_date, :'owner_a'
  from public.products p where p.business_id = :'biz_a' and p.track_stock limit 1;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_c', p.id, 'adjustment', 7, 7, current_date, :'owner_c'
  from public.products p where p.business_id = :'biz_c' limit 1;
select set_config('app.stock_write', 'off', false);

\echo '-- owner of Big Test Shop: should see Big Test Shop rows only --'
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_a'), false);
set role authenticated;
select count(*) filter (where business_id = :'biz_a') as own_rows,
       count(*) filter (where business_id = :'biz_c') as other_business_rows_MUST_BE_0
  from public.stock_movements;

\echo '-- owner of Other Test Shop: should see Other Test Shop rows only --'
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_c'), false);
set role authenticated;
select count(*) filter (where business_id = :'biz_c') as own_rows,
       count(*) filter (where business_id = :'biz_a') as other_business_rows_MUST_BE_0
  from public.stock_movements;

\echo '-- signed out (anon): should see nothing --'
-- anon is refused before the read rule is even consulted, because migration 012 grants this table to authenticated
-- only. That is stronger than being filtered to zero rows, so the test accepts either outcome and names which it got.
set role postgres;
select set_config('request.jwt.claims', '{}', false);
do $$
declare n bigint;
begin
  set local role anon;
  begin
    select count(*) into n from public.stock_movements;
    if n = 0 then raise notice 'anon: PASS (0 rows visible)';
    else raise exception 'anon: FAIL - % rows visible', n; end if;
  exception
    when insufficient_privilege then raise notice 'anon: PASS (refused outright: no grant on the table)';
  end;
end $$;
reset role;

\echo '-- signed in, but not a member of either business: should see nothing --'
set role postgres;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000ee','outsider@test.local') on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ee","role":"authenticated"}', false);
set role authenticated;
select count(*) as rows_visible_MUST_BE_0 from public.stock_movements;

\echo ''
\echo '-- the rewritten rule and the old one select the identical set --'
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_a'), false);
set role authenticated;
select count(*) as rows_where_the_two_forms_disagree_MUST_BE_0
  from public.stock_movements m
 where (m.business_id in (select public.my_business_ids()))
    is distinct from
       (public.is_business_member(m.business_id));

\echo ''
\echo '############ B. the "not enough data yet" rules (decision D-04) ############'
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_a'), false);
set role authenticated;

\echo '-- a business with no sales at all --'
set role postgres;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1','fresh@test.local') on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
set role authenticated;
select public.create_business('Fresh Shop','Retail') is not null as made \gset
select id as biz_f from public.businesses where name = 'Fresh Shop' order by created_at desc limit 1 \gset
select f->>'enough_data' as enough_MUST_BE_false, f->>'reason' as reason_MUST_BE_no_sales
  from (select public.sales_forecast(:'biz_f', 7, current_date) f) x;

\echo '-- 20 days of history: still under the 28 the rule asks for --'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'biz_f', 'fixture', 100, 100, current_date - g, '00000000-0000-0000-0000-0000000000f1', 'cash', 100, 'paid'
  from generate_series(0,19) g;
set role authenticated;
select f->>'enough_data' as enough_MUST_BE_false,
       f->>'reason' as reason_MUST_BE_not_enough_history,
       f->>'history_days' as history_days
  from (select public.sales_forecast(:'biz_f', 7, current_date) f) x;

\echo '-- 40 days of history: the rule is satisfied --'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'biz_f', 'fixture', 100, 100, current_date - g, '00000000-0000-0000-0000-0000000000f1', 'cash', 100, 'paid'
  from generate_series(20,39) g;
set role authenticated;
select f->>'enough_data' as enough_MUST_BE_true, f->>'history_days' as history_days
  from (select public.sales_forecast(:'biz_f', 7, current_date) f) x;

\echo ''
\echo '############ C. days of stock left: the arithmetic ############'
\echo 'A sells 5/day from 100 -> 20 days. C is a dish ingredient at 3/day from 60 -> 20 days.'
\echo 'D sells 4/day with 1/day returned = 3/day from 100 -> 33 days. B has only 5 days of history -> no number.'
set role postgres;
select set_config('app.stock_write','on',false);
insert into public.products (business_id, name, unit, selling_price, cost_price, track_stock, stock_qty, reorder_level, created_by) values
  (:'biz_f','A steady',  'pc', 10, 5, true, 100, 20, '00000000-0000-0000-0000-0000000000f1'),
  (:'biz_f','B too new', 'pc', 10, 5, true,  50, 10, '00000000-0000-0000-0000-0000000000f1'),
  (:'biz_f','C ingredient','kg',10, 5, true, 60, 10, '00000000-0000-0000-0000-0000000000f1'),
  (:'biz_f','D returns', 'pc', 10, 5, true, 100, 10, '00000000-0000-0000-0000-0000000000f1');
select id as p_a from public.products where business_id=:'biz_f' and name='A steady' \gset
select id as p_b from public.products where business_id=:'biz_f' and name='B too new' \gset
select id as p_c from public.products where business_id=:'biz_f' and name='C ingredient' \gset
select id as p_d from public.products where business_id=:'biz_f' and name='D returns' \gset
update public.products set stock_qty = 100 where id = :'p_a';
update public.products set stock_qty =  50 where id = :'p_b';
update public.products set stock_qty =  60 where id = :'p_c';
update public.products set stock_qty = 100 where id = :'p_d';
select set_config('app.stock_write','off',false);

insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_f', :'p_a', 'sale', -5, 0, current_date - g, '00000000-0000-0000-0000-0000000000f1' from generate_series(0,27) g;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_f', :'p_b', 'sale', -2, 0, current_date - g, '00000000-0000-0000-0000-0000000000f1' from generate_series(0,5) g;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_f', :'p_c', 'recipe_use', -3, 0, current_date - g, '00000000-0000-0000-0000-0000000000f1' from generate_series(0,27) g;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_f', :'p_d', 'sale', -4, 0, current_date - g, '00000000-0000-0000-0000-0000000000f1' from generate_series(0,27) g;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz_f', :'p_d', 'sale_return', 1, 0, current_date - g, '00000000-0000-0000-0000-0000000000f1' from generate_series(0,27) g;

set role authenticated;
select i->>'name' as name, i->>'daily_use' as per_day, coalesce(i->>'days_left','(none)') as days_left,
       i->>'days_of_data' as data_days, i->>'enough_data' as has_a_number
  from jsonb_array_elements(public.stock_runout(:'biz_f', 50, current_date) -> 'items') i;

\echo ''
\echo '############ D. no cost is exposed ############'
\echo 'Both functions return only quantities and dates, so no "See cost prices and profit" switch is involved.'
select (public.stock_runout(:'biz_f', 50, current_date)::text ~* '(cost|profit|margin)') as mentions_cost_MUST_BE_false,
       (public.sales_forecast(:'biz_f', 7, current_date)::text ~* '(cost|profit|margin)') as forecast_mentions_cost_MUST_BE_false;

reset role;
\echo ''
\echo '############ done ############'
