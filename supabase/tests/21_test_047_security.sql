-- Migration 047 (seven security findings, plus follow-ups 8-10): attacks must be refused, the app's own paths must keep working.
-- Run ONLY on a fresh scratch database (00_supabase_stubs.sql, then every migration incl. 047). NEVER on the live project.
-- Run it on its own fresh database, or AFTER 11_attack_tests.sql on the same database (none of its fixed ids are
-- used by 11; checked by running 11 and then this file on one database). Never run 11 after it:
-- 11's table probe flags any extra public table, and this suite creates public.sec047_results.
-- The concurrent-payment race for finding 2 is in 21b_race_047.sh (it needs two real sessions).
-- Every outcome goes into table sec047_results; the last queries list the totals per finding and every failure
-- (failed_MUST_BE_none: no rows).
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);

drop schema if exists sec047_t cascade;
create schema sec047_t;
grant usage on schema sec047_t to anon, authenticated, service_role;
drop table if exists public.sec047_results;
create table public.sec047_results (finding int, who text, target text, outcome text, pass boolean);
grant insert, select on public.sec047_results to anon, authenticated, service_role;

-- MUST_BE refused: q must raise an error or change 0 rows. Always rolled back.
create or replace function sec047_t.must_fail(f int, who text, target text, q text) returns void language plpgsql as $$
declare rc bigint; st text;
begin
  execute q; get diagnostics rc = row_count;
  raise exception using errcode = 'P0001', message = 'rollback:' || rc;
exception when others then
  st := sqlerrm;
  insert into public.sec047_results values (f, who, target,
    case when st like 'rollback:%' then 'ACCEPTED (' || replace(st, 'rollback:', '') || ' rows)' else 'refused: ' || left(sqlerrm, 100) end,
    st = 'rollback:0' or st not like 'rollback:%');
end $$;
-- MUST_BE worked: q must succeed and touch at least one row. Always rolled back.
create or replace function sec047_t.must_work(f int, who text, target text, q text) returns void language plpgsql as $$
declare rc bigint; st text;
begin
  execute q; get diagnostics rc = row_count;
  raise exception using errcode = 'P0001', message = 'rollback:' || rc;
exception when others then
  st := sqlerrm;
  insert into public.sec047_results values (f, who, target,
    case when st like 'rollback:%' then 'worked (' || replace(st, 'rollback:', '') || ' rows)' else 'REFUSED: ' || left(sqlerrm, 100) end,
    st like 'rollback:%' and st <> 'rollback:0');
end $$;
-- MUST_BE worked, and KEPT so later steps build on it: q must succeed and touch at least one row.
create or replace function sec047_t.works(f int, who text, target text, q text) returns void language plpgsql as $$
declare rc bigint;
begin
  execute q; get diagnostics rc = row_count;
  insert into public.sec047_results values (f, who, target, 'worked (' || rc || ' rows)', rc > 0);
exception when others then
  insert into public.sec047_results values (f, who, target, 'REFUSED: ' || left(sqlerrm, 100), false);
end $$;
-- Kept; the outcome ('ok' or 'refused: <message>') must start with must_be.
create or replace function sec047_t.try(f int, who text, target text, q text, must_be text) returns void language plpgsql as $$
declare res text;
begin
  begin execute q; res := 'ok';
  exception when others then res := 'refused: ' || left(sqlerrm, 100); end;
  insert into public.sec047_results values (f, who, target, res, res like must_be || '%');
end $$;
-- Dates (finding 6). Rolled back. 'ok' = ran and touched a row; 'refused' = raised the date error (P0001 + date message).
create or replace function sec047_t.expect_date(who text, target text, must_be text, q text) returns void language plpgsql as $$
declare rc bigint; st text; code text;
begin
  execute q; get diagnostics rc = row_count;
  raise exception using errcode = 'P0001', message = 'rollback:' || rc;
exception when others then
  st := sqlerrm; code := sqlstate;
  insert into public.sec047_results values (6, who, target,
    case when st like 'rollback:%' then 'ran (' || replace(st, 'rollback:', '') || ' rows)' else 'refused: ' || left(st, 90) || ' [' || code || ']' end,
    case must_be
      when 'ok'      then st like 'rollback:%' and st <> 'rollback:0'
      when 'refused' then code = 'P0001' and st ~ '(too far in the past|is in the future|too far ahead)'
    end);
end $$;
create or replace function sec047_t.check(f int, who text, target text, ok boolean, detail text) returns void language plpgsql as $$
begin insert into public.sec047_results values (f, who, target, coalesce(detail, '(null)'), coalesce(ok, false)); end $$;
grant execute on all functions in schema sec047_t to anon, authenticated, service_role;


-- ==================================================================================================================
-- FINDING 1. Admin takeover through business_members insert / businesses.created_by
-- ==================================================================================================================
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000047a0001', 'f1-owner@test.local'),
  ('00000000-0000-0000-0000-0000047a0002', 'f1-admin@test.local'),
  ('00000000-0000-0000-0000-0000047a0003', 'f1-staff@test.local'),
  ('00000000-0000-0000-0000-0000047a0004', 'f1-outsider@test.local'),
  ('00000000-0000-0000-0000-0000047a0005', 'f1-removed-creator@test.local')
on conflict (id) do nothing;

-- Shop F1 created the way the app does it; admin and staff added as the database owner (as an accepted invite would).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0001","role":"authenticated"}', false);
select (public.create_business('F1 Shop', 'Retail')).id as biz \gset
-- A second shop whose creator is then removed from it (owner 0001 takes over).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0005","role":"authenticated"}', false);
select (public.create_business('F1 Removed Creator Shop', 'Retail')).id as biz_rc \gset
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-0000047a0002', 'admin'),
  (:'biz', '00000000-0000-0000-0000-0000047a0003', 'staff'),
  (:'biz_rc', '00000000-0000-0000-0000-0000047a0001', 'owner');
delete from public.business_members where business_id = :'biz_rc' and user_id = '00000000-0000-0000-0000-0000047a0005';

-- create_business still works (it writes the owner row itself)
insert into public.sec047_results select 1, 'owner', 'create_business made owner membership',
  coalesce(string_agg(role, ','), 'none'), coalesce(string_agg(role, ','), '') = 'owner'
  from public.business_members where business_id = :'biz' and user_id = '00000000-0000-0000-0000-0000047a0001';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0004","role":"authenticated"}', false);
select sec047_t.must_work(1, 'new user', 'create_business', $q$select * from public.create_business('F1 New Shop', 'Retail')$q$);

-- Owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0001","role":"authenticated"}', false);
select sec047_t.must_work(1, 'owner', 'update modules (what Settings does)', format($q$update public.businesses set modules = '{"inventory":true}'::jsonb where id = %L$q$, :'biz'));
select sec047_t.must_work(1, 'owner', 'update modules returning id (supabase-js .select)', format($q$with u as (update public.businesses set modules = '{"inventory":false}'::jsonb where id = %L returning id) select * from u$q$, :'biz'));
select sec047_t.must_work(1, 'owner', 'rename business', format($q$update public.businesses set name = 'F1 Shop renamed' where id = %L$q$, :'biz'));
select sec047_t.must_work(1, 'owner', 'change industry', format($q$update public.businesses set industry = 'Wholesale' where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'owner', 'change created_by', format($q$update public.businesses set created_by = '00000000-0000-0000-0000-0000047a0002' where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'owner', 'change id', format($q$update public.businesses set id = gen_random_uuid() where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'owner', 'change created_at', format($q$update public.businesses set created_at = now() - interval '9 years' where id = %L$q$, :'biz'));

-- Admin: the takeover path
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0002","role":"authenticated"}', false);
select sec047_t.must_work(1, 'admin', 'update modules', format($q$update public.businesses set modules = '{"inventory":true}'::jsonb where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'admin', 'set created_by to self', format($q$update public.businesses set created_by = auth.uid() where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'admin', 'set created_by to self and modules together', format($q$update public.businesses set created_by = auth.uid(), modules = '{}'::jsonb where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'admin', 'insert owner membership for a friend', format($q$insert into public.business_members (business_id, user_id, role) values (%L, '00000000-0000-0000-0000-0000047a0004', 'owner')$q$, :'biz'));
select sec047_t.must_fail(1, 'admin', 'hand created_by to outsider', format($q$update public.businesses set created_by = '00000000-0000-0000-0000-0000047a0004' where id = %L$q$, :'biz'));

-- Staff
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0003","role":"authenticated"}', false);
select sec047_t.must_fail(1, 'staff', 'update modules', format($q$update public.businesses set modules = '{}'::jsonb where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'staff', 'update created_by', format($q$update public.businesses set created_by = auth.uid() where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'staff', 'insert admin membership for self', format($q$insert into public.business_members (business_id, user_id, role) values (%L, auth.uid(), 'admin')$q$, :'biz'));

-- Creator who was removed tries to walk back in as owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0005","role":"authenticated"}', false);
select sec047_t.must_fail(1, 'removed creator', 'insert own owner membership', format($q$insert into public.business_members (business_id, user_id, role) values (%L, auth.uid(), 'owner')$q$, :'biz_rc'));

-- Outsider: second half of the admin chain, as if created_by had already been handed over (set and put back as db owner).
reset role;
update public.businesses set created_by = '00000000-0000-0000-0000-0000047a0004' where id = :'biz';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0004","role":"authenticated"}', false);
select sec047_t.must_fail(1, 'outsider', 'add self as owner once created_by is his', format($q$insert into public.business_members (business_id, user_id, role) values (%L, auth.uid(), 'owner')$q$, :'biz'));
reset role;
update public.businesses set created_by = '00000000-0000-0000-0000-0000047a0001' where id = :'biz';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047a0004","role":"authenticated"}', false);
select sec047_t.must_fail(1, 'outsider', 'insert staff membership into shop F1', format($q$insert into public.business_members (business_id, user_id, role) values (%L, auth.uid(), 'staff')$q$, :'biz'));
select sec047_t.must_fail(1, 'outsider', 'update shop F1 modules', format($q$update public.businesses set modules = '{}'::jsonb where id = %L$q$, :'biz'));

-- Signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(1, 'signed out', 'update shop F1 name', format($q$update public.businesses set name = 'x' where id = %L$q$, :'biz'));
select sec047_t.must_fail(1, 'signed out', 'insert membership', format($q$insert into public.business_members (business_id, user_id, role) values (%L, '00000000-0000-0000-0000-0000047a0004', 'owner')$q$, :'biz'));

-- Grants and policies are exactly what 047 says
reset role;
insert into public.sec047_results
select 1, r, 'UPDATE on businesses.' || c,
       case when has_column_privilege(r, 'public.businesses', c, 'UPDATE') then 'allowed' else 'denied' end,
       has_column_privilege(r, 'public.businesses', c, 'UPDATE') = (r = 'authenticated' and c in ('name', 'industry', 'modules'))
from unnest(array['anon', 'authenticated']) r, unnest(array['id', 'name', 'industry', 'created_by', 'created_at', 'modules']) c;
insert into public.sec047_results select 1, 'schema', 'insert policies on business_members',
  count(*) || ' policies', count(*) = 0
  from pg_policy where polrelid = 'public.business_members'::regclass and polcmd in ('a', '*');
insert into public.sec047_results select 1, 'all', 'shop F1 row unchanged',
  name || ' / ' || created_by, name = 'F1 Shop' and created_by = '00000000-0000-0000-0000-0000047a0001'
  from public.businesses where id = :'biz';
insert into public.sec047_results select 1, 'all', 'shop F1 has exactly one owner', count(*) || ' owners', count(*) = 1
  from public.business_members where business_id = :'biz' and role = 'owner';
insert into public.sec047_results select 1, 'all', 'removed creator still not a member', count(*) || ' rows', count(*) = 0
  from public.business_members where business_id = :'biz_rc' and user_id = '00000000-0000-0000-0000-0000047a0005';


-- ==================================================================================================================
-- FINDING 2. Payments: the parent row is locked; overpaying is refused (the two-session race is in 21b_race_047.sh)
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f2001', 'f2-owner@test.local'),
  ('00000000-0000-0000-0000-0000000f2002', 'f2-staff@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', false);
select (public.create_business('F2 Shop', 'Retail')).id as biz \gset
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-0000000f2002', 'staff');
insert into public.products (id, business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by)
  values ('00000000-0000-0000-0000-0000000f2a01', :'biz', 'product', 'F2 Rice', 1000, 500, true, 100, '00000000-0000-0000-0000-0000000f2001');

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', false);
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f2a01","quantity":1,"unit_price":1000}]'::jsonb)).id as s1 \gset
select (public.create_sale(:'biz', null, current_date, 'Cash', 200, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f2a01","quantity":1,"unit_price":1000}]'::jsonb)).id as s3 \gset
select (public.create_purchase(:'biz', null, current_date, 'F2-P1', 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000f2a01","quantity":2,"unit_cost":500}]'::jsonb)).id as p1 \gset
select (public.create_purchase(:'biz', null, current_date, 'F2-P2', 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000f2a01","quantity":2,"unit_cost":500}]'::jsonb)).id as p2 \gset

-- one payment after the other: the second sees the first
select sec047_t.try(2, 'owner', 'pays 600 on S1', format($q$select public.add_sale_payment(%L, 600, 'Cash', current_date)$q$, :'s1'), 'ok');
select sec047_t.try(2, 'owner', 'pays 600 again on S1 (would overpay)', format($q$select public.add_sale_payment(%L, 600, 'GCash', current_date)$q$, :'s1'), 'refused: Payment exceeds the outstanding balance');
select sec047_t.try(2, 'owner', 'pays 1000 on P1', format($q$select public.add_purchase_payment(%L, 1000, 'Cash', current_date)$q$, :'p1'), 'ok');
select sec047_t.try(2, 'owner', 'pays 1 more on P1 (would overpay)', format($q$select public.add_purchase_payment(%L, 1, 'Cash', current_date)$q$, :'p1'), 'refused: Payment exceeds the amount still owed');
-- S3: create_sale with 200 up front, then more payments, a delete, and the sale delete
select sec047_t.try(2, 'owner', 'create_sale with 200 paid up front is partial', format($q$do $d$ begin if (select payment_status from public.sales where id = %L) <> 'partial' then raise exception 'wrong'; end if; end $d$$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'pays 300 more on S3', format($q$select public.add_sale_payment(%L, 300, 'Cash', current_date)$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'pays 501 on S3 (1 over the balance)', format($q$select public.add_sale_payment(%L, 501, 'Cash', current_date)$q$, :'s3'), 'refused: Payment exceeds the outstanding balance');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2002","role":"authenticated"}', false);
select sec047_t.try(2, 'staff', 'pays on a sale they cannot see', format($q$select public.add_sale_payment(%L, 1, 'Cash', current_date)$q$, :'s3'), 'refused: Sale not found');
select sec047_t.try(2, 'staff', 'pays a purchase', format($q$select public.add_purchase_payment(%L, 1, 'Cash', current_date)$q$, :'p2'), 'refused: Purchase not found or you cannot pay it');
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.try(2, 'signed out', 'pays a sale', format($q$select public.add_sale_payment(%L, 1, 'Cash', current_date)$q$, :'s3'), 'refused: permission denied');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', false);
select sec047_t.try(2, 'owner', 'pays the exact 500 left on S3', format($q$select public.add_sale_payment(%L, 500, 'Cash', current_date)$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'S3 now 1000 of 1000 paid', format($q$do $d$ begin if (select amount_paid || '/' || payment_status from public.sales where id = %L) <> '1000.00/paid' then raise exception 'wrong'; end if; end $d$$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'deletes the 300 payment', format($q$delete from public.sale_payments where sale_id = %L and amount = 300$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'S3 back to 700 partial', format($q$do $d$ begin if (select amount_paid || '/' || payment_status from public.sales where id = %L) <> '700.00/partial' then raise exception 'wrong'; end if; end $d$$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'deletes S3 with its payments', format($q$delete from public.sales where id = %L$q$, :'s3'), 'ok');
select sec047_t.try(2, 'owner', 'deletes P1 with its payment', format($q$delete from public.purchases where id = %L$q$, :'p1'), 'ok');
-- the trigger backstop: a direct insert that skips the RPC (service role, SQL editor) still cannot overpay
reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.try(2, 'database owner', 'direct insert of 600 on S1 (already 600 paid)',
  format($q$insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by) values (%L, %L, 600, 'Cash', current_date, '00000000-0000-0000-0000-0000000f2001')$q$, :'biz', :'s1'),
  'refused: Payments (1200.00) would exceed the sale total');
select sec047_t.try(2, 'database owner', 'direct insert of 1001 on P2',
  format($q$insert into public.purchase_payments (business_id, purchase_id, amount, method, paid_at, created_by) values (%L, %L, 1001, 'Cash', current_date, '00000000-0000-0000-0000-0000000f2001')$q$, :'biz', :'p2'),
  'refused: Payments (1001.00) would exceed the purchase amount');
select sec047_t.check(2, 'data', 'S1 paid 600 of 1000, one payment row',
  (select amount_paid = 600 and (select count(*) from public.sale_payments where sale_id = :'s1') = 1 from public.sales where id = :'s1'),
  (select amount_paid::text from public.sales where id = :'s1'));
-- shape: the lock is really there
select sec047_t.check(2, 'schema', fn || ' locks the parent row', pg_get_functiondef(('public.' || fn)::regproc) ~* lock_clause, lock_clause)
  from (values ('add_sale_payment', 'for update'), ('add_purchase_payment', 'for update'),
               ('recompute_sale_payment', 'for no key update'), ('recompute_purchase_payment', 'for no key update')) v(fn, lock_clause);


-- ==================================================================================================================
-- FINDING 3. Deleting a sale or a purchase puts back exactly the stock it moved
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000f301', 'f3-owner@test.local'),
  ('00000000-0000-0000-0000-00000000f302', 'f3-manager@test.local')
on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f301","role":"authenticated"}', false);
select (public.create_business('F3 Shop', 'Food')).id as biz \gset
reset role;
select set_config('request.jwt.claims', '', false);
\set fo '00000000-0000-0000-0000-00000000f301'
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000f302', 'manager');

-- P1 tracked, P2 untracked (switched ON after the sale), P3 tracked (switched OFF after the sale),
-- P4 dish (not tracked) with ingredient P5, P6 tracked (bought then tracking switched OFF), P7 tracked (normal purchase)
select set_config('app.stock_write', 'on', false);
insert into public.products (id, business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by) values
  ('00000000-0000-0000-0000-0000000f3001', :'biz', 'product', 'F3 Plain',     10, 5, true,  100, :'fo'),
  ('00000000-0000-0000-0000-0000000f3002', :'biz', 'product', 'F3 Late',      10, 5, false,   0, :'fo'),
  ('00000000-0000-0000-0000-0000000f3003', :'biz', 'product', 'F3 Off',       10, 5, true,  100, :'fo'),
  ('00000000-0000-0000-0000-0000000f3004', :'biz', 'product', 'F3 Adobo',     90, null, false, 0, :'fo'),
  ('00000000-0000-0000-0000-0000000f3005', :'biz', 'product', 'F3 Pork',      0, 2, true,  1000, :'fo'),
  ('00000000-0000-0000-0000-0000000f3006', :'biz', 'product', 'F3 Bought Off',10, 5, true,    0, :'fo'),
  ('00000000-0000-0000-0000-0000000f3007', :'biz', 'product', 'F3 Bought',    10, 5, true,    0, :'fo');
update public.products set is_dish = true, recipe_yield = 1 where id = '00000000-0000-0000-0000-0000000f3004';
insert into public.recipe_lines (business_id, product_id, ingredient_id, quantity)
  values (:'biz', '00000000-0000-0000-0000-0000000f3004', '00000000-0000-0000-0000-0000000f3005', 250);
select set_config('app.stock_write', 'off', false);

create or replace function pg_temp.qty(p text) returns numeric language sql as $$
  select stock_qty from public.products where id = p::uuid $$;

-- Sales and purchases recorded the way the app does it (as the owner).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f301","role":"authenticated"}', false);
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f3001","quantity":3,"unit_price":10}]'::jsonb)).id as s_plain \gset
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f3002","quantity":5,"unit_price":10}]'::jsonb)).id as s_late \gset
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f3003","quantity":4,"unit_price":10}]'::jsonb)).id as s_off \gset
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000f3004","quantity":2,"unit_price":90},{"product_id":"00000000-0000-0000-0000-0000000f3005","quantity":1,"unit_price":0}]'::jsonb)).id as s_dish \gset
select (public.create_purchase(:'biz', null, current_date, null, 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000f3006","quantity":10,"unit_cost":5}]')).id as p_off \gset
select (public.create_purchase(:'biz', null, current_date, null, 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000f3007","quantity":7,"unit_cost":5}]')).id as p_plain \gset
reset role;
select set_config('request.jwt.claims', '', false);

-- Tracking switched after the fact (as the database owner, so finding 4's guard is not in play here).
select set_config('app.stock_write', 'on', false);
update public.products set track_stock = true, stock_qty = 50 where id = '00000000-0000-0000-0000-0000000f3002';
update public.products set track_stock = false where id in ('00000000-0000-0000-0000-0000000f3003', '00000000-0000-0000-0000-0000000f3006');
select set_config('app.stock_write', 'off', false);

-- Deletes, as the owner through RLS
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f301","role":"authenticated"}', false);
-- ATTACK: sell an untracked item, switch tracking on, delete the sale -> must NOT add 5 free units (old code: 55)
delete from public.sales where id = :'s_late';
insert into public.sec047_results select 3, 'owner', 'attack: tracking ON after sale gives no free stock', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3002'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3002') = 50;
-- Tracking OFF after sale: the 4 really taken out come back (old code: stayed 96)
delete from public.sales where id = :'s_off';
insert into public.sec047_results select 3, 'owner', 'tracking OFF after sale: 4 returned', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3003'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3003') = 100;
delete from public.sales where id = :'s_plain';
insert into public.sec047_results select 3, 'owner', 'plain sale delete restores 3', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3001'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3001') = 100;
-- Dish + its ingredient sold directly in the same sale: 2 x 250 (recipe_use) + 1 (sale) back, nothing doubled
delete from public.sales where id = :'s_dish';
insert into public.sec047_results select 3, 'owner', 'dish + ingredient sale restores 501', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3005'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3005') = 1000;

reset role;
select set_config('request.jwt.claims', '', false);
insert into public.sec047_results select 3, 'data', 'dish sale: one return per kind, right notes', string_agg(note || ':' || quantity, ', ' order by note),
  count(*) = 2 and bool_and(movement_type = 'sale_return')
  and count(*) filter (where note = 'Sale deleted' and quantity = 1) = 1
  and count(*) filter (where note = 'Sale deleted (ingredients returned)' and quantity = 500) = 1
  from public.stock_movements where sale_id = :'s_dish' and movement_type = 'sale_return';
insert into public.sec047_results select 3, 'data', 'sale_return rows: Manila date, actor, balance', count(*)::text || ' rows',
  bool_and(movement_date = public.manila_today() and created_by = :'fo'::uuid and balance_after is not null) and count(*) = 4
  from public.stock_movements where sale_id in (:'s_plain', :'s_off', :'s_dish') and movement_type = 'sale_return';
insert into public.sec047_results select 3, 'data', 'attack: no sale_return written for the untracked sale', count(*)::text || ' rows', count(*) = 0
  from public.stock_movements where sale_id = :'s_late';

-- Purchases, deleted by the MANAGER (no manage_stock needed: the movement carries purchase_id)
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f302","role":"authenticated"}', false);
delete from public.purchases where id = :'p_off';
insert into public.sec047_results select 3, 'manager', 'tracking OFF after purchase: 10 taken back', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3006'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3006') = 0;
delete from public.purchases where id = :'p_plain';
insert into public.sec047_results select 3, 'manager', 'plain purchase delete takes back 7', 'stock ' || pg_temp.qty('00000000-0000-0000-0000-0000000f3007'),
  pg_temp.qty('00000000-0000-0000-0000-0000000f3007') = 0;
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.sec047_results select 3, 'data', 'purchase reversal rows: adjustment, Manila date, note', coalesce(string_agg(quantity::text, ','), 'none'),
  count(*) = 2 and bool_and(movement_type = 'adjustment' and movement_date = public.manila_today() and note = 'Purchase deleted'
                            and created_by = '00000000-0000-0000-0000-00000000f302'::uuid)
  from public.stock_movements where purchase_id in (:'p_off', :'p_plain') and movement_type = 'adjustment';
insert into public.sec047_results select 3, 'data', 'purchase reversal still audit-logged', count(*)::text || ' rows', count(*) = 2
  from public.audit_log where business_id = :'biz' and action = 'stock_adjustment';

-- Custom-only sale (no stock movements): delete still works, nothing written
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f301","role":"authenticated"}', false);
select (public.create_sale(:'biz', null, current_date, 'Cash', 0, 0, null, '[{"name":"F3 Custom","quantity":1,"unit_price":10}]'::jsonb)).id as s_custom \gset
delete from public.sales where id = :'s_custom';
reset role;
insert into public.sec047_results select 3, 'owner', 'custom-only sale deletes cleanly', count(*)::text || ' movements', count(*) = 0
  from public.stock_movements where sale_id = :'s_custom';
insert into public.sec047_results select 3, 'schema', 'both trigger functions security definer', string_agg(proname, ','), count(*) = 2 and bool_and(prosecdef)
  from pg_proc where proname in ('restore_stock_on_sale_delete', 'reverse_stock_on_purchase_delete') and pronamespace = 'public'::regnamespace;
insert into public.sec047_results select 3, 'schema', 'one delete trigger each', string_agg(tgname, ','), count(*) = 2
  from pg_trigger where tgname in ('sales_restore_stock', 'purchases_reverse_stock') and not tgisinternal;


-- ==================================================================================================================
-- FINDING 4. Stock and recipe settings on a product need "Manage stock"; every change is audited
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000047a001', 'p-owner@test.local'),
  ('00000000-0000-0000-0000-00000047a002', 'p-staff@test.local'),
  ('00000000-0000-0000-0000-00000047a003', 'p-stock-staff@test.local'),
  ('00000000-0000-0000-0000-00000047a004', 'p-manager-nostock@test.local'),
  ('00000000-0000-0000-0000-00000047a005', 'p-cost-staff@test.local'),
  ('00000000-0000-0000-0000-00000047b001', 'p-outsider@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a001","role":"authenticated"}', false);
select (public.create_business('Shop P', 'Restaurant')).id as biz \gset
reset role;
select set_config('request.jwt.claims', '', false);
\set ao '00000000-0000-0000-0000-00000047a001'
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000047a002', 'staff'),
  (:'biz', '00000000-0000-0000-0000-00000047a003', 'staff'),
  (:'biz', '00000000-0000-0000-0000-00000047a004', 'manager'),
  (:'biz', '00000000-0000-0000-0000-00000047a005', 'staff');
insert into public.member_permissions (business_id, user_id, perms) values
  (:'biz', '00000000-0000-0000-0000-00000047a003', '{"manage_stock":true}'),
  (:'biz', '00000000-0000-0000-0000-00000047a004', '{"manage_stock":false}'),
  (:'biz', '00000000-0000-0000-0000-00000047a005', '{"view_costs":true}');
insert into public.products (id, business_id, item_type, name, unit, selling_price, cost_price, track_stock, stock_qty, created_by) values
  ('00000000-0000-0000-0000-000000470001', :'biz', 'product', 'P Rice',   'kg',  50, 30, true, 100, :'ao'),
  ('00000000-0000-0000-0000-000000470002', :'biz', 'product', 'P Adobo',  'pc', 120, null, false, 0, :'ao'),
  ('00000000-0000-0000-0000-000000470003', :'biz', 'product', 'P Soy',    'L',   80, 40, true, 20, :'ao');
\set p1 '00000000-0000-0000-0000-000000470001'
\set p2 '00000000-0000-0000-0000-000000470002'
\set p3 '00000000-0000-0000-0000-000000470003'

set role authenticated;
-- Plain staff (no "Manage stock", no "view_costs")
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a002","role":"authenticated"}', false);
select sec047_t.must_fail(4, 'staff', 'turn stock tracking off', format($q$update public.products set track_stock = false where id = %L$q$, :'p1'));
select sec047_t.must_fail(4, 'staff', 'turn stock tracking on', format($q$update public.products set track_stock = true where id = %L$q$, :'p2'));
select sec047_t.must_fail(4, 'staff', 'change the unit', format($q$update public.products set unit = 'sack' where id = %L$q$, :'p1'));
select sec047_t.must_fail(4, 'staff', 'mark as dish by hand', format($q$update public.products set is_dish = true where id = %L$q$, :'p2'));
select sec047_t.must_fail(4, 'staff', 'change servings per batch', format($q$update public.products set recipe_yield = 50 where id = %L$q$, :'p2'));
select sec047_t.must_fail(4, 'staff', 'recipe flag on, then tracking off', format($q$select set_config('app.recipe_write', 'on', true); update public.products set track_stock = false where id = %L$q$, :'p1'));
select sec047_t.must_fail(4, 'staff', 'recipe flag on, then unit change', format($q$select set_config('app.recipe_write', 'on', true); update public.products set unit = 'g' where id = %L$q$, :'p1'));
select sec047_t.must_fail(4, 'staff', 'recipe flag on, then mark as dish by hand', format($q$select set_config('app.recipe_write', 'on', true); update public.products set is_dish = true, recipe_yield = 9 where id = %L$q$, :'p2'));
select sec047_t.must_fail(4, 'staff', 'call set_recipe directly', format($q$select public.set_recipe(%L, %L, 1, '[{"ingredient_id":"%s","quantity":1}]')$q$, :'biz', :'p2', :'p1'));
select sec047_t.must_fail(4, 'staff', 'save recipe without view_costs', format($q$select public.save_recipe(%L, %L, 1, '[{"ingredient_id":"%s","quantity":1}]')$q$, :'biz', :'p2', :'p1'));
select sec047_t.try(4, 'staff', 'refused message is plain English', format($q$update public.products set unit = 'sack' where id = %L$q$, :'p1'),
  'refused: You need the "Manage stock" permission to change stock tracking, the unit or recipe settings.');
-- Legit: the app's Edit item form sends every field; unchanged stock settings must not block a rename.
select sec047_t.works(4, 'staff', 'rename item (settings sent unchanged)', format($q$update public.products set name = 'P Rice 5kg', unit = 'kg', track_stock = true, is_dish = false, recipe_yield = 1 where id = %L$q$, :'p1'));
select sec047_t.works(4, 'staff', 'change reorder level only', format($q$update public.products set reorder_level = 5 where id = %L$q$, :'p1'));

-- Manager with "Manage stock" switched off
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a004","role":"authenticated"}', false);
select sec047_t.must_fail(4, 'manager without manage_stock', 'turn stock tracking off', format($q$update public.products set track_stock = false where id = %L$q$, :'p1'));
select sec047_t.must_fail(4, 'manager without manage_stock', 'change the unit', format($q$update public.products set unit = 'sack' where id = %L$q$, :'p1'));
-- Legit: recipes need view_costs (manager has it), not manage_stock.
select sec047_t.works(4, 'manager without manage_stock', 'save a recipe', format($q$select public.save_recipe(%L, %L, 4, '[{"ingredient_id":"%s","quantity":0.5}]')$q$, :'biz', :'p2', :'p3'));

-- Outsider
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047b001","role":"authenticated"}', false);
select sec047_t.must_fail(4, 'outsider', 'turn stock tracking off', format($q$update public.products set track_stock = false where id = %L$q$, :'p1'));
-- Signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(4, 'signed out', 'turn stock tracking off', format($q$update public.products set track_stock = false where id = %L$q$, :'p1'));
set role authenticated;

-- Staff given "Manage stock"
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a003","role":"authenticated"}', false);
select sec047_t.works(4, 'staff with manage_stock', 'change the unit', format($q$update public.products set unit = 'sack' where id = %L$q$, :'p1'));
select sec047_t.works(4, 'staff with manage_stock', 'turn stock tracking off', format($q$update public.products set track_stock = false where id = %L$q$, :'p1'));

-- Staff given only "See cost prices and profit": recipes work, stock settings do not
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a005","role":"authenticated"}', false);
select sec047_t.works(4, 'staff with view_costs', 'change servings on a recipe', format($q$select public.save_recipe(%L, %L, 6, '[{"ingredient_id":"%s","quantity":0.5}]')$q$, :'biz', :'p2', :'p3'));
select sec047_t.must_fail(4, 'staff with view_costs', 'change servings by hand', format($q$update public.products set recipe_yield = 99 where id = %L$q$, :'p2'));
select sec047_t.works(4, 'staff with view_costs', 'clear the recipe', format($q$select public.save_recipe(%L, %L, 1, '[]')$q$, :'biz', :'p2'));
select sec047_t.must_fail(4, 'staff with view_costs', 'turn stock tracking on', format($q$update public.products set track_stock = true where id = %L$q$, :'p2'));

-- Owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a001","role":"authenticated"}', false);
select sec047_t.works(4, 'owner', 'turn stock tracking back on', format($q$update public.products set track_stock = true where id = %L$q$, :'p1'));
select stock_qty as rice_before from public.products where id = :'p1' \gset
select sec047_t.works(4, 'owner', 'sale still takes stock', format($q$select public.create_sale(%L, null, current_date, 'Cash', 50, 0, null, '[{"product_id":"%s","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz', :'p1'));

-- No signed-in user (scheduled jobs, SQL editor)
reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.works(4, 'no signed-in user', 'change the unit', format($q$update public.products set unit = 'bottle' where id = %L$q$, :'p3'));

-- Audit log
insert into public.sec047_results
select 4, 'audit', 'refused changes left no audit entry',
       count(*) || ' entries', count(*) = 0
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed'
   and (details->'changes'->'unit'->>'to' = 'g' or details->'changes'->'recipe_yield'->>'to' in ('9', '50', '99'));
insert into public.sec047_results
select 4, 'audit', 'rename with unchanged settings not logged', count(*) || ' entries', count(*) = 0
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed' and actor_id = '00000000-0000-0000-0000-00000047a002';
insert into public.sec047_results
select 4, 'audit', 'unit change by stock staff logged', count(*) || ' entries', count(*) = 1
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed' and target_id = :'p1'
   and actor_id = '00000000-0000-0000-0000-00000047a003' and details->'changes'->'unit' = '{"from":"kg","to":"sack"}'::jsonb;
insert into public.sec047_results
select 4, 'audit', 'tracking off then on logged', count(*) || ' entries', count(*) = 2
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed' and target_id = :'p1' and (details->'changes') ? 'track_stock';
insert into public.sec047_results
select 4, 'audit', 'recipe saves logged (dish on, servings 4 to 6, dish off)', count(*) || ' entries', count(*) = 3
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed' and target_id = :'p2';
insert into public.sec047_results
select 4, 'audit', 'change with no signed-in user logged (actor empty)', count(*) || ' entries', count(*) = 1
  from public.audit_log where business_id = :'biz' and action = 'product_settings_changed' and target_id = :'p3' and actor_id is null;
insert into public.sec047_results
select 4, 'data', 'P Rice tracked, unit sack, sale took 1',
       format('track=%s unit=%s qty=%s (before %s)', track_stock, unit, stock_qty, :'rice_before'),
       track_stock and unit = 'sack' and stock_qty = :'rice_before'::numeric - 1
  from public.products where id = :'p1';



-- ==================================================================================================================
-- FINDING 8 (repair round 1, follow-up to 4). Unit conversions need "Manage stock"; recipe effects need view_costs
-- ==================================================================================================================
-- Same Shop P and people as finding 4: 47a002 plain staff, 47a003 staff with manage_stock only, 47a004 manager with
-- manage_stock off (has view_costs), 47a005 staff with view_costs only, 47a001 owner.
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.products (id, business_id, item_type, name, unit, selling_price, cost_price, track_stock, stock_qty, created_by) values
  ('00000000-0000-0000-0000-000000470011', :'biz', 'product', 'P Flour', 'kg', 60, 50, true, 10, :'ao'),
  ('00000000-0000-0000-0000-000000470012', :'biz', 'product', 'P Bread', 'pc', 30, null, false, 0, :'ao');
\set fl '00000000-0000-0000-0000-000000470011'
\set br '00000000-0000-0000-0000-000000470012'
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a001","role":"authenticated"}', false);
select sec047_t.works(8, 'owner', 'set 1 g = 0.001 kg', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.001}]')$q$, :'biz', :'fl'));
select sec047_t.works(8, 'owner', 'bread recipe: 200 g flour', format($q$select public.save_recipe(%L, %L, 1, '[{"ingredient_id":"%s","quantity":200,"unit":"g"}]')$q$, :'biz', :'br', :'fl'));

-- Plain staff: the attack from the finding
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a002","role":"authenticated"}', false);
select sec047_t.must_fail(8, 'staff', 'shrink 1 g to 0.00001 kg', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'staff', 'add a new unit', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.001},{"unit":"cup","factor":0.12}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'staff', 'remove every conversion', format($q$select public.set_unit_conversions(%L, %L, '[]')$q$, :'biz', :'fl'));
select sec047_t.try(8, 'staff', 'refused message is plain English', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'),
  'refused: You need the "Manage stock" permission to change unit conversions.');

-- Manager with "Manage stock" off (has view_costs)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a004","role":"authenticated"}', false);
select sec047_t.must_fail(8, 'manager without manage_stock', 'shrink 1 g to 0.00001 kg', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'manager without manage_stock', 'remove the g conversion', format($q$select public.set_unit_conversions(%L, %L, '[]')$q$, :'biz', :'fl'));

-- Staff with only view_costs: the dish editor may ADD a unit for a new recipe line, nothing more
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a005","role":"authenticated"}', false);
select sec047_t.must_work(8, 'staff with view_costs', 'add cup while saving a dish (Menu.tsx)', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.001},{"unit":"cup","factor":0.12}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'staff with view_costs', 'shrink 1 g to 0.00001 kg', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'staff with view_costs', 'add cup but change g', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.002},{"unit":"cup","factor":0.12}]')$q$, :'biz', :'fl'));

-- Staff with only manage_stock: conversions yes, but not when a recipe (dish cost) changes
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a003","role":"authenticated"}', false);
select sec047_t.must_work(8, 'staff with manage_stock', 'add a sack unit', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.001},{"unit":"sack","factor":25}]')$q$, :'biz', :'fl'));
select sec047_t.must_fail(8, 'staff with manage_stock', 'change g that a recipe uses', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
select sec047_t.try(8, 'staff with manage_stock', 'refused message is plain English', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'),
  'refused: Recipes use this unit, so changing it also needs the "See cost prices and profit" permission.');

-- Outsider / signed out
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047b001","role":"authenticated"}', false);
select sec047_t.must_fail(8, 'outsider', 'shrink 1 g', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(8, 'signed out', 'shrink 1 g', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.00001}]')$q$, :'biz', :'fl'));
set role authenticated;

-- Nothing above changed anything
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.sec047_results select 8, 'data', 'recipe line untouched by refused calls',
  format('qty=%s bread cost=%s', rl.quantity, p.cost_price), rl.quantity = 0.2 and p.cost_price = 10
  from public.recipe_lines rl join public.products p on p.id = rl.product_id where rl.product_id = :'br';
insert into public.sec047_results select 8, 'data', 'conversions untouched by refused calls',
  string_agg(unit || '=' || factor, ','), string_agg(unit || '=' || factor::float8, ',') = 'g=0.001'
  from public.unit_conversions where product_id = :'fl';

-- Owner (both permissions): a real change works, moves the recipe and is audited
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000047a001","role":"authenticated"}', false);
select sec047_t.works(8, 'owner', 'change 1 g to 0.002 kg', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.002}]')$q$, :'biz', :'fl'));
select sec047_t.works(8, 'owner', 'same conversions again (no change)', format($q$select public.set_unit_conversions(%L, %L, '[{"unit":"g","factor":0.002}]')$q$, :'biz', :'fl'));
select stock_qty as flour_before from public.products where id = :'fl' \gset
select sec047_t.works(8, 'owner', 'sell 10 bread', format($q$select public.create_sale(%L, null, current_date, 'Cash', 300, 0, null, '[{"product_id":"%s","quantity":10,"unit_price":30}]'::jsonb)$q$, :'biz', :'br'));
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.sec047_results select 8, 'data', 'owner change moved the recipe and cost',
  format('qty=%s bread cost=%s', rl.quantity, p.cost_price), rl.quantity = 0.4 and p.cost_price = 20
  from public.recipe_lines rl join public.products p on p.id = rl.product_id where rl.product_id = :'br';
insert into public.sec047_results select 8, 'data', '10 bread took 4 kg flour',
  format('flour qty=%s (before %s)', stock_qty, :'flour_before'), stock_qty = :'flour_before'::numeric - 4
  from public.products where id = :'fl';
insert into public.sec047_results select 8, 'audit', 'owner change logged once with old and new factors',
  count(*) || ' entries', count(*) = 1
  from public.audit_log where business_id = :'biz' and action = 'unit_conversions_changed' and target_id = :'fl'
   and actor_id = '00000000-0000-0000-0000-00000047a001'
   and (details->'old'->>'g')::numeric = 0.001 and (details->'new'->>'g')::numeric = 0.002
   and (details->>'recipe_lines_changed')::int = 1;
insert into public.sec047_results select 8, 'audit', 'refused calls left no audit entry',
  count(*) || ' entries', count(*) = 0
  from public.audit_log where business_id = :'biz' and action = 'unit_conversions_changed' and actor_id <> '00000000-0000-0000-0000-00000047a001';
insert into public.sec047_results select 8, 'audit', 'owner setup and change logged (2 total, no-op not logged)',
  count(*) || ' entries', count(*) = 2
  from public.audit_log where business_id = :'biz' and action = 'unit_conversions_changed';

-- ==================================================================================================================
-- FINDING 5. Who may change the staff credit (commission) on a sale
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000047f5a01', 'f5-owner@test.local'),
  ('00000000-0000-0000-0000-0000047f5a02', 'f5-staff@test.local'),
  ('00000000-0000-0000-0000-0000047f5a03', 'f5-paystaff@test.local'),
  ('00000000-0000-0000-0000-0000047f5a04', 'f5-manager@test.local'),
  ('00000000-0000-0000-0000-0000047f5a05', 'f5-admin@test.local'),
  ('00000000-0000-0000-0000-0000047f5b01', 'f5-outsider@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a01","role":"authenticated"}', false);
select (public.create_business('Shop A', 'Retail')).id as biz_a \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5b01","role":"authenticated"}', false);
select (public.create_business('Shop B', 'Retail')).id as biz_b \gset
reset role;
select set_config('request.jwt.claims', '', false);
select set_config('app.f5_biz', :'biz_a', false);
\set ao '00000000-0000-0000-0000-0000047f5a01'
insert into public.business_members (business_id, user_id, role) values
  (:'biz_a', '00000000-0000-0000-0000-0000047f5a02', 'staff'),
  (:'biz_a', '00000000-0000-0000-0000-0000047f5a03', 'staff'),
  (:'biz_a', '00000000-0000-0000-0000-0000047f5a04', 'manager'),
  (:'biz_a', '00000000-0000-0000-0000-0000047f5a05', 'admin');
-- staff P: view_pay (+ view_all_sales, needed to reach other people's sales at all)
insert into public.member_permissions (business_id, user_id, perms)
  values (:'biz_a', '00000000-0000-0000-0000-0000047f5a03', '{"view_pay": true, "view_all_sales": true}');
insert into public.products (id, business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by)
  values ('00000000-0000-0000-0000-0000047f5c01', :'biz_a', 'product', 'F5 Rice', 50, 30, true, 1000, :'ao');
insert into public.staff_members (id, business_id, name, created_by) values
  ('00000000-0000-0000-0000-0000047f5e01', :'biz_a', 'Staff S record', :'ao'),
  ('00000000-0000-0000-0000-0000047f5e02', :'biz_a', 'Other employee', :'ao');
insert into public.staff_members (id, business_id, name, created_by) values
  ('00000000-0000-0000-0000-0000047f5e11', :'biz_b', 'B employee', '00000000-0000-0000-0000-0000047f5b01');

-- Records one sale as whoever is signed in and returns its id.
create or replace function sec047_t.new_sale() returns uuid language sql as $$
  select (public.create_sale(current_setting('app.f5_biz')::uuid, null, current_date, 'Cash', 0, 0, null,
          '[{"product_id":"00000000-0000-0000-0000-0000047f5c01","quantity":1,"unit_price":50}]'::jsonb)).id $$;
grant execute on function sec047_t.new_sale() to authenticated;
\set e1 '00000000-0000-0000-0000-0000047f5e01'
\set e2 '00000000-0000-0000-0000-0000047f5e02'

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a01","role":"authenticated"}', false);
select sec047_t.new_sale() as sale_owner \gset
select sec047_t.new_sale() as sale_owner_fresh \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a02","role":"authenticated"}', false);
select sec047_t.new_sale() as sale_s1 \gset
select sec047_t.new_sale() as sale_s_old \gset
select sec047_t.new_sale() as sale_s_split \gset
select sec047_t.new_sale() as sale_s_null \gset
select sec047_t.new_sale() as sale_s_admin \gset
reset role;
select set_config('request.jwt.claims', '', false);
update public.sales set created_at = now() - interval '11 minutes' where id = :'sale_s_old';
update public.sales set created_at = now() - interval '2 days' where id = :'sale_owner';
insert into public.sale_staff (business_id, sale_id, staff_id, share_percent) values
  (:'biz_a', :'sale_s_split', :'e2', 60), (:'biz_a', :'sale_s_split', :'e1', 40);

-- Staff S (role staff, record_sales only)
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a02","role":"authenticated"}', false);
select sec047_t.works(5, 'staff S', 'name staff right after recording own sale', format('select public.set_sale_staff(%L, %L)', :'sale_s1', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'change credit again on own sale', format('select public.set_sale_staff(%L, %L)', :'sale_s1', :'e2'));
select sec047_t.must_fail(5, 'staff S', 'clear credit on own credited sale', format('select public.set_sale_staff(%L, null)', :'sale_s1'));
select sec047_t.must_fail(5, 'staff S', 'take credit for owner''s old sale', format('select public.set_sale_staff(%L, %L)', :'sale_owner', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'take credit for owner''s fresh sale', format('select public.set_sale_staff(%L, %L)', :'sale_owner_fresh', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'credit own sale after 10 minutes', format('select public.set_sale_staff(%L, %L)', :'sale_s_old', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'wipe a split on own fresh sale', format('select public.set_sale_staff(%L, %L)', :'sale_s_split', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'employee from another business', format('select public.set_sale_staff(%L, %L)', :'sale_s_null', '00000000-0000-0000-0000-0000047f5e11'));
select sec047_t.must_fail(5, 'staff S', 'direct update of sales.staff_id', format('update public.sales set staff_id = %L where id = %L', :'e1', :'sale_owner'));
select sec047_t.must_fail(5, 'staff S', 'direct insert into sale_staff', format('insert into public.sale_staff (business_id, sale_id, staff_id, share_percent) values (%L, %L, %L, 100)', :'biz_a', :'sale_owner', :'e1'));
select sec047_t.must_fail(5, 'staff S', 'direct delete from sale_staff', format('delete from public.sale_staff where sale_id = %L', :'sale_s_split'));
select sec047_t.works(5, 'staff S', 'set no staff on own fresh sale', format('select public.set_sale_staff(%L, null)', :'sale_s_null'));
select sec047_t.try(5, 'staff S', 'refused message is plain English', format('select public.set_sale_staff(%L, %L)', :'sale_owner', :'e1'),
  'refused: You do not have permission to change who gets credit for this sale.');

-- Outsider B
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5b01","role":"authenticated"}', false);
select sec047_t.must_fail(5, 'outsider B', 'credit shop A sale', format('select public.set_sale_staff(%L, null)', :'sale_owner'));
-- Signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(5, 'signed out', 'call set_sale_staff', format('select public.set_sale_staff(%L, null)', :'sale_owner'));
set role authenticated;

-- Staff P (role staff + view_pay)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a03","role":"authenticated"}', false);
select sec047_t.works(5, 'staff P (view_pay)', 'fix credit on owner''s old sale', format('select public.set_sale_staff(%L, %L)', :'sale_owner', :'e2'));
-- Manager
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a04","role":"authenticated"}', false);
select sec047_t.works(5, 'manager', 'replace a split with one person', format('select public.set_sale_staff(%L, %L)', :'sale_s_split', :'e1'));
select sec047_t.works(5, 'manager', 'change credit on staff S sale', format('select public.set_sale_staff(%L, %L)', :'sale_s1', :'e2'));
-- Admin
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a05","role":"authenticated"}', false);
select sec047_t.works(5, 'admin', 'credit staff S fresh sale', format('select public.set_sale_staff(%L, %L)', :'sale_s_admin', :'e1'));
-- Owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f5a01","role":"authenticated"}', false);
select sec047_t.works(5, 'owner', 'name staff right after recording own sale', format('select public.set_sale_staff(%L, %L)', :'sale_owner_fresh', :'e1'));
select sec047_t.works(5, 'owner', 'change credit on staff S old sale', format('select public.set_sale_staff(%L, %L)', :'sale_s_old', :'e2'));

-- Results on the rows and in the audit log
reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.check(5, 'data', 'staff S sale ends with manager''s choice',
  (select staff_id = :'e2'::uuid from public.sales where id = :'sale_s1'), (select staff_id::text from public.sales where id = :'sale_s1'));
select sec047_t.check(5, 'data', 'split replaced by one person (no split rows left)',
  (select staff_id = :'e1'::uuid and not exists (select 1 from public.sale_staff where sale_id = :'sale_s_split') from public.sales where id = :'sale_s_split'), 'split check');
select sec047_t.check(5, 'data', 'owner''s old sale credited by staff P',
  (select staff_id = :'e2'::uuid from public.sales where id = :'sale_owner'), (select coalesce(staff_id::text, 'null') from public.sales where id = :'sale_owner'));
select sec047_t.check(5, 'audit', 'first naming right after recording is NOT logged',
  not exists (select 1 from public.audit_log where action = 'sale_credit_changed' and target_id in (:'sale_owner_fresh', :'sale_s_null')), 'fresh step');
select sec047_t.check(5, 'audit', 'staff P change on old sale logged',
  exists (select 1 from public.audit_log where action = 'sale_credit_changed' and target_id = :'sale_owner'
            and actor_id = '00000000-0000-0000-0000-0000047f5a03' and details->>'new_staff_id' = :'e2'), 'staff P');
select sec047_t.check(5, 'audit', 'manager replacing split logged with the old split',
  exists (select 1 from public.audit_log where action = 'sale_credit_changed' and target_id = :'sale_s_split'
            and actor_id = '00000000-0000-0000-0000-0000047f5a04' and jsonb_array_length(details->'old_split') = 2), 'manager split');
select sec047_t.check(5, 'audit', 'manager change logged with old staff',
  exists (select 1 from public.audit_log where action = 'sale_credit_changed' and target_id = :'sale_s1'
            and details->>'old_staff_id' = :'e1' and details->>'new_staff_id' = :'e2'), 'manager change');
select sec047_t.check(5, 'audit', 'owner change on staff S old sale logged',
  exists (select 1 from public.audit_log where action = 'sale_credit_changed' and target_id = :'sale_s_old' and actor_id = :'ao'), 'owner change');
select sec047_t.check(5, 'audit', 'refused attempts left nothing in the log (5 real changes)',
  (select count(*) = 5 from public.audit_log where action = 'sale_credit_changed' and business_id = :'biz_a'),
  (select count(*)::text || ' entries' from public.audit_log where action = 'sale_credit_changed' and business_id = :'biz_a'));


-- ==================================================================================================================
-- FINDING 6. Server-side date bounds: >= 2000-01-01 and <= Manila today + 1 (expenses: + 366)
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d001', 'd-owner@test.local') on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d001","role":"authenticated"}', false);
select (public.create_business('Date Shop', 'Retail')).id as biz \gset
reset role;
\set uo '00000000-0000-0000-0000-00000000d001'
insert into public.products (id, business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by)
  values ('00000000-0000-0000-0000-0000000d0001', :'biz', 'product', 'D Rice', 50, 30, true, 100, :'uo');

-- Committed rows the owner edits later (created through the app's own calls, dated today).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d001","role":"authenticated"}', false);
select (public.create_sale(:'biz', null, public.manila_today(), 'Cash', 0, 0, null,
  '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)).id as sale_id \gset
select (public.create_purchase(:'biz', null, public.manila_today(), 'R1', 0, 'Cash', null,
  '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":5,"unit_cost":30}]'::jsonb)).id as pur_id \gset
select public.add_sale_payment(:'sale_id', 10, 'Cash', public.manila_today()) is not null as paid1 \gset
select public.add_purchase_payment(:'pur_id', 10, 'Cash', public.manila_today()) is not null as paid2 \gset
select id as spay_id from public.sale_payments where sale_id = :'sale_id' limit 1 \gset
select id as ppay_id from public.purchase_payments where purchase_id = :'pur_id' limit 1 \gset
insert into public.expenses (business_id, description, amount, created_by, expense_date) values (:'biz', 'Rent', 100, auth.uid(), public.manila_today())
  returning id as exp_id \gset

-- Attacks: each MUST_BE refused
select sec047_t.expect_date('owner', 'create_sale dated 1999-12-31', 'refused', format($q$select public.create_sale(%L, null, '1999-12-31', 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale dated 1900-01-01', 'refused', format($q$select public.create_sale(%L, null, '1900-01-01', 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale dated today+2', 'refused', format($q$select public.create_sale(%L, null, public.manila_today() + 2, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale dated 2099-12-31', 'refused', format($q$select public.create_sale(%L, null, '2099-12-31', 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'sale payment dated 1999-12-31', 'refused', format($q$select public.add_sale_payment(%L, 1, 'Cash', '1999-12-31')$q$, :'sale_id'));
select sec047_t.expect_date('owner', 'sale payment dated today+2', 'refused', format($q$select public.add_sale_payment(%L, 1, 'Cash', public.manila_today() + 2)$q$, :'sale_id'));
select sec047_t.expect_date('owner', 'create_purchase dated 1999-12-31', 'refused', format($q$select public.create_purchase(%L, null, '1999-12-31', 'R', 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_cost":30}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_purchase dated today+2', 'refused', format($q$select public.create_purchase(%L, null, public.manila_today() + 2, 'R', 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_cost":30}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'purchase payment dated today+2', 'refused', format($q$select public.add_purchase_payment(%L, 1, 'Cash', public.manila_today() + 2)$q$, :'pur_id'));
select sec047_t.expect_date('owner', 'purchase payment dated 1999-12-31', 'refused', format($q$select public.add_purchase_payment(%L, 1, 'Cash', '1999-12-31')$q$, :'pur_id'));
select sec047_t.expect_date('owner', 'stock move dated 1999-12-31', 'refused', format($q$select public.record_stock_movement(%L, '00000000-0000-0000-0000-0000000d0001', 'stock_in', 1, 30, null, null, '1999-12-31')$q$, :'biz'));
select sec047_t.expect_date('owner', 'stock move dated today+2', 'refused', format($q$select public.record_stock_movement(%L, '00000000-0000-0000-0000-0000000d0001', 'stock_in', 1, 30, null, null, public.manila_today() + 2)$q$, :'biz'));
select sec047_t.expect_date('owner', 'expense dated 1999-12-31', 'refused', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, auth.uid(), '1999-12-31')$q$, :'biz'));
select sec047_t.expect_date('owner', 'expense dated today+367', 'refused', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, auth.uid(), public.manila_today() + 367)$q$, :'biz'));
select sec047_t.expect_date('owner', 'expense dated 2099-12-31', 'refused', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, auth.uid(), '2099-12-31')$q$, :'biz'));
select sec047_t.expect_date('owner', 'move expense to today+400', 'refused', format($q$update public.expenses set expense_date = public.manila_today() + 400 where id = %L$q$, :'exp_id'));
select sec047_t.expect_date('owner', 'move expense to 1999-06-30', 'refused', format($q$update public.expenses set expense_date = '1999-06-30' where id = %L$q$, :'exp_id'));

-- Legitimate paths: each MUST_BE ok
select sec047_t.expect_date('owner', 'create_sale dated today', 'ok', format($q$select public.create_sale(%L, null, public.manila_today(), 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale with no date (default today)', 'ok', format($q$select public.create_sale(%L, null, null, 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale dated 2000-01-01', 'ok', format($q$select public.create_sale(%L, null, '2000-01-01', 'Cash', 0, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'create_sale dated today+1 (clock slack)', 'ok', format($q$select public.create_sale(%L, null, public.manila_today() + 1, 'Cash', 20, 0, null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_price":50}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'sale payment dated yesterday', 'ok', format($q$select public.add_sale_payment(%L, 1, 'Cash', public.manila_today() - 1)$q$, :'sale_id'));
select sec047_t.expect_date('owner', 'sale payment with no date', 'ok', format($q$select public.add_sale_payment(%L, 1, 'Cash', null)$q$, :'sale_id'));
select sec047_t.expect_date('owner', 'create_purchase dated 2005-03-01', 'ok', format($q$select public.create_purchase(%L, null, '2005-03-01', 'R', 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000d0001","quantity":1,"unit_cost":30}]'::jsonb)$q$, :'biz'));
select sec047_t.expect_date('owner', 'purchase payment dated today+1', 'ok', format($q$select public.add_purchase_payment(%L, 1, 'Cash', public.manila_today() + 1)$q$, :'pur_id'));
select sec047_t.expect_date('owner', 'stock move with no date', 'ok', format($q$select public.record_stock_movement(%L, '00000000-0000-0000-0000-0000000d0001', 'stock_in', 1, 30, null, null, null)$q$, :'biz'));
select sec047_t.expect_date('owner', 'expense dated today+366 (bill due)', 'ok', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, auth.uid(), public.manila_today() + 366)$q$, :'biz'));
select sec047_t.expect_date('owner', 'move expense to today+200', 'ok', format($q$update public.expenses set expense_date = public.manila_today() + 200 where id = %L$q$, :'exp_id'));
select sec047_t.expect_date('owner', 'delete sale (stock restored today)', 'ok', format($q$delete from public.sales where id = %L$q$, :'sale_id'));
select sec047_t.expect_date('owner', 'delete purchase (stock reversed today)', 'ok', format($q$delete from public.purchases where id = %L$q$, :'pur_id'));

-- Rows saved before 047 with an out-of-range date stay editable, but cannot be moved to another bad date
reset role;
select set_config('request.jwt.claims', '', false);
alter table public.sales disable trigger sales_date_bounds;
insert into public.sales (business_id, description, amount, subtotal, created_by, sale_date) values (:'biz', 'legacy', 5, 5, :'uo', '1995-01-01') returning id as old_sale \gset
alter table public.sales enable trigger sales_date_bounds;
alter table public.expenses disable trigger expenses_date_bounds;
insert into public.expenses (business_id, description, amount, created_by, expense_date) values (:'biz', 'legacy', 5, :'uo', '2090-01-01') returning id as old_exp \gset
alter table public.expenses enable trigger expenses_date_bounds;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d001","role":"authenticated"}', false);
select sec047_t.expect_date('owner', 'legacy 2090 expense: edit amount', 'ok', format($q$update public.expenses set amount = 6 where id = %L$q$, :'old_exp'));
select sec047_t.expect_date('owner', 'legacy 2090 expense: move to 2091', 'refused', format($q$update public.expenses set expense_date = '2091-01-01' where id = %L$q$, :'old_exp'));

-- sales, purchases and their payments have no UPDATE policy: they change only inside SECURITY DEFINER functions.
-- Run as the table owner, as those functions do; the trigger still applies.
reset role;
select sec047_t.expect_date('definer path', 'move sale to 1999-01-01', 'refused', format($q$update public.sales set sale_date = '1999-01-01' where id = %L$q$, :'sale_id'));
select sec047_t.expect_date('definer path', 'move sale to today+30', 'refused', format($q$update public.sales set sale_date = public.manila_today() + 30 where id = %L$q$, :'sale_id'));
select sec047_t.expect_date('definer path', 'move sale payment to 2099-01-01', 'refused', format($q$update public.sale_payments set paid_at = '2099-01-01' where id = %L$q$, :'spay_id'));
select sec047_t.expect_date('definer path', 'move purchase to 1980-05-05', 'refused', format($q$update public.purchases set purchase_date = '1980-05-05' where id = %L$q$, :'pur_id'));
select sec047_t.expect_date('definer path', 'move purchase payment to 1999-01-01', 'refused', format($q$update public.purchase_payments set paid_at = '1999-01-01' where id = %L$q$, :'ppay_id'));
select sec047_t.expect_date('definer path', 'move stock move to 2099-01-01', 'refused', format($q$update public.stock_movements set movement_date = '2099-01-01' where purchase_id = %L$q$, :'pur_id'));
select sec047_t.expect_date('definer path', 'back-date sale to last year', 'ok', format($q$update public.sales set sale_date = public.manila_today() - 365 where id = %L$q$, :'sale_id'));
select sec047_t.expect_date('definer path', 'edit sale notes only', 'ok', format($q$update public.sales set notes = 'n' where id = %L$q$, :'sale_id'));
select sec047_t.expect_date('definer path', 'legacy 1995 sale: edit notes', 'ok', format($q$update public.sales set notes = 'fixed' where id = %L$q$, :'old_sale'));
select sec047_t.expect_date('definer path', 'legacy 1995 sale: resend same date', 'ok', format($q$update public.sales set sale_date = '1995-01-01', notes = 'x' where id = %L$q$, :'old_sale'));
select sec047_t.expect_date('definer path', 'legacy 1995 sale: correct to today', 'ok', format($q$update public.sales set sale_date = public.manila_today() where id = %L$q$, :'old_sale'));
select sec047_t.expect_date('definer path', 'legacy 1995 sale: move to 1996', 'refused', format($q$update public.sales set sale_date = '1996-01-01' where id = %L$q$, :'old_sale'));

-- The rule also binds trusted callers (service_role / Edge Functions)
set role service_role;
select set_config('request.jwt.claims', '', false);
select sec047_t.expect_date('service_role', 'expense dated 1999-12-31', 'refused', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, %L, '1999-12-31')$q$, :'biz', :'uo'));
select sec047_t.expect_date('service_role', 'expense dated today', 'ok', format($q$insert into public.expenses (business_id, description, amount, created_by, expense_date) values (%L, 'x', 1, %L, public.manila_today())$q$, :'biz', :'uo'));

-- Error text is plain English
reset role;
insert into public.sec047_results
select 6, 'check', 'message reads plainly', m, m = 'That sale date is in the future. Use today or an earlier date.'
from (select regexp_replace(outcome, '^refused: (.*) \[P0001\]$', '\1') as m from public.sec047_results where finding = 6 and target = 'create_sale dated today+2') x;
insert into public.sec047_results select 6, 'schema', 'six date-bound triggers', count(*) || ' triggers', count(*) = 6
  from pg_trigger where tgname like '%\_date\_bounds' and not tgisinternal and tgfoid = 'public.check_date_bounds'::regproc;


-- ==================================================================================================================
-- FINDING 7. Scheduled reports need view_reports + view_all_sales + view_expenses; created_by cannot be rewritten;
-- enqueue_due_reports skips a schedule whose creator lost those switches
-- ==================================================================================================================
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f7001', 'f7-owner@test.local'),
  ('00000000-0000-0000-0000-0000000f7002', 'f7-manager@test.local'),
  ('00000000-0000-0000-0000-0000000f7003', 'f7-manager-noexp@test.local'),
  ('00000000-0000-0000-0000-0000000f7004', 'f7-staff-allperms@test.local'),
  ('00000000-0000-0000-0000-0000000f7005', 'f7-manager-leaves@test.local'),
  ('00000000-0000-0000-0000-0000000f7006', 'f7-admin@test.local'),
  ('00000000-0000-0000-0000-0000000f7009', 'f7-outsider@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7001","role":"authenticated"}', false);
select (public.create_business('F7 Shop', 'Retail')).id as biz \gset
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-0000000f7002', 'manager'),
  (:'biz', '00000000-0000-0000-0000-0000000f7003', 'manager'),
  (:'biz', '00000000-0000-0000-0000-0000000f7004', 'staff'),
  (:'biz', '00000000-0000-0000-0000-0000000f7005', 'manager'),
  (:'biz', '00000000-0000-0000-0000-0000000f7006', 'admin');
insert into public.member_permissions (business_id, user_id, perms) values
  (:'biz', '00000000-0000-0000-0000-0000000f7003', '{"view_expenses": false}'),
  (:'biz', '00000000-0000-0000-0000-0000000f7004', '{"view_reports": true, "view_all_sales": true, "view_expenses": true}');

-- Creating a schedule
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7003","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'manager, expenses off', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7004","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'staff with all three perms', 'create schedule (role rule kept)', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7009","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'outsider', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7002","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'manager, full perms', 'create schedule as the owner (created_by forged)', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', '00000000-0000-0000-0000-0000000f7001')$q$, :'biz'));
select sec047_t.must_work(7, 'manager, full perms', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7006","role":"authenticated"}', false);
select sec047_t.must_work(7, 'admin', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7001","role":"authenticated"}', false);
select sec047_t.must_work(7, 'owner', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'));
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(7, 'signed out', 'create schedule', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', null)$q$, :'biz'));
set role authenticated;

-- Real schedules for the rest of the tests (made the way the app does it).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7002","role":"authenticated"}', false);
insert into public.report_schedules (id, business_id, name, frequency, recipients, created_by)
  values ('00000000-0000-0000-0000-0000000f7a02', :'biz', 'Manager daily', 'daily', '{m@test.local}', auth.uid());
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7001","role":"authenticated"}', false);
insert into public.report_schedules (id, business_id, name, frequency, recipients, created_by)
  values ('00000000-0000-0000-0000-0000000f7a01', :'biz', 'Owner daily', 'daily', '{o@test.local}', auth.uid());
insert into public.report_schedules (id, business_id, name, frequency, recipients, created_by, enabled)
  values ('00000000-0000-0000-0000-0000000f7a03', :'biz', 'Owner paused', 'daily', '{o@test.local}', auth.uid(), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7005","role":"authenticated"}', false);
insert into public.report_schedules (id, business_id, name, frequency, recipients, created_by)
  values ('00000000-0000-0000-0000-0000000f7a05', :'biz', 'Leaver daily', 'daily', '{l@test.local}', auth.uid());

-- Changing a schedule
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7003","role":"authenticated"}', false);
-- Repair round 1: pausing (lowers exposure) must still work for a manager who lost a switch, like delete does.
select sec047_t.must_work(7, 'manager, expenses off', 'pause a running schedule (AutomatedReports.tsx call)', $q$update public.report_schedules set enabled = false where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'Send now', $q$update public.report_schedules set next_run_at = now() where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'edit a running schedule', $q$update public.report_schedules set recipients = '{x@evil.test}' where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'turn a paused schedule on', $q$update public.report_schedules set enabled = true where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'turn on while editing', $q$update public.report_schedules set enabled = true, recipients = '{x@evil.test}' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_work(7, 'manager, expenses off', 'delete a paused schedule (unchanged rule)', $q$delete from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.try(7, 'manager, expenses off', 'turn on: refused message is plain English', $q$update public.report_schedules set enabled = true where id = '00000000-0000-0000-0000-0000000f7a03'$q$,
  'refused: You need "See reports", "See all sales" and "See all expenses" to set up, change');
select sec047_t.try(7, 'manager, expenses off', 'create: refused message is plain English', format($q$insert into public.report_schedules (business_id, name, frequency, recipients, created_by) values (%L, 'x', 'daily', '{a@test.local}', auth.uid())$q$, :'biz'),
  'refused: You need "See reports", "See all sales" and "See all expenses" to set up, change');
insert into public.sec047_results select 7, 'data', 'paused schedule still paused after refused turn-on',
  enabled::text, not enabled from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a03';
-- Repair round 3: the pause exception is pause ONLY. Without the three switches nothing else may change, so a manager
-- cannot point a paused (or just-paused) schedule at their own address and wait for the owner to press Resume.
select sec047_t.must_fail(7, 'manager, expenses off', 'change recipients of a paused schedule', $q$update public.report_schedules set recipients = '{mgr-private@evil.test}' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'pause + change recipients in one update', $q$update public.report_schedules set enabled = false, recipients = '{mgr-private@evil.test}' where id = '00000000-0000-0000-0000-0000000f7a01'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'rename a paused schedule', $q$update public.report_schedules set name = 'Mine now' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'change sections of a paused schedule', $q$update public.report_schedules set sections = '{sales}' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'change timing of a paused schedule', $q$update public.report_schedules set frequency = 'weekly', day_of_week = 1 where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'change send time of a paused schedule', $q$update public.report_schedules set send_time = '10:30' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'change time zone of a paused schedule', $q$update public.report_schedules set timezone = 'UTC' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_fail(7, 'manager, expenses off', 'set next_run_at on a paused schedule', $q$update public.report_schedules set next_run_at = now() where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.must_work(7, 'manager, expenses off', 'save a paused schedule unchanged (enabled = false)', $q$update public.report_schedules set enabled = false where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.try(7, 'manager, expenses off', 'recipient change: refused message is plain English', $q$update public.report_schedules set recipients = '{mgr-private@evil.test}' where id = '00000000-0000-0000-0000-0000000f7a03'$q$,
  'refused: You need "See reports", "See all sales" and "See all expenses" to set up, change');
insert into public.sec047_results select 7, 'data', 'paused schedule recipients unchanged after refused edits',
  recipients::text || ' ' || name, recipients = '{o@test.local}' and name = 'Owner paused' and sections @> '{expenses}'
  from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a03';
insert into public.sec047_results select 7, 'data', 'running owner schedule untouched by pause+redirect',
  enabled::text || ' ' || recipients::text, enabled and recipients = '{o@test.local}'
  from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a01';
-- A recipient change by someone allowed is kept and audited (who, old list, new list); a pause alone is not.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7006","role":"authenticated"}', false);
select sec047_t.works(7, 'admin', 'change recipients of the paused owner schedule', $q$update public.report_schedules set recipients = '{O@test.local, admin@test.local}' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
select sec047_t.works(7, 'admin', 'name-only edit (no recipient audit)', $q$update public.report_schedules set name = 'Owner paused' where id = '00000000-0000-0000-0000-0000000f7a03'$q$);
reset role;
insert into public.sec047_results select 7, 'audit', 'recipient change written to audit_log',
  coalesce(string_agg(actor_id::text || ' ' || (details->>'old_recipients') || ' -> ' || (details->>'new_recipients'), '; '), 'no audit row'),
  count(*) = 1 and bool_and(actor_id = '00000000-0000-0000-0000-0000000f7006'
    and details->'old_recipients' = '["o@test.local"]'::jsonb
    and details->'new_recipients' = '["o@test.local", "admin@test.local"]'::jsonb
    and target_id = '00000000-0000-0000-0000-0000000f7a03' and target_table = 'report_schedules')
  from public.audit_log where business_id = :'biz' and action = 'report_schedule_changed';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7003","role":"authenticated"}', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7002","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'manager, full perms', 'rewrite created_by to the owner', $q$update public.report_schedules set created_by = '00000000-0000-0000-0000-0000000f7001' where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_fail(7, 'manager, full perms', 'move schedule to another business', $q$update public.report_schedules set business_id = gen_random_uuid() where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_work(7, 'manager, full perms', 'edit form (name, timing, recipients, sections, enabled)', $q$update public.report_schedules set name = 'Renamed', frequency = 'weekly', day_of_week = 1, day_of_month = null, send_time = '08:00', timezone = 'Asia/Manila', recipients = '{z@test.local}', sections = '{sales}', enabled = true where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_work(7, 'manager, full perms', 'pause', $q$update public.report_schedules set enabled = false where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_work(7, 'manager, full perms', 'Send now', $q$update public.report_schedules set next_run_at = now() where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select sec047_t.must_work(7, 'manager, full perms', 'delete (unchanged rule)', $q$delete from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7004","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'staff with all three perms', 'Send now', $q$update public.report_schedules set next_run_at = now() where id = '00000000-0000-0000-0000-0000000f7a02'$q$);
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(7, 'signed out', 'Send now', $q$update public.report_schedules set next_run_at = now() where id = '00000000-0000-0000-0000-0000000f7a02'$q$);

-- Sending: creator lost a switch -> skipped; others still go out
reset role;
select set_config('request.jwt.claims', '', false);
-- The manager loses "view all sales"; the leaver leaves the business; all three schedules are due.
insert into public.member_permissions (business_id, user_id, perms) values (:'biz', '00000000-0000-0000-0000-0000000f7002', '{"view_all_sales": false}');
delete from public.business_members where business_id = :'biz' and user_id = '00000000-0000-0000-0000-0000000f7005';
update public.report_schedules set next_run_at = now() - interval '1 minute' where business_id = :'biz';
select next_run_at as mgr_next_before from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a02' \gset

set role service_role;
select public.enqueue_due_reports() as enqueued \gset
reset role;
insert into public.sec047_results select 7, 'background job', 'schedules handled', :'enqueued' || ' handled', :'enqueued' = 3;
insert into public.sec047_results select 7, 'background job', 'manager lost view_all_sales -> skipped',
  coalesce(status, 'no run') || ': ' || coalesce(last_error, ''),
  status = 'skipped' and last_error like 'Not sent:%' and summary = '{}'::jsonb and next_attempt_at is null
  from public.report_runs where schedule_id = '00000000-0000-0000-0000-0000000f7a02';
insert into public.sec047_results select 7, 'background job', 'skipped schedule moved to its next time',
  next_run_at::text, next_run_at > now() and next_run_at > :'mgr_next_before'::timestamptz
  from public.report_schedules where id = '00000000-0000-0000-0000-0000000f7a02';
insert into public.sec047_results select 7, 'background job', 'owner schedule still sent',
  status || ' summary keys=' || (select count(*) from jsonb_object_keys(summary)), status = 'sending' and summary ? 'sales'
  from public.report_runs where schedule_id = '00000000-0000-0000-0000-0000000f7a01';
insert into public.sec047_results select 7, 'background job', 'creator left business -> failed as before',
  status || ': ' || coalesce(last_error, ''), status = 'failed' and last_error like 'Could not build the report:%'
  from public.report_runs where schedule_id = '00000000-0000-0000-0000-0000000f7a05';
insert into public.sec047_results select 7, 'background job', 'runs recorded', count(*) || ' runs', count(*) = 3
  from public.report_runs where business_id = :'biz' and trigger = 'scheduled';

-- Same schedule, switches given back: it sends again on its next run.
delete from public.member_permissions where business_id = :'biz' and user_id = '00000000-0000-0000-0000-0000000f7002';
update public.report_schedules set next_run_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-0000000f7a02';
update public.report_runs set period_from = period_from - 10, period_to = period_to - 10 where schedule_id = '00000000-0000-0000-0000-0000000f7a02';
set role service_role;
select public.enqueue_due_reports() as enqueued2 \gset
reset role;
insert into public.sec047_results select 7, 'background job', 'switch given back -> sent again',
  string_agg(status, ','), bool_or(status = 'sending')
  from public.report_runs where schedule_id = '00000000-0000-0000-0000-0000000f7a02';

-- Still only the background job may call it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f7001","role":"authenticated"}', false);
select sec047_t.must_fail(7, 'owner', 'call enqueue_due_reports from the browser', $q$select public.enqueue_due_reports()$q$);
reset role;
select set_config('request.jwt.claims', '', false);


-- ==================================================================================================================
-- FINDING 9 (repair round 2, follow-up to 5). Changing the people on a booked appointment needs a pay role
-- ==================================================================================================================
-- Salon: owner 9a01, Sam 9a02 (staff, linked to employee Sam), Tia 9a03 (staff, linked to employee Tia),
-- manager 9a04, staff P 9a05 (staff + view_pay), outsider 9b01. Employee Xena is not linked to any login.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000047f9a01', 'f9-owner@test.local'),
  ('00000000-0000-0000-0000-0000047f9a02', 'f9-sam@test.local'),
  ('00000000-0000-0000-0000-0000047f9a03', 'f9-tia@test.local'),
  ('00000000-0000-0000-0000-0000047f9a04', 'f9-manager@test.local'),
  ('00000000-0000-0000-0000-0000047f9a05', 'f9-paystaff@test.local'),
  ('00000000-0000-0000-0000-0000047f9b01', 'f9-outsider@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a01","role":"authenticated"}', false);
select (public.create_business('Salon', 'Services')).id as biz9 \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9b01","role":"authenticated"}', false);
select (public.create_business('Salon B', 'Services')).id as biz9b \gset
reset role;
select set_config('request.jwt.claims', '', false);
select set_config('app.f9_biz', :'biz9', false);
\set o9 '00000000-0000-0000-0000-0000047f9a01'
\set xena '00000000-0000-0000-0000-0000047f9e01'
\set sam '00000000-0000-0000-0000-0000047f9e02'
\set tia '00000000-0000-0000-0000-0000047f9e03'
insert into public.business_members (business_id, user_id, role) values
  (:'biz9', '00000000-0000-0000-0000-0000047f9a02', 'staff'),
  (:'biz9', '00000000-0000-0000-0000-0000047f9a03', 'staff'),
  (:'biz9', '00000000-0000-0000-0000-0000047f9a04', 'manager'),
  (:'biz9', '00000000-0000-0000-0000-0000047f9a05', 'staff');
insert into public.member_permissions (business_id, user_id, perms)
  values (:'biz9', '00000000-0000-0000-0000-0000047f9a05', '{"view_pay": true}');
insert into public.staff_members (id, business_id, name, user_id, created_by) values
  (:'xena', :'biz9', 'Xena', null, :'o9'),
  (:'sam', :'biz9', 'Sam', '00000000-0000-0000-0000-0000047f9a02', :'o9'),
  (:'tia', :'biz9', 'Tia', '00000000-0000-0000-0000-0000047f9a03', :'o9');

-- Books or edits one appointment in the Salon as whoever is signed in (same service, price and time every time).
create or replace function sec047_t.f9_save(p_id uuid, p_staff uuid[], p_shares numeric[] default null, p_notes text default null)
returns public.appointments language sql as $$
  select public.save_appointment(current_setting('app.f9_biz')::uuid, p_id, null, p_staff, null, 'Hair colour', 5000,
                                 '2026-12-20 10:00+08'::timestamptz, 60, p_notes, p_shares) $$;
grant execute on function sec047_t.f9_save(uuid, uuid[], numeric[], text) to authenticated;

set role authenticated;
-- Owner books for Xena (the finding's set-up) and a few more.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a01","role":"authenticated"}', false);
select (sec047_t.f9_save(null, array[:'xena']::uuid[])).id as appt_x \gset
select (sec047_t.f9_save(null, array[:'xena']::uuid[])).id as appt_mgr \gset
select (sec047_t.f9_save(null, array[:'xena']::uuid[])).id as appt_pay \gset
select (sec047_t.f9_save(null, array[:'xena']::uuid[])).id as appt_own \gset
select (sec047_t.f9_save(null, array[:'xena', :'tia']::uuid[], array[60, 40]::numeric[])).id as appt_split \gset

-- Sam (plain staff, no view_pay): the attack from the finding
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a02","role":"authenticated"}', false);
select sec047_t.check(9, 'Sam', 'set-up: no view_pay, no manager role',
  not public.has_perm(:'biz9', 'view_pay') and not public.has_business_role(:'biz9', array['owner','admin','manager']), 'perms');
select sec047_t.must_fail(9, 'Sam', 'put own name on owner''s appointment for Xena',
  format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_x', :'sam'));
select sec047_t.try(9, 'Sam', 'refused message is plain English', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_x', :'sam'),
  'refused: You do not have permission to change who does this appointment.');
select sec047_t.must_fail(9, 'Sam', 'add self to Xena''s appointment as a split',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[50, 50]::numeric[])', :'appt_x', :'xena', :'sam'));
select sec047_t.must_fail(9, 'Sam', 'add self as lead ahead of Xena',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[50, 50]::numeric[])', :'appt_x', :'sam', :'xena'));
select sec047_t.must_fail(9, 'Sam', 'take Xena off (nobody on it)', format('select sec047_t.f9_save(%L, array[]::uuid[])', :'appt_x'));
select sec047_t.must_fail(9, 'Sam', 'move shares on a split (60/40 -> 10/90)',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[10, 90]::numeric[])', :'appt_split', :'xena', :'tia'));
select sec047_t.must_fail(9, 'Sam', 'swap the lead on a split (Tia first)',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[40, 60]::numeric[])', :'appt_split', :'tia', :'xena'));
select sec047_t.must_work(9, 'Sam', 'edit notes, same people (allowed as before)',
  format('select sec047_t.f9_save(%L, array[%L]::uuid[], null, ''Bring towel'')', :'appt_x', :'xena'));
select sec047_t.must_work(9, 'Sam', 'edit notes on a split, same people and shares',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[60, 40]::numeric[], ''Note'')', :'appt_split', :'xena', :'tia'));
-- The finding's full path: try to take it, then complete it. The sale must still credit Xena.
select sec047_t.try(9, 'Sam', 'take it (refused)', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_x', :'sam'), 'refused: You do not have permission');
select sec047_t.works(9, 'Sam', 'complete owner''s appointment (allowed)', format($q$select * from public.complete_appointment(%L, 5000, 'Cash', null, null)$q$, :'appt_x'));
select sec047_t.must_fail(9, 'Sam', 'then take the credit on the new sale', format(
  'select public.set_sale_staff((select sale_id from public.appointments where id = %L), %L)', :'appt_x', :'sam'));
-- Sam's own bookings: "book it, then name who does it" while only Sam (or nobody) is on it
select (sec047_t.f9_save(null, array[:'sam']::uuid[])).id as appt_sam \gset
select (sec047_t.f9_save(null, array[]::uuid[])).id as appt_none \gset
select (sec047_t.f9_save(null, array[:'xena']::uuid[])).id as appt_sam_for_x \gset
select sec047_t.works(9, 'Sam', 'own booking with only self: add Xena as a split',
  format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[50, 50]::numeric[])', :'appt_sam', :'sam', :'xena'));
select sec047_t.must_fail(9, 'Sam', 'own booking, Xena now on it: take Xena''s share',
  format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_sam', :'sam'));
select sec047_t.works(9, 'Sam', 'own booking with nobody: name self', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_none', :'sam'));
select sec047_t.must_fail(9, 'Sam', 'own booking made for Xena: switch to self',
  format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_sam_for_x', :'sam'));
select sec047_t.must_work(9, 'Sam', 'repeating booking for self still works (new bookings unchanged)', format(
  $q$select public.book_recurring_appointments(%L, null, array[%L]::uuid[], null, 'Trim', 300, now() + interval '1 day', 30, null, null, 'week', 2)$q$, :'biz9', :'sam'));

-- Tia (plain staff) on Sam's booking where only Sam is on it: not hers, refused
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a03","role":"authenticated"}', false);
select sec047_t.must_fail(9, 'Tia', 'take Sam''s own booking', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_none', :'tia'));

-- Outsider / signed out
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9b01","role":"authenticated"}', false);
select sec047_t.must_fail(9, 'outsider', 'edit Salon appointment', format('select public.save_appointment(%L, %L, null, array[]::uuid[], null, ''X'', 1, now(), 60, null, null)', :'biz9', :'appt_mgr'));
set role anon;
select set_config('request.jwt.claims', '', false);
select sec047_t.must_fail(9, 'signed out', 'edit Salon appointment', format('select public.save_appointment(%L, %L, null, array[]::uuid[], null, ''X'', 1, now(), 60, null, null)', :'biz9', :'appt_mgr'));
set role authenticated;

-- Allowed: manager, staff with view_pay, owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a04","role":"authenticated"}', false);
select sec047_t.works(9, 'manager', 'reassign owner''s appointment to Tia', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_mgr', :'tia'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a05","role":"authenticated"}', false);
select sec047_t.works(9, 'staff P (view_pay)', 'split owner''s appointment', format('select sec047_t.f9_save(%L, array[%L, %L]::uuid[], array[70, 30]::numeric[])', :'appt_pay', :'xena', :'tia'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047f9a01","role":"authenticated"}', false);
select sec047_t.works(9, 'owner', 'reassign own booking', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_own', :'tia'));
select sec047_t.works(9, 'owner', 'fix Sam''s booking for Xena', format('select sec047_t.f9_save(%L, array[%L]::uuid[])', :'appt_sam_for_x', :'tia'));

reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.check(9, 'data', 'completed sale credits Xena, not Sam',
  (select s.staff_id = :'xena'::uuid and (select array_agg(ss.staff_id) from public.sale_staff ss where ss.sale_id = s.id) = array[:'xena']::uuid[]
     from public.appointments a join public.sales s on s.id = a.sale_id where a.id = :'appt_x'),
  (select coalesce(s.staff_id::text, 'null') from public.appointments a join public.sales s on s.id = a.sale_id where a.id = :'appt_x'));
select sec047_t.check(9, 'data', 'refused split change left 60/40',
  (select array_agg(share_percent order by share_percent desc) = array[60, 40]::numeric[] from public.appointment_staff where appointment_id = :'appt_split'), 'shares');
select sec047_t.check(9, 'data', 'Sam''s own booking ends Sam + Xena 50/50',
  (select count(*) = 2 and sum(share_percent) = 100 from public.appointment_staff where appointment_id = :'appt_sam'), 'shares');
select sec047_t.check(9, 'audit', 'manager reassign logged with old and new people',
  exists (select 1 from public.audit_log where action = 'appointment_staff_changed' and target_id = :'appt_mgr'
            and actor_id = '00000000-0000-0000-0000-0000047f9a04' and details->>'old_staff_id' = :'xena' and details->>'new_staff_id' = :'tia'), 'manager');
select sec047_t.check(9, 'audit', 'staff P split logged',
  exists (select 1 from public.audit_log where action = 'appointment_staff_changed' and target_id = :'appt_pay'
            and actor_id = '00000000-0000-0000-0000-0000047f9a05' and jsonb_array_length(details->'new_split') = 2), 'staff P');
select sec047_t.check(9, 'audit', 'owner fixing Sam''s booking logged',
  exists (select 1 from public.audit_log where action = 'appointment_staff_changed' and target_id = :'appt_sam_for_x' and actor_id = :'o9'), 'owner');
select sec047_t.check(9, 'audit', 'changes to one''s own booking are not logged',
  not exists (select 1 from public.audit_log where action = 'appointment_staff_changed' and target_id in (:'appt_own', :'appt_sam', :'appt_none')), 'own');
select sec047_t.check(9, 'audit', 'refused attempts left nothing in the log (3 real changes)',
  (select count(*) = 3 from public.audit_log where action = 'appointment_staff_changed' and business_id = :'biz9'),
  (select count(*)::text || ' entries' from public.audit_log where action = 'appointment_staff_changed' and business_id = :'biz9'));


-- ==================================================================================================================
-- FINDING 10 (repair round 2, follow-up to 1). A removed or demoted admin's invite links stop working
-- ==================================================================================================================
-- Owner aa01, admin aa02 (removed later), joiner aa03, joiner aa04, admin2 aa05 (demoted later), joiner aa06.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000047faa01', 'f10-owner@test.local'),
  ('00000000-0000-0000-0000-0000047faa02', 'f10-admin@test.local'),
  ('00000000-0000-0000-0000-0000047faa03', 'f10-joiner1@test.local'),
  ('00000000-0000-0000-0000-0000047faa04', 'f10-joiner2@test.local'),
  ('00000000-0000-0000-0000-0000047faa05', 'f10-admin2@test.local'),
  ('00000000-0000-0000-0000-0000047faa06', 'f10-joiner3@test.local')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa01","role":"authenticated"}', false);
select (public.create_business('Biz A10', 'Retail')).id as biz10 \gset
select public.create_business_invite(:'biz10', 'admin', null, 'f10-admin@test.local', 'adm', 7)->>'token' as t_adm \gset
select public.create_business_invite(:'biz10', 'admin', null, 'f10-admin2@test.local', 'adm2', 7)->>'token' as t_adm2 \gset
select public.create_business_invite(:'biz10', 'staff', null, null, 'owner-open', 7)->>'token' as t_owner \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa02","role":"authenticated"}', false);
select sec047_t.works(10, 'admin', 'accept admin invite', format('select public.accept_business_invite(%L)', :'t_adm'));
select public.create_business_invite(:'biz10', 'manager', null, null, 'spare', 30)->>'token' as t_spare \gset
select public.create_business_invite(:'biz10', 'staff', null, null, 'spare-staff', 30)->>'token' as t_spare2 \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa05","role":"authenticated"}', false);
select sec047_t.works(10, 'admin2', 'accept admin invite', format('select public.accept_business_invite(%L)', :'t_adm2'));
select public.create_business_invite(:'biz10', 'manager', null, null, 'demoted-spare', 30)->>'token' as t_dem \gset

-- Owner removes the admin and demotes admin2
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa01","role":"authenticated"}', false);
select sec047_t.works(10, 'owner', 'remove the admin', format('select public.remove_business_member(%L, %L)', :'biz10', '00000000-0000-0000-0000-0000047faa02'));
select sec047_t.works(10, 'owner', 'demote admin2 to staff', format('select public.set_member_role(%L, %L, ''staff'')', :'biz10', '00000000-0000-0000-0000-0000047faa05'));

-- The attack from the finding: the removed admin rejoins with their own spare link
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa02","role":"authenticated"}', false);
select sec047_t.must_fail(10, 'removed admin', 'rejoin as manager with own spare link', format('select public.accept_business_invite(%L)', :'t_spare'));
select sec047_t.try(10, 'removed admin', 'refused message is plain English', format('select public.accept_business_invite(%L)', :'t_spare'),
  'refused: This invite does not work.');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa03","role":"authenticated"}', false);
select sec047_t.must_fail(10, 'joiner 1', 'use removed admin''s staff link', format('select public.accept_business_invite(%L)', :'t_spare2'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa04","role":"authenticated"}', false);
select sec047_t.must_fail(10, 'joiner 2', 'use demoted admin''s link', format('select public.accept_business_invite(%L)', :'t_dem'));

reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.check(10, 'data', 'removed admin is not a member',
  not exists (select 1 from public.business_members where business_id = :'biz10' and user_id = '00000000-0000-0000-0000-0000047faa02'), 'member row');
select sec047_t.check(10, 'data', 'removed admin''s open links switched off',
  (select bool_and(revoked_at is not null and accepted_at is null) from public.business_invites where business_id = :'biz10' and label in ('spare', 'spare-staff')), 'revoked');
select sec047_t.check(10, 'data', 'demoted admin''s open link switched off',
  (select revoked_at is not null from public.business_invites where business_id = :'biz10' and label = 'demoted-spare'), 'revoked');
select sec047_t.check(10, 'data', 'owner''s own open link untouched',
  (select revoked_at is null and accepted_at is null from public.business_invites where business_id = :'biz10' and label = 'owner-open'), 'owner link');
select sec047_t.check(10, 'data', 'accepted links keep their history (not revoked)',
  (select bool_and(revoked_at is null and accepted_at is not null) from public.business_invites where business_id = :'biz10' and label in ('adm', 'adm2')), 'accepted');

-- Backstop: a link made while admin, then the role lowered some other way (not through set_member_role)
update public.business_members set role = 'admin' where business_id = :'biz10' and user_id = '00000000-0000-0000-0000-0000047faa05';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa05","role":"authenticated"}', false);
select public.create_business_invite(:'biz10', 'staff', null, null, 'backstop', 30)->>'token' as t_back \gset
select public.create_business_invite(:'biz10', 'staff', null, null, 'admin-ok', 30)->>'token' as t_ok \gset
reset role;
update public.business_members set role = 'manager' where business_id = :'biz10' and user_id = '00000000-0000-0000-0000-0000047faa05';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa04","role":"authenticated"}', false);
select sec047_t.must_fail(10, 'joiner 2', 'link from someone no longer admin (backstop in accept)', format('select public.accept_business_invite(%L)', :'t_back'));
-- Legit: links from the owner and from a current admin still work
select sec047_t.works(10, 'joiner 2', 'accept owner''s link', format('select public.accept_business_invite(%L)', :'t_owner'));
reset role;
update public.business_members set role = 'admin' where business_id = :'biz10' and user_id = '00000000-0000-0000-0000-0000047faa05';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa06","role":"authenticated"}', false);
select sec047_t.works(10, 'joiner 3', 'accept current admin''s link', format('select public.accept_business_invite(%L)', :'t_ok'));
-- Ordinary role changes keep working
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000047faa01","role":"authenticated"}', false);
select sec047_t.works(10, 'owner', 'change joiner 3 staff -> manager', format('select public.set_member_role(%L, %L, ''manager'')', :'biz10', '00000000-0000-0000-0000-0000047faa06'));
reset role;
select set_config('request.jwt.claims', '', false);
select sec047_t.check(10, 'data', 'joiners landed with the invited role',
  (select string_agg(role, ',' order by user_id) = 'staff,manager' from public.business_members
    where business_id = :'biz10' and user_id in ('00000000-0000-0000-0000-0000047faa04', '00000000-0000-0000-0000-0000047faa06')),
  (select string_agg(role, ',' order by user_id) from public.business_members
    where business_id = :'biz10' and user_id in ('00000000-0000-0000-0000-0000047faa04', '00000000-0000-0000-0000-0000047faa06')));


-- ==================================================================================================================
-- Results
-- ==================================================================================================================
select finding, count(*) as checks, count(*) filter (where pass) as passed from public.sec047_results group by finding order by finding;
select count(*) as checks, count(*) filter (where not pass) as failures_MUST_BE_0 from public.sec047_results;
select finding, who, target, outcome as failed_MUST_BE_none from public.sec047_results where not pass order by finding, who, target;
