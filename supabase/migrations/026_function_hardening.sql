-- BizPilot migration 026 — hardening from the Supabase security advisor. No behaviour or data changes.
-- Run AFTER 025. Safe to re-run. If an older migration is ever re-run, run this one again afterwards
-- (re-creating a function resets the setting in part 2).
--
-- 1. Trigger functions are internal: the database runs them when rows change. They never need to be callable through
--    the API, so EXECUTE is taken away from everyone outside (anon, signed-in users, public). Triggers keep working:
--    Postgres does not check the caller's EXECUTE right when a trigger fires.
-- 2. Functions that did not pin their search path now do (Security.md §3), so they always resolve names the same way.

do $$
declare f record;
begin
  -- 1. every trigger / event-trigger function in public that is not part of an extension
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type t on t.oid = p.prorettype
     where n.nspname = 'public' and p.prokind = 'f' and t.typname in ('trigger', 'event_trigger')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;

  -- 2. every function in public without a pinned search path (again, not extension functions)
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
  end loop;
end $$;
