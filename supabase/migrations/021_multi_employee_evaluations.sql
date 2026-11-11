-- BizPilot migration 021 — several employees per appointment, employee login link, confidential evaluations with expiring share links.
-- Run AFTER 020. Safe to re-run.
--
-- CONFIDENTIALITY RULES (evaluations hold sensitive personal information, often about children or patients)
--   * An evaluation can be opened ONLY by: (1) the person who wrote it (the signed-in author), (2) an employee assigned to the
--     appointment it belongs to, whose employee record is linked to their BizPilot login and who is still active or on leave, and
--     (3) the business owner and admins. Managers, front desk and everyone else in the business see nothing.
--   * The client or guardian receives it through a private link made by someone who can open it. Each link has a random secret
--     (only its hash is stored), expires after 1-30 days (default 7), can be switched off any time, and only works for that
--     one evaluation. Sharing is counted (opens, last opened).
--   * Files live in a PRIVATE storage bucket. Staff reach a file only through the same rule as above; the public reaches it only
--     while a valid link exists, using the short-lived download address the link page requests.
--   * Evaluations are never deleted when a client is deleted (the client cannot be deleted while they have evaluations).

------------------------------------------------------------------
-- 1. Link an employee to a BizPilot login (owner/admin only)
------------------------------------------------------------------
alter table public.staff_members add column if not exists user_id uuid references auth.users(id) on delete set null;
create unique index if not exists staff_members_login_unique on public.staff_members (business_id, user_id) where user_id is not null;

-- Only owner/admin may set or change the login link, even with a direct update.
-- Guard: migration 022 replaces this function with a safer version (PIN on links, invites). Re-running 021 after 022
-- must not put the old version back, so it is only created while 022 has not been applied.
do $guard$ begin
if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evaluation_shares' and column_name = 'pin_hash') then
create or replace function public.guard_staff_login_link()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' and new.user_id is not null) or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id) then
    if not public.has_business_role(new.business_id, array['owner','admin']) then
      raise exception 'Only the owner or an admin can link an employee to a login' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
end if;
end $guard$;
drop trigger if exists staff_members_guard_login on public.staff_members;
create trigger staff_members_guard_login before insert or update on public.staff_members for each row execute function public.guard_staff_login_link();

-- Link by the team member's email (or clear the link with a null email). The person must already be a member of this business.
create or replace function public.link_employee_login(p_staff_id uuid, p_email text)
returns public.staff_members
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); sm public.staff_members; target uuid;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into sm from public.staff_members where id = p_staff_id;
  if not found or not public.has_business_role(sm.business_id, array['owner','admin']) then raise exception 'Only the owner or an admin can link an employee to a login' using errcode = '42501'; end if;
  if nullif(trim(p_email), '') is null then
    update public.staff_members set user_id = null where id = p_staff_id returning * into sm; return sm;
  end if;
  select u.id into target from auth.users u where lower(u.email) = lower(trim(p_email));
  if target is null or not exists (select 1 from public.business_members bm where bm.business_id = sm.business_id and bm.user_id = target) then
    raise exception 'No team member with that email. They must have a BizPilot account and be added to this business first'; end if;
  if exists (select 1 from public.staff_members x where x.business_id = sm.business_id and x.user_id = target and x.id <> p_staff_id) then
    raise exception 'That login is already linked to another employee'; end if;
  update public.staff_members set user_id = target where id = p_staff_id returning * into sm;
  return sm;
end $$;
revoke all on function public.link_employee_login(uuid, text) from public, anon;
grant execute on function public.link_employee_login(uuid, text) to authenticated;

-- Owner/admin: who is linked (email shown), so the Employees screen can display it
create or replace function public.employee_logins(p_business_id uuid)
returns table (staff_id uuid, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_business_role(p_business_id, array['owner','admin']) then return; end if;
  return query select s.id, u.email::text from public.staff_members s join auth.users u on u.id = s.user_id where s.business_id = p_business_id;
end $$;
revoke all on function public.employee_logins(uuid) from public, anon;
grant execute on function public.employee_logins(uuid) to authenticated;

------------------------------------------------------------------
-- 2. Several employees on one appointment
------------------------------------------------------------------
create table if not exists public.appointment_staff (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  appointment_id uuid not null,
  staff_id uuid not null,
  created_at timestamptz not null default now(),
  unique (appointment_id, staff_id),
  foreign key (business_id, appointment_id) references public.appointments (business_id, id) on delete cascade,
  foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete restrict
);
create index if not exists appointment_staff_staff_idx on public.appointment_staff (business_id, staff_id);
alter table public.appointment_staff enable row level security;
drop policy if exists "Members can view appointment staff" on public.appointment_staff;
create policy "Members can view appointment staff" on public.appointment_staff for select using (public.is_business_member(business_id));
-- written only by save_appointment

insert into public.appointment_staff (business_id, appointment_id, staff_id)
select a.business_id, a.id, a.staff_id from public.appointments a
where a.staff_id is not null and not exists (select 1 from public.appointment_staff x where x.appointment_id = a.id and x.staff_id = a.staff_id);

-- Replace save_appointment: the employee argument is now a list. The first employee is the "lead":
-- appointments.staff_id keeps the lead, and the sale made when the job is done credits the lead
-- (staff performance and commission follow the sale's employee).
drop function if exists public.save_appointment(uuid, uuid, uuid, uuid, uuid, text, numeric, timestamptz, int, text);
create or replace function public.save_appointment(
  p_business_id uuid, p_id uuid, p_customer_id uuid, p_staff_ids uuid[], p_product_id uuid,
  p_service_name text, p_price numeric, p_starts_at timestamptz, p_duration int, p_notes text
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; prod public.products; v_name text; v_price numeric; ids uuid[]; sid uuid;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_starts_at is null then raise exception 'Choose a date and time'; end if;
  if p_duration is null or p_duration <= 0 or p_duration > 1440 then raise exception 'Duration must be between 1 minute and 24 hours'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;
  -- de-duplicate employees, keep the order (first = lead)
  select coalesce(array_agg(x order by o), '{}') into ids from (select x, min(o) o from unnest(coalesce(p_staff_ids, '{}')) with ordinality as t(x, o) group by x) d;
  if cardinality(ids) > 10 then raise exception 'At most 10 employees on one appointment'; end if;
  foreach sid in array ids loop
    if not exists (select 1 from public.staff_members where id = sid and business_id = p_business_id) then raise exception 'Employee not found in this business'; end if;
  end loop;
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
  insert into public.appointment_staff (business_id, appointment_id, staff_id)
    select p_business_id, a.id, x from unnest(ids) x on conflict (appointment_id, staff_id) do nothing;
  return a;
end $$;
revoke all on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text) from public, anon;
grant execute on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text) to authenticated;

------------------------------------------------------------------
-- 3. Evaluations
------------------------------------------------------------------
create table if not exists public.evaluations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  appointment_id uuid,
  title text not null check (length(trim(title)) > 0),
  evaluation_date date not null default current_date,
  summary text,
  file_path text,
  file_name text,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  author_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete restrict,
  foreign key (business_id, appointment_id) references public.appointments (business_id, id) on delete set null (appointment_id),
  check (file_path is not null or nullif(trim(summary), '') is not null)
);
create index if not exists evaluations_customer_idx on public.evaluations (business_id, customer_id, evaluation_date desc);
create index if not exists evaluations_appointment_idx on public.evaluations (business_id, appointment_id);
create index if not exists evaluations_file_idx on public.evaluations (file_path);

drop trigger if exists evaluations_updated_at on public.evaluations;
create trigger evaluations_updated_at before update on public.evaluations for each row execute function public.set_updated_at();
create or replace function public.lock_evaluation_fields()
returns trigger language plpgsql as $$
begin
  if new.business_id <> old.business_id or new.author_id <> old.author_id or new.customer_id <> old.customer_id
     or new.file_path is distinct from old.file_path or new.appointment_id is distinct from old.appointment_id and new.appointment_id is not null then
    raise exception 'The client, author, appointment and file of an evaluation cannot be changed. Create a new evaluation instead';
  end if;
  return new;
end $$;
drop trigger if exists evaluations_lock on public.evaluations;
create trigger evaluations_lock before update on public.evaluations for each row execute function public.lock_evaluation_fields();

-- Is the signed-in user an employee assigned to this appointment (through a linked login)?
create or replace function public.is_assigned_to_appointment(p_business uuid, p_appointment uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_appointment is not null and exists (
    select 1 from public.appointment_staff a join public.staff_members s on s.id = a.staff_id and s.business_id = a.business_id
     where a.appointment_id = p_appointment and a.business_id = p_business and s.user_id = auth.uid() and s.status in ('active', 'on_leave'));
$$;

-- The single confidentiality rule: author, assigned (linked) employee, owner/admin.
create or replace function public.can_view_evaluation(p_business uuid, p_appointment uuid, p_author uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_business_member(p_business) and (
    p_author = auth.uid() or public.has_business_role(p_business, array['owner','admin']) or public.is_assigned_to_appointment(p_business, p_appointment));
$$;

alter table public.evaluations enable row level security;
drop policy if exists "Authorized people can view evaluations" on public.evaluations;
create policy "Authorized people can view evaluations" on public.evaluations for select
  using (public.can_view_evaluation(business_id, appointment_id, author_id));
drop policy if exists "Authorized people can add evaluations" on public.evaluations;
create policy "Authorized people can add evaluations" on public.evaluations for insert to authenticated
  with check (author_id = auth.uid() and public.is_business_member(business_id)
    and (appointment_id is null or public.has_business_role(business_id, array['owner','admin']) or public.is_assigned_to_appointment(business_id, appointment_id)));
drop policy if exists "Author or admin can edit evaluations" on public.evaluations;
create policy "Author or admin can edit evaluations" on public.evaluations for update
  using (author_id = auth.uid() or public.has_business_role(business_id, array['owner','admin']))
  with check (author_id = auth.uid() or public.has_business_role(business_id, array['owner','admin']));
drop policy if exists "Author or admin can delete evaluations" on public.evaluations;
create policy "Author or admin can delete evaluations" on public.evaluations for delete
  using (author_id = auth.uid() or public.has_business_role(business_id, array['owner','admin']));

------------------------------------------------------------------
-- 4. Share links for the client / guardian
------------------------------------------------------------------
create table if not exists public.evaluation_shares (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  evaluation_id uuid not null,
  token_hash text not null unique,
  label text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  opened_count int not null default 0,
  last_opened_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, evaluation_id) references public.evaluations (business_id, id) on delete cascade
);
create index if not exists evaluation_shares_eval_idx on public.evaluation_shares (business_id, evaluation_id);
alter table public.evaluation_shares enable row level security;
drop policy if exists "Authorized people can view shares" on public.evaluation_shares;
create policy "Authorized people can view shares" on public.evaluation_shares for select
  using (exists (select 1 from public.evaluations e where e.id = evaluation_id and e.business_id = evaluation_shares.business_id and public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id)));
-- no direct writes: shares are made and switched off only by the functions below

-- Guard: migration 022 replaces this function with a safer version (PIN on links, invites). Re-running 021 after 022
-- must not put the old version back, so it is only created while 022 has not been applied.
do $guard$ begin
if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evaluation_shares' and column_name = 'pin_hash') then
create or replace function public.create_evaluation_share(p_evaluation_id uuid, p_label text, p_days int default 7)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.evaluations; v_token text; v_id uuid; v_exp timestamptz;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into e from public.evaluations where id = p_evaluation_id;
  if not found or not public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id) then raise exception 'Evaluation not found'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'A link can last from 1 to 30 days'; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_exp := now() + make_interval(days => p_days);
  insert into public.evaluation_shares (business_id, evaluation_id, token_hash, label, expires_at, created_by)
  values (e.business_id, e.id, encode(sha256(convert_to(v_token, 'utf8')), 'hex'), nullif(trim(p_label), ''), v_exp, uid) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_exp);
end $$;
revoke all on function public.create_evaluation_share(uuid, text, int) from public, anon;
grant execute on function public.create_evaluation_share(uuid, text, int) to authenticated;
end if;
end $guard$;

create or replace function public.revoke_evaluation_share(p_share_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); sh public.evaluation_shares; e public.evaluations;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into sh from public.evaluation_shares where id = p_share_id;
  if not found then raise exception 'Link not found'; end if;
  select * into e from public.evaluations where id = sh.evaluation_id;
  if not public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id) then raise exception 'Link not found'; end if;
  update public.evaluation_shares set revoked_at = coalesce(revoked_at, now()) where id = p_share_id;
end $$;
revoke all on function public.revoke_evaluation_share(uuid) from public, anon;
grant execute on function public.revoke_evaluation_share(uuid) to authenticated;

-- Used by the public link page (no sign-in). Every failure gives the same answer so nothing can be probed.
-- Guard: migration 022 replaces this function with a safer version (PIN on links, invites). Re-running 021 after 022
-- must not put the old version back, so it is only created while 022 has not been applied.
do $guard$ begin
if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evaluation_shares' and column_name = 'pin_hash') then
create or replace function public.get_shared_evaluation(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh public.evaluation_shares; e public.evaluations; b_name text; c_name text;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then return null; end if;
  select * into sh from public.evaluation_shares where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or sh.revoked_at is not null or sh.expires_at <= now() then return null; end if;
  select * into e from public.evaluations where id = sh.evaluation_id;
  if not found then return null; end if;
  update public.evaluation_shares set opened_count = opened_count + 1, last_opened_at = now() where id = sh.id;
  select name into b_name from public.businesses where id = e.business_id;
  select name into c_name from public.customers where id = e.customer_id;
  return jsonb_build_object('title', e.title, 'evaluation_date', e.evaluation_date, 'summary', e.summary, 'business_name', b_name, 'client_name', c_name,
    'file_name', e.file_name, 'file_path', e.file_path, 'mime_type', e.mime_type, 'expires_at', sh.expires_at);
end $$;
revoke all on function public.get_shared_evaluation(text) from public;
grant execute on function public.get_shared_evaluation(text) to anon, authenticated;
end if;
end $guard$;

------------------------------------------------------------------
-- 5. Private storage bucket
------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evaluations', 'evaluations', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set public = false, file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

-- Read: staff who may open the evaluation, or anyone while a valid share link exists for that exact file.
-- The check is a security-definer function so it also works for the signed-out client (who has no table access).
-- Guard: migration 022 replaces this function with a safer version (PIN on links, invites). Re-running 021 after 022
-- must not put the old version back, so it is only created while 022 has not been applied.
do $guard$ begin
if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evaluation_shares' and column_name = 'pin_hash') then
create or replace function public.can_read_evaluation_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evaluations e where e.file_path = p_name and (
      public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id)
      or exists (select 1 from public.evaluation_shares s where s.evaluation_id = e.id and s.revoked_at is null and s.expires_at > now())));
$$;
revoke all on function public.can_read_evaluation_file(text) from public;
grant execute on function public.can_read_evaluation_file(text) to anon, authenticated;
end if;
end $guard$;
drop policy if exists "Evaluations: authorized staff or valid link can read" on storage.objects;
create policy "Evaluations: authorized staff or valid link can read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'evaluations' and public.can_read_evaluation_file(name));

-- Upload: any member of the business (the evaluation row itself is permission-checked, and an unreferenced file is unreadable)
drop policy if exists "Evaluations: members can upload" on storage.objects;
create policy "Evaluations: members can upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'evaluations' and public.is_business_member(public.storage_business_id(name)));

-- Delete: an unreferenced file (after its row is gone, or a failed upload), or owner/admin
drop policy if exists "Evaluations: delete orphaned files or as admin" on storage.objects;
create policy "Evaluations: delete orphaned files or as admin" on storage.objects for delete to authenticated
  using (bucket_id = 'evaluations' and (
    public.has_business_role(public.storage_business_id(name), array['owner','admin'])
    or (public.is_business_member(public.storage_business_id(name)) and not exists (select 1 from public.evaluations e where e.file_path = name))));
