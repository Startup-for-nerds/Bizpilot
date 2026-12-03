-- Tests for migration 039 — something useful before 4 weeks of trading.
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..039 -> this file. (02_seed_big.sql is not needed.)
--
-- Every fixture is anchored to a fixed date and passes it as p_today, so a result never depends on when it is run.
--
-- A note on how the tiers are tested. The three tiers differ only in how much history has accumulated, so rather
-- than building three shops, one shop with ten days of sales is asked the same question from four different
-- vantage points. Moving p_today backwards shortens the history the function can see, which walks it down through
-- the tiers using the same rows each time. If a boundary is ever moved by one day, these tests fail loudly instead
-- of passing by luck.

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000e1'
\set staff_id '00000000-0000-0000-0000-0000000000e2'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'e-owner@test.local'), (:'staff_id', 'e-staff@test.local')
  on conflict do nothing;

select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.create_business('Early Days Cafe', 'Cafe') is not null as made \gset
select id as sbiz from public.businesses where name = 'Early Days Cafe' order by created_at desc limit 1 \gset
select public.create_business('Settled Shop', 'Retail') is not null as made2 \gset
select id as wbiz from public.businesses where name = 'Settled Shop' order by created_at desc limit 1 \gset
select public.create_business('Not Open Yet', 'Retail') is not null as made3 \gset
select id as zbiz from public.businesses where name = 'Not Open Yet' order by created_at desc limit 1 \gset

set role postgres;
update public.businesses set modules = modules || '{"inventory": true}'::jsonb where id = :'wbiz';
insert into public.business_members (business_id, user_id, role) values (:'sbiz', :'staff_id', 'staff') on conflict do nothing;

-- Ten days of trading, 9 Nov to 18 Nov, ending the day before "today". The last day is a PHP 50,000 catering
-- order: the kind of one-off that used to make a brand new shop's average meaningless.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'sbiz', 'day',  800,   800, date '2026-11-09', :'owner_id', 'cash',   800, 'paid'),
       (:'sbiz', 'day',  900,   900, date '2026-11-10', :'owner_id', 'cash',   900, 'paid'),
       (:'sbiz', 'day', 1000,  1000, date '2026-11-11', :'owner_id', 'cash',  1000, 'paid'),
       (:'sbiz', 'day', 1000,  1000, date '2026-11-12', :'owner_id', 'cash',  1000, 'paid'),
       (:'sbiz', 'day', 1100,  1100, date '2026-11-13', :'owner_id', 'cash',  1100, 'paid'),
       (:'sbiz', 'day', 1200,  1200, date '2026-11-14', :'owner_id', 'cash',  1200, 'paid'),
       (:'sbiz', 'day', 1200,  1200, date '2026-11-15', :'owner_id', 'cash',  1200, 'paid'),
       (:'sbiz', 'day', 1300,  1300, date '2026-11-16', :'owner_id', 'cash',  1300, 'paid'),
       (:'sbiz', 'day', 1400,  1400, date '2026-11-17', :'owner_id', 'cash',  1400, 'paid'),
       (:'sbiz', 'catering', 50000, 50000, date '2026-11-18', :'owner_id', 'cash', 50000, 'paid');

-- Ten weeks for the settled shop: PHP 1,000 every day except Sunday, when it is closed.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'wbiz', 'day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d
 where extract(isodow from d) <> 7;

set role authenticated;

\echo ''
\echo '############ E1. no sales at all — asks for a week, does not pretend ############'
select j->>'mode'        as mode_MUST_BE_none,
       j->>'reason'      as reason_MUST_BE_no_sales,
       (j->>'history_days')::int as history_MUST_BE_0,
       (j->>'needs_days')::int   as needs_MUST_BE_7,
       jsonb_array_length(j->'days') as days_MUST_BE_0
  from (select public.sales_forecast(:'zbiz', 7, date :'today') as j) t;

\echo ''
\echo '############ E2. three days in — describes, does not project ############'
\echo 'This is the case migration 039 exists for. Before, a three-day-old shop saw an empty screen. Now it sees'
\echo 'what it has actually taken, which cannot be wrong, and is told how long until a daily figure appears.'
select j->>'mode'                  as mode_MUST_BE_none,
       j->>'reason'                as reason_MUST_BE_not_enough_history,
       (j->>'history_days')::int   as history_MUST_BE_3,
       (j->>'days_to_go')::int     as days_to_go_MUST_BE_4,
       (j->>'weekday_in_days')::int as weekday_in_MUST_BE_25,
       jsonb_array_length(j->'days') as no_projection_MUST_BE_0
  from (select public.sales_forecast(:'sbiz', 7, date '2026-11-12') as j) t;

\echo '-- ...and the description itself is real arithmetic on the past --'
\echo '   9, 10 and 11 Nov took 800 + 900 + 1,000 = PHP 2,700.'
select (j->'so_far'->>'days_traded')::int  as traded_MUST_BE_3,
       (j->'so_far'->>'total')::numeric    as total_MUST_BE_2700,
       (j->'so_far'->>'best_amount')::numeric as best_MUST_BE_1000,
       (j->'so_far'->>'best_date')         as best_date_MUST_BE_2026_11_11,
       (j->'so_far'->>'typical_day')::numeric as typical_MUST_BE_900
  from (select public.sales_forecast(:'sbiz', 7, date '2026-11-12') as j) t;

\echo ''
\echo '############ E3. the 7-day boundary, from both sides ############'
\echo 'Six days of history is still too little; seven is enough. Asked of the same rows, one day apart.'
select (select public.sales_forecast(:'sbiz', 7, date '2026-11-15') ->> 'mode') as six_days_MUST_BE_none,
       (select public.sales_forecast(:'sbiz', 7, date '2026-11-16') ->> 'mode') as seven_days_MUST_BE_simple;

\echo ''
\echo '############ E4. ten days in — one figure a day, and the freak order is ignored ############'
\echo 'The ten days are 800, 900, 1000, 1000, 1100, 1200, 1200, 1300, 1400 and a PHP 50,000 catering order.'
\echo 'A plain average would say PHP 5,990 a day and the owner would order stock for a shop they do not have.'
\echo 'The middle day says PHP 1,150, and the range is the middle half: PHP 1,000 to PHP 1,275.'
select j->>'mode'                    as mode_MUST_BE_simple,
       (j->>'history_days')::int     as history_MUST_BE_10,
       (j->>'simple_daily')::numeric as daily_MUST_BE_1150,
       (j->>'simple_low')::numeric   as low_MUST_BE_1000,
       (j->>'simple_high')::numeric  as high_MUST_BE_1275,
       (j->>'weekday_in_days')::int  as weekday_in_MUST_BE_18
  from (select public.sales_forecast(:'sbiz', 7, date :'today') as j) t;

\echo '-- the PHP 50,000 day is still visible as what it is: the best day so far, not the new normal --'
select (j->'so_far'->>'total')::numeric       as total_MUST_BE_59900,
       (j->'so_far'->>'best_amount')::numeric as best_MUST_BE_50000,
       (j->>'simple_daily')::numeric          as but_daily_stays_MUST_BE_1150
  from (select public.sales_forecast(:'sbiz', 7, date :'today') as j) t;

\echo '-- every requested day carries the same figure and is labelled simple, never as a weekday pattern --'
\echo '   weeks_seen and days_with_sales are null on purpose: nothing about a weekday is being claimed.'
select count(*)                                                     as days_MUST_BE_7,
       count(*) filter (where d->>'basis' = 'simple')               as simple_MUST_BE_7,
       count(distinct d->>'projected')                              as distinct_figures_MUST_BE_1,
       count(*) filter (where (d->'weeks_seen') = 'null'::jsonb)    as no_weekday_claim_MUST_BE_7
  from jsonb_array_elements(public.sales_forecast(:'sbiz', 7, date :'today') -> 'days') d;

\echo '-- the month figure is built from the same middle day, not the average --'
\echo '   19 Nov: 11 days after today x PHP 1,150, plus today itself (nothing taken yet, so the full PHP 1,150) = PHP 13,800.'
\echo '   Migration 040 (review finding 4) added today; before it this was 12,650.'
select (j->>'month_projected_rest')::numeric as rest_MUST_BE_13800,
       (j->>'trend')                         as trend_MUST_BE_null,
       (j->>'usually_within_percent')        as accuracy_MUST_BE_null
  from (select public.sales_forecast(:'sbiz', 7, date :'today') as j) t;

\echo ''
\echo '############ E5. the 28-day boundary, from both sides ############'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'sbiz', 'filler', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 28, date '2026-11-08', interval '1 day') d;
set role authenticated;
\echo 'The cafe now has history from 22 Oct. Asked on 19 Nov it has 28 days; asked on 18 Nov it has 27.'
select (select public.sales_forecast(:'sbiz', 7, date '2026-11-18') ->> 'mode') as twenty_seven_MUST_BE_simple,
       (select public.sales_forecast(:'sbiz', 7, date '2026-11-19') ->> 'mode') as twenty_eight_MUST_BE_weekday;

\echo ''
\echo '############ E6. the weekday tier is untouched by all of this ############'
\echo 'The settled shop trades PHP 1,000 a day and closes on Sunday. Every weekday still gets its own median and'
\echo 'Sunday is still a confident zero, exactly as migrations 033, 034 and 037 left it.'
select j->>'mode' as mode_MUST_BE_weekday,
       (j->>'trend')::numeric as trend_MUST_BE_1,
       (j->'so_far'->>'days_traded')::int as so_far_present_MUST_BE_48
  from (select public.sales_forecast(:'wbiz', 7, date :'today') as j) t;
select d->>'weekday' as weekday, d->>'basis' as basis, d->>'projected' as projected
  from jsonb_array_elements(public.sales_forecast(:'wbiz', 7, date :'today') -> 'days') d
 order by 1;
\echo 'EXPECTED  weekdays 1-6 basis ok at 1000.00 | weekday 7 basis closed at 0.00'

\echo ''
\echo '############ E7. a part-forecast is still refused at the new tier too ############'
\echo 'This is the one that would have been easy to get wrong. A "rough" figure is still a whole-business figure,'
\echo 'so someone who can only see their own sales must be refused in simple mode exactly as in weekday mode.'
set role postgres;
select set_config('test.sbiz', :'sbiz', false);
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.set_member_permissions(:'sbiz', :'staff_id', '{"view_reports": true}'::jsonb) is not null as granted \gset
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
set role authenticated;
do $$
declare j jsonb;
begin
  -- 12 Nov is the 'none' tier and 19 Nov is 'weekday'; 16 Nov is the new 'simple' tier, the one 039 added.
  select public.sales_forecast(current_setting('test.sbiz')::uuid, 7, date '2026-11-16') into j;
  raise exception 'E7 FAIL: a reports-only person got a rough forecast: %', j;
exception
  when insufficient_privilege then raise notice 'E7 PASS (simple tier): %', sqlerrm;
end $$;
do $$
declare j jsonb;
begin
  select public.sales_forecast(current_setting('test.sbiz')::uuid, 7, date '2026-11-12') into j;
  raise exception 'E7 FAIL: a reports-only person got the so-far figures: %', j;
exception
  when insufficient_privilege then raise notice 'E7 PASS (none tier, so_far withheld too): %', sqlerrm;
end $$;

\echo ''
\echo '############ E8. days of stock left: 7 days is enough, 6 is not ############'
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
select set_config('app.stock_write', 'on', false);
insert into public.products (business_id, name, unit, selling_price, cost_price, track_stock, stock_qty, reorder_level, created_by) values
  (:'wbiz', 'Seven days of data', 'pc', 10, 5, true, 20, 5, :'owner_id'),
  (:'wbiz', 'Six days of data',   'pc', 10, 5, true, 20, 5, :'owner_id');
select id as q1 from public.products where business_id=:'wbiz' and name='Seven days of data' \gset
select id as q2 from public.products where business_id=:'wbiz' and name='Six days of data' \gset
update public.products set stock_qty = 20 where id in (:'q1', :'q2');
select set_config('app.stock_write', 'off', false);
-- 5 a day. The only difference between the two is one extra day of history.
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'wbiz', :'q1', 'sale', -5, 0, date :'today' - g, :'owner_id' from generate_series(1,7) g;
insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, movement_date, created_by)
select :'wbiz', :'q2', 'sale', -5, 0, date :'today' - g, :'owner_id' from generate_series(1,6) g;

set role authenticated;
\echo 'EXPECTED  "Seven days" ok, 5 a day, 4 days left, runs out 23 Nov | "Six days" not_enough_data'
select i->>'name' as name, i->>'status' as status,
       coalesce(i->>'daily_use','-') as per_day,
       coalesce(i->>'days_left','-') as days_left,
       coalesce(i->>'runout_date','-- none --') as runs_out,
       i->>'days_of_data' as data_days
  from jsonb_array_elements(public.stock_runout(:'wbiz', 50, date :'today') -> 'items') i
 where i->>'name' like '%days of data';

select (j->>'needs_days')::int as needs_days_MUST_BE_7
  from (select public.stock_runout(:'wbiz', 50, date :'today') as j) t;

\echo ''
\echo '############ 039 tests done — read the MUST_BE column names against the values ############'
