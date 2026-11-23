-- Tests for migration 037 — one per finding in docs/REVIEW_ANALYTICS_033_034.md (19 Nov 2026).
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..037 -> this file. (02_seed_big.sql is not needed.)
--
-- Every fixture is anchored to a fixed date and passes it as p_today, so a result never depends on when it is run.
-- The business has 10 weeks of history so the D-04 gates are satisfied and each finding can be tested on its own.

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000b1'
\set staff_id '00000000-0000-0000-0000-0000000000b2'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'f-owner@test.local'), (:'staff_id', 'f-staff@test.local')
  on conflict do nothing;

select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.create_business('Fixes Test Shop', 'Retail') is not null as made \gset
select id as biz from public.businesses where name = 'Fixes Test Shop' order by created_at desc limit 1 \gset

set role postgres;
-- inventory module on, so stock_runout is allowed to answer at all
update public.businesses set modules = modules || '{"inventory": true}'::jsonb where id = :'biz';
insert into public.business_members (business_id, user_id, role) values (:'biz', :'staff_id', 'staff') on conflict do nothing;

-- 10 weeks of history ending the day before "today". Every day sells PHP 1,000 by the owner and PHP 100 by the
-- staff member, so the shop's day is PHP 1,100 and the staff member's slice is PHP 100.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'biz', 'owner day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'biz', 'staff day', 100, 100, d::date, :'staff_id', 'cash', 100, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d;

\echo ''
\echo '############ F1. a part-forecast is refused, not quietly shown ############'
\echo 'The staff member can only see their own sales, so a forecast would say PHP 100 a day for a PHP 1,100 shop.'
\echo 'Tested at BOTH gates: first with no permissions, then with "See reports" granted but not "See all sales" -'
\echo 'that second case is the real finding, because such a person can open Reports but must not get a part-forecast.'
set role postgres;
select set_config('test.biz', :'biz', false);   -- psql variables do not reach inside a $$ block, so pass it this way
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
set role authenticated;
do $$
declare j jsonb;
begin
  select public.sales_forecast(current_setting('test.biz')::uuid, 7, date '2026-11-19') into j;
  raise exception 'F1a FAIL: staff with no permissions got a forecast: %', j;
exception
  when insufficient_privilege then raise notice 'F1a PASS (no permissions): %', sqlerrm;
end $$;

-- now give the staff member "See reports" only, which is exactly the person the finding is about
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.set_member_permissions(:'biz', :'staff_id', '{"view_reports": true}'::jsonb) is not null as granted \gset
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
set role authenticated;
do $$
declare j jsonb;
begin
  select public.sales_forecast(current_setting('test.biz')::uuid, 7, date '2026-11-19') into j;
  raise exception 'F1b FAIL: a reports-only person got a part-forecast: %', j;
exception
  when insufficient_privilege then raise notice 'F1b PASS (See reports but not See all sales): %', sqlerrm;
end $$;

\echo '-- and that person still cannot see the whole shop through plain SQL either --'
select coalesce(sum(amount), 0)::numeric as staff_can_see_MUST_BE_7000_not_77000
  from public.sales where business_id = current_setting('test.biz')::uuid;

\echo ''
\echo '############ F2. today is not counted as a whole day ############'
\echo 'Every complete day sold PHP 1,100. Today has one small sale so far. The projection must stay at 1,100,'
\echo 'not be dragged down by averaging in a part-day.'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'biz', 'today so far', 50, 50, date :'today', :'owner_id', 'cash', 50, 'paid');
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select (f ->> 'to')::date as counts_up_to_MUST_BE_18_Nov,
       (d ->> 'projected')::numeric as projection_MUST_BE_1100
  from (select public.sales_forecast(:'biz', 7, date :'today') f) x,
       lateral (select e from jsonb_array_elements(x.f -> 'days') e limit 1) y(d);

\echo '-- and today is still visible as its own figure --'
select (f ->> 'month_actual_so_far')::numeric > 0 as month_so_far_includes_today_MUST_BE_true
  from (select public.sales_forecast(:'biz', 7, date :'today') f) x;

\echo ''
\echo '############ F3. one huge sale does not skew a weekday that sells every week ############'
\echo 'Add a PHP 60,000,000 order on ONE Thursday. All 10 Thursdays sold, so migration 034 would let it through.'
\echo 'The median must ignore it: the projection stays about PHP 1,100, not PHP 7,500,000.'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'biz', 'one huge catering order', 60000000, 60000000, date '2026-11-12', :'owner_id', 'cash', 60000000, 'paid');
set role authenticated;
select to_char((d->>'date')::date, 'Dy DD Mon') as day,
       (d->>'projected')::numeric as projected,
       d->>'basis' as basis,
       ((d->>'projected')::numeric < 100000) as outlier_ignored_MUST_BE_true
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date :'today') -> 'days') d
 where extract(isodow from (d->>'date')::date) = 4;

\echo '-- the high end of the usual range still shows it happened --'
select (d->>'high')::numeric > 1000000 as high_shows_the_big_day_MUST_BE_true
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date :'today') -> 'days') d
 where extract(isodow from (d->>'date')::date) = 4 limit 1;

\echo ''
\echo '############ F4/F5. stock statuses ############'
set role postgres;
select set_config('app.stock_write', 'on', false);
insert into public.products (business_id, name, unit, selling_price, cost_price, track_stock, stock_qty, reorder_level, created_by) values
  (:'biz', 'P1 selling well', 'pc', 10, 5, true, 100, 20, :'owner_id'),
  (:'biz', 'P2 oversold',     'pc', 10, 5, true,   0, 10, :'owner_id'),
  (:'biz', 'P3 stopped',      'pc', 10, 5, true,  80, 10, :'owner_id'),
  (:'biz', 'P4 brand new',    'pc', 10, 5, true,  50, 10, :'owner_id');
select id as p1 from public.products where business_id=:'biz' and name='P1 selling well' \gset
select id as p2 from public.products where business_id=:'biz' and name='P2 oversold' \gset
select id as p3 from public.products where business_id=:'biz' and name='P3 stopped' \gset
select id as p4 from public.products where business_id=:'biz' and name='P4 brand new' \gset
update public.products set stock_qty = 100 where id = :'p1';
update public.products set stock_qty =  -5 where id = :'p2';   -- oversold: migration 012 allows negative stock
update public.products set stock_qty =  80 where id = :'p3';
update public.products set stock_qty =  50 where id = :'p4';
select set_config('app.stock_write', 'off', false);

-- P1: 5 a day for the whole window -> 100 / 5 = 20 days left
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz', :'p1', 'sale', -5, 0, date :'today' - g, :'owner_id' from generate_series(1,28) g;
-- P2: also sells, but stock is below zero
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz', :'p2', 'sale', -2, 0, date :'today' - g, :'owner_id' from generate_series(1,28) g;
-- P3: sold every day until 40 days ago, then nothing. Dead stock, NOT a new item.
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz', :'p3', 'sale', -3, 0, date :'today' - g, :'owner_id' from generate_series(40,68) g;
-- P4: first sold 5 days ago -> under the 14-day rule
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'biz', :'p4', 'sale', -4, 0, date :'today' - g, :'owner_id' from generate_series(1,5) g;

set role authenticated;
\echo 'EXPECTED  P1 ok (20 days) | P2 out_now (0 left, NO date) | P3 not_selling | P4 not_enough_data'
select i->>'name' as name, i->>'status' as status, i->>'stock_qty' as stock,
       coalesce(i->>'daily_use','-') as per_day,
       coalesce(i->>'days_left','-') as days_left,
       coalesce(i->>'runout_date','-- none --') as runs_out,
       i->>'days_of_data' as data_days
  from jsonb_array_elements(public.stock_runout(:'biz', 50, date :'today') -> 'items') i;

\echo ''
\echo '-- F4: an oversold item never gets a run-out date in the past --'
\echo '    ...but it DOES keep its use-per-day, because "selling 2 a day and none left" is what decides how'
\echo '    urgently to reorder. Only the date and days-left need stock in hand.'
select i->>'status' as status_MUST_BE_out_now,
       (i->>'runout_date') is null as no_date_MUST_BE_true,
       (i->>'days_left')::int as days_left_MUST_BE_0,
       (i->>'daily_use')::numeric as daily_use_MUST_BE_2
  from jsonb_array_elements(public.stock_runout(:'biz', 50, date :'today') -> 'items') i
 where i->>'name' = 'P2 oversold';

\echo '-- a stock clerk without "See reports" can still ask: quantities are not a report --'
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.set_member_permissions(:'biz', :'staff_id', '{"manage_stock": true}'::jsonb) is not null as granted \gset
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
set role authenticated;
select jsonb_array_length(public.stock_runout(:'biz', 50, date :'today') -> 'items') > 0
         as stock_clerk_gets_an_answer_MUST_BE_true;
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;

\echo '-- F5: dead stock is told apart from a new item --'
select (select i->>'status' from jsonb_array_elements(public.stock_runout(:'biz',50,date :'today') -> 'items') i where i->>'name'='P3 stopped') as P3_MUST_BE_not_selling,
       (select i->>'status' from jsonb_array_elements(public.stock_runout(:'biz',50,date :'today') -> 'items') i where i->>'name'='P4 brand new') as P4_MUST_BE_not_enough_data;

\echo '-- the four statuses are counted separately --'
select r->>'counted' as ok, r->>'out_of_stock' as out_now, r->>'not_selling' as idle, r->>'still_gathering' as new
  from (select public.stock_runout(:'biz', 50, date :'today') r) x;

\echo ''
\echo '############ F6. "today" falls back to Manila, not UTC ############'
select public.manila_today() = (now() at time zone 'Asia/Manila')::date as manila_MUST_BE_true,
       public.manila_today() >= current_date as at_or_ahead_of_utc_MUST_BE_true;

\echo ''
\echo '############ sold_at: filled for today, left empty when back-dated ############'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'biz', 'recorded today', 10, 10, (now() at time zone 'Asia/Manila')::date, :'owner_id', 'cash', 10, 'paid'),
       (:'biz', 'back-dated',     10, 10, (now() at time zone 'Asia/Manila')::date - 30, :'owner_id', 'cash', 10, 'paid');
set role authenticated;
select description,
       sold_at is not null as has_a_time
  from public.sales
 where business_id = :'biz' and description in ('recorded today', 'back-dated')
 order by description;
\echo '--> "recorded today" must be true, "back-dated" must be false'

reset role;
\echo ''
\echo '############ done ############'
