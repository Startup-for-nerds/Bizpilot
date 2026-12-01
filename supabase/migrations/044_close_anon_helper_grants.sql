-- BizPilot migration 044 — stop handing the RLS helpers to anyone who is not signed in.
-- Safe to re-run. Grants only: no function body, policy or table is touched, and it depends on no migration
-- after 027 (which created the last of these helpers). 043 is Binsoy's `043_reports_read_lines_once`, already on
-- the live project, and 045 is the movers work on another branch; all three are independent of each other.
--
-- Supabase's security advisor flags seven SECURITY DEFINER functions as callable by `anon` - that is, by anyone
-- with the project's public key and no account. Three of those must stay that way:
--
--   get_business_invite(text)      an invite link is opened by someone who does not have an account yet
--   get_shared_evaluation(text)    a client opens a share link without signing in
--   can_read_evaluation_file(text) called by a storage policy that is granted to `anon` on purpose
--
-- The first two take a token, check it themselves, and hand back only what that token entitles the holder to.
-- Revoking either would break a flow customers depend on. The third is explained under WHY THIS IS SAFE.
--
-- The other four are row-level-security helpers. Nothing outside a policy should be calling them, and a signed-out
-- caller gets `false` from every one, so exposing them leaks nothing today. They are closed anyway, for two
-- reasons: a future change to any of them stops being a public API by accident, and leaving them open leaves a
-- standing advisor warning that trains everybody to ignore advisor warnings.
--
-- WHY THIS IS SAFE, checked rather than assumed. A policy expression is evaluated as the CALLING role, so
-- revoking EXECUTE on a helper a policy calls can turn "no rows" into "permission denied" for that caller. That
-- is a real way to break an app, so it was tested: two seeded databases built from every migration in the live
-- order, one with this file and one without, each probed as `anon` across every table `anon` holds SELECT on in
-- `public` and `storage`. 30 tables, and the two runs agree on every one.
--
-- The first draft of this migration revoked a sixth function, `can_read_evaluation_file(text)`, and that probe is
-- how we found it must not be. The storage policy "Evaluations: authorized staff or valid link can read" is
-- granted to `{authenticated, anon}` and calls it, so revoking turned a clean empty read of the evaluations
-- bucket into `permission denied for function can_read_evaluation_file` - the exact failure this paragraph warns
-- about, in the one place the earlier check had not looked, because that check covered `public` tables only. The
-- shipped share flow mints its download address with the service role (Edge Function `open-shared-evaluation`,
-- migration 023), so a customer would not have hit it, but an error where there was none is not a tidy-up.
--
-- The tables that refuse do so TODAY, with `permission denied for function my_business_ids`, `my_perm_businesses`
-- or `has_perm` - three helpers this project already keeps from anon. So this migration is not introducing a
-- pattern; it is finishing one that was applied to three functions and missed on four.
--
-- Rules touched: Security.md 4, 7. No decision of its own; it completes the grant pattern the schema already has.

revoke execute on function public.is_business_member(uuid) from anon;
revoke execute on function public.has_business_role(uuid, text[]) from anon;
revoke execute on function public.can_view_evaluation(uuid, uuid, uuid) from anon;
revoke execute on function public.is_assigned_to_appointment(uuid, uuid) from anon;

-- Said out loud rather than left implied, so a later reader does not "tidy" these away.
grant execute on function public.get_business_invite(text) to anon;
grant execute on function public.get_shared_evaluation(text) to anon;
grant execute on function public.can_read_evaluation_file(text) to anon;
