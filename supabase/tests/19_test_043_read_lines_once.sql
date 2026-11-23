-- Tests for migration 043 (Profit report and Overview read each period's sale lines once).
-- Run on the scratch database only, NEVER on the live project, from the repo root:
--   psql -h localhost -p 5433 -U postgres -d bizpilot_scratch -f supabase/tests/19_test_043_read_lines_once.sql
-- Runs in one transaction and rolls back, so it leaves nothing behind (043 itself is applied inside it, too).
-- Run it BEFORE 043 is applied for real: it copies the current (old) functions, applies 043, and compares the old and
-- new output field by field. On a database that already has 043 the comparison is skipped with a notice; the
-- permission and re-run checks still run. Each check raises an error when it fails; "ok:" notices mark passes.
\set ON_ERROR_STOP 1
begin;
reset role;
select set_config('request.jwt.claims', '', false);

-- 1. Keep copies of the functions as they are now (before 043).
select (pg_get_functiondef('public.profit_report(uuid,date,date,boolean)'::regprocedure) not like '%as materialized%') as before_043 \gset
\if :before_043
  select replace(pg_get_functiondef('public.profit_report(uuid,date,date,boolean)'::regprocedure), 'public.profit_report(', 'public.t043_old_profit_report(') \gexec
  select replace(pg_get_functiondef('public.dashboard_summary(uuid,date,date)'::regprocedure), 'public.dashboard_summary(', 'public.t043_old_dashboard_summary(') \gexec
\else
  \echo 'NOTICE: 043 is already applied here, so old and new cannot be compared; running the other checks only.'
  create function public.t043_old_profit_report(p_business_id uuid, p_from date, p_to date, p_detail boolean default true)
    returns jsonb language sql stable as $$ select public.profit_report(p_business_id, p_from, p_to, p_detail) $$;
  create function public.t043_old_dashboard_summary(p_business_id uuid, p_from date, p_to date)
    returns jsonb language sql stable as $$ select public.dashboard_summary(p_business_id, p_from, p_to) $$;
\endif
grant execute on function public.t043_old_profit_report(uuid, date, date, boolean), public.t043_old_dashboard_summary(uuid, date, date) to authenticated;

-- 2. A shop with 4,000 sales over 400 days: an owner, staff who may see costs but only their own sales, staff who may
--    not see costs, and an outsider. Products with distinct prices (some without a cost price), custom lines, discounts,
--    expenses with and without a category.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d4301', 't043-owner@test.local'),
  ('00000000-0000-0000-0000-0000000d4302', 't043-staff-costs@test.local'),
  ('00000000-0000-0000-0000-0000000d4303', 't043-staff-plain@test.local'),
  ('00000000-0000-0000-0000-0000000d4304', 't043-outsider@test.local')
on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d4301","role":"authenticated"}', false);
set role authenticated;
select (public.create_business('T043 Shop', 'Restaurant')).id as biz \gset
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-0000000d4302', 'staff'),
  (:'biz', '00000000-0000-0000-0000-0000000d4303', 'staff');
insert into public.member_permissions (business_id, user_id, perms) values
  (:'biz', '00000000-0000-0000-0000-0000000d4302', '{"view_costs": true, "view_reports": true}');

insert into public.categories (business_id, name, kind, created_by)
select :'biz', 'T043 cat ' || g, 'expense', '00000000-0000-0000-0000-0000000d4301' from generate_series(1, 4) g;
insert into public.products (business_id, item_type, name, unit, selling_price, cost_price, is_active, created_by)
select :'biz', 'product', 'T043 dish ' || lpad(g::text, 2, '0'), 'pc', 50 + g * 7, case when g % 6 = 0 then null else 20 + g * 3 end, true,
       '00000000-0000-0000-0000-0000000d4301'
from generate_series(1, 30) g;

create temp table t043_p as select id, name, selling_price, cost_price, row_number() over (order by name) n from public.products where business_id = :'biz';
-- Sales first with placeholder totals; the totals are set from the lines below.
insert into public.sales (business_id, description, amount, subtotal, discount_amount, amount_paid, payment_status, payment_method, sale_date, created_by, created_at)
select :'biz', 'T043 sale ' || g, 1, 1, 0, 0, 'unpaid', 'Cash', current_date - (g % 400),
       case when g % 3 = 0 then '00000000-0000-0000-0000-0000000d4302'::uuid else '00000000-0000-0000-0000-0000000d4301'::uuid end, now() - g * interval '1 second'
from generate_series(1, 4000) g;
create temp table t043_s as select id, row_number() over (order by id) rn from public.sales where business_id = :'biz';
insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost)
select :'biz', s.id, p.id, p.name, 'product', 1 + s.rn % 3, p.selling_price, p.cost_price
from t043_s s join t043_p p on p.n = 1 + (s.rn * 7) % 30;
insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost)
select :'biz', s.id, null, 'T043 catering', 'custom', 1, 120, null from t043_s s where s.rn % 4 = 0;
insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost)
select :'biz', s.id, p.id, p.name, 'product', 2, p.selling_price, p.cost_price
from t043_s s join t043_p p on p.n = 1 + (s.rn * 11) % 30 where s.rn % 5 = 0;
update public.sales s set subtotal = x.sub, discount_amount = x.disc, amount = x.sub - x.disc,
       amount_paid = case when s.description like '%7' then 0 else x.sub - x.disc end,
       payment_status = case when s.description like '%7' then 'unpaid' else 'paid' end
  from (select i.sale_id, sum(i.line_total) sub, case when count(*) > 1 then 7.33 else 0 end disc
          from public.sale_items i where i.business_id = :'biz' group by i.sale_id) x
 where x.sale_id = s.id;
insert into public.expenses (business_id, description, amount, expense_date, payment_method, category_id, created_by, created_at)
select :'biz', 'T043 expense ' || g, 25 + g % 400, current_date - (g % 400), 'Cash',
       case when g % 5 = 0 then null else (select id from public.categories where business_id = :'biz' and name = 'T043 cat ' || (1 + g % 4)) end,
       '00000000-0000-0000-0000-0000000d4301', now() - g * interval '1 second'
from generate_series(1, 300) g;
analyze public.sales; analyze public.sale_items; analyze public.expenses;

-- 3. Old output for every person and period, taken before 043 is applied.
create temp table t043_cases (who text, uid uuid, f date, t date, detail boolean);
insert into t043_cases
select w.who, w.uid, r.f, r.t, d.detail
from (values ('owner', '00000000-0000-0000-0000-0000000d4301'::uuid), ('staff with costs', '00000000-0000-0000-0000-0000000d4302'::uuid),
             ('staff without costs', '00000000-0000-0000-0000-0000000d4303'::uuid)) w(who, uid)
cross join (values (current_date, current_date), (current_date - 6, current_date), (current_date - 29, current_date),
                   (date_trunc('month', current_date)::date, current_date), (current_date - 89, current_date),
                   (current_date - 364, current_date), (current_date - 999, current_date), ('2020-01-01'::date, '2020-01-31'::date)) r(f, t)
cross join (values (true), (false)) d(detail);
create temp table t043_out (who text, f date, t date, detail boolean, fn text, version text, result jsonb, err text);
grant all on t043_cases, t043_out to authenticated;

create function pg_temp.t043_capture(p_version text) returns void language plpgsql as $$
declare c record; r jsonb;
begin
  for c in select * from t043_cases loop
    perform set_config('request.jwt.claims', json_build_object('sub', c.uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      r := case when p_version = 'old' then public.t043_old_profit_report(current_setting('t043.biz')::uuid, c.f, c.t, c.detail)
                else public.profit_report(current_setting('t043.biz')::uuid, c.f, c.t, c.detail) end;
      insert into t043_out values (c.who, c.f, c.t, c.detail, 'profit', p_version, r, null);
    exception when others then insert into t043_out values (c.who, c.f, c.t, c.detail, 'profit', p_version, null, sqlerrm);
    end;
    if c.detail then  -- the Overview has no detail switch: once per period is enough
      r := case when p_version = 'old' then public.t043_old_dashboard_summary(current_setting('t043.biz')::uuid, c.f, c.t)
                else public.dashboard_summary(current_setting('t043.biz')::uuid, c.f, c.t) end;
      insert into t043_out values (c.who, c.f, c.t, null, 'overview', p_version, r, null);
    end if;
    execute 'reset role';
  end loop;
end $$;
select set_config('t043.biz', :'biz', true);
select pg_temp.t043_capture('old');

-- 4. Apply 043, twice (it must be safe to re-run).
\i supabase/migrations/043_reports_read_lines_once.sql
\i supabase/migrations/043_reports_read_lines_once.sql
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.t043_capture('new');

-- 5. Compare. Entries that tie (equal profit, revenue or total) are now in name order, so lists are compared in that order.
create function pg_temp.t043_norm(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else j
    || case when j ? 'items' then jsonb_build_object('items', (select coalesce(jsonb_agg(x order by (x ->> 'profit')::numeric desc, x ->> 'name'), '[]'::jsonb) from jsonb_array_elements(j -> 'items') x)) else '{}'::jsonb end
    || case when j ? 'top_items' then jsonb_build_object('top_items', (select coalesce(jsonb_agg(x order by (x ->> 'revenue')::numeric desc, x ->> 'name'), '[]'::jsonb) from jsonb_array_elements(j -> 'top_items') x)) else '{}'::jsonb end
    || case when j ? 'expense_categories' then jsonb_build_object('expense_categories', (select coalesce(jsonb_agg(x order by (x ->> 'total')::numeric desc, x ->> 'name'), '[]'::jsonb) from jsonb_array_elements(j -> 'expense_categories') x)) else '{}'::jsonb end
    || case when j ? 'top_expense_categories' then jsonb_build_object('top_expense_categories', (select coalesce(jsonb_agg(x order by (x ->> 'total')::numeric desc, x ->> 'name'), '[]'::jsonb) from jsonb_array_elements(j -> 'top_expense_categories') x)) else '{}'::jsonb end
  end $$;
do $$
declare n int; bad record; checked int;
begin
  select count(*) into checked from t043_out where version = 'old';
  for bad in
    select o.who, o.f, o.t, o.detail, o.fn, o.err as old_err, n.err as new_err,
           (select string_agg(k, ', ') from jsonb_object_keys(coalesce(o.result, '{}'::jsonb)) k
             where pg_temp.t043_norm(o.result) -> k is distinct from pg_temp.t043_norm(n.result) -> k) as fields
      from t043_out o join t043_out n on n.version = 'new' and n.who = o.who and n.f = o.f and n.t = o.t and n.fn = o.fn
                                      and n.detail is not distinct from o.detail
     where o.version = 'old'
       and (pg_temp.t043_norm(o.result) is distinct from pg_temp.t043_norm(n.result) or o.err is distinct from n.err)
  loop
    raise exception 'FAIL % % % to % (detail %): old and new differ in [%] (old error: %, new error: %)',
      bad.fn, bad.who, bad.f, bad.t, bad.detail, bad.fields, bad.old_err, bad.new_err;
  end loop;
  raise notice 'ok: % results (3 people x 8 periods, Profit report with and without detail, Overview) are the same before and after 043', checked;
  -- And the checks still bite: staff without "See cost prices and profit" are refused the Profit report, and their
  -- Overview hides costs; staff with costs but not "See all sales" see only their own sales.
  select count(*) into n from t043_out where version = 'new' and fn = 'profit' and who = 'staff without costs' and err like '%permission to see cost prices%';
  if n <> 16 then raise exception 'FAIL staff without costs should be refused all 16 Profit reports, refused %', n; end if;
  select count(*) into n from t043_out where version = 'new' and fn = 'overview' and who = 'staff without costs' and (result ->> 'costs_hidden')::boolean
     and (result -> 'gross_profit' ->> 'cogs')::numeric = 0;
  if n <> 8 then raise exception 'FAIL Overview for staff without costs should hide costs in all 8 periods, did in %', n; end if;
  raise notice 'ok: staff without "See cost prices and profit" are refused the Profit report and see no costs on the Overview';
  select count(*) into n from t043_out o join t043_out s on s.version = 'new' and s.fn = 'profit' and s.who = 'staff with costs'
                                                       and s.f = o.f and s.t = o.t and s.detail = o.detail
   where o.version = 'new' and o.fn = 'profit' and o.who = 'owner' and o.f = current_date - 364 and o.detail
     and (s.result -> 'summary' ->> 'sales')::numeric < (o.result -> 'summary' ->> 'sales')::numeric
     and (s.result -> 'summary' ->> 'sales')::numeric > 0;
  if n <> 1 then raise exception 'FAIL staff with costs but not "See all sales" should see less than the owner (and more than 0)'; end if;
  raise notice 'ok: staff with costs but not "See all sales" still see only their own sales';
end $$;

-- 6. Independent check of the new numbers, to the cent: last 90 days for the owner, straight from the tables.
do $$
declare biz uuid := current_setting('t043.biz')::uuid; r jsonb; v_sales numeric; v_cogs numeric; v_exp numeric;
begin
  select result into r from t043_out where version = 'new' and fn = 'profit' and who = 'owner' and f = current_date - 89 and detail;
  select sum(amount) into v_sales from public.sales where business_id = biz and sale_date between current_date - 89 and current_date;
  select sum(i.quantity * i.unit_cost) into v_cogs from public.sale_items i join public.sales s on s.id = i.sale_id
   where s.business_id = biz and s.sale_date between current_date - 89 and current_date;
  select sum(amount) into v_exp from public.expenses where business_id = biz and expense_date between current_date - 89 and current_date;
  if (r -> 'summary' ->> 'sales')::numeric <> round(v_sales, 2) or (r -> 'summary' ->> 'cogs')::numeric <> round(v_cogs, 2)
     or (r -> 'summary' ->> 'net_profit')::numeric <> round(v_sales - v_cogs - v_exp, 2) then
    raise exception 'FAIL 90-day totals: report % / % / %, tables % / % / %', r -> 'summary' ->> 'sales', r -> 'summary' ->> 'cogs',
      r -> 'summary' ->> 'net_profit', round(v_sales, 2), round(v_cogs, 2), round(v_sales - v_cogs - v_exp, 2);
  end if;
  if (select sum((x ->> 'sales')::numeric) from jsonb_array_elements(r -> 'series') x) <> round(v_sales, 2) then
    raise exception 'FAIL the chart does not add up to the sales total'; end if;
  raise notice 'ok: 90-day sales %, cost of goods %, net profit % match the tables to the cent; the chart adds up', round(v_sales, 2), round(v_cogs, 2), round(v_sales - v_cogs - v_exp, 2);
end $$;

-- 7. Outsider and signed-out visitor are still refused.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d4304","role":"authenticated"}', false);
set role authenticated;
do $$
declare biz uuid := current_setting('t043.biz')::uuid; refused int := 0;
begin
  begin perform public.profit_report(biz, current_date - 29, current_date, true); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.dashboard_summary(biz, current_date - 29, current_date); exception when insufficient_privilege then refused := refused + 1; end;
  if refused <> 2 then raise exception 'FAIL outsider was not refused (% of 2)', refused; end if;
  raise notice 'ok: an outsider is refused both functions';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$
declare refused int := 0;
begin
  begin perform public.profit_report(current_setting('t043.biz')::uuid, current_date - 29, current_date, true); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.dashboard_summary(current_setting('t043.biz')::uuid, current_date - 29, current_date); exception when insufficient_privilege then refused := refused + 1; end;
  if refused <> 2 then raise exception 'FAIL signed-out visitor was not refused (% of 2)', refused; end if;
  raise notice 'ok: a signed-out visitor cannot run either function';
end $$;
reset role;

-- 8. Timing on this shop (owner, warm, best of 5). The numbers for the 60,000-sale shop are in Changelog.md.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d4301","role":"authenticated"}', false);
set role authenticated;
do $$
declare biz uuid := current_setting('t043.biz')::uuid; t0 timestamptz; best_old numeric; best_new numeric; i int; per record;
begin
  for per in select * from (values ('this month', date_trunc('month', current_date)::date), ('last 90 days', current_date - 89), ('last 365 days', current_date - 364)) v(label, f) loop
    best_old := 1e9; best_new := 1e9;
    for i in 1..5 loop
      t0 := clock_timestamp(); perform public.t043_old_profit_report(biz, per.f, current_date, true);
      best_old := least(best_old, extract(epoch from clock_timestamp() - t0) * 1000);
      t0 := clock_timestamp(); perform public.profit_report(biz, per.f, current_date, true);
      best_new := least(best_new, extract(epoch from clock_timestamp() - t0) * 1000);
    end loop;
    raise notice 'time: Profit report, %: before % ms, after % ms', per.label, round(best_old), round(best_new);
    best_old := 1e9; best_new := 1e9;
    for i in 1..5 loop
      t0 := clock_timestamp(); perform public.t043_old_dashboard_summary(biz, per.f, current_date);
      best_old := least(best_old, extract(epoch from clock_timestamp() - t0) * 1000);
      t0 := clock_timestamp(); perform public.dashboard_summary(biz, per.f, current_date);
      best_new := least(best_new, extract(epoch from clock_timestamp() - t0) * 1000);
    end loop;
    raise notice 'time: Overview, %: before % ms, after % ms', per.label, round(best_old), round(best_new);
  end loop;
end $$;
reset role;

rollback;
