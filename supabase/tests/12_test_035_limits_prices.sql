-- Tests for migration 035 (upper limits, price lock). Run on the scratch database AFTER 11_attack_tests.sql
-- (it reuses shop A). NEVER on the live project. Each check raises an error when it fails; "ok:" notices mark passes.
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);
select id as biz from public.businesses where name = 'AMARK Shop A' \gset

drop schema if exists t035 cascade;
create schema t035;
grant usage on schema t035 to authenticated;
-- Runs q and rolls it back. want = 'ok', or a text the error message must contain.
create function t035.check(label text, q text, want text) returns void language plpgsql as $$
declare msg text;
begin
  begin
    execute q;
    raise exception using errcode = 'P0001', message = 'T035_OK';
  exception when others then msg := sqlerrm; end;
  if want = 'ok' and msg <> 'T035_OK' then raise exception 'FAIL %: expected success, got "%"', label, msg; end if;
  if want <> 'ok' and (msg = 'T035_OK' or position(want in msg) = 0) then raise exception 'FAIL %: expected "%", got "%"', label, want, msg; end if;
  raise notice 'ok: %', label;
end $$;
grant execute on function t035.check(text, text, text) to authenticated;
create function t035.sale(qty text, price text, disc text, product text default '00000000-0000-0000-0000-0000000a0001') returns text language sql as $$
  select format($q$select public.create_sale(%L, null, current_date, 'Cash', 0, %s, null, %L::jsonb)$q$, current_setting('t035.biz'), disc,
    case when product = 'custom' then format('[{"name":"Odd job","quantity":%s,"unit_price":%s}]', qty, price)
         else format('[{"product_id":"%s","quantity":%s,"unit_price":%s}]', product, qty, price) end) $$;
grant execute on function t035.sale(text, text, text, text) to authenticated;
select set_config('t035.biz', :'biz', false);

-- People: A's owner (a001), an admin and a manager; staff a002 is already there with "record sales".
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000a003', 'a-admin@test.local'), ('00000000-0000-0000-0000-00000000a004', 'a-manager@test.local')
on conflict do nothing;
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000a003', 'admin'), (:'biz', '00000000-0000-0000-0000-00000000a004', 'manager')
on conflict do nothing;
-- Services: a flat-priced haircut (₱300) and an hourly massage (₱500 an hour). Appointments booked by the owner.
insert into public.products (id, business_id, item_type, name, unit, selling_price, created_by) values
  ('00000000-0000-0000-0000-0000000a0002', :'biz', 'service', 'AMARK Haircut', 'service', 300, '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000a0003', :'biz', 'service', 'AMARK Massage', 'hour', 500, '00000000-0000-0000-0000-00000000a001')
on conflict (id) do nothing;
\set owner '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}'
\set admin '{"sub":"00000000-0000-0000-0000-00000000a003","role":"authenticated"}'
\set manager '{"sub":"00000000-0000-0000-0000-00000000a004","role":"authenticated"}'
\set staff '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}'
\set appt_args '00000000-0000-0000-0000-0000000a0003'', ''Massage'', null, now() + interval ''2 days'', 90, null'

set role authenticated;
-- ===== Limits (as the owner, who may change prices) =====
select set_config('request.jwt.claims', :'owner', false);
select t035.check('quantity 1,000,000 accepted', t035.sale('1000000', '50', '0'), 'ok');
select t035.check('quantity 1,000,001 refused', t035.sale('1000001', '50', '0'), 'quantity can be at most 1,000,000');
select t035.check('quantity 999,999,999 refused', t035.sale('999999999', '50', '0'), 'can be at most');
select t035.check('price 100,000,000 accepted', t035.sale('1', '100000000', '0', 'custom'), 'ok');
select t035.check('price 100,000,000.01 refused', t035.sale('1', '100000000.01', '0', 'custom'), 'amount can be at most');
select t035.check('sale total over 100M refused', t035.sale('3', '50000000', '0', 'custom'), 'amount can be at most');
select t035.check('decimal quantity still allowed (D-10)', t035.sale('0.036', '136.25', '0', 'custom'), 'ok');
select t035.check('expense 100,000,000.01 refused', format($q$insert into public.expenses (business_id, description, amount, created_by) values (%L, 'big', 100000000.01, auth.uid())$q$, :'biz'), 'amount can be at most');
select t035.check('expense 99,999,999 accepted', format($q$insert into public.expenses (business_id, description, amount, created_by) values (%L, 'big', 99999999, auth.uid())$q$, :'biz'), 'ok');
select t035.check('stock in 1,000,001 refused', format($q$select public.record_stock_movement(%L, '00000000-0000-0000-0000-0000000a0001', 'stock_in', 1000001, 10, null, null, current_date)$q$, :'biz'), 'quantity can be at most');
select t035.check('purchase quantity 2,000,000 refused', format($q$select public.create_purchase(%L, null, current_date, null, 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000a0001","quantity":2000000,"unit_cost":1}]')$q$, :'biz'), 'quantity can be at most');
select t035.check('product price 200M refused', format($q$update public.products set selling_price = 200000000 where id = '00000000-0000-0000-0000-0000000a0001'$q$), 'amount can be at most');
-- Direct table writes with no read rules in the way (the database owner), so each update really reaches its row.
reset role;
select t035.check('project budget 500M refused', $q$update public.projects set budget = 500000000 where id = '00000000-0000-0000-0000-0000000ab001'$q$, 'amount can be at most');
select t035.check('appointment price 150M refused', $q$update public.appointments set price = 150000000 where id = '00000000-0000-0000-0000-0000000a9001'$q$, 'amount can be at most');
select t035.check('sale payment 100,000,001 refused', format($q$insert into public.sale_payments (business_id, sale_id, amount, created_by) select business_id, id, 100000001, created_by from public.sales where business_id = %L limit 1$q$, :'biz'), 'amount can be at most');
set role authenticated;

-- ===== Price at the till =====
select t035.check('owner sells rice (₱50) at ₱40', t035.sale('1', '40', '0'), 'ok');
select set_config('request.jwt.claims', :'admin', false);
select t035.check('admin sells rice at ₱40', t035.sale('1', '40', '0'), 'ok');
select set_config('request.jwt.claims', :'manager', false);
select t035.check('manager sells rice at ₱40 refused', t035.sale('1', '40', '0'), 'Only the owner or an admin can change prices. The price of AMARK Rice is ₱50.00');
select t035.check('manager sells rice at saved ₱50', t035.sale('2', '50', '0'), 'ok');
select t035.check('manager gives a ₱10 discount (discounts stay open)', t035.sale('1', '50', '10'), 'ok');
select t035.check('manager sells a custom item at any price', t035.sale('1', '12.34', '0', 'custom'), 'ok');
select set_config('request.jwt.claims', :'staff', false);
select t035.check('staff sells rice at ₱0.01 refused (attack test 7)', t035.sale('1', '0.01', '0'), 'Only the owner or an admin can change prices');
select t035.check('staff sells rice at saved ₱50', t035.sale('1', '50', '0'), 'ok');

-- ===== Saved prices =====
select set_config('request.jwt.claims', :'manager', false);
select t035.check('manager changes saved price refused', $q$update public.products set selling_price = 45 where id = '00000000-0000-0000-0000-0000000a0001'$q$, 'Only the owner or an admin can change a saved price');
select t035.check('manager renames product (price untouched)', $q$update public.products set name = 'AMARK Rice 25kg' where id = '00000000-0000-0000-0000-0000000a0001'$q$, 'ok');
select set_config('request.jwt.claims', :'admin', false);
select t035.check('admin changes saved price', $q$update public.products set selling_price = 45 where id = '00000000-0000-0000-0000-0000000a0001'$q$, 'ok');

-- ===== Appointments =====
select set_config('request.jwt.claims', :'manager', false);
select t035.check('manager books hourly massage 90 min at ₱750', format($q$select public.save_appointment(%L, null, null, null, '%s, 750, now() + interval '2 days', 90, null)$q$, :'biz', '00000000-0000-0000-0000-0000000a0003'', ''Massage'''), 'ok');
select t035.check('manager books massage 90 min at ₱600 refused', format($q$select public.save_appointment(%L, null, null, null, '%s, 600, now() + interval '2 days', 90, null)$q$, :'biz', '00000000-0000-0000-0000-0000000a0003'', ''Massage'''), 'The price of this service is ₱750.00');
select t035.check('manager books with no price (filled in by the database)', format($q$select public.save_appointment(%L, null, null, null, '%s, null, now() + interval '2 days', 90, null)$q$, :'biz', '00000000-0000-0000-0000-0000000a0003'', ''Massage'''), 'ok');
select t035.check('manager books a custom service at any price', format($q$select public.save_appointment(%L, null, null, null, null, 'House call', 999, now() + interval '2 days', 60, null)$q$, :'biz'), 'ok');
reset role;
select set_config('request.jwt.claims', '', false);
-- An owner-booked haircut at a special ₱250, and an owner-booked hourly massage at the normal ₱750.
insert into public.appointments (id, business_id, product_id, service_name, price, starts_at, duration_minutes, created_by) values
  ('00000000-0000-0000-0000-0000000a9002', :'biz', '00000000-0000-0000-0000-0000000a0002', 'AMARK Haircut', 250, now() + interval '3 days', 30, '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000a9003', :'biz', '00000000-0000-0000-0000-0000000a0003', 'AMARK Massage', 750, now() + interval '3 days', 90, '00000000-0000-0000-0000-00000000a001')
on conflict (id) do nothing;
set role authenticated;
select set_config('request.jwt.claims', :'manager', false);
-- Direct updates are blocked by the table's own rules, so these go through save_appointment like the app does.
select t035.check('manager changes appointment price refused', format($q$select public.save_appointment(%L, '00000000-0000-0000-0000-0000000a9002', null, null, '00000000-0000-0000-0000-0000000a0002', 'AMARK Haircut', 200, now() + interval '3 days', 30, null)$q$, :'biz'), 'Only the owner or an admin can change prices');
select t035.check('manager moves the owner''s special-price haircut (price kept)', format($q$select public.save_appointment(%L, '00000000-0000-0000-0000-0000000a9002', null, null, '00000000-0000-0000-0000-0000000a0002', 'AMARK Haircut', 250, now() + interval '4 days', 45, null)$q$, :'biz'), 'ok');
select t035.check('manager lengthens the hourly massage at the new rate x length (₱1,000)', format($q$select public.save_appointment(%L, '00000000-0000-0000-0000-0000000a9003', null, null, '00000000-0000-0000-0000-0000000a0003', 'AMARK Massage', 1000, now() + interval '3 days', 120, null)$q$, :'biz'), 'ok');
select t035.check('manager completes at a different price refused', $q$select public.complete_appointment('00000000-0000-0000-0000-0000000a9002', 0, 'Cash', current_date, 200)$q$, 'Only the owner or an admin can change the price');
select t035.check('manager completes special-price haircut at its ₱250', $q$select public.complete_appointment('00000000-0000-0000-0000-0000000a9002', 0, 'Cash', current_date, null)$q$, 'ok');
select t035.check('manager completes hourly massage (sale line ₱750, not the ₱500 rate)', $q$select public.complete_appointment('00000000-0000-0000-0000-0000000a9003', 750, 'Cash', current_date, null)$q$, 'ok');
select set_config('request.jwt.claims', :'owner', false);
select t035.check('owner completes at a different price', $q$select public.complete_appointment('00000000-0000-0000-0000-0000000a9002', 0, 'Cash', current_date, 200)$q$, 'ok');

-- ===== No signed-in user (SQL editor, scheduled jobs) is not checked =====
reset role;
select set_config('request.jwt.claims', '', false);
select t035.check('SQL editor changes a saved price', $q$update public.products set selling_price = 55 where id = '00000000-0000-0000-0000-0000000a0001'$q$, 'ok');

\echo 'all 035 checks passed'
