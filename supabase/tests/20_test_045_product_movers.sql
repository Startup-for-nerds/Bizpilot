-- Tests for migration 045 — fast and slow movers.
-- Run on a SCRATCH database only, never on the live project.
--
-- Order: 00_supabase_stubs.sql -> migrations 001..045 -> this file.
--
-- The interesting tests are not the ones where it answers. They are M7 and M8: a single catering order must not be
-- able to make an item read as "selling faster", and a shop that genuinely sells in bulk every week must not be
-- told its steady trade is "one large order". The first draft of this migration passed M7 and failed M8, which is
-- why the rule changed from "re-run with the biggest line removed" to "no single line may be half a window".

\set ON_ERROR_STOP on
\set owner_id '00000000-0000-0000-0000-0000000000b1'
\set staff_id '00000000-0000-0000-0000-0000000000b2'
\set today    '2026-11-19'

reset role;
select set_config('request.jwt.claims', '', false);
set role postgres;
insert into auth.users (id, email) values (:'owner_id', 'b-owner@test.local'), (:'staff_id', 'b-staff@test.local')
  on conflict do nothing;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'owner_id'), false);
set role authenticated;
select public.create_business('Movers Bakery', 'Retail') is not null as made \gset
select id as biz from public.businesses where name = 'Movers Bakery' order by created_at desc limit 1 \gset

set role postgres;
insert into public.business_members (business_id, user_id, role) values (:'biz', :'staff_id', 'staff')
  on conflict do nothing;

-- One sale carrying one product line. Analytics only reads sales and sale_items, so the fixtures go in directly
-- rather than through create_sale, which would also move stock and lock prices.
create or replace function pg_temp.sell(p_biz uuid, p_prod uuid, p_date date, p_qty numeric, p_price numeric)
returns void language plpgsql as $$
declare v_sale uuid;
begin
  insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by,
                            payment_method, amount_paid, payment_status)
  values (p_biz, 'test', round(p_qty * p_price, 2), round(p_qty * p_price, 2), p_date,
          '00000000-0000-0000-0000-0000000000b1', 'cash', round(p_qty * p_price, 2), 'paid')
  returning id into v_sale;
  insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price)
  select p_biz, v_sale, p_prod, p.name, 'product', p_qty, p_price from public.products p where p.id = p_prod;
end $$;

create or replace function pg_temp.add_product(p_biz uuid, p_name text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.products (business_id, name, unit, selling_price, cost_price, created_by)
  values (p_biz, p_name, 'pc', 20, 10, '00000000-0000-0000-0000-0000000000b1') returning id into v_id;
  return v_id;
end $$;

-- today is 19 Nov, so the last complete day is 18 Nov.
--   recent window = 22 Oct .. 18 Nov        prior window = 24 Sep .. 21 Oct
select pg_temp.add_product(:'biz', 'Pandesal')        as p_rise \gset
select pg_temp.add_product(:'biz', 'Siopao')          as p_fall \gset
select pg_temp.add_product(:'biz', 'Kape')            as p_steady \gset
select pg_temp.add_product(:'biz', 'Ube Pandesal')    as p_new \gset
select pg_temp.add_product(:'biz', 'Buko Pie')        as p_stop \gset
select pg_temp.add_product(:'biz', 'Lechon')          as p_thin \gset
select pg_temp.add_product(:'biz', 'Rice (trap)')     as p_trap \gset
select pg_temp.add_product(:'biz', 'Rice (bulk)')     as p_bulk \gset
select pg_temp.add_product(:'biz', 'Retired Item')    as p_gone \gset

-- rising: 30 units over 3 days, then 60 over 3 days (+100%)
select pg_temp.sell(:'biz', :'p_rise', d::date, 10, 20) from (values ('2026-10-01'),('2026-10-08'),('2026-10-15')) v(d);
select pg_temp.sell(:'biz', :'p_rise', d::date, 20, 20) from (values ('2026-10-29'),('2026-11-05'),('2026-11-12')) v(d);
-- falling: 80 over 4 days, then 32 over 4 days (-60%)
select pg_temp.sell(:'biz', :'p_fall', d::date, 20, 20) from (values ('2026-09-28'),('2026-10-05'),('2026-10-12'),('2026-10-19')) v(d);
select pg_temp.sell(:'biz', :'p_fall', d::date,  8, 20) from (values ('2026-10-26'),('2026-11-02'),('2026-11-09'),('2026-11-16')) v(d);
-- steady: 50 then 55 (+10%, under the 25% bar)
select pg_temp.sell(:'biz', :'p_steady', d::date, 10, 20) from (values ('2026-09-25'),('2026-10-02'),('2026-10-09'),('2026-10-16'),('2026-10-20')) v(d);
select pg_temp.sell(:'biz', :'p_steady', d::date, 11, 20) from (values ('2026-10-23'),('2026-10-30'),('2026-11-06'),('2026-11-13'),('2026-11-17')) v(d);
-- new: recent only
select pg_temp.sell(:'biz', :'p_new', d::date, 5, 20) from (values ('2026-10-25'),('2026-11-01'),('2026-11-08')) v(d);
-- stopped: prior only
select pg_temp.sell(:'biz', :'p_stop', d::date, 6, 20) from (values ('2026-09-26'),('2026-10-03'),('2026-10-10')) v(d);
-- too few: only 2 selling days in the prior window
select pg_temp.sell(:'biz', :'p_thin', d::date, 5, 20) from (values ('2026-10-02'),('2026-10-09')) v(d);
select pg_temp.sell(:'biz', :'p_thin', d::date, 5, 20) from (values ('2026-10-24'),('2026-10-31'),('2026-11-07')) v(d);

-- M7 THE TRAP: steady 5-a-week trade, plus ONE catering order of 100 in the recent window.
-- Raw arithmetic says 15 -> 115, a 666% rise. Nothing about the shop's normal trade changed.
select pg_temp.sell(:'biz', :'p_trap', d::date, 5, 20) from (values ('2026-09-30'),('2026-10-07'),('2026-10-14')) v(d);
select pg_temp.sell(:'biz', :'p_trap', d::date, 5, 20) from (values ('2026-10-28'),('2026-11-04'),('2026-11-11')) v(d);
select pg_temp.sell(:'biz', :'p_trap', '2026-11-14', 100, 20);

-- M8 THE OPPOSITE: a shop that really does sell sacks in bulk, every week, in both windows. No single order is
-- anywhere near half a window, so this is ordinary trade and must be judged normally.
select pg_temp.sell(:'biz', :'p_bulk', d::date, 100, 20) from (values ('2026-09-29'),('2026-10-06'),('2026-10-13')) v(d);
select pg_temp.sell(:'biz', :'p_bulk', d::date, 100, 20) from (values ('2026-10-27'),('2026-11-03'),('2026-11-10')) v(d);

-- a discontinued product must not clutter the list
select pg_temp.sell(:'biz', :'p_gone', d::date, 9, 20) from (values ('2026-10-04'),('2026-10-11'),('2026-10-18')) v(d);
update public.products set is_active = false where id = :'p_gone';

-- a one-off custom line: no product, nothing to reorder, must be ignored
insert into public.sales (business_id, description, amount, subtotal, sale_date, created_by, payment_method, amount_paid, payment_status)
values (:'biz', 'custom job', 5000, 5000, '2026-11-10', :'owner_id', 'cash', 5000, 'paid');
insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price)
select :'biz', id, null, 'Hand-painted sign', 'custom', 1, 5000 from public.sales
 where business_id = :'biz' and description = 'custom job';

set role authenticated;

\echo ''
\echo '############ M1-M6. each verdict, on data that plainly deserves it ############'
select i->>'name' as name, i->>'status' as status,
       i->>'recent_qty' as recent, i->>'prior_qty' as prior,
       coalesce(i->>'change_percent', '--') as change_pct,
       i->>'recent_days' as rec_days, i->>'prior_days' as pri_days
  from jsonb_array_elements(public.product_movers(:'biz', 50, date :'today') -> 'items') i
 order by i->>'name';
\echo 'EXPECTED  Pandesal rising +100 | Siopao falling -60 | Kape steady +10 | Ube Pandesal new'
\echo '          Buko Pie stopped | Lechon too_few_sales (2 prior days) | Rice (trap) one_off'
\echo '          Rice (bulk) steady 0 | Retired Item and the custom line ABSENT'

\echo ''
\echo '############ M7. one catering order cannot make an item look like it is selling faster ############'
\echo 'Rice (trap) sold 5 a week before and 5 a week since. A single 100-unit order lands in the recent window.'
\echo 'Raw arithmetic: 15 -> 115, a 666% rise. The shop has not changed. It must NOT read as rising.'
select i->>'status' as status_MUST_BE_one_off,
       i->>'recent_qty' as recent_qty_IS_115,
       coalesce(i->>'change_percent', 'withheld') as change_MUST_BE_withheld
  from jsonb_array_elements(public.product_movers(:'biz', 50, date :'today') -> 'items') i
 where i->>'name' = 'Rice (trap)';

\echo ''
\echo '############ M8. ...but a shop that really does sell in bulk is judged normally ############'
\echo 'Rice (bulk) sells 100 a week, every week, in both windows. Every order is large; none is half the window.'
\echo 'This is the case the first draft of 045 got wrong, calling ordinary trade "one large order".'
select i->>'status' as status_MUST_BE_steady,
       i->>'recent_qty' as recent_MUST_BE_300,
       i->>'change_percent' as change_MUST_BE_0
  from jsonb_array_elements(public.product_movers(:'biz', 50, date :'today') -> 'items') i
 where i->>'name' = 'Rice (bulk)';

\echo ''
\echo '############ M9. the counts describe the whole set, not just the page ############'
select (j->>'rising')::int as rising_MUST_BE_1, (j->>'falling')::int as falling_MUST_BE_1,
       (j->>'steady')::int as steady_MUST_BE_2, (j->>'new_items')::int as new_MUST_BE_1,
       (j->>'stopped')::int as stopped_MUST_BE_1, (j->>'too_few_sales')::int as thin_MUST_BE_1,
       (j->>'one_off')::int as one_off_MUST_BE_1,
       jsonb_array_length(j->'items') as items_MUST_BE_8
  from (select public.product_movers(:'biz', 50, date :'today') as j) t;

\echo ''
\echo '############ M10. movers come first, loudest change at the top ############'
\echo 'An owner opening this wants the biggest change in the first line, not to scroll past steady items.'
select row_number() over () as pos, i->>'name' as name, i->>'status' as status
  from jsonb_array_elements(public.product_movers(:'biz', 50, date :'today') -> 'items') i;
\echo 'EXPECTED  1 Pandesal rising, 2 Siopao falling, 3 Buko Pie stopped, then new, steady, one_off, too_few_sales'

\echo ''
\echo '############ M11. the window is the same 8 weeks the forecast uses ############'
select (j->>'counted_to')::date  as counted_to_MUST_BE_2026_11_18,
       (j->>'recent_from')::date as recent_from_MUST_BE_2026_10_22,
       (j->>'prior_from')::date  as prior_from_MUST_BE_2026_09_24,
       (j->>'needs_days')::int   as needs_days_MUST_BE_3,
       (j->>'move_percent')::int as move_MUST_BE_25
  from (select public.product_movers(:'biz', 50, date :'today') as j) t;

\echo ''
\echo '############ M12. it reads every sale in the business, so it needs "See all sales" ############'
\echo 'Otherwise a cashier who may only see their own sales could read the whole order book one product at a time.'
set role postgres;
select set_config('test.biz', :'biz', false);
set role authenticated;
select public.set_member_permissions(:'biz', :'staff_id', '{"view_reports": true}'::jsonb) is not null as granted \gset
set role postgres;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'staff_id'), false);
set role authenticated;
do $$
declare j jsonb;
begin
  select public.product_movers(current_setting('test.biz')::uuid, 50) into j;
  raise exception 'M12 FAIL: a reports-only person read every product''s sales: %', j;
exception
  when insufficient_privilege then raise notice 'M12 PASS: %', sqlerrm;
end $$;

\echo ''
\echo '############ 045 tests done — read the MUST_BE column names against the values ############'
