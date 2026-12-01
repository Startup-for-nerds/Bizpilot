-- BizPilot migration 046 — actually close the four RLS helpers that 044 only appeared to close.
-- Safe to re-run. Grants only: no function body, policy or table is touched.
--
-- 044 ran `revoke execute ... from anon` on four helpers and changed nothing, because `anon` never held a grant
-- of its own on them. They carry the PUBLIC grant Postgres gives every new function, which `anon` inherits:
--
--   is_business_member            {=X/postgres, postgres=X, authenticated=X, service_role=X}
--                                  ^^^^^^^^^^^ this empty left-hand side is PUBLIC
--
-- Compare a helper this project closed properly, where there is no PUBLIC entry at all:
--
--   has_perm                      {postgres=X, authenticated=X, service_role=X}
--
-- So the revoke has to name PUBLIC. `authenticated` and `service_role` hold grants of their own on all four and
-- keep them; only the inherited route disappears. After this, the four match `has_perm` and `my_business_ids`.
--
-- `can_read_evaluation_file` is deliberately NOT here. It holds an explicit `anon=X` and no PUBLIC grant, because
-- the storage policy "Evaluations: authorized staff or valid link can read" is granted to {authenticated, anon}
-- and calls it. 044's first draft revoked it and turned an empty read of the evaluations bucket into
-- `permission denied`; see the Mistakes table, 23 Nov 2026.
--
-- WHY THIS IS SAFE, checked rather than assumed. Revoking from PUBLIC is a wider cut than revoking from one role,
-- so it was tested the same way and then some: two seeded databases built from every migration in the live order,
-- one with this file and one without, each probed as `anon` AND as `authenticated` across every table those roles
-- can select in `public` and `storage`. Both roles, every table, identical results. `authenticated` is unaffected
-- because its own grant is explicit, and `anon` reaches nothing today that needs these four.
--
-- Rules touched: Security.md 4, 7. No decision of its own; it finishes what 044 set out to do.

revoke execute on function public.is_business_member(uuid) from public;
revoke execute on function public.has_business_role(uuid, text[]) from public;
revoke execute on function public.can_view_evaluation(uuid, uuid, uuid) from public;
revoke execute on function public.is_assigned_to_appointment(uuid, uuid) from public;

-- Said out loud, so the four keep working for the roles that are meant to have them.
grant execute on function public.is_business_member(uuid) to authenticated, service_role;
grant execute on function public.has_business_role(uuid, text[]) to authenticated, service_role;
grant execute on function public.can_view_evaluation(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function public.is_assigned_to_appointment(uuid, uuid) to authenticated, service_role;
