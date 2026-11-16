-- Speed of the migration 032 functions on Big Test Shop (owner): median of 5 runs, and the size of what is returned.
\set ON_ERROR_STOP 1
reset role;
select set_config('test.big', (select id::text from public.businesses where name = 'Big Test Shop'), false);
select set_config('test.pid', (select project_id::text from public.sales where business_id = (select id from public.businesses where name = 'Big Test Shop') and project_id is not null group by project_id order by count(*) desc limit 1), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
create or replace function pg_temp.bench(label text, sql text) returns table (what text, median_ms numeric, bytes int) language plpgsql as $$
declare t0 timestamptz; ms numeric[] := '{}'; res jsonb;
begin
  for i in 1..5 loop t0 := clock_timestamp(); execute sql into res; ms := ms || round(extract(epoch from clock_timestamp() - t0) * 1000, 1); end loop;
  return query select label, (select percentile_cont(0.5) within group (order by x) from unnest(ms) x)::numeric, octet_length(res::text);
end $$;
select * from pg_temp.bench('staff performance, this month', $q$select public.staff_performance(current_setting('test.big')::uuid, date_trunc('month', current_date)::date, current_date)$q$)
union all select * from pg_temp.bench('staff performance, last 12 months', $q$select public.staff_performance(current_setting('test.big')::uuid, current_date - 365, current_date)$q$)
union all select * from pg_temp.bench('projects overview', $q$select public.projects_overview(current_setting('test.big')::uuid)$q$)
union all select * from pg_temp.bench('profit by client (3,000 projects)', $q$select public.client_profitability(current_setting('test.big')::uuid)$q$)
union all select * from pg_temp.bench('one project page', $q$select public.project_activity(current_setting('test.pid')::uuid)$q$)
union all select * from pg_temp.bench('export, one page of 1,000 sales', $q$select public.export_activity(current_setting('test.big')::uuid, 'sales')$q$);
reset role;
