-- Tests for migration 040 — a figure needs trading days, not just calendar days.
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..040 -> this file.
--
-- Two of the fixtures below are the live businesses that found these bugs, rebuilt here with the same shape so
-- they stay tested. Neither problem was reachable from the fixtures written for 039: both tiers behaved correctly
-- on shops that trade every day, and every test fixture traded every day. That is the lesson worth keeping.

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000d1'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'd-owner@test.local') on conflict do nothing;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;

select public.create_business('One Sale In Nine Days', 'Retail') is not null as m1 \gset
select id as b_thin from public.businesses where name = 'One Sale In Nine Days' order by created_at desc limit 1 \gset
select public.create_business('Sporadic Trader', 'Retail') is not null as m2 \gset
select id as b_spor from public.businesses where name = 'Sporadic Trader' order by created_at desc limit 1 \gset
select public.create_business('Closed On Sundays', 'Cafe') is not null as m3 \gset
select id as b_sun from public.businesses where name = 'Closed On Sundays' order by created_at desc limit 1 \gset
select public.create_business('Opened Three Days Ago', 'Retail') is not null as m4 \gset
select id as b_new from public.businesses where name = 'Opened Three Days Ago' order by created_at desc limit 1 \gset

set role postgres;

-- Live shape 1: "Calibrated". Nine calendar days since the first sale, exactly one sale in them.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'b_thin', 'the only sale', 351, 351, date :'today' - 9, :'owner_id', 'cash', 351, 'paid');

-- Live shape 2: "test business". 15 sales spread thinly over 50 days, so no weekday reaches 3 selling days and
-- three weekdays have none at all. Every 4th day, which lands on a different weekday each time.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_spor', 'occasional', 1200, 1200, (date :'today' - g)::date, :'owner_id', 'cash', 1200, 'paid'
  from generate_series(1, 50, 4) g;

-- The case that must KEEP its confident zero: trades Monday to Saturday for ten weeks, never on Sunday.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_sun', 'day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d
 where extract(isodow from d) <> 7;

-- Plain "too early": three days old, traded all three.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_new', 'day', 900, 900, (date :'today' - g)::date, :'owner_id', 'cash', 900, 'paid'
  from generate_series(1, 3) g;

set role authenticated;

\echo ''
\echo '############ T1. the bug 039 introduced: one sale in nine days ############'
\echo 'Before 040 this returned mode simple with "Roughly, per day: PHP 0.00" and a range of 0.00 to 0.00, for a'
\echo 'shop that had actually taken PHP 351. The median of nine days where eight are empty is zero.'
select j->>'mode'                     as mode_MUST_BE_none,
       j->>'reason'                   as reason_MUST_BE_too_few_selling_days,
       (j->>'history_days')::int      as history_MUST_BE_9,
       (j->>'days_traded')::int       as traded_MUST_BE_1,
       (j->>'needs_selling_days')::int as needs_MUST_BE_3,
       jsonb_array_length(j->'days')  as no_figures_MUST_BE_0,
       (j->'so_far'->>'total')::numeric as but_so_far_MUST_BE_351
  from (select public.sales_forecast(:'b_thin', 7, date :'today') as j) t;

\echo ''
\echo '############ T2. the older bug, from 037: a sporadic shop is not a closed shop ############'
\echo 'Three weekdays have no sales at all, so 037 and 039 called each of them "closed" and gave a confident 0.00 -'
\echo 'the screen said "Never sells on this day" about a shop that simply trades rarely.'
select j->>'mode'                      as mode_MUST_BE_none,
       j->>'reason'                    as reason_MUST_BE_too_few_selling_days,
       (j->>'history_days')::int       as history_MUST_BE_49,
       (j->>'days_traded')::int        as traded_MUST_BE_13,
       jsonb_array_length(j->'days')   as no_figures_MUST_BE_0
  from (select public.sales_forecast(:'b_spor', 7, date :'today') as j) t;
\echo '-- and crucially, not one day may carry the word closed --'
select count(*) as closed_days_MUST_BE_0
  from jsonb_array_elements(public.sales_forecast(:'b_spor', 7, date :'today') -> 'days') d
 where d->>'basis' = 'closed';

\echo ''
\echo '############ T3. a genuinely closed Sunday still gets its confident zero ############'
\echo 'This is the case 040 must NOT break. Six established weekdays make the silent Sunday real knowledge.'
select j->>'mode' as mode_MUST_BE_weekday, (j->>'days_traded')::int as traded_MUST_BE_48
  from (select public.sales_forecast(:'b_sun', 7, date :'today') as j) t;
select d->>'weekday' as weekday, d->>'basis' as basis, d->>'projected' as projected
  from jsonb_array_elements(public.sales_forecast(:'b_sun', 7, date :'today') -> 'days') d
 order by 1;
\echo 'EXPECTED  weekdays 1-6 basis ok at 1000.00 | weekday 7 basis closed at 0.00'

\echo ''
\echo '############ T4. "too early" and "barely sold" are different sentences ############'
\echo 'Three days old and trading daily is "wait a few more days". Three weeks old having sold twice is not - telling'
\echo 'that owner to wait would be wrong advice, because waiting is not what fixes it.'
select (select public.sales_forecast(:'b_new', 7, date :'today')  ->> 'reason') as young_MUST_BE_not_enough_history,
       (select public.sales_forecast(:'b_thin', 7, date :'today') ->> 'reason') as thin_MUST_BE_too_few_selling_days;

\echo ''
\echo '############ T5. the real boundary: trade on more than half your days ############'
\echo 'The first draft of 040 set a floor of 3 trading days, and this test is what caught it being too weak -'
\echo '3 trading days in 9 still leaves the middle day empty, so it still produced PHP 0.00. The rule became'
\echo '"a median of zero is never a figure", which needs no threshold and cannot be gamed by counting.'
\echo 'With 9 calendar days, the middle day is the 5th, so 4 trading days is still zero and 5 is not.'
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_thin', 'more', 400, 400, (date :'today' - g)::date, :'owner_id', 'cash', 400, 'paid'
  from generate_series(2, 4) g;        -- now 4 trading days out of 9
set role authenticated;
select j->>'mode' as four_of_nine_MUST_BE_none,
       (j->>'days_traded')::int as traded_MUST_BE_4,
       j->>'reason' as reason_MUST_BE_too_few_selling_days
  from (select public.sales_forecast(:'b_thin', 7, date :'today') as j) t;
set role postgres;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'b_thin', 'fifth', 500, 500, date :'today' - 5, :'owner_id', 'cash', 500, 'paid');
set role authenticated;
select j->>'mode' as five_of_nine_MUST_BE_simple,
       (j->>'days_traded')::int as traded_MUST_BE_5,
       (j->>'simple_daily')::numeric as figure_MUST_BE_ABOVE_ZERO
  from (select public.sales_forecast(:'b_thin', 7, date :'today') as j) t;

\echo ''
\echo '############ T6. the weekday tier had the same flaw, since 037 ############'
\echo 'A weekday with 3 selling days out of 8 clears D-16''s bar, so it was marked "ok" - and the median of 8 days'
\echo 'where 5 are empty is zero, so it projected a confident PHP 0.00 as though that were a real figure.'
set role postgres;
select public.create_business('Mondays And Three Wednesdays', 'Retail') is not null as m5 \gset
select id as b_wed from public.businesses where name = 'Mondays And Three Wednesdays' order by created_at desc limit 1 \gset
-- Every Monday across the window: an established weekday, so the business is not refused outright.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_wed', 'monday', 2000, 2000, d::date, :'owner_id', 'cash', 2000, 'paid'
  from generate_series(date :'today' - 70, date :'today' - 1, interval '1 day') d
 where extract(isodow from d) = 1;
-- Exactly 3 of the 8 Wednesdays in the 56-day window.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_wed', 'wednesday', 900, 900, d::date, :'owner_id', 'cash', 900, 'paid'
  from (select d from generate_series(date :'today' - 56, date :'today' - 1, interval '1 day') d
         where extract(isodow from d) = 3 order by d desc limit 3) w;
set role authenticated;
select d->>'weekday' as weekday, d->>'basis' as basis,
       coalesce(d->>'projected', '-- none --') as projected, d->>'days_with_sales' as sold_days
  from jsonb_array_elements(public.sales_forecast(:'b_wed', 7, date :'today') -> 'days') d
 where d->>'weekday' in ('1', '3') order by 1;
\echo 'EXPECTED  Monday (1) ok with a real figure | Wednesday (3) too_few_selling_days with NO figure, sold on 3'
\echo '          Before 040 Wednesday read: ok, 0.00 — a projection of nothing, shown as though it were a forecast.'

\echo ''
\echo '############ 040 tests done — read the MUST_BE column names against the values ############'
