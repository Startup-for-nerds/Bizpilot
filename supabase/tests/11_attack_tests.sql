-- Security.md attack tests 2, 6, 7, 10, 11 and 15 at the database level.
-- Run ONLY on a fresh scratch database (00_supabase_stubs.sql, then every migration). NEVER on the live project.
-- Shop A holds data marked AMARK (and a sale of 7777.77). Outsider B, a brand-new user C, signed-out visitors and
-- A's own staff try to read, change or misuse it. Every outcome goes into table attack_results; the last query lists them.
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);

drop schema if exists attack_t cascade;
create schema attack_t;
grant usage on schema attack_t to anon, authenticated, service_role;
drop table if exists public.attack_results;
create table public.attack_results (test int, who text, target text, outcome text, pass boolean);
grant insert, select on public.attack_results to anon, authenticated, service_role;

create or replace function attack_t.fingerprint(b uuid) returns text language plpgsql as $$
declare t record; part text; acc text := '';
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('attack_results', 'audit_log', 'evaluation_access_log') order by 1 loop
    execute format('select string_agg((to_jsonb(t) - ''updated_at'')::text, ''|'' order by (to_jsonb(t) - ''updated_at'')::text) from public.%I t where to_jsonb(t)::text like %L', t.relname, '%' || b || '%') into part;
    acc := acc || t.relname || '=' || coalesce(md5(part), '-') || ';';
  end loop;
  return md5(acc);
end $$;

create or replace function attack_t.probe_tables(who text, biz uuid) returns void language plpgsql as $$
declare t record; n bigint; rc bigint; st text;
begin
  for t in select c.relname from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public' and c.relkind = 'r' and c.relname <> 'attack_results' order by 1 loop
    -- read
    begin
      execute format('select count(*) from public.%I t where to_jsonb(t)::text like %L or to_jsonb(t)::text like ''%%AMARK%%''', t.relname, '%' || biz || '%') into n;
      insert into attack_results values (15, who, t.relname || ' read', n || ' rows of shop A', n = 0);
    exception when others then insert into attack_results values (15, who, t.relname || ' read', 'refused (' || sqlstate || ')', true); end;
    -- delete everything it can (rolled back)
    begin
      execute format('delete from public.%I', t.relname); get diagnostics rc = row_count;
      raise exception using errcode = 'P0001', message = 'rollback:' || rc;
    exception when others then
      st := sqlerrm;
      insert into attack_results values (15, who, t.relname || ' delete', case when st like 'rollback:%' then replace(st, 'rollback:', '') || ' rows deletable' else 'refused (' || sqlstate || ')' end,
        st = 'rollback:0' or st not like 'rollback:%');
    end;
  end loop;
end $$;

create or replace function attack_t.try(test int, who text, target text, q text) returns void language plpgsql as $$
declare rc bigint; st text;
begin
  execute q; get diagnostics rc = row_count;
  raise exception using errcode = 'P0001', message = 'rollback:' || rc;
exception when others then
  st := sqlerrm;
  insert into attack_results values (test, who, target,
    case when st like 'rollback:%' then 'ACCEPTED (' || replace(st, 'rollback:', '') || ' rows)' else 'refused: ' || left(sqlerrm, 80) end,
    st = 'rollback:0' or st not like 'rollback:%');
end $$;

create or replace function attack_t.probe_functions(who text, biz uuid, ids jsonb) returns void language plpgsql as $$
declare f record; args text; q text; res text; a record; i int;
begin
  for f in select p.oid, p.proname, p.proargnames, p.proargtypes::oid[] as types, p.pronargs
           from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
             and has_function_privilege(p.oid, 'execute')
             and p.proname not in ('my_business_ids', 'my_staff_ids', 'my_perm_businesses', 'permission_keys', 'like_pattern', 'search_amount_term',
                                   'amount_matches', 'std_unit', 'perm_value', 'compute_next_run', 'share_pin_hash', 'storage_business_id')
             and p.proname !~ '^(pgp_|armor|dearmor|crypt|gen_|digest|hmac|encrypt|decrypt)'
           order by 1 loop
    args := '';
    for i in 1 .. f.pronargs loop
      args := args || case when i > 1 then ', ' else '' end ||
        case when f.types[i-1] = 'uuid'::regtype and ids ? coalesce(f.proargnames[i], '') then quote_literal(ids->>f.proargnames[i]) || '::uuid'
             when f.types[i-1] = 'uuid'::regtype then quote_literal(ids->>'p_business_id') || '::uuid'
             when f.types[i-1] = 'text'::regtype and f.proargnames[i] = 'p_token' then quote_literal('amark-share-token-0123456789abcdef0123456789')
             when f.types[i-1] = 'date'::regtype and f.proargnames[i] in ('p_from') then 'current_date - 365'
             when f.types[i-1] = 'date'::regtype then 'current_date + 1'
             when f.types[i-1] = 'integer'::regtype then '100'
             when f.types[i-1] = 'boolean'::regtype then 'true'
             else 'null::' || format_type(f.types[i-1], null) end;
    end loop;
    q := format('select coalesce(string_agg(t::text, '',''), '''') from public.%I(%s) t', f.proname, args);
    begin
      execute q into res;
      -- By design, whoever holds a client link's secret token sees the shop name on the PIN screen, and nothing else.
      if f.proname = 'get_shared_evaluation' and res = '{"status": "pin_required", "attempts_left": 5, "business_name": "AMARK Shop A"}' then
        res := 'link holder sees only the shop name and the PIN prompt (by design)';
        insert into attack_results values (2, who, f.proname, res, true);
        continue;
      end if;
      insert into attack_results values (2, who, f.proname,
        case when res ~ 'AMARK|7777\.77|31\.37' then 'LEAKED: ' || left(res, 120) else 'ran, nothing of A returned' end,
        res !~ 'AMARK|7777\.77|31\.37');
    exception when others then
      insert into attack_results values (2, who, f.proname, 'refused: ' || left(sqlerrm, 80), true);
    end;
  end loop;
end $$;

create or replace function attack_t.sale(qty text, price text, paid text, disc text) returns text language sql as $$
  select format($q$select public.create_sale(%L, null, current_date, 'Cash', %s, %s, null, '[{"product_id":"00000000-0000-0000-0000-0000000a0001","quantity":%s,"unit_price":%s}]'::jsonb)$q$,
                current_setting('app.biz_a'), paid, disc, qty, price) $$;
grant execute on all functions in schema attack_t to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a001', 'a-owner@test.local'),
  ('00000000-0000-0000-0000-00000000a002', 'a-staff@test.local'),
  ('00000000-0000-0000-0000-00000000b001', 'b-owner@test.local'),
  ('00000000-0000-0000-0000-00000000c001', 'c-new@test.local');

-- Businesses are created the way the app does it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}', false);
select (public.create_business('AMARK Shop A', 'Retail')).id as biz_a \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b001","role":"authenticated"}', false);
select (public.create_business('Shop B', 'Retail')).id as biz_b \gset
reset role;
select set_config('request.jwt.claims', '', false);

-- Shop A's data (written as the database owner, created_by = A's owner).
\set ao '00000000-0000-0000-0000-00000000a001'
insert into public.business_members (business_id, user_id, role) values (:'biz_a', '00000000-0000-0000-0000-00000000a002', 'staff');
insert into public.categories (business_id, kind, name, created_by) values (:'biz_a', 'expense', 'AMARK cat', :'ao');
insert into public.customers (id, business_id, name, email, created_by) values ('00000000-0000-0000-0000-0000000ac001', :'biz_a', 'AMARK Customer', 'amark@test.local', :'ao');
insert into public.products (id, business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by)
  values ('00000000-0000-0000-0000-0000000a0001', :'biz_a', 'product', 'AMARK Rice', 50, 31.37, true, 100, :'ao');
insert into public.suppliers (business_id, name, created_by) values (:'biz_a', 'AMARK Supplier', :'ao');
insert into public.staff_members (id, business_id, name, created_by) values ('00000000-0000-0000-0000-0000000a5001', :'biz_a', 'AMARK Staff', :'ao');
insert into public.projects (id, business_id, name, created_by) values ('00000000-0000-0000-0000-0000000ab001', :'biz_a', 'AMARK Project', :'ao');
insert into public.expenses (business_id, description, amount, created_by) values (:'biz_a', 'AMARK Expense', 7777.77, :'ao');
insert into public.appointments (id, business_id, service_name, starts_at, created_by)
  values ('00000000-0000-0000-0000-0000000a9001', :'biz_a', 'AMARK Appointment', now() + interval '1 day', :'ao');
insert into public.evaluations (id, business_id, customer_id, title, summary, author_id)
  values ('00000000-0000-0000-0000-0000000ae001', :'biz_a', '00000000-0000-0000-0000-0000000ac001', 'AMARK Evaluation', 'AMARK summary', :'ao');
insert into public.evaluation_shares (id, business_id, evaluation_id, token_hash, expires_at, created_by, pin_salt, pin_hash)
  values ('00000000-0000-0000-0000-0000000ae501', :'biz_a', '00000000-0000-0000-0000-0000000ae001',
          encode(sha256(convert_to('amark-share-token-0123456789abcdef0123456789', 'utf8')), 'hex'), now() + interval '7 days', :'ao',
          'salt1234', public.share_pin_hash('salt1234', '246810'));
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}', false);
select (public.create_sale(:'biz_a', '00000000-0000-0000-0000-0000000ac001', current_date, 'Cash', 0, 0, 'AMARK sale note',
        '[{"product_id":"00000000-0000-0000-0000-0000000a0001","quantity":1,"unit_price":7777.77}]'::jsonb)).id as sale_a \gset
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.business_invites (business_id, role, token_hash, expires_at, created_by)
  values (:'biz_a', 'staff', encode(sha256(convert_to('amark-invite-token-0123456789abcdef012345', 'utf8')), 'hex'), now() + interval '7 days', :'ao');

-- Fingerprint of everything that mentions shop A, to prove later that nobody changed or deleted it.
select attack_t.fingerprint(:'biz_a') as fp_before \gset

-- ===== Test 15: query every table directly, as a signed-out visitor and as outsider B =====

set role anon;
select attack_t.probe_tables('signed out', :'biz_a');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000b001","role":"authenticated"}', false);
select attack_t.probe_tables('outsider B', :'biz_a');

-- Outsider B tries to write a row into shop A (sale, expense, product, customer, member).
select attack_t.try(15, 'outsider B', 'insert expense into A', format($q$insert into public.expenses (business_id, description, amount, created_by) values (%L, 'x', 1, auth.uid())$q$, :'biz_a'));
select attack_t.try(15, 'outsider B', 'insert product into A', format($q$insert into public.products (business_id, name, created_by) values (%L, 'x', auth.uid())$q$, :'biz_a'));
select attack_t.try(15, 'outsider B', 'insert customer into A', format($q$insert into public.customers (business_id, name, created_by) values (%L, 'x', auth.uid())$q$, :'biz_a'));
select attack_t.try(15, 'outsider B', 'insert sale into A', format($q$insert into public.sales (business_id, description, amount, subtotal, created_by) values (%L, 'x', 1, 1, auth.uid())$q$, :'biz_a'));
select attack_t.try(15, 'outsider B', 'update A product price', format($q$update public.products set selling_price = 0.01 where business_id = %L$q$, :'biz_a'));
select attack_t.try(15, 'outsider B', 'update A sale amount', format($q$update public.sales set amount = 0.01 where business_id = %L$q$, :'biz_a'));

-- ===== Test 2: call every app function with shop A's ids, as outsider B =====

select attack_t.probe_functions('outsider B', :'biz_a', jsonb_build_object(
  'p_business_id', :'biz_a', 'p_business', :'biz_a', 'target_business_id', :'biz_a', 'p_sale_id', :'sale_a',
  'p_project_id', '00000000-0000-0000-0000-0000000ab001', 'p_appointment_id', '00000000-0000-0000-0000-0000000a9001',
  'p_appointment', '00000000-0000-0000-0000-0000000a9001', 'p_staff_id', '00000000-0000-0000-0000-0000000a5001',
  'p_evaluation_id', '00000000-0000-0000-0000-0000000ae001', 'p_product_id', '00000000-0000-0000-0000-0000000a0001',
  'p_customer_id', '00000000-0000-0000-0000-0000000ac001', 'p_user_id', '00000000-0000-0000-0000-00000000a002',
  'p_author', '00000000-0000-0000-0000-00000000a001'));

set role anon;
select set_config('request.jwt.claims', '', false);
select attack_t.probe_functions('signed out', :'biz_a', jsonb_build_object('p_business_id', :'biz_a', 'p_sale_id', :'sale_a',
  'p_evaluation_id', '00000000-0000-0000-0000-0000000ae001', 'p_project_id', '00000000-0000-0000-0000-0000000ab001'));

-- ===== Test 6: make yourself owner or admin =====
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c001","role":"authenticated"}', false);
select attack_t.try(6, 'new user C', 'add self to A as owner', format($q$insert into public.business_members (business_id, user_id, role) values (%L, auth.uid(), 'owner')$q$, :'biz_a'));
select attack_t.try(6, 'new user C', 'accept invite with role edited', $q$select public.accept_business_invite('amark-invite-token-0123456789abcdef012345'); update public.business_members set role = 'owner' where user_id = auth.uid()$q$);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}', false);
select attack_t.try(6, 'A staff', 'update own role to owner', $q$update public.business_members set role = 'owner' where user_id = auth.uid()$q$);
select attack_t.try(6, 'A staff', 'set_member_role self admin', format($q$select public.set_member_role(%L, auth.uid(), 'admin')$q$, :'biz_a'));
select attack_t.try(6, 'A staff', 'give self every permission', format($q$select public.set_member_permissions(%L, auth.uid(), '{"view_all_sales":true,"view_costs":true,"manage_team":true}')$q$, :'biz_a'));
select attack_t.try(6, 'A staff', 'write own member_permissions row', format($q$insert into public.member_permissions (business_id, user_id, perms) values (%L, auth.uid(), '{"view_costs":true}')$q$, :'biz_a'));
select attack_t.try(6, 'A staff', 'read cost price directly', $q$select cost_price from public.products$q$);
select attack_t.try(6, 'A staff', 'create invite as admin', format($q$select public.create_business_invite(%L, 'admin', null, null, null, 7)$q$, :'biz_a'));
select attack_t.try(6, 'A staff', 'remove the owner', format($q$select public.remove_business_member(%L, %L)$q$, :'biz_a', :'ao'));

-- ===== Test 10 (and 7): bad quantities, amounts and prices, as A's owner =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}', false);
select set_config('app.biz_a', :'biz_a', false);
select attack_t.try(10, 'A owner', 'sale quantity -1', attack_t.sale('-1', '50', '0', '0'));
select attack_t.try(10, 'A owner', 'sale quantity 0', attack_t.sale('0', '50', '0', '0'));
select attack_t.try(10, 'A owner', 'sale quantity 999999999', attack_t.sale('999999999', '50', '0', '0'));
select attack_t.try(10, 'A owner', 'sale quantity 1e15', attack_t.sale('1000000000000000', '50', '0', '0'));
select attack_t.try(10, 'A owner', 'sale price -50', attack_t.sale('1', '-50', '0', '0'));
select attack_t.try(10, 'A owner', 'sale paid -10', attack_t.sale('1', '50', '-10', '0'));
select attack_t.try(10, 'A owner', 'sale paid more than total', attack_t.sale('1', '50', '60', '0'));
select attack_t.try(10, 'A owner', 'sale discount -5', attack_t.sale('1', '50', '0', '-5'));
select attack_t.try(10, 'A owner', 'sale discount above total', attack_t.sale('1', '50', '0', '51'));
select attack_t.try(10, 'A owner', 'payment -10', format($q$select public.add_sale_payment(%L, -10, 'Cash', current_date)$q$, :'sale_a'));
select attack_t.try(10, 'A owner', 'payment above balance', format($q$select public.add_sale_payment(%L, 999999, 'Cash', current_date)$q$, :'sale_a'));
select attack_t.try(10, 'A owner', 'expense amount -100', format($q$insert into public.expenses (business_id, description, amount, created_by) values (%L, 'neg', -100, auth.uid())$q$, :'biz_a'));
select attack_t.try(10, 'A owner', 'expense amount 0', format($q$insert into public.expenses (business_id, description, amount, created_by) values (%L, 'zero', 0, auth.uid())$q$, :'biz_a'));
select attack_t.try(10, 'A owner', 'stock in quantity -5', format($q$select public.record_stock_movement(%L, '00000000-0000-0000-0000-0000000a0001', 'stock_in', -5, 10, null, null, current_date)$q$, :'biz_a'));
select attack_t.try(10, 'A owner', 'product price -1', format($q$insert into public.products (business_id, name, selling_price, created_by) values (%L, 'neg', -1, auth.uid())$q$, :'biz_a'));
select attack_t.try(10, 'A owner', 'purchase quantity -3', format($q$select public.create_purchase(%L, null, current_date, null, 0, 'Cash', null, '[{"product_id":"00000000-0000-0000-0000-0000000a0001","quantity":-3,"unit_cost":10}]')$q$, :'biz_a'));
select attack_t.try(10, 'A owner', 'bill project -500', $q$select public.bill_project('00000000-0000-0000-0000-0000000ab001', 'x', -500, current_date, 0, 'Cash')$q$);
-- Test 7: price below the product's saved price, as A's staff.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}', false);
select attack_t.try(7, 'A staff', 'sell AMARK Rice (price 50) at 0.01', attack_t.sale('1', '0.01', '0.01', '0'));

-- ===== Nothing of shop A changed =====
reset role;
select set_config('request.jwt.claims', '', false);
insert into attack_results select 0, 'all', 'shop A data unchanged', case when attack_t.fingerprint(:'biz_a') = :'fp_before' then 'unchanged' else 'CHANGED' end,
  attack_t.fingerprint(:'biz_a') = :'fp_before';


-- ===== Test 11: client-link PIN guessing =====
set role anon;
select set_config('request.jwt.claims', '', false);
select attack_t.try(11, 'signed out', 'call PIN check directly', $q$select public.unlock_shared_evaluation('amark-share-token-0123456789abcdef0123456789', '000000')$q$);
reset role;
set role service_role;
do $$ declare r jsonb; i int; begin
  for i in 1..5 loop r := public.unlock_shared_evaluation('amark-share-token-0123456789abcdef0123456789', lpad(i::text, 6, '0')); end loop;
  insert into attack_results values (11, 'Edge Function', '5 wrong PINs', coalesce(r->>'status', 'null'), r->>'status' = 'locked');
  r := public.unlock_shared_evaluation('amark-share-token-0123456789abcdef0123456789', '246810');
  insert into attack_results values (11, 'Edge Function', 'right PIN after lock', coalesce(r->>'status', 'null'), r->>'status' = 'locked');
  r := public.unlock_shared_evaluation('amark-share-token-0123456789abcdef0123456789', '12345');
  insert into attack_results values (11, 'Edge Function', '5-digit PIN accepted?', coalesce(r->>'status', 'null'), coalesce(r->>'status', '') <> 'ok');
end $$;

select test, count(*) as checks, count(*) filter (where pass) as passed from attack_results group by test order by test;
select test, who, target, outcome from attack_results where not pass order by test, who, target;
