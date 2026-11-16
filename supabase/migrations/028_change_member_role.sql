-- BizPilot migration 028 — change a member's role after they joined (staff, manager, admin).
-- Run AFTER 027. Safe to re-run.
--
-- Rules
--   * Only the owner or an admin can change roles. Only the owner can make someone an admin or change an admin's role.
--   * The owner's role cannot be changed, and nobody changes their own role.
--   * The person's permission switches go back to the new role's template (any per-person changes are cleared),
--     so a promoted or demoted person never keeps leftovers from the old role.
--   * The audit log records the role change (existing trigger) and the cleared switches.

create or replace function public.set_member_role(p_business_id uuid, p_user_id uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_old text; v_email text; v_cleared jsonb;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then
    raise exception 'Only the owner or an admin can change roles' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('admin','manager','staff') then raise exception 'Choose a role: admin, manager or staff'; end if;
  if p_user_id = uid then raise exception 'You cannot change your own role'; end if;
  select bm.role into v_old from public.business_members bm where bm.business_id = p_business_id and bm.user_id = p_user_id for update;
  if v_old is null then raise exception 'That person is not a member of this business'; end if;
  if v_old = 'owner' then raise exception 'The owner''s role cannot be changed'; end if;
  if (v_old = 'admin' or p_role = 'admin') and not public.has_business_role(p_business_id, array['owner']) then
    raise exception 'Only the owner can make someone an admin or change an admin''s role' using errcode = '42501'; end if;
  if v_old = p_role then return jsonb_build_object('changed', false, 'role', v_old); end if;

  update public.business_members set role = p_role where business_id = p_business_id and user_id = p_user_id; -- audit trigger records role_changed
  delete from public.member_permissions mp where mp.business_id = p_business_id and mp.user_id = p_user_id returning mp.perms into v_cleared;
  if v_cleared is not null and v_cleared <> '{}'::jsonb then
    select u.email into v_email from auth.users u where u.id = p_user_id;
    perform public.audit_write(p_business_id, 'permissions_reset', 'member_permissions', null,
      jsonb_build_object('user_id', p_user_id, 'email', v_email, 'reason', 'role changed', 'from_role', v_old, 'to_role', p_role, 'cleared', v_cleared));
  end if;
  return jsonb_build_object('changed', true, 'role', p_role, 'from', v_old);
end $$;
revoke all on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
