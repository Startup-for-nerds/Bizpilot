-- Tests for migration 041 — the daily history returned beside the forecast.
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..041 -> this file.
--
-- The point of this field is that an owner can check the projection against what actually happened. So the thing
-- worth testing is not that it exists, but that it is honest: every day present, quiet days included, capped at
-- the same window the figures were drawn from, and available in every mode including the ones that refuse to
-- project. A chart with silent gaps would be worse than no chart.

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000c1'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'c-owner@test.local') on conflict do nothing;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;

select public.create_business('History Cafe', 'Cafe') is not null as m1 \gset
select id as b_hist from public.businesses where name = 'History Cafe' order by created_at desc limit 1 \gset
select public.create_business('Three Days Only', 'Retail') is not null as m2 \gset
select id as b_new from public.businesses where name = 'Three Days Only' order by created_at desc limit 1 \gset
select public.create_business('Never Sold', 'Retail') is not null as m3 \gset
select id as b_nil from public.businesses where name = 'Never Sold' order by created_at desc limit 1 \gset

set role postgres;
-- 100 days of trading, well past the 56-day cap, closed on Sundays. PHP 1,000 a day.
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_hist', 'day', 1000, 1000, d::date, :'owner_id', 'cash', 1000, 'paid'
  from generate_series(date :'today' - 100, date :'today' - 1, interval '1 day') d
 where extract(isodow from d) <> 7;
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'b_new', 'day', 900, 900, (date :'today' - g)::date, :'owner_id', 'cash', 900, 'paid'
  from generate_series(1, 3) g;
set role authenticated;

\echo ''
\echo '############ H1. the window is capped at the 8 weeks the figures come from ############'
\echo 'The shop has traded for 100 days. Returning all of it would let the chart show history the projection was'
\echo 'never drawn from, which is a quieter kind of dishonesty than a wrong number.'
select jsonb_array_length(j->'history') as days_MUST_BE_56,
       (j->'history'->0->>'date')::date  as oldest_MUST_BE_2026_09_24,
       (j->'history'->-1->>'date')::date as newest_MUST_BE_2026_11_18,
       (j->>'to')::date                  as and_newest_MUST_EQUAL_to
  from (select public.sales_forecast(:'b_hist', 7, date :'today') as j) t;

\echo ''
\echo '############ H2. oldest first, and no day is missing ############'
\echo 'The chart draws these in order. A quiet day must come back as 0.00, not be left out - a silent gap in a bar'
\echo 'chart reads as "no data" when the truth is "we were closed".'
select count(*) as rows_MUST_BE_56,
       count(*) filter (where (e->>'total')::numeric = 0) as closed_sundays_MUST_BE_8,
       count(*) filter (where (e->>'total')::numeric = 1000) as trading_days_MUST_BE_48,
       bool_and(ord = rn) as in_date_order_MUST_BE_t
  from (select e, row_number() over () as ord,
               row_number() over (order by (e->>'date')::date) as rn
          from jsonb_array_elements(public.sales_forecast(:'b_hist', 7, date :'today') -> 'history')
            with ordinality as x(e, n)) y;

\echo ''
\echo '############ H3. the totals are the real takings ############'
select (select sum((e->>'total')::numeric)
          from jsonb_array_elements(public.sales_forecast(:'b_hist', 7, date :'today') -> 'history') e)
         as history_total,
       (select coalesce(sum(s.amount), 0) from public.sales s
         where s.business_id = :'b_hist'
           and s.sale_date between date :'today' - 56 and date :'today' - 1)
         as actual_total_MUST_MATCH;

\echo ''
\echo '############ H4. every mode returns it, including the ones that refuse to project ############'
\echo 'A shop too young for a figure is exactly the shop that most needs to see its own sales drawn.'
select (select j->>'mode' from (select public.sales_forecast(:'b_new', 7, date :'today') j) a) as young_mode_MUST_BE_none,
       (select jsonb_array_length(j->'history') from (select public.sales_forecast(:'b_new', 7, date :'today') j) a)
         as young_history_MUST_BE_3,
       (select j->>'mode' from (select public.sales_forecast(:'b_hist', 7, date :'today') j) a) as full_mode_MUST_BE_weekday,
       (select jsonb_array_length(j->'history') from (select public.sales_forecast(:'b_hist', 7, date :'today') j) a)
         as full_history_MUST_BE_56;

\echo ''
\echo '############ H5. no sales at all returns an empty list, never null ############'
\echo 'The screen maps over this. null would throw; an empty list draws nothing, which is correct.'
select j->>'mode' as mode_MUST_BE_none,
       j->'history' as history_MUST_BE_empty_array,
       jsonb_typeof(j->'history') as type_MUST_BE_array
  from (select public.sales_forecast(:'b_nil', 7, date :'today') as j) t;

\echo ''
\echo '############ H6. it is still behind the same permission as everything else ############'
\echo 'history is whole-business sales data, so it must not become a way around "See all sales".'
set role postgres;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c2', 'c-staff@test.local') on conflict do nothing;
insert into public.business_members (business_id, user_id, role)
values (:'b_hist', '00000000-0000-0000-0000-0000000000c2', 'staff') on conflict do nothing;
select set_config('test.bhist', :'b_hist', false);
set role authenticated;
select public.set_member_permissions(:'b_hist', '00000000-0000-0000-0000-0000000000c2', '{"view_reports": true}'::jsonb) is not null as granted \gset
set role postgres;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', false);
set role authenticated;
do $$
declare j jsonb;
begin
  select public.sales_forecast(current_setting('test.bhist')::uuid, 7) into j;
  raise exception 'H6 FAIL: a reports-only person read the daily sales history: %', j;
exception
  when insufficient_privilege then raise notice 'H6 PASS: %', sqlerrm;
end $$;

\echo ''
\echo '############ 041 tests done — read the MUST_BE column names against the values ############'
