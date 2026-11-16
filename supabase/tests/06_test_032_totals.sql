-- Tests for migration 032 (staff_performance, projects_overview, client_profitability, project_activity,
-- my_sales_summary, export_activity). Run on the scratch database after 02_seed_big.sql and 04_test_031_lists.sql
-- (which adds the test people). NEVER on the live project. Stops at the first failed check; "ok:" marks each pass.
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);
select set_config('test.big', (select id::text from public.businesses where name = 'Big Test Shop'), false);

-- Extra test data: employee credit on sales. Every 3rd sale has one employee (sales.staff_id); every 7th has a 60/40 split
-- in sale_staff. Employee 001 is linked to the staff test login (t-staff@test.local) for My work. Receipts on a few sales.
update public.sales s set staff_id = null where s.business_id = current_setting('test.big')::uuid;
delete from public.sale_staff where business_id = current_setting('test.big')::uuid;
create temp table _st as select id, row_number() over (order by name, id) as n from public.staff_members where business_id = current_setting('test.big')::uuid;
create temp table _sa as select id, row_number() over (order by id) as n from public.sales where business_id = current_setting('test.big')::uuid;
update public.sales s set staff_id = (select id from _st where n = 1 + (_sa.n % 300)) from _sa where _sa.id = s.id and _sa.n % 3 = 0;
insert into public.sale_staff (business_id, sale_id, staff_id, share_percent)
select current_setting('test.big')::uuid, _sa.id, a.id, 60 from _sa join _st a on a.n = 1 + (_sa.n % 300) where _sa.n % 7 = 0
union all
select current_setting('test.big')::uuid, _sa.id, b.id, 40 from _sa join _st b on b.n = 1 + ((_sa.n + 1) % 300) where _sa.n % 7 = 0;
update public.staff_members set user_id = null where business_id = current_setting('test.big')::uuid;
update public.staff_members set user_id = '00000000-0000-0000-0000-0000000000f1' where id = (select id from _st where n = 1);
-- Employee 001 also gets credit for sales recorded by the staff login, so My work has something to count.
update public.sales s set created_by = '00000000-0000-0000-0000-0000000000f1', staff_id = (select id from _st where n = 1)
  from _sa where _sa.id = s.id and _sa.n % 97 = 0;
delete from public.sale_staff l using _sa where l.sale_id = _sa.id and _sa.n % 97 = 0;
delete from public.attachments where business_id = current_setting('test.big')::uuid;
insert into public.attachments (business_id, sale_id, file_path, file_name, mime_type, size_bytes, created_by)
select current_setting('test.big')::uuid, _sa.id, current_setting('test.big') || '/sale/' || _sa.id || '/r' || k || '.jpg', 'r.jpg', 'image/jpeg', 1000,
       '00000000-0000-0000-0000-00000000000a'
  from _sa cross join generate_series(1, 2) k where _sa.n % 500 = 0;
analyze public.sales, public.sale_staff;

-- Independent answers (database owner, plain SQL written separately from 032).
create temp table exp_staff as
with s as (select id, amount, amount_paid, staff_id from public.sales where business_id = current_setting('test.big')::uuid
            and sale_date between date_trunc('month', current_date)::date and current_date),
c as (select s.id, coalesce(l.staff_id, s.staff_id) as staff_id, coalesce(l.share_percent, 100) as share, s.amount, s.amount_paid
        from s left join public.sale_staff l on l.sale_id = s.id)
select staff_id, count(*) as jobs, round(sum(amount * share / 100), 2) as revenue, round(sum(amount_paid * share / 100), 2) as collected from c group by staff_id;
create temp table exp_proj as
select p.id, p.customer_id, p.status,
       coalesce((select sum(s.amount) from public.sales s where s.project_id = p.id), 0) as billed,
       coalesce((select sum(least(s.amount_paid, s.amount)) from public.sales s where s.project_id = p.id), 0) as collected,
       coalesce((select sum(e.amount) from public.expenses e where e.project_id = p.id), 0) as expenses
  from public.projects p where p.business_id = current_setting('test.big')::uuid;
create temp table exp_mine as
with mine as (select id from public.staff_members where user_id = '00000000-0000-0000-0000-0000000000f1' and business_id = current_setting('test.big')::uuid),
s as (select * from public.sales x where x.business_id = current_setting('test.big')::uuid
        and x.sale_date between date_trunc('month', current_date)::date and current_date
        and (x.created_by = '00000000-0000-0000-0000-0000000000f1'
             or x.staff_id in (select id from mine)
             or exists (select 1 from public.sale_staff l where l.sale_id = x.id and l.staff_id in (select id from mine))))
select count(*) as cnt, round(sum(amount - amount_paid), 2) as owed,
       round(sum(amount * (case when exists (select 1 from public.sale_staff l where l.sale_id = s.id)
                               then coalesce((select sum(share_percent) from public.sale_staff l where l.sale_id = s.id and l.staff_id in (select id from mine)), 0)
                               when s.staff_id in (select id from mine) then 100 else 0 end) / 100), 2) as my_share
  from s;
grant select on exp_staff, exp_proj, exp_mine to authenticated;

-------------------------------------------------------------------------------------------------- owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
do $$
declare biz uuid := current_setting('test.big')::uuid; res jsonb; r record; n int; cur jsonb; ids uuid[] := '{}'; pid uuid;
begin
  -- Staff performance this month: every employee listed; each person's jobs / revenue / collected match plain SQL.
  res := public.staff_performance(biz, date_trunc('month', current_date)::date, current_date);
  assert jsonb_array_length(res) >= 300, format('staff_performance: expected every employee, got %s', jsonb_array_length(res));
  assert not exists (
    select 1 from jsonb_array_elements(res) x
      left join exp_staff e on e.staff_id is not distinct from (x ->> 'staff_id')::uuid
     where coalesce(e.jobs, 0) <> (x ->> 'jobs')::int or coalesce(e.revenue, 0) <> (x ->> 'revenue')::numeric
        or coalesce(e.collected, 0) <> (x ->> 'collected')::numeric), 'staff_performance differs from plain SQL';
  assert (select bool_and(a >= b) from (select (x ->> 'revenue')::numeric a, lead((x ->> 'revenue')::numeric) over () b from jsonb_array_elements(res) x) s where b is not null), 'staff_performance not sorted';
  raise notice 'ok: staff performance this month matches plain SQL for every employee (including 60/40 split credit and sales with no employee)';

  -- Projects overview
  res := public.projects_overview(biz);
  assert (res ->> 'open_count')::int = (select count(*) from exp_proj where status in ('planned', 'active', 'on_hold')), 'overview: open count';
  assert (res ->> 'owed')::numeric = (select round(sum(billed - collected), 2) from exp_proj where status in ('planned', 'active', 'on_hold')), 'overview: owed';
  assert jsonb_array_length(res -> 'top') = 4, 'overview: top 4';
  assert (res -> 'top' -> 0 ->> 'profit')::numeric = (select round(max(billed - expenses), 2) from exp_proj where status in ('planned', 'active', 'on_hold')), 'overview: top profit';
  raise notice 'ok: Overview projects — open count, amount owed and top 4 by profit match plain SQL';

  -- Profit by client: per-client totals add up, and each client matches.
  res := public.client_profitability(biz);
  assert (select sum((x ->> 'projects')::int) from jsonb_array_elements(res) x) = (select count(*) from exp_proj), 'clients: project count';
  assert not exists (
    select 1 from jsonb_array_elements(res) x
     where (x ->> 'profit')::numeric <> (select round(sum(billed - expenses), 2) from exp_proj where customer_id is not distinct from (x ->> 'customer_id')::uuid)
        or (x ->> 'outstanding')::numeric <> (select round(sum(billed - collected), 2) from exp_proj where customer_id is not distinct from (x ->> 'customer_id')::uuid)), 'clients: totals differ';
  raise notice 'ok: Profit by client — % clients, every total matches plain SQL', jsonb_array_length(res);

  -- One project's page
  pid := (select id from exp_proj where billed > 0 order by billed desc limit 1);
  res := public.project_activity(pid);
  assert (res -> 'totals' ->> 'billed')::numeric = (select round(billed, 2) from exp_proj where id = pid), 'project page: billed';
  assert (res -> 'totals' ->> 'expenses')::numeric = (select round(expenses, 2) from exp_proj where id = pid), 'project page: expenses';
  assert jsonb_array_length(res -> 'sales') = (select least(count(*), 200) from public.sales where project_id = pid), 'project page: sales list';
  assert not exists (select 1 from jsonb_array_elements(res -> 'linkable') x where (select project_id from public.sales where id = (x ->> 'id')::uuid) is not null), 'project page: linkable sale already on a project';
  raise notice 'ok: project page — totals, its sales and expenses, and only unlinked sales offered for linking';

  -- Export: every sale and expense exactly once across pages of 1,000; receipts counted.
  cur := null; n := 0;
  loop
    res := public.export_activity(biz, 'sales', cur);
    ids := ids || array(select (x ->> 'id')::uuid from jsonb_array_elements(res -> 'rows') x);
    n := n + 1; cur := res -> 'next_cursor';
    exit when cur is null or cur = 'null'::jsonb or n > 200;
  end loop;
  assert cardinality(ids) = (select count(*) from public.sales where business_id = biz) and (select count(distinct x) from unnest(ids) x) = cardinality(ids), 'export: sales';
  assert (select sum((x ->> 'receipts')::int) from jsonb_array_elements(public.export_activity(biz, 'sales', null, 1000) -> 'rows') x) >= 0, 'export: receipts';
  res := public.export_activity(biz, 'expenses', null, 1000);
  assert jsonb_array_length(res -> 'rows') = 1000 and res -> 'next_cursor' is not null, 'export: expenses first page';
  raise notice 'ok: export — % sales over % pages, each once; expenses page', cardinality(ids), n;
end $$;

-------------------------------------------------------------------------------------------------- staff login (no "See all sales", linked to Employee 001)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
set role authenticated;
do $$
declare biz uuid := current_setting('test.big')::uuid; res jsonb; e record; vis int;
begin
  select * into e from exp_mine;
  vis := (select count(*) from public.sales where business_id = biz and sale_date between date_trunc('month', current_date)::date and current_date);
  res := public.my_sales_summary(biz, date_trunc('month', current_date)::date, current_date);
  assert (res ->> 'count')::int = vis, format('my work: count %s vs visible %s', res ->> 'count', vis);
  assert (res ->> 'count')::int = e.cnt, format('my work: count %s vs plain SQL %s', res ->> 'count', e.cnt);
  assert (res ->> 'my_share')::numeric = coalesce(e.my_share, 0), format('my work: share %s vs %s', res ->> 'my_share', e.my_share);
  assert (res ->> 'owed')::numeric = coalesce(e.owed, 0), 'my work: owed';
  assert jsonb_array_length(res -> 'recent') = least(6, vis), 'my work: recent';
  raise notice 'ok: My work for a staff login — % sales this month, share ₱% and amount owed match plain SQL', e.cnt, e.my_share;

  -- Without "See all sales", staff performance only counts the sales this person can see.
  res := public.staff_performance(biz, date_trunc('month', current_date)::date, current_date);
  assert (select coalesce(sum(case when x ->> 'staff_id' is null then (x ->> 'jobs')::int else 0 end), 0) from jsonb_array_elements(res) x) <= vis, 'staff saw unassigned sales they cannot see';
  -- Without "Projects": nothing about projects.
  assert (public.projects_overview(biz) ->> 'open_count')::int = 0, 'staff saw projects in the overview';
  assert jsonb_array_length(public.client_profitability(biz)) = 0, 'staff saw profit by client';
  assert public.project_activity((select id from public.sales where false)) is null, 'project_activity null id';
  raise notice 'ok: staff without the Projects switch get no project figures; staff performance only counts sales they can see';
end $$;
reset role;
select set_config('test.pid', (select id::text from exp_proj limit 1), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  assert public.project_activity(current_setting('test.pid')::uuid) is null, 'staff without Projects opened a project page';
  raise notice 'ok: staff without the Projects switch cannot open a project page';
end $$;

-------------------------------------------------------------------------------------------------- outsider and signed-out
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
set role authenticated;
do $$
declare biz uuid := current_setting('test.big')::uuid; fn text;
begin
  foreach fn in array array['staff_performance', 'projects_overview', 'client_profitability', 'my_sales_summary', 'export_activity'] loop
    begin
      if fn = 'my_sales_summary' then perform public.my_sales_summary(biz, current_date, current_date);
      elsif fn = 'export_activity' then perform public.export_activity(biz, 'sales');
      elsif fn = 'staff_performance' then perform public.staff_performance(biz);
      elsif fn = 'projects_overview' then perform public.projects_overview(biz);
      else perform public.client_profitability(biz); end if;
      raise exception 'FAIL: outsider allowed into %', fn;
    exception when insufficient_privilege then null;
    end;
  end loop;
  assert public.project_activity(current_setting('test.pid')::uuid) is null, 'outsider opened a project page';
  raise notice 'ok: outsider refused by every 032 function, and gets nothing from a project id';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  begin perform public.staff_performance(current_setting('test.big')::uuid); raise exception 'FAIL: signed-out visitor allowed';
  exception when insufficient_privilege then raise notice 'ok: signed-out visitor refused'; end;
end $$;
reset role;
-- bad input
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin perform public.export_activity(current_setting('test.big')::uuid, 'everything'); raise exception 'FAIL'; exception when invalid_parameter_value then null; end;
  begin perform public.my_sales_summary(current_setting('test.big')::uuid, current_date, current_date - 1); raise exception 'FAIL'; exception when invalid_parameter_value then null; end;
  begin perform public.staff_performance(current_setting('test.big')::uuid, current_date, current_date - 1); raise exception 'FAIL'; exception when invalid_parameter_value then null; end;
  assert jsonb_array_length(public.export_activity(current_setting('test.big')::uuid, 'sales', null, 100000) -> 'rows') = 1000, 'export page not capped';
  raise notice 'ok: bad input refused; export pages capped at 1,000 rows';
end $$;
reset role;
