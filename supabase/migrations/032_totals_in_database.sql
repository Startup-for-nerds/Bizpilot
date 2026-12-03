-- BizPilot migration 032 — paging step 2, part 2: the remaining totals move into the database, so the app no longer
-- downloads every sale, expense and purchase at sign-in.
-- Run AFTER 031. Safe to re-run. Only adds functions and one index; the app version before this keeps working.
--
-- New functions (all SECURITY INVOKER: the caller's own row-level rules and permission switches apply, so a person who
-- may only see their own sales gets totals over their own sales, exactly as the screens worked out before):
--   staff_performance(business, from, to)   Services → Staff performance, and "Top staff this month" on the Overview
--   projects_overview(business)              Overview: open projects, amount owed on them, top 4 by profit
--   client_profitability(business)          Projects → Profit by client
--   project_activity(project)               One project's page: totals, its sales and expenses, sales that can be linked
--   my_sales_summary(business, from, to)    My work (people without "See all sales")
--   export_activity(business, kind, cursor) Reports → Export data, 1,000 rows per call
-- Each follows the rules of the app code it replaces (lib/services.ts staffPerformance and creditsOf, lib/projects.ts
-- projectStats and clientProfitability, components/modules/MyWork.tsx, components/modules/Reports.tsx exportCSV).
--
-- Rules touched: Security.md 4, 7, 15, 18, 28 · Optimization.md 1, 2, 8, 10.

------------------------------------------------------------------
-- 0. Index for the per-sale credits lookup. It also covers the foreign key sale_staff(business_id, sale_id), which the
--    Supabase performance advisor lists as unindexed. (The unique index on (sale_id, staff_id) can find a sale's credits
--    too, but not the business-scoped foreign key.)
------------------------------------------------------------------
create index if not exists sale_staff_sale_idx on public.sale_staff (business_id, sale_id);

------------------------------------------------------------------
-- 1. Staff performance
------------------------------------------------------------------
-- Every sale in the period is credited to its sale_staff rows (each with its share), or else 100% to sales.staff_id, or
-- else to "nobody" (staff_id null). Every employee appears, even with no sales. Sorted by revenue, highest first.
-- Returns [{ staff_id, jobs, revenue, collected, average }].
create or replace function public.staff_performance(p_business_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform public.list_guard(p_business_id, null, null);
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'The From date must be on or before the To date' using errcode = '22023'; end if;
  with s as (
    select x.id, x.amount, x.amount_paid, x.staff_id from public.sales x
     where x.business_id = p_business_id and (p_from is null or x.sale_date >= p_from) and (p_to is null or x.sale_date <= p_to)),
  credits as (
    select s.id, l.staff_id, l.share_percent as share, s.amount, s.amount_paid
      from s join public.sale_staff l on l.sale_id = s.id and l.business_id = p_business_id
    union all
    select s.id, s.staff_id, 100, s.amount, s.amount_paid
      from s where not exists (select 1 from public.sale_staff l where l.sale_id = s.id and l.business_id = p_business_id)),
  keyed as (
    select case when c.staff_id is not null and exists (select 1 from public.staff_members m where m.id = c.staff_id and m.business_id = p_business_id)
                then c.staff_id end as staff_id, c.share, c.amount, c.amount_paid from credits c),
  agg as (
    select staff_id, count(*) as jobs, round(sum(amount * share / 100), 2) as revenue, round(sum(amount_paid * share / 100), 2) as collected
      from keyed group by staff_id),
  out as (
    select m.id as staff_id, coalesce(a.jobs, 0) as jobs, coalesce(a.revenue, 0) as revenue, coalesce(a.collected, 0) as collected
      from public.staff_members m left join agg a on a.staff_id = m.id where m.business_id = p_business_id
    union all
    select null, a.jobs, a.revenue, a.collected from agg a where a.staff_id is null and a.jobs > 0)
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', staff_id, 'jobs', jobs, 'revenue', revenue, 'collected', collected,
           'average', case when jobs > 0 then round(revenue / jobs, 2) else 0 end) order by revenue desc, staff_id), '[]'::jsonb)
    into v from out;
  return v;
end $$;
revoke all on function public.staff_performance(uuid, date, date) from public, anon;
grant execute on function public.staff_performance(uuid, date, date) to authenticated;

------------------------------------------------------------------
-- 2. Project totals (shared by the three project functions)
------------------------------------------------------------------
-- Billed = sale amounts on the project; collected is capped at each sale's amount; expenses = expenses on the project.
-- Only the sales and expenses the caller may see count (row-level security), as before.
create or replace function public.project_totals(p_business_id uuid, p_project_ids uuid[])
returns table (project_id uuid, billed numeric, collected numeric, expenses numeric, sales_count bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select p.id,
         coalesce((select round(sum(s.amount), 2) from public.sales s where s.business_id = p_business_id and s.project_id = p.id), 0),
         coalesce((select round(sum(least(s.amount_paid, s.amount)), 2) from public.sales s where s.business_id = p_business_id and s.project_id = p.id), 0),
         coalesce((select round(sum(e.amount), 2) from public.expenses e where e.business_id = p_business_id and e.project_id = p.id), 0),
         (select count(*) from public.sales s where s.business_id = p_business_id and s.project_id = p.id)
    from unnest(p_project_ids) as p(id)
$$;
revoke all on function public.project_totals(uuid, uuid[]) from public, anon;
grant execute on function public.project_totals(uuid, uuid[]) to authenticated;

-- Overview tile: open projects (planned, active, on hold), what is still owed on them, and the top 4 by profit.
create or replace function public.projects_overview(p_business_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform public.list_guard(p_business_id, null, null);
  with open as (select p.* from public.projects p where p.business_id = p_business_id and p.status in ('planned', 'active', 'on_hold')),
  t as (select t.* from public.project_totals(p_business_id, array(select id from open)) t),
  j as (select o.id, o.name, o.customer_id, o.status, o.budget, o.due_date, o.created_at, t.billed, t.collected, t.expenses, t.sales_count,
               round(t.billed - t.expenses, 2) as profit, round(t.billed - t.collected, 2) as outstanding
          from open o join t on t.project_id = o.id)
  select jsonb_build_object(
           'open_count', (select count(*) from j),
           'owed', coalesce((select round(sum(outstanding), 2) from j), 0),
           'top', coalesce((select jsonb_agg(to_jsonb(x) order by x.profit desc, x.id)
                              from (select * from j order by profit desc, id limit 4) x), '[]'::jsonb))
    into v;
  return v;
end $$;
revoke all on function public.projects_overview(uuid) from public, anon;
grant execute on function public.projects_overview(uuid) to authenticated;

-- Profit by client: totals per client across their projects. Projects without a client are grouped (customer_id null).
-- Returns [{ customer_id, name, projects, billed, collected, outstanding, expenses, profit }], highest profit first.
create or replace function public.client_profitability(p_business_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform public.list_guard(p_business_id, null, null);
  with pr as (select p.id, p.customer_id from public.projects p where p.business_id = p_business_id),
  t as (select pr.customer_id, t.* from pr join public.project_totals(p_business_id, array(select id from pr)) t on t.project_id = pr.id),
  g as (select customer_id, count(*) as projects, round(sum(billed), 2) as billed, round(sum(collected), 2) as collected,
               round(sum(billed - collected), 2) as outstanding, round(sum(expenses), 2) as expenses, round(sum(billed - expenses), 2) as profit
          from t group by customer_id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'customer_id', g.customer_id,
           'name', case when g.customer_id is null then 'No client' else coalesce(c.name, 'Unknown client') end,
           'projects', g.projects, 'billed', g.billed, 'collected', g.collected, 'outstanding', g.outstanding,
           'expenses', g.expenses, 'profit', g.profit) order by g.profit desc, g.customer_id), '[]'::jsonb)
    into v
    from g left join public.customers c on c.id = g.customer_id and c.business_id = p_business_id;
  return v;
end $$;
revoke all on function public.client_profitability(uuid) from public, anon;
grant execute on function public.client_profitability(uuid) to authenticated;

-- One project's page: { project, totals, sales (newest 200), expenses (newest 200), sales_total, expenses_total,
-- linkable (up to 50 sales not on a project, from this project's client when it has one) }. Null when the caller may
-- not see the project (no "Projects" permission, other business, or deleted).
create or replace function public.project_activity(p_project_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare p public.projects%rowtype; t record; v jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into p from public.projects where id = p_project_id;
  if not found then return null; end if;
  select * into t from public.project_totals(p.business_id, array[p.id]);
  select jsonb_build_object(
    'project', to_jsonb(p),
    'totals', jsonb_build_object('billed', t.billed, 'collected', t.collected, 'expenses', t.expenses, 'sales_count', t.sales_count),
    'sales', coalesce((select jsonb_agg(to_jsonb(x) order by x.sale_date desc, x.created_at desc, x.id desc) from (
        select s.id, s.sale_date, s.description, s.amount, s.amount_paid, s.payment_status, s.customer_id, s.project_id, s.created_at
          from public.sales s where s.business_id = p.business_id and s.project_id = p.id
         order by s.sale_date desc, s.created_at desc, s.id desc limit 200) x), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(to_jsonb(x) order by x.expense_date desc, x.created_at desc, x.id desc) from (
        select e.id, e.expense_date, e.description, e.amount, e.vendor, e.category_id, e.category, e.payment_method, e.project_id, e.created_at
          from public.expenses e where e.business_id = p.business_id and e.project_id = p.id
         order by e.expense_date desc, e.created_at desc, e.id desc limit 200) x), '[]'::jsonb),
    'expenses_count', (select count(*) from public.expenses e where e.business_id = p.business_id and e.project_id = p.id),
    'linkable', coalesce((select jsonb_agg(to_jsonb(x) order by x.sale_date desc, x.created_at desc, x.id desc) from (
        select s.id, s.sale_date, s.description, s.amount, s.created_at
          from public.sales s
         where s.business_id = p.business_id and s.project_id is null and (p.customer_id is null or s.customer_id = p.customer_id)
         order by s.sale_date desc, s.created_at desc, s.id desc limit 50) x), '[]'::jsonb))
    into v;
  return v;
end $$;
revoke all on function public.project_activity(uuid) from public, anon;
grant execute on function public.project_activity(uuid) to authenticated;

------------------------------------------------------------------
-- 3. My work (people without "See all sales": row-level security already limits sales to their own)
------------------------------------------------------------------
-- { count, my_share, owed, recent (newest 6) } for the sales the caller can see in the period. my_share is the caller's
-- part of each sale: shares of the employee records linked to their login (sale_staff, or 100% via sales.staff_id).
create or replace function public.my_sales_summary(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v jsonb; v_mine uuid[];
begin
  perform public.list_guard(p_business_id, null, null);
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Give a From date on or before the To date' using errcode = '22023'; end if;
  v_mine := array(select m.id from public.staff_members m where m.business_id = p_business_id and m.user_id = auth.uid());
  with s as (select x.* from public.sales x where x.business_id = p_business_id and x.sale_date between p_from and p_to),
  share as (
    select s.id, coalesce(
             (select sum(l.share_percent) from public.sale_staff l where l.sale_id = s.id and l.business_id = p_business_id and l.staff_id = any (v_mine)),
             case when not exists (select 1 from public.sale_staff l where l.sale_id = s.id and l.business_id = p_business_id)
                       and s.staff_id = any (v_mine) then 100 end, 0) as pct
      from s)
  select jsonb_build_object(
           'count', (select count(*) from s),
           'my_share', coalesce((select round(sum(s.amount * share.pct / 100), 2) from s join share on share.id = s.id), 0),
           'owed', coalesce((select round(sum(s.amount - s.amount_paid), 2) from s), 0),
           'recent', coalesce((select jsonb_agg(to_jsonb(r) order by r.sale_date desc, r.created_at desc, r.id desc) from (
               select s.id, s.sale_date, s.description, s.amount, s.amount_paid, s.payment_status, s.customer_id, s.created_at
                 from s order by s.sale_date desc, s.created_at desc, s.id desc limit 6) r), '[]'::jsonb))
    into v;
  return v;
end $$;
revoke all on function public.my_sales_summary(uuid, date, date) from public, anon;
grant execute on function public.my_sales_summary(uuid, date, date) to authenticated;

------------------------------------------------------------------
-- 4. Export data (Reports → Export), one page of up to 1,000 rows
------------------------------------------------------------------
-- p_kind: 'sales' | 'expenses'. Rows carry exactly the export columns: date, description, customer (sales) or vendor
-- (expenses), category (expenses), payment method, amounts, status, number of receipts. Returns { rows, next_cursor }.
create or replace function public.export_activity(p_business_id uuid, p_kind text, p_cursor jsonb default null, p_limit int default 1000)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  c_date date := (p_cursor ->> 'd')::date; c_created timestamptz := (p_cursor ->> 'c')::timestamptz; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb;
begin
  perform public.list_guard(p_business_id, null, null);
  if p_kind not in ('sales', 'expenses') then raise exception 'Unknown export kind' using errcode = '22023'; end if;
  if p_kind = 'sales' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id, 'date', s.sale_date, 'created_at', s.created_at, 'description', s.description, 'party', coalesce(c.name, ''),
             'payment_method', coalesce(s.payment_method, ''), 'amount', s.amount, 'amount_paid', s.amount_paid,
             'balance', round(s.amount - s.amount_paid, 2), 'payment_status', s.payment_status,
             'receipts', (select count(*) from public.attachments a where a.business_id = p_business_id and a.sale_id = s.id))
             order by s.sale_date desc, s.created_at desc, s.id desc), '[]'::jsonb)
      into v_rows
      from (select * from public.sales s where s.business_id = p_business_id
               and (p_cursor is null or (s.sale_date, s.created_at, s.id) < (c_date, c_created, c_id))
             order by s.sale_date desc, s.created_at desc, s.id desc limit v_limit + 1) s
      left join public.customers c on c.id = s.customer_id and c.business_id = s.business_id;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'date', e.expense_date, 'created_at', e.created_at, 'description', e.description, 'party', coalesce(e.vendor, ''),
             'category', coalesce(cat.name, e.category, ''), 'payment_method', coalesce(e.payment_method, ''), 'amount', e.amount,
             'receipts', (select count(*) from public.attachments a where a.business_id = p_business_id and a.expense_id = e.id))
             order by e.expense_date desc, e.created_at desc, e.id desc), '[]'::jsonb)
      into v_rows
      from (select * from public.expenses e where e.business_id = p_business_id
               and (p_cursor is null or (e.expense_date, e.created_at, e.id) < (c_date, c_created, c_id))
             order by e.expense_date desc, e.created_at desc, e.id desc limit v_limit + 1) e
      left join public.categories cat on cat.id = e.category_id and cat.business_id = e.business_id;
  end if;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('d', v_rows -> (v_limit - 1) ->> 'date', 'c', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;
revoke all on function public.export_activity(uuid, text, jsonb, int) from public, anon;
grant execute on function public.export_activity(uuid, text, jsonb, int) to authenticated;
