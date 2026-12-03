-- Tests for migration 034 (the forecast refuses a weekday it has only seen sell once or twice).
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..034 -> this file. (02_seed_big.sql is not needed.)
--
-- The case this exists for, found on the live project on 18 Nov 2026:
--   A shop sold on exactly one Wednesday in six weeks, and that day carried a PHP 60,000,000 order. Migration 033
--   averaged six Wednesdays and projected PHP 10,000,138.33 for next Wednesday. The arithmetic was right and the
--   number was nonsense. Migration 034 refuses it.
--
-- What it proves:
--   E1. A weekday that sold once in six weeks gets NO number, with basis 'too_few_selling_days'.
--   E2. A weekday the shop has never sold on still gets a confident 0.00, with basis 'closed' - that is knowledge,
--       not missing data, and must not be hidden behind "not enough data".
--   E3. A weekday that sells every week is unaffected and still projects its average.
--   E4. total and days_counted exclude the refused days, so a refused day never silently counts as zero.

\set ON_ERROR_STOP on
\set uid '00000000-0000-0000-0000-0000000000a9'

set role postgres;
insert into auth.users (id, email) values (:'uid', 'outlier@test.local') on conflict do nothing;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'uid'), false);
set role authenticated;
select public.create_business('Outlier Test Shop', 'Retail') is not null as made \gset
select id as biz from public.businesses where name = 'Outlier Test Shop' order by created_at desc limit 1 \gset

set role postgres;
delete from public.sales where business_id = :'biz';
-- 42 days of history (6 weeks), anchored to a fixed date so the result never depends on when this is run.
--   Mondays and Tuesdays: sell PHP 500 every week      -> 6 of 6 sold -> projects
--   Wednesday:            sold ONCE, PHP 60,000,000    -> 1 of 6 sold -> refused
--   Thursday..Sunday:     never sell                   -> 0 of N sold -> confident zero
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
select :'biz', 'ordinary day', 500, 500, d::date, :'uid', 'cash', 500, 'paid'
  from generate_series(date '2026-11-18' - 41, date '2026-11-18', interval '1 day') d
 where extract(isodow from d) in (1, 2);
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'biz', 'one huge catering order', 60000000, 60000000, date '2026-11-11', :'uid', 'cash', 60000000, 'paid');
set role authenticated;

\echo ''
\echo '############ E. one freak day must not become a forecast ############'
\echo 'Wed sold once in six weeks, for PHP 60M. It must come back with NO number.'
\echo 'Thu-Sun never sell: those must still show a confident PHP 0.00.'
\echo 'Mon and Tue sell every week: unaffected, PHP 500.00.'
\echo ''
select to_char((d->>'date')::date, 'Dy DD Mon') as day,
       coalesce('PHP ' || (d->>'projected'), '-- no number --') as projected,
       d->>'basis' as basis,
       d->>'weeks_seen' as weeks_seen,
       d->>'days_with_sales' as days_that_sold
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date '2026-11-18') -> 'days') d;

\echo ''
\echo '-- E1: the freak Wednesday carries no number --'
select (d->>'projected') is null as must_be_true_no_number,
       d->>'basis' as must_be_too_few_selling_days
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date '2026-11-18') -> 'days') d
 where (d->>'date')::date = date '2026-11-25';

\echo '-- E2: a day the shop never sells on keeps its meaningful zero --'
select (d->>'projected')::numeric as must_be_0,
       d->>'basis' as must_be_closed
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date '2026-11-18') -> 'days') d
 where (d->>'date')::date = date '2026-11-21';

\echo '-- E3: a weekday that sells every week is untouched --'
select (d->>'projected')::numeric as must_be_500,
       d->>'basis' as must_be_ok,
       d->>'days_with_sales' as must_be_6
  from jsonb_array_elements(public.sales_forecast(:'biz', 7, date '2026-11-18') -> 'days') d
 where (d->>'date')::date = date '2026-11-23';

\echo '-- E4: the PHP 60M never reaches the total --'
select f->>'total' as must_be_1000,
       f->>'days_counted' as must_be_6,
       f->>'days_asked' as must_be_7,
       f->>'daily_average' as must_be_166_67,
       (f->>'total')::numeric < 1000000 as must_be_true_outlier_excluded
  from (select public.sales_forecast(:'biz', 7, date '2026-11-18') f) x;

reset role;
\echo ''
\echo '############ done ############'
