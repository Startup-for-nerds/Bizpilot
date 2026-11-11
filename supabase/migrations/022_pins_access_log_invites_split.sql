-- BizPilot migration 022 — Build D1: PIN on client links, evaluation access log, member invites and team list,
-- revenue/commission split between employees. Run AFTER 021. Safe to re-run.
--
-- What changes for people already using 021:
--   * Every client link now needs a 6-digit PIN. Links made before this update had no PIN and are switched off here;
--     make a new link (the PIN is shown once, next to the link).
--   * Appointments with several employees now carry a share (%) per employee, equal unless changed. When the job is done the
--     shares are copied to the sale, and staff performance and commissions follow each share. Older sales keep crediting
--     the one employee on the sale (100%).

------------------------------------------------------------------
-- 1. Evaluation access log (owner/admin can read; nobody can change or delete entries)
------------------------------------------------------------------
create table if not exists public.evaluation_access_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  evaluation_id uuid,                -- no foreign key: the entry outlives a deleted evaluation
  evaluation_title text,
  customer_id uuid,
  share_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  actor_label text,                  -- the person's email, or "Link: <label>" for a client link
  action text not null check (action in ('created','edited','deleted','opened','access_denied',
                                         'link_created','link_switched_off','link_opened','link_wrong_pin','link_locked','link_blocked')),
  detail text,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists evaluation_access_log_business_idx on public.evaluation_access_log (business_id, created_at desc);
create index if not exists evaluation_access_log_eval_idx on public.evaluation_access_log (evaluation_id, created_at desc);
alter table public.evaluation_access_log enable row level security;
drop policy if exists "Owner and admins can read the access log" on public.evaluation_access_log;
create policy "Owner and admins can read the access log" on public.evaluation_access_log for select
  using (public.has_business_role(business_id, array['owner','admin']));
-- No insert/update/delete policies: entries are written only by the functions below.
revoke insert, update, delete on public.evaluation_access_log from anon, authenticated;

create or replace function public.block_log_update()
returns trigger language plpgsql as $$
begin
  raise exception 'Access log entries cannot be changed';
end $$;
drop trigger if exists evaluation_access_log_no_update on public.evaluation_access_log;
create trigger evaluation_access_log_no_update before update on public.evaluation_access_log for each row execute function public.block_log_update();

-- Write one entry. Internal: not callable from the app.
create or replace function public.log_evaluation_event(p_business uuid, p_evaluation uuid, p_share uuid, p_action text, p_detail text, p_actor_label text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_title text; v_customer uuid; v_label text := p_actor_label; hdr json;
begin
  if p_business is null or not exists (select 1 from public.businesses where id = p_business) then return; end if; -- e.g. the business is being deleted
  select title, customer_id into v_title, v_customer from public.evaluations where id = p_evaluation;
  if v_label is null and uid is not null then select email into v_label from auth.users where id = uid; end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::json; exception when others then hdr := null; end;
  insert into public.evaluation_access_log (business_id, evaluation_id, evaluation_title, customer_id, share_id, actor_id, actor_label, action, detail, ip, user_agent)
  values (p_business, p_evaluation, v_title, v_customer, p_share, uid, v_label, p_action, p_detail,
          nullif(trim(split_part(coalesce(hdr->>'x-forwarded-for', hdr->>'x-real-ip', ''), ',', 1)), ''), left(hdr->>'user-agent', 300));
end $$;
revoke all on function public.log_evaluation_event(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;

-- Changes to evaluations are logged automatically
create or replace function public.evaluations_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_evaluation_event(new.business_id, new.id, null, 'created', case when new.file_name is not null then 'File: ' || new.file_name end);
  elsif tg_op = 'UPDATE' then
    if new.title is distinct from old.title or new.summary is distinct from old.summary or new.evaluation_date is distinct from old.evaluation_date then
      perform public.log_evaluation_event(new.business_id, new.id, null, 'edited', null);
    elsif new.appointment_id is null and old.appointment_id is not null then
      perform public.log_evaluation_event(new.business_id, new.id, null, 'edited', 'Appointment deleted; now visible only to the author and owner/admins');
    end if;
  else
    insert into public.evaluation_access_log (business_id, evaluation_id, evaluation_title, customer_id, actor_id, actor_label, action)
    select old.business_id, old.id, old.title, old.customer_id, auth.uid(), (select email from auth.users where id = auth.uid()), 'deleted'
     where exists (select 1 from public.businesses where id = old.business_id);
  end if;
  return null;
end $$;
drop trigger if exists evaluations_audit on public.evaluations;
create trigger evaluations_audit after insert or update or delete on public.evaluations for each row execute function public.evaluations_audit();

------------------------------------------------------------------
-- 2. PIN on client links
------------------------------------------------------------------
alter table public.evaluation_shares add column if not exists pin_hash text;
alter table public.evaluation_shares add column if not exists pin_salt text;
alter table public.evaluation_shares add column if not exists failed_attempts int not null default 0;
alter table public.evaluation_shares add column if not exists locked_at timestamptz;
alter table public.evaluation_shares add column if not exists unlocked_until timestamptz;

create or replace function public.evaluation_shares_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_evaluation_event(new.business_id, new.evaluation_id, new.id, 'link_created',
      coalesce(new.label, 'Link') || ', works until ' || to_char(new.expires_at at time zone 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM'));
  elsif new.revoked_at is not null and old.revoked_at is null then
    perform public.log_evaluation_event(new.business_id, new.evaluation_id, new.id, 'link_switched_off', coalesce(new.label, 'Link'));
  end if;
  return null;
end $$;
drop trigger if exists evaluation_shares_audit on public.evaluation_shares;
create trigger evaluation_shares_audit after insert or update on public.evaluation_shares for each row execute function public.evaluation_shares_audit();

-- Links made before PINs existed are switched off (they cannot be unlocked).
update public.evaluation_shares set revoked_at = now() where pin_hash is null and revoked_at is null;

-- The secret columns (link hash, PIN hash and salt) are never readable from the app, even by people who may see the link list.
revoke select on public.evaluation_shares from anon, authenticated;
grant select (id, business_id, evaluation_id, label, expires_at, revoked_at, locked_at, failed_attempts, opened_count, last_opened_at, created_by, created_at)
  on public.evaluation_shares to authenticated;

create or replace function public.share_pin_hash(p_salt text, p_pin text)
returns text language sql immutable as $$ select encode(sha256(convert_to(p_salt || ':' || p_pin, 'utf8')), 'hex') $$;

drop function if exists public.create_evaluation_share(uuid, text, int);
create or replace function public.create_evaluation_share(p_evaluation_id uuid, p_label text, p_days int default 7)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.evaluations; v_token text; v_pin text; v_salt text; v_id uuid; v_exp timestamptz;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into e from public.evaluations where id = p_evaluation_id;
  if not found or not public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id) then raise exception 'Evaluation not found'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'A link can last from 1 to 30 days'; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  -- 6 random digits from the secure random source behind gen_random_uuid
  v_pin := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  v_salt := replace(gen_random_uuid()::text, '-', '');
  v_exp := now() + make_interval(days => p_days);
  insert into public.evaluation_shares (business_id, evaluation_id, token_hash, label, expires_at, created_by, pin_hash, pin_salt)
  values (e.business_id, e.id, encode(sha256(convert_to(v_token, 'utf8')), 'hex'), nullif(trim(p_label), ''), v_exp, uid, public.share_pin_hash(v_salt, v_pin), v_salt)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'pin', v_pin, 'expires_at', v_exp);
end $$;
revoke all on function public.create_evaluation_share(uuid, text, int) from public, anon;
grant execute on function public.create_evaluation_share(uuid, text, int) to authenticated;

-- Step 1 of the public page: is this link usable? Shows only the business name before the PIN is entered.
create or replace function public.get_shared_evaluation(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh public.evaluation_shares; b_name text;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then return null; end if;
  select * into sh from public.evaluation_shares where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or not exists (select 1 from public.evaluations where id = sh.evaluation_id) then return null; end if;
  if sh.revoked_at is not null or sh.expires_at <= now() then
    perform public.log_evaluation_event(sh.business_id, sh.evaluation_id, sh.id, 'link_blocked',
      case when sh.revoked_at is not null then 'Switched-off link was used' else 'Expired link was used' end, 'Link: ' || coalesce(sh.label, 'no label'));
    return null;
  end if;
  select name into b_name from public.businesses where id = sh.business_id;
  if sh.locked_at is not null then return jsonb_build_object('status', 'locked', 'business_name', b_name); end if;
  return jsonb_build_object('status', 'pin_required', 'business_name', b_name, 'attempts_left', greatest(0, 5 - sh.failed_attempts));
end $$;
revoke all on function public.get_shared_evaluation(text) from public;
grant execute on function public.get_shared_evaluation(text) to anon, authenticated;

-- Step 2: check the PIN. Never raises (so the failed-attempt count is always saved). 5 wrong PINs lock the link for good.
create or replace function public.unlock_shared_evaluation(p_token text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh public.evaluation_shares; e public.evaluations; b_name text; c_name text; who text;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then return null; end if;
  select * into sh from public.evaluation_shares where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') for update;
  if not found then return null; end if;
  select * into e from public.evaluations where id = sh.evaluation_id;
  if not found then return null; end if;
  who := 'Link: ' || coalesce(sh.label, 'no label');
  if sh.revoked_at is not null or sh.expires_at <= now() then
    perform public.log_evaluation_event(sh.business_id, e.id, sh.id, 'link_blocked', 'PIN entered on a switched-off or expired link', who);
    return null;
  end if;
  if sh.locked_at is not null then
    perform public.log_evaluation_event(sh.business_id, e.id, sh.id, 'link_blocked', 'PIN entered on a locked link', who);
    return jsonb_build_object('status', 'locked');
  end if;
  if sh.pin_hash is null or coalesce(p_pin, '') !~ '^[0-9]{6}$' or public.share_pin_hash(sh.pin_salt, p_pin) <> sh.pin_hash then
    update public.evaluation_shares set failed_attempts = failed_attempts + 1,
           locked_at = case when failed_attempts + 1 >= 5 then now() else null end
     where id = sh.id returning * into sh;
    if sh.locked_at is not null then
      perform public.log_evaluation_event(sh.business_id, e.id, sh.id, 'link_locked', 'Locked after 5 wrong PINs', who);
      return jsonb_build_object('status', 'locked');
    end if;
    perform public.log_evaluation_event(sh.business_id, e.id, sh.id, 'link_wrong_pin', 'Wrong PIN (' || sh.failed_attempts || ' of 5)', who);
    return jsonb_build_object('status', 'wrong_pin', 'attempts_left', 5 - sh.failed_attempts);
  end if;
  update public.evaluation_shares set opened_count = opened_count + 1, last_opened_at = now(), unlocked_until = now() + interval '10 minutes' where id = sh.id;
  perform public.log_evaluation_event(sh.business_id, e.id, sh.id, 'link_opened', null, who);
  select name into b_name from public.businesses where id = e.business_id;
  select name into c_name from public.customers where id = e.customer_id;
  return jsonb_build_object('status', 'ok', 'title', e.title, 'evaluation_date', e.evaluation_date, 'summary', e.summary, 'business_name', b_name,
    'client_name', c_name, 'file_name', e.file_name, 'file_path', e.file_path, 'mime_type', e.mime_type, 'expires_at', sh.expires_at);
end $$;
-- Guard: migration 023 makes the PIN check callable only by the open-shared-evaluation Edge Function and files staff-only.
-- Re-running 022 after 023 must not undo that, so these two steps only run while anon may still call the PIN check.
do $guard$ begin
if has_function_privilege('anon', 'public.unlock_shared_evaluation(text, text)', 'execute') then
revoke all on function public.unlock_shared_evaluation(text, text) from public;
grant execute on function public.unlock_shared_evaluation(text, text) to anon, authenticated;

-- Files: staff who may open the evaluation, or a link only during the 10 minutes after its correct PIN.
create or replace function public.can_read_evaluation_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evaluations e where e.file_path = p_name and (
      public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id)
      or exists (select 1 from public.evaluation_shares s where s.evaluation_id = e.id and s.revoked_at is null and s.locked_at is null
                   and s.expires_at > now() and s.unlocked_until > now())));
$$;
end if;
end $guard$;

-- Staff open an evaluation's file through this, so the open is logged. People without access get nothing, and the attempt is logged.
create or replace function public.open_evaluation(p_evaluation_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.evaluations;
begin
  if uid is null then return null; end if;
  select * into e from public.evaluations where id = p_evaluation_id;
  if not found then return null; end if;
  if not public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id) then
    perform public.log_evaluation_event(e.business_id, e.id, null, 'access_denied', 'Tried to open an evaluation without access');
    return null;
  end if;
  perform public.log_evaluation_event(e.business_id, e.id, null, 'opened', case when e.file_name is not null then 'File: ' || e.file_name end);
  return jsonb_build_object('file_path', e.file_path);
end $$;
revoke all on function public.open_evaluation(uuid) from public, anon;
grant execute on function public.open_evaluation(uuid) to authenticated;

------------------------------------------------------------------
-- 3. Team: invites, member list, removing a member
------------------------------------------------------------------
-- The login-link guard now lets trusted database functions (accepting an invite, removing a member) set the link,
-- while direct changes from the app still need owner/admin.
create or replace function public.guard_staff_login_link()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.user_id is not null) or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id))
     and not public.has_business_role(new.business_id, array['owner','admin']) then
    raise exception 'Only the owner or an admin can link an employee to a login' using errcode = '42501';
  end if;
  return new;
end $$;

create table if not exists public.business_invites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  role text not null check (role in ('admin','manager','staff')),
  staff_id uuid,
  email text,
  label text,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete set null (staff_id)
);
create index if not exists business_invites_business_idx on public.business_invites (business_id, created_at desc);
alter table public.business_invites enable row level security;
drop policy if exists "Owner and admins can view invites" on public.business_invites;
create policy "Owner and admins can view invites" on public.business_invites for select using (public.has_business_role(business_id, array['owner','admin']));
-- written only by the functions below. The link hash is never readable from the app.
revoke select on public.business_invites from anon, authenticated;
grant select (id, business_id, role, staff_id, email, label, expires_at, revoked_at, accepted_at, accepted_by, created_by, created_at)
  on public.business_invites to authenticated;

create or replace function public.create_business_invite(p_business_id uuid, p_role text, p_staff_id uuid, p_email text, p_label text, p_days int default 7)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_token text; v_id uuid; v_exp timestamptz; v_email text := lower(nullif(trim(p_email), ''));
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then raise exception 'Only the owner or an admin can invite people' using errcode = '42501'; end if;
  if p_role not in ('admin','manager','staff') then raise exception 'Choose a role: admin, manager or staff'; end if;
  if p_role = 'admin' and not public.has_business_role(p_business_id, array['owner']) then raise exception 'Only the owner can invite an admin' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'An invite can last from 1 to 30 days'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right'; end if;
  if v_email is not null and exists (select 1 from public.business_members bm join auth.users u on u.id = bm.user_id where bm.business_id = p_business_id and lower(u.email) = v_email) then
    raise exception 'That person is already a member of this business'; end if;
  if p_staff_id is not null then
    if not exists (select 1 from public.staff_members where id = p_staff_id and business_id = p_business_id) then raise exception 'Employee not found in this business'; end if;
    if exists (select 1 from public.staff_members where id = p_staff_id and user_id is not null) then raise exception 'That employee is already linked to a login'; end if;
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_exp := now() + make_interval(days => p_days);
  insert into public.business_invites (business_id, role, staff_id, email, label, token_hash, expires_at, created_by)
  values (p_business_id, p_role, p_staff_id, v_email, nullif(trim(p_label), ''), encode(sha256(convert_to(v_token, 'utf8')), 'hex'), v_exp, uid)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_exp);
end $$;
revoke all on function public.create_business_invite(uuid, text, uuid, text, text, int) from public, anon;
grant execute on function public.create_business_invite(uuid, text, uuid, text, text, int) to authenticated;

create or replace function public.revoke_business_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.business_invites;
begin
  select * into i from public.business_invites where id = p_invite_id;
  if not found or not public.has_business_role(i.business_id, array['owner','admin']) then raise exception 'Invite not found'; end if;
  update public.business_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite_id;
end $$;
revoke all on function public.revoke_business_invite(uuid) from public, anon;
grant execute on function public.revoke_business_invite(uuid) to authenticated;

-- What the join page shows before accepting. Same empty answer for unknown, used, switched-off and expired invites.
create or replace function public.get_business_invite(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i public.business_invites;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then return null; end if;
  select * into i from public.business_invites where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at <= now() then return null; end if;
  return jsonb_build_object('business_name', (select name from public.businesses where id = i.business_id), 'role', i.role,
    'employee_name', (select name from public.staff_members where id = i.staff_id), 'email_required', i.email is not null, 'expires_at', i.expires_at);
end $$;
revoke all on function public.get_business_invite(text) from public;
grant execute on function public.get_business_invite(text) to anon, authenticated;

create or replace function public.accept_business_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.business_invites; v_email text;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into i from public.business_invites where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at <= now() then
    raise exception 'This invite does not work. It may have expired, been used or been switched off. Ask for a new one'; end if;
  select lower(email) into v_email from auth.users where id = uid;
  if i.email is not null and i.email <> coalesce(v_email, '') then raise exception 'This invite is for a different email address. Sign in with the invited email'; end if;
  if exists (select 1 from public.business_members where business_id = i.business_id and user_id = uid) then raise exception 'You are already a member of this business'; end if;
  insert into public.business_members (business_id, user_id, role) values (i.business_id, uid, i.role);
  if i.staff_id is not null then
    update public.staff_members set user_id = uid where id = i.staff_id and business_id = i.business_id and user_id is null;
  end if;
  update public.business_invites set accepted_at = now(), accepted_by = uid where id = i.id;
  return i.business_id;
end $$;
revoke all on function public.accept_business_invite(text) from public, anon;
grant execute on function public.accept_business_invite(text) to authenticated;

-- Owner/admin: the people who can log in to this business
create or replace function public.business_team(p_business_id uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz, staff_id uuid, staff_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_business_role(p_business_id, array['owner','admin']) then return; end if;
  return query
    select bm.user_id, u.email::text, bm.role, bm.created_at, s.id, s.name
      from public.business_members bm join auth.users u on u.id = bm.user_id
      left join public.staff_members s on s.business_id = bm.business_id and s.user_id = bm.user_id
     where bm.business_id = p_business_id
     order by case bm.role when 'owner' then 0 when 'admin' then 1 when 'manager' then 2 else 3 end, u.email;
end $$;
revoke all on function public.business_team(uuid) from public, anon;
grant execute on function public.business_team(uuid) to authenticated;

-- Owner/admin: remove someone's access. The owner cannot be removed; only the owner can remove an admin; nobody removes themselves here.
create or replace function public.remove_business_member(p_business_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then raise exception 'Only the owner or an admin can remove people' using errcode = '42501'; end if;
  if p_user_id = uid then raise exception 'You cannot remove yourself'; end if;
  select role into r from public.business_members where business_id = p_business_id and user_id = p_user_id;
  if r is null then raise exception 'That person is not a member of this business'; end if;
  if r = 'owner' then raise exception 'The owner cannot be removed'; end if;
  if r = 'admin' and not public.has_business_role(p_business_id, array['owner']) then raise exception 'Only the owner can remove an admin' using errcode = '42501'; end if;
  delete from public.business_members where business_id = p_business_id and user_id = p_user_id;
  update public.staff_members set user_id = null where business_id = p_business_id and user_id = p_user_id;
end $$;
revoke all on function public.remove_business_member(uuid, uuid) from public, anon;
grant execute on function public.remove_business_member(uuid, uuid) to authenticated;

------------------------------------------------------------------
-- 4. Revenue and commission split
------------------------------------------------------------------
alter table public.appointment_staff add column if not exists share_percent numeric(5,2);
-- Equal shares for appointments saved before this update (the lead takes any rounding remainder)
with x as (
  select ast.id, ast.appointment_id, (a.staff_id = ast.staff_id) as is_lead,
         count(*) over (partition by ast.appointment_id) as n,
         row_number() over (partition by ast.appointment_id order by (a.staff_id = ast.staff_id) desc, ast.created_at, ast.id) as rn
    from public.appointment_staff ast join public.appointments a on a.id = ast.appointment_id
   where ast.share_percent is null
)
update public.appointment_staff t
   set share_percent = case when x.rn = 1 then 100 - trunc(100.0 / x.n, 2) * (x.n - 1) else trunc(100.0 / x.n, 2) end
  from x where x.id = t.id;
alter table public.appointment_staff alter column share_percent set not null;
alter table public.appointment_staff drop constraint if exists appointment_staff_share_check;
alter table public.appointment_staff add constraint appointment_staff_share_check check (share_percent > 0 and share_percent <= 100);

create table if not exists public.sale_staff (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null,
  staff_id uuid not null,
  share_percent numeric(5,2) not null check (share_percent > 0 and share_percent <= 100),
  created_at timestamptz not null default now(),
  unique (sale_id, staff_id),
  foreign key (business_id, sale_id) references public.sales (business_id, id) on delete cascade,
  foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete restrict
);
create index if not exists sale_staff_staff_idx on public.sale_staff (business_id, staff_id);
alter table public.sale_staff enable row level security;
drop policy if exists "Members can view sale staff" on public.sale_staff;
create policy "Members can view sale staff" on public.sale_staff for select using (public.is_business_member(business_id));
-- written only by database functions/triggers

-- When an appointment is completed (its sale is linked), copy the employees and their shares to the sale.
create or replace function public.copy_appointment_shares_to_sale()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sale_id is not null and old.sale_id is null then
    insert into public.sale_staff (business_id, sale_id, staff_id, share_percent)
    select new.business_id, new.sale_id, ast.staff_id, ast.share_percent from public.appointment_staff ast where ast.appointment_id = new.id
    on conflict (sale_id, staff_id) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists appointments_copy_shares on public.appointments;
create trigger appointments_copy_shares after update of sale_id on public.appointments for each row execute function public.copy_appointment_shares_to_sale();

-- Picking one employee on a sale (Sales screen) gives that person 100% again.
create or replace function public.set_sale_staff(p_sale_id uuid, p_staff_id uuid)
returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.sales;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into s from public.sales where id = p_sale_id;
  if not found or not public.is_business_member(s.business_id) then raise exception 'Sale not found'; end if;
  if p_staff_id is not null and not exists (select 1 from public.staff_members where id = p_staff_id and business_id = s.business_id) then
    raise exception 'Staff member not found in this business'; end if;
  delete from public.sale_staff where sale_id = p_sale_id;
  update public.sales set staff_id = p_staff_id where id = p_sale_id returning * into s;
  return s;
end $$;

-- save_appointment gains the shares: p_shares[i] is the % for p_staff_ids[i]. Empty = equal split.
drop function if exists public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text);
create or replace function public.save_appointment(
  p_business_id uuid, p_id uuid, p_customer_id uuid, p_staff_ids uuid[], p_product_id uuid,
  p_service_name text, p_price numeric, p_starts_at timestamptz, p_duration int, p_notes text, p_shares numeric[] default null
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; prod public.products; v_name text; v_price numeric; ids uuid[]; shares numeric[]; sid uuid; n int; i int;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_starts_at is null then raise exception 'Choose a date and time'; end if;
  if p_duration is null or p_duration <= 0 or p_duration > 1440 then raise exception 'Duration must be between 1 minute and 24 hours'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;
  ids := coalesce(p_staff_ids, '{}');
  n := cardinality(ids);
  if n > 10 then raise exception 'At most 10 employees on one appointment'; end if;
  if (select count(distinct x) from unnest(ids) x) <> n then raise exception 'Each employee can be listed only once'; end if;
  foreach sid in array ids loop
    if not exists (select 1 from public.staff_members where id = sid and business_id = p_business_id) then raise exception 'Employee not found in this business'; end if;
  end loop;
  if p_shares is null or cardinality(p_shares) = 0 then
    shares := array(select case when g = 1 then 100 - trunc(100.0 / n, 2) * (n - 1) else trunc(100.0 / n, 2) end from generate_series(1, n) g);
  else
    if cardinality(p_shares) <> n then raise exception 'Give a share for each employee'; end if;
    if exists (select 1 from unnest(p_shares) x where x is null or x <= 0 or x > 100 or x <> round(x, 2)) then raise exception 'Each share must be more than 0%% and at most 100%%, with up to 2 decimals'; end if;
    if (select sum(x) from unnest(p_shares) x) <> 100 then raise exception 'The shares must add up to exactly 100%%'; end if;
    shares := p_shares;
  end if;
  v_name := nullif(trim(p_service_name), ''); v_price := p_price;
  if p_product_id is not null then
    select * into prod from public.products where id = p_product_id and business_id = p_business_id;
    if not found then raise exception 'Service not found in this business'; end if;
    v_name := coalesce(v_name, prod.name);
    if v_price is null then
      if lower(trim(prod.unit)) in ('hour', 'hours', 'hr', 'hrs', 'h') then v_price := round(prod.selling_price * p_duration / 60.0, 2);
      else v_price := prod.selling_price; end if;
    end if;
  end if;
  if v_name is null then raise exception 'Enter the service'; end if;
  if v_price is null or v_price < 0 then raise exception 'Price cannot be negative'; end if;

  if p_id is null then
    insert into public.appointments (business_id, customer_id, staff_id, product_id, service_name, price, starts_at, duration_minutes, notes, created_by)
    values (p_business_id, p_customer_id, ids[1], p_product_id, v_name, v_price, p_starts_at, p_duration, nullif(trim(p_notes), ''), uid)
    returning * into a;
  else
    select * into a from public.appointments where id = p_id and business_id = p_business_id for update;
    if not found then raise exception 'Appointment not found'; end if;
    if a.status in ('done', 'cancelled') then raise exception 'A % appointment cannot be edited', case a.status when 'done' then 'completed' else 'cancelled' end; end if;
    update public.appointments
       set customer_id = p_customer_id, staff_id = ids[1], product_id = p_product_id, service_name = v_name, price = v_price,
           starts_at = p_starts_at, duration_minutes = p_duration, notes = nullif(trim(p_notes), '')
     where id = p_id returning * into a;
  end if;
  delete from public.appointment_staff where appointment_id = a.id and not (staff_id = any (ids));
  for i in 1 .. n loop
    insert into public.appointment_staff (business_id, appointment_id, staff_id, share_percent) values (p_business_id, a.id, ids[i], shares[i])
    on conflict (appointment_id, staff_id) do update set share_percent = excluded.share_percent;
  end loop;
  return a;
end $$;
revoke all on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[]) from public, anon;
grant execute on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[]) to authenticated;

-- Commissions follow each employee's share of each sale (sale_staff), or 100% for the one employee on older/other sales.
create or replace function public.staff_commissions(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin','manager']) then raise exception 'Only the owner, admins and managers can see commissions' using errcode = '42501'; end if;
  with cr as (
    select sa.id, sa.business_id, sa.amount, sa.amount_paid, x.staff_id, x.share
      from public.sales sa
      cross join lateral (
        select ss.staff_id, ss.share_percent as share from public.sale_staff ss where ss.sale_id = sa.id
        union all
        select sa.staff_id, 100::numeric where sa.staff_id is not null and not exists (select 1 from public.sale_staff ss where ss.sale_id = sa.id)
      ) x
     where sa.business_id = p_business_id
       and (p_from is null or sa.sale_date >= p_from) and (p_to is null or sa.sale_date <= p_to)
  ), s as (
    select cr.*, coalesce(ed.commission_rate, 0) as emp_rate,
           (select coalesce(sum(i.line_total), 0) from public.sale_items i where i.sale_id = cr.id) as items_total,
           (select coalesce(sum(i.line_total * coalesce(sc.commission_rate, coalesce(ed.commission_rate, 0))), 0)
              from public.sale_items i left join public.service_commissions sc on sc.business_id = cr.business_id and sc.product_id = i.product_id
             where i.sale_id = cr.id) as weighted
      from cr left join public.employee_details ed on ed.business_id = cr.business_id and ed.staff_id = cr.staff_id
  ), c as (
    select s.*, s.amount * s.share / 100 as part, case when s.items_total > 0 then s.weighted / s.items_total else s.emp_rate end as eff_rate from s
  ), t as (
    select c.staff_id, c.part, case when c.amount > 0 then least(c.amount_paid, c.amount) * c.share / 100 else 0 end as part_paid,
           round(c.part * c.eff_rate / 100, 2) as commission,
           case when c.amount > 0 then round(c.part * c.eff_rate / 100 * least(c.amount_paid, c.amount) / c.amount, 2) else 0 end as earned
      from c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'staff_id', staff_id, 'jobs', jobs, 'revenue', revenue, 'collected', collected, 'commission', commission, 'earned', earned, 'pending', commission - earned)
      order by commission desc), '[]'::jsonb)
    into result
    from (select staff_id, count(*) as jobs, round(sum(part), 2) as revenue, round(sum(part_paid), 2) as collected, sum(commission) as commission, sum(earned) as earned
            from t group by staff_id) g;
  return result;
end $$;
revoke all on function public.staff_commissions(uuid, date, date) from public, anon;
grant execute on function public.staff_commissions(uuid, date, date) to authenticated;
