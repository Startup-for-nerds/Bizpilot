-- Migration 048 (live QA findings 8, 9, 10, 12, 16, 20). Run ONLY on a scratch database built from
-- 00_supabase_stubs.sql and every migration incl. 048. NEVER on the live project.
-- "Today" is pinned to 2 Dec 2026 through p_today, so the counted day is 1 Dec, the recent 4 weeks are 4 Nov to 1 Dec
-- and the earlier 4 weeks are 7 Oct to 3 Nov. Results go into qa048_results; the last query lists failures (none = pass).
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);
drop table if exists public.qa048_results;
create table public.qa048_results (finding int, target text, outcome text, pass boolean);
grant insert, select on public.qa048_results to authenticated;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000048a0001', 'qa048-owner@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000048a0001","role":"authenticated"}', false);
select (public.create_business('QA048 Cafe', 'Food')).id as biz \gset
reset role;
update public.businesses set modules = '{"inventory":true}'::jsonb where id = :'biz';

-- Products, as the database owner (the shop's own forms are not what is under test here).
select set_config('app.stock_write', 'on', false);   -- opening stock of 1,000 each
insert into public.products (business_id, name, unit, selling_price, track_stock, stock_qty, created_by)
select :'biz', n, u, 100, true, 1000, '00000000-0000-0000-0000-0000048a0001'
  from (values ('Banana cake','slice'), ('Adobo rice','plate'), ('Rice steady','sack'), ('Rice growing','sack'),
               ('Latte','cup'), ('New muffin','pc'), ('Tried and dropped','pc'), ('Slow seller','pc'),
               ('Item A','pc'), ('Item B','kg'), ('Item C','pc'), ('Item D','pc'), ('Item E','pc')) v(n, u);
select set_config('app.stock_write', 'off', false);

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000048a0001","role":"authenticated"}', false);

-- One sale per (day, product, quantity), through create_sale like the app.
create temp table plan (d date, name text, qty numeric);
insert into plan
  -- Banana cake: 3 a day 7 Oct - 8 Nov, then dropped (findings 8 and 10)
  select d, 'Banana cake', 3 from generate_series('2026-10-07'::date, '2026-11-08', '1 day') d
  -- Adobo rice: 9 a day before, 10 a day lately, plus one 120-plate order on 20 Nov (finding 9)
  union all select d, 'Adobo rice', 9 from generate_series('2026-10-07'::date, '2026-11-03', '1 day') d
  union all select d, 'Adobo rice', 10 from generate_series('2026-11-04'::date, '2026-12-01', '1 day') d
  union all select '2026-11-20', 'Adobo rice', 120
  -- Rice steady: 3 sacks every Monday (the 045 case that must stay Steady)
  union all select d, 'Rice steady', 3 from generate_series('2026-10-12'::date, '2026-11-30', '7 days') d
  -- Rice growing: 3 sacks a Monday, then 4 a Monday (genuine growth, no outlier)
  union all select d, 'Rice growing', case when d < '2026-11-04' then 3 else 4 end
              from generate_series('2026-10-12'::date, '2026-11-30', '7 days') d
  -- Latte: 5 a day, then 8 a day (genuine rise)
  union all select d, 'Latte', case when d < '2026-11-04' then 5 else 8 end
              from generate_series('2026-10-07'::date, '2026-12-01', '1 day') d
  -- New muffin: first sold 25 Nov
  union all select d, 'New muffin', 2 from generate_series('2026-11-25'::date, '2026-12-01', '1 day') d
  -- Tried and dropped: sold 10-12 Nov only
  union all select d, 'Tried and dropped', 4 from generate_series('2026-11-10'::date, '2026-11-12', '1 day') d
  -- Slow seller: one every other day, all along
  union all select d, 'Slow seller', 1 from generate_series('2026-10-07'::date, '2026-12-01', '2 days') d;

do $$
declare r record;
begin
  for r in select p.d, p.qty, pr.id, pr.business_id from plan p join public.products pr on pr.name = p.name
            where pr.business_id = (select id from public.businesses where name = 'QA048 Cafe') loop
    perform public.create_sale(r.business_id, null, r.d, 'Cash', 0, 0, null,
      jsonb_build_array(jsonb_build_object('product_id', r.id, 'quantity', r.qty, 'unit_price', 100)));
  end loop;
end $$;

-- ---------------------------------------------------------------- findings 8: stock_runout
select public.stock_runout(:'biz', 50, '2026-12-02') as runout \gset
create temp table ro as select * from jsonb_to_recordset((:'runout'::jsonb)->'items')
  as x(name text, status text, days_left int, last_sold date);

insert into public.qa048_results select 8, 'Banana cake is not_selling (no sale since 8 Nov)',
  coalesce(status, '(missing)') || ' / last ' || coalesce(last_sold::text, '-'), status = 'not_selling' and last_sold = '2026-11-08' and days_left is null
  from ro where name = 'Banana cake';
insert into public.qa048_results select 8, 'Tried and dropped is not_selling', status, status = 'not_selling' from ro where name = 'Tried and dropped';
insert into public.qa048_results select 8, 'Latte still gets a run-out date', status || ' ' || coalesce(days_left::text, '-'), status = 'ok' and days_left is not null from ro where name = 'Latte';
insert into public.qa048_results select 8, 'Slow seller still gets a run-out date', status, status = 'ok' from ro where name = 'Slow seller';
insert into public.qa048_results select 8, 'New muffin rated from its first sale', status, status = 'ok' from ro where name = 'New muffin';
insert into public.qa048_results select 8, 'Rice steady (last sold 30 Nov) is ok', status, status = 'ok' from ro where name = 'Rice steady';
insert into public.qa048_results select 8, 'idle_days reported', (:'runout'::jsonb)->>'idle_days', (:'runout'::jsonb)->>'idle_days' = '14';
insert into public.qa048_results select 8, 'not_selling count', (:'runout'::jsonb)->>'not_selling',
  ((:'runout'::jsonb)->>'not_selling')::int = (select count(*) from ro where status = 'not_selling');

-- ---------------------------------------------------------------- findings 9, 10: product_movers
select public.product_movers(:'biz', 50, '2026-12-02') as movers \gset
create temp table mv as select * from jsonb_to_recordset((:'movers'::jsonb)->'items')
  as x(name text, status text, change_percent numeric, last_sold date, big_order_qty numeric, big_order_recent boolean);

insert into public.qa048_results select 10, 'Banana cake is stopped, not slowing down', status || ' / last ' || coalesce(last_sold::text, '-'),
  status = 'stopped' and last_sold = '2026-11-08' and change_percent is null from mv where name = 'Banana cake';
insert into public.qa048_results select 10, 'Tried and dropped is stopped', status, status = 'stopped' from mv where name = 'Tried and dropped';
insert into public.qa048_results select 9, 'Adobo rice is one large order, not rising',
  status || ' big ' || coalesce(big_order_qty::text, '-') || ' recent ' || coalesce(big_order_recent::text, '-'),
  status = 'one_off' and big_order_qty = 120 and big_order_recent and change_percent is null from mv where name = 'Adobo rice';
insert into public.qa048_results select 9, 'Rice steady stays steady (045 rice-shop case)', status || ' ' || coalesce(change_percent::text, '-'), status = 'steady' from mv where name = 'Rice steady';
insert into public.qa048_results select 9, 'Rice growing 3 -> 4 sacks stays rising', status || ' ' || coalesce(change_percent::text, '-'), status = 'rising' from mv where name = 'Rice growing';
insert into public.qa048_results select 9, 'Latte is rising', status || ' ' || coalesce(change_percent::text, '-'), status = 'rising' and change_percent = 60 from mv where name = 'Latte';
insert into public.qa048_results select 9, 'New muffin is new', status, status = 'new' from mv where name = 'New muffin';
insert into public.qa048_results select 9, 'Slow seller is steady', status, status = 'steady' from mv where name = 'Slow seller';
insert into public.qa048_results select 9, 'one_off / stopped counts match items',
  (:'movers'::jsonb)->>'one_off' || ' / ' || ((:'movers'::jsonb)->>'stopped'),
  ((:'movers'::jsonb)->>'one_off')::int = (select count(*) from mv where status = 'one_off')
  and ((:'movers'::jsonb)->>'stopped')::int = (select count(*) from mv where status = 'stopped');

-- ---------------------------------------------------------------- findings 12, 16, 20: create_sale
create or replace function pg_temp.title(items jsonb) returns text language plpgsql as $$
declare s public.sales;
begin
  s := public.create_sale((select id from public.businesses where name = 'QA048 Cafe'), null, '2026-12-01', 'Cash', 0, 0, null, items);
  return s.description;
exception when others then return 'ERROR: ' || sqlerrm;
end $$;
create or replace function pg_temp.pid(n text) returns text language sql as $$
  select id::text from public.products where name = n and business_id = (select id from public.businesses where name = 'QA048 Cafe') $$;

insert into public.qa048_results select 12, 'two lines of one item', t, t = 'Latte ×2'
  from pg_temp.title(jsonb_build_array(
    jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 1, 'unit_price', 100),
    jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 1, 'unit_price', 100))) t;
insert into public.qa048_results select 12, 'single item, quantity 1, no ×', t, t = 'Latte'
  from pg_temp.title(jsonb_build_array(jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 1, 'unit_price', 100))) t;
insert into public.qa048_results select 12, 'order kept, decimals trimmed', t, t = 'Item A ×2, Item B ×2.5'
  from pg_temp.title(jsonb_build_array(
    jsonb_build_object('product_id', pg_temp.pid('Item A'), 'quantity', 1, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item B'), 'quantity', 2.5, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item A'), 'quantity', 1, 'unit_price', 10))) t;
insert into public.qa048_results select 12, 'five items: three then +2 more', t, t = 'Item A, Item B, Item C +2 more'
  from pg_temp.title(jsonb_build_array(
    jsonb_build_object('product_id', pg_temp.pid('Item A'), 'quantity', 1, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item B'), 'quantity', 1, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item C'), 'quantity', 1, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item D'), 'quantity', 1, 'unit_price', 10),
    jsonb_build_object('product_id', pg_temp.pid('Item E'), 'quantity', 1, 'unit_price', 10))) t;
insert into public.qa048_results select 12, 'custom line keeps its name', t, t = 'Delivery fee, Latte ×3'
  from pg_temp.title(jsonb_build_array(
    jsonb_build_object('name', ' Delivery fee ', 'quantity', 1, 'unit_price', 50),
    jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 3, 'unit_price', 100))) t;
insert into public.qa048_results select 20, 'quantity 1,000,001 gets the quantity message', t, t like 'ERROR: A quantity can be at most 1,000,000%'
  from pg_temp.title(jsonb_build_array(jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 1000001, 'unit_price', 100))) t;
insert into public.qa048_results select 20, 'amount over the limit still gets the money message', t, t like 'ERROR: An amount can be at most%'
  from pg_temp.title(jsonb_build_array(jsonb_build_object('product_id', pg_temp.pid('Latte'), 'quantity', 2, 'unit_price', 60000000))) t;
insert into public.qa048_results select 16, 'quantity 0.0004 gets the decimals message', t, t like 'ERROR: A quantity can have at most 3 decimal places%'
  from pg_temp.title(jsonb_build_array(jsonb_build_object('product_id', pg_temp.pid('Item B'), 'quantity', 0.0004, 'unit_price', 100))) t;
insert into public.qa048_results select 16, 'quantity 0.125 still works', t, t = 'Item B ×0.125'
  from pg_temp.title(jsonb_build_array(jsonb_build_object('product_id', pg_temp.pid('Item B'), 'quantity', 0.125, 'unit_price', 100))) t;
insert into public.qa048_results select 16, 'stock still moves on a sale',
  (select stock_qty::text from public.products where id = pg_temp.pid('Item B')::uuid),
  (select stock_qty from public.products where id = pg_temp.pid('Item B')::uuid) = 1000 - 2.5 - 1 - 0.125;

reset role;
select finding, count(*) filter (where pass) || '/' || count(*) as passed from public.qa048_results group by finding order by finding;
select finding, target, outcome as failed_MUST_BE_none from public.qa048_results where not pass;
