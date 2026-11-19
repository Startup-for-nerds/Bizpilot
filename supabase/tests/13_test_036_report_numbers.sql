-- Tests for migration 036 (Top sellers after the sale discount; no default "General" expense category).
-- Run on the scratch database only, NEVER on the live project. Runs in one transaction and rolls back,
-- so it leaves nothing behind. Each check raises an error when it fails; "ok:" notices mark passes.
\set ON_ERROR_STOP 1
begin;
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000d3601', 'd036-owner@test.local') on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d3601","role":"authenticated"}', false);
set role authenticated;
select (public.create_business('T036 Shop', 'Retail')).id as biz \gset
select set_config('t036.biz', :'biz', false);

-- Two sales on 15 Jan 2020, so nothing else in the shop's history is in the period.
--   1. 3 x 121.00 custom item "Widget", 12.00 discount        -> Widget 351.00
--   2. Gadget 100.00 + Gizmo 300.00, 40.00 discount           -> Gadget 90.00, Gizmo 270.00
-- (A sale with total 0 cannot be saved: create_sale refuses it, so there is no subtotal-0 case to test.)
select public.create_sale(:'biz', null, '2020-01-15', 'Cash', 0, 12, null, '[{"name":"Widget","quantity":3,"unit_price":121}]'::jsonb);
select public.create_sale(:'biz', null, '2020-01-15', 'Cash', 0, 40, null, '[{"name":"Gadget","quantity":1,"unit_price":100},{"name":"Gizmo","quantity":1,"unit_price":300}]'::jsonb);

-- A discount that does not divide evenly: 3 different items at 100.00, discount 0.01 (total 299.99). Each item's
-- share is 99.9967 and is rounded on its own, so Top sellers can differ from the sales total by up to half a
-- centavo per item (the Sales report rounds the same way).
select public.create_sale(:'biz', null, '2020-01-16', 'Cash', 0, 0.01, null, '[{"name":"Alpha","quantity":1,"unit_price":100},{"name":"Bravo","quantity":1,"unit_price":100},{"name":"Charlie","quantity":1,"unit_price":100}]'::jsonb);
do $$
declare
  biz uuid := current_setting('t036.biz')::uuid;
  top jsonb := public.dashboard_summary(biz, '2020-01-16', '2020-01-16') -> 'top_items';
  rev numeric; n int;
begin
  select sum((t ->> 'revenue')::numeric), count(*) into rev, n from jsonb_array_elements(top) t;
  if abs(rev - 299.99) > 0.005 * n then raise exception 'FAIL uneven discount: items add up to %, sale is 299.99', rev; end if;
  raise notice 'ok: with an uneven discount, top sellers are within half a centavo per item of the sales total (% vs 299.99)', rev;
end $$;

do $$
declare
  biz uuid := current_setting('t036.biz')::uuid;
  top jsonb := public.dashboard_summary(biz, '2020-01-15', '2020-01-15') -> 'top_items';
  rev numeric;
  total numeric;
begin
  select (t ->> 'revenue')::numeric into rev from jsonb_array_elements(top) t where t ->> 'name' = 'Widget';
  if rev is distinct from 351.00 then raise exception 'FAIL Widget revenue after discount: expected 351.00, got %', rev; end if;
  raise notice 'ok: top seller revenue is after the sale discount (351.00)';

  select (t ->> 'revenue')::numeric into rev from jsonb_array_elements(top) t where t ->> 'name' = 'Gadget';
  if rev is distinct from 90.00 then raise exception 'FAIL Gadget share of discount: expected 90.00, got %', rev; end if;
  select (t ->> 'revenue')::numeric into rev from jsonb_array_elements(top) t where t ->> 'name' = 'Gizmo';
  if rev is distinct from 270.00 then raise exception 'FAIL Gizmo share of discount: expected 270.00, got %', rev; end if;
  raise notice 'ok: discount shared across lines by value (90.00 + 270.00)';

  select sum((t ->> 'revenue')::numeric) into rev from jsonb_array_elements(top) t;
  select sum(amount) into total from public.sales where business_id = biz and sale_date = '2020-01-15';
  if rev <> total then raise exception 'FAIL top sellers add up to %, sales total is %', rev, total; end if;
  raise notice 'ok: top sellers add up to the sales total (%)', total;
end $$;

-- Expenses: one saved with no category, one carrying the old "General" text, one in a real category.
insert into public.expenses (business_id, description, amount, created_by) values (:'biz', 'T036 no category', 5, auth.uid());
insert into public.expenses (business_id, description, amount, category, created_by) values (:'biz', 'T036 leftover text', 6, 'General', auth.uid());
insert into public.categories (business_id, kind, name, created_by) values (:'biz', 'expense', 'T036 Rent', auth.uid());
insert into public.expenses (business_id, description, amount, category_id, created_by)
  select :'biz', 'T036 real category', 7, id, auth.uid() from public.categories where business_id = :'biz' and name = 'T036 Rent';

do $$
declare
  biz uuid := current_setting('t036.biz')::uuid;
  v text;
  r jsonb;
  names text[];
begin
  select category into v from public.expenses where business_id = biz and description = 'T036 no category';
  if v is not null then raise exception 'FAIL new expense with no category got old text "%"', v; end if;
  raise notice 'ok: a new expense with no category has no old category text';

  r := public.list_expenses(biz, null, 'none');
  select array_agg(x ->> 'description' order by x ->> 'description') into names from jsonb_array_elements(r -> 'rows') x;
  if names is distinct from array['T036 leftover text', 'T036 no category'] then
    raise exception 'FAIL Uncategorized filter: expected both uncategorized expenses, got %', names; end if;
  raise notice 'ok: the Uncategorized filter finds expenses with leftover "General" text, and not the Rent one';

  r := public.list_expenses(biz, 'uncategorized');
  if jsonb_array_length(r -> 'rows') <> 2 then raise exception 'FAIL search "uncategorized": expected 2 rows, got %', jsonb_array_length(r -> 'rows'); end if;
  r := public.list_expenses(biz, 'general');
  if jsonb_array_length(r -> 'rows') <> 0 then raise exception 'FAIL search "general": expected 0 rows, got %', jsonb_array_length(r -> 'rows'); end if;
  raise notice 'ok: search matches "uncategorized", not the old "General" text';

  r := public.list_expenses(biz, 't036 rent');
  if jsonb_array_length(r -> 'rows') <> 1 then raise exception 'FAIL search by real category name: expected 1 row, got %', jsonb_array_length(r -> 'rows'); end if;
  raise notice 'ok: search by a real category name still works';

  r := public.export_activity(biz, 'expenses');
  select x ->> 'category' into v from jsonb_array_elements(r -> 'rows') x where x ->> 'description' = 'T036 leftover text';
  if v is distinct from 'Uncategorized' then raise exception 'FAIL export: uncategorized expense exported with category "%"', v; end if;
  select x ->> 'category' into v from jsonb_array_elements(r -> 'rows') x where x ->> 'description' = 'T036 real category';
  if v is distinct from 'T036 Rent' then raise exception 'FAIL export: real category exported as "%"', v; end if;
  raise notice 'ok: Export data says Uncategorized for an uncategorized expense (like the other reports), and names a real one';
end $$;

rollback;
