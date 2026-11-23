-- Tests for migration 042 — fixes from the 21-22 Nov 2026 reviews of the analytics branch (first written as 040).
-- Run on a SCRATCH database only, never on the live project.
-- Order: 00_supabase_stubs.sql -> migrations 001..042 -> this file.
--
-- Every check prints PASS or FAIL, so a run is judged by `grep -c FAIL` = 0. Every fixture passes a fixed p_today.

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000f1'
\set staff_id '00000000-0000-0000-0000-0000000000f2'
\set other_id '00000000-0000-0000-0000-0000000000f3'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'r40-owner@test.local'), (:'staff_id', 'r40-staff@test.local'),
                                          (:'other_id', 'r40-other@test.local')
  on conflict do nothing;

select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.create_business('R40 Stock Shop', 'Retail') is not null as m1 \gset
select id as sbiz from public.businesses where name = 'R40 Stock Shop' order by created_at desc limit 1 \gset
select public.create_business('R40 First Day', 'Cafe') is not null as m2 \gset
select id as fbiz from public.businesses where name = 'R40 First Day' order by created_at desc limit 1 \gset
select public.create_business('R40 Settled', 'Retail') is not null as m3 \gset
select id as wbiz from public.businesses where name = 'R40 Settled' order by created_at desc limit 1 \gset
select public.create_business('R40 Young', 'Retail') is not null as m4 \gset
select id as ybiz from public.businesses where name = 'R40 Young' order by created_at desc limit 1 \gset

-- Kept as settings so the DO blocks below use the real ids even where row-level rules hide the business.
select set_config('t.sbiz', :'sbiz', false), set_config('t.wbiz', :'wbiz', false);

set role postgres;
update public.businesses set modules = modules || '{"inventory": true}'::jsonb where id = :'sbiz';
insert into public.business_members (business_id, user_id, role) values (:'sbiz', :'staff_id', 'staff'),
                                                                        (:'wbiz', :'staff_id', 'staff')
  on conflict do nothing;

-- Stock shop: 55 items with plenty of stock selling 1 a day, ONE item at zero, a slow seller, and a new item.
select set_config('app.stock_write', 'on', false);
insert into public.products (business_id, name, unit, selling_price, cost_price, track_stock, stock_qty, reorder_level, created_by)
select :'sbiz', format('Plenty %s', lpad(g::text, 2, '0')), 'pc', 10, 5, true, 0, 5, :'owner_id' from generate_series(1, 55) g;
insert into public.products (business_id, name, unit, selling_price, cost_price, track_stock, stock_qty, reorder_level, created_by) values
  (:'sbiz', 'Z empty shelf', 'pc', 10, 5, true, 0, 5, :'owner_id'),
  (:'sbiz', 'Slow seller',   'pc', 10, 5, true, 0, 1, :'owner_id'),
  (:'sbiz', 'New item',      'pc', 10, 5, true, 0, 5, :'owner_id');
update public.products set stock_qty = 100 where business_id = :'sbiz' and name like 'Plenty %';
update public.products set stock_qty = 0   where business_id = :'sbiz' and name = 'Z empty shelf';
update public.products set stock_qty = 2   where business_id = :'sbiz' and name = 'Slow seller';
update public.products set stock_qty = 20  where business_id = :'sbiz' and name = 'New item';
select set_config('app.stock_write', 'off', false);
select id as zp from public.products where business_id = :'sbiz' and name = 'Z empty shelf' \gset
select id as slow from public.products where business_id = :'sbiz' and name = 'Slow seller' \gset
select id as newp from public.products where business_id = :'sbiz' and name = 'New item' \gset

insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'sbiz', p.id, 'sale', -1, 0, date :'today' - g, :'owner_id'
  from public.products p, generate_series(1, 28) g
 where p.business_id = :'sbiz' and (p.name like 'Plenty %' or p.name = 'Z empty shelf');
-- Slow seller: one sale 60 and 40 days ago, then one 8 days ago. On sale the whole time, about 1 every 3 weeks.
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
values (:'sbiz', :'slow', 'sale', -1, 0, date :'today' - 60, :'owner_id'),
       (:'sbiz', :'slow', 'sale', -1, 0, date :'today' - 40, :'owner_id'),
       (:'sbiz', :'slow', 'sale', -1, 0, date :'today' - 8,  :'owner_id');
-- New item: first sold 8 days ago, 1 a day.
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'sbiz', :'newp', 'sale', -1, 0, date :'today' - g, :'owner_id' from generate_series(1, 8) g;

-- First-day cafe: its only sales are today.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'fbiz', 'first', 450, 450, date :'today', :'owner_id', 'cash', 450, 'paid');

-- Settled shop: PHP 1,000 every day for 70 days up to yesterday, and PHP 300 so far this morning.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'wbiz', 'day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'wbiz', 'morning', 300, 300, date :'today', :'owner_id', 'cash', 300, 'paid');

-- Young shop: 10 days of PHP 1,000 (simple mode), and PHP 300 so far today.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'ybiz', 'day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 10, date :'today' - 1, interval '1 day') d;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'ybiz', 'morning', 300, 300, date :'today', :'owner_id', 'cash', 300, 'paid');

set role authenticated;

\echo '############ 1. out of stock comes first and survives the 50-item page ############'
select case when j->'items'->0->>'name' = 'Z empty shelf' and j->'items'->0->>'status' = 'out_now'
             and jsonb_array_length(j->'items') = 50 and (j->>'out_of_stock')::int = 1
            then 'PASS' else 'FAIL' end as r1,
       j->'items'->0->>'name' as first_item
  from (select public.stock_runout(:'sbiz', 50, date :'today') j) t;

\echo '############ 2. slow seller measured over 28 days; new item from its first sale ############'
-- Independent arithmetic: slow = 1 unit / 28 days -> 0.0357 a day -> floor(2 / 0.0357) = 56 days.
-- New item = 8 units / 8 days = 1 a day -> 20 days. Asked for 200 so neither falls off the page.
select case when (s->>'days_of_data')::int = 28 and (s->>'daily_use')::numeric = round(1 / 28.0, 4)
             and (s->>'days_left')::int = floor(2 / round(1 / 28.0, 4))::int
             and (n->>'days_of_data')::int = 8 and (n->>'daily_use')::numeric = 1 and (n->>'days_left')::int = 20
            then 'PASS' else 'FAIL' end as r2,
       s->>'days_left' as slow_days_left, n->>'days_left' as new_days_left
  from (select (select i from jsonb_array_elements(j->'items') i where i->>'name' = 'Slow seller') s,
               (select i from jsonb_array_elements(j->'items') i where i->>'name' = 'New item') n
          from (select public.stock_runout(:'sbiz', 200, date :'today') j) t0) t;

\echo '############ 3. first day of sales is not "no sales" ############'
select case when j->>'reason' = 'first_day' and j->>'mode' = 'none' and jsonb_array_length(j->'days') = 0
            then 'PASS' else 'FAIL' end as r3
  from (select public.sales_forecast(:'fbiz', 7, date :'today') j) t;

\echo '############ 4. month total includes the rest of today (weekday mode) ############'
-- 19 Nov: actual = 18 x 1,000 + 300 = 18,300. Rest = 20-30 Nov (11 x 1,000) + (1,000 - 300) = 11,700. Total 30,000.
select case when j->>'mode' = 'weekday' and (j->>'month_actual_so_far')::numeric = 18300
             and (j->>'month_projected_rest')::numeric = 11700 and (j->>'month_total')::numeric = 30000
            then 'PASS' else 'FAIL' end as r4,
       j->>'month_projected_rest' as rest, j->>'month_total' as total
  from (select public.sales_forecast(:'wbiz', 7, date :'today') j) t;

\echo '############ 5. same in simple mode ############'
-- actual = 10 x 1,000 (9-18 Nov) + 300 = 10,300. Rest = 11,700 as above. Total 22,000.
select case when j->>'mode' = 'simple' and (j->>'month_projected_rest')::numeric = 11700
             and (j->>'month_total')::numeric = 22000
            then 'PASS' else 'FAIL' end as r5,
       j->>'month_projected_rest' as rest, j->>'month_total' as total
  from (select public.sales_forecast(:'ybiz', 7, date :'today') j) t;

\echo '############ 6. a big morning is not taken back off the month ############'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'wbiz', 'big order', 5000, 5000, date :'today', :'owner_id', 'cash', 5000, 'paid');
set role authenticated;
select case when (j->>'month_projected_rest')::numeric = 11000 and (j->>'month_actual_so_far')::numeric = 23300
            then 'PASS' else 'FAIL' end as r6
  from (select public.sales_forecast(:'wbiz', 7, date :'today') j) t;

\echo '############ 7. totals match independent SQL ############'
select case when (j->>'month_actual_so_far')::numeric =
                 (select sum(amount) from public.sales where business_id = :'wbiz'
                     and sale_date between date '2026-11-01' and date :'today')
            then 'PASS' else 'FAIL' end as r7
  from (select public.sales_forecast(:'wbiz', 7, date :'today') j) t;

\echo '############ 8. access: staff, outsider, signed-out ############'
-- Staff: no "See reports" -> refused for the forecast; allowed for stock (quantities, by design in 037).
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
select case when (public.stock_runout(:'sbiz', 5, date :'today')->>'out_of_stock')::int = 1
            then 'PASS' else 'FAIL' end as r8a_staff_stock;
do $$ begin
  perform public.sales_forecast(current_setting('t.wbiz')::uuid, 7, date '2026-11-19');
  raise notice 'FAIL r8b: staff got a forecast';
exception when insufficient_privilege then raise notice 'PASS r8b: staff refused the forecast';
end $$;
-- Outsider: not a member of either.
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'other_id'), false);
do $$ begin
  perform public.stock_runout(current_setting('t.sbiz')::uuid, 5, date '2026-11-19');
  raise notice 'FAIL r8c: outsider got stock';
exception when insufficient_privilege then raise notice 'PASS r8c: outsider refused stock';
end $$;
-- Signed out: anon has no EXECUTE at all.
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  perform public.sales_forecast(current_setting('t.wbiz')::uuid, 7, date '2026-11-19');
  raise notice 'FAIL r8d: anon ran the forecast';
exception when insufficient_privilege then raise notice 'PASS r8d: anon refused';
end $$;
reset role;

\echo '############ 9. no trend without an earlier 4 weeks (UI review) ############'
-- Settled shop seen from 30 days ago: 40 days of history, nothing to compare -> trend null. Today: 70 days -> a trend.
set role authenticated;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
select case when (public.sales_forecast(:'wbiz', 7, date :'today' - 30) -> 'trend') = 'null'::jsonb
             and (public.sales_forecast(:'wbiz', 7, date :'today') ->> 'trend') is not null
            then 'PASS' else 'FAIL' end as r9;
reset role;
