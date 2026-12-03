-- BizPilot migration 017 — Employees for every industry, service default duration, hourly pricing of appointments.
-- Run AFTER 016. Safe to re-run.
--
-- Rules
--   * The staff list from 016 becomes the Employees database, available to every business (not only Services).
--     The table keeps its name (staff_members); the app calls it Employees.
--   * Employment status: active, on_leave, resigned, terminated. Only "active" people can be picked for new sales and
--     appointments (staff_members.active is kept in step with the status automatically). Resigned/terminated people keep an
--     end date and stay in the database, so past sales, appointments and staff performance never change.
--   * Personal details (email, address, emergency contact, hire date, reason for leaving, notes) live in a separate table,
--     employee_details, readable and writable only by owner/admin/manager. Everyone in the business can still see names,
--     positions and status (needed to pick a person on a sale).
--   * A service can have a usual duration (products.default_duration_minutes). A service whose unit is "hour" is priced per hour:
--     when an appointment is saved without a price, price = hourly rate x duration. Other units are flat prices.

alter table public.products add column if not exists default_duration_minutes int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'products_default_duration_check') then
    alter table public.products add constraint products_default_duration_check
      check (default_duration_minutes is null or (default_duration_minutes > 0 and default_duration_minutes <= 1440));
  end if;
end $$;

------------------------------------------------------------------
-- Employment status
------------------------------------------------------------------
alter table public.staff_members add column if not exists status text not null default 'active';
alter table public.staff_members add column if not exists end_date date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_members_status_check') then
    alter table public.staff_members add constraint staff_members_status_check check (status in ('active', 'on_leave', 'resigned', 'terminated'));
  end if;
end $$;
-- staff switched off in 016 (Inactive) become "on leave" so nobody is silently marked as having left
update public.staff_members set status = 'on_leave' where active = false and status = 'active';

create or replace function public.staff_sync_status()
returns trigger language plpgsql as $$
begin
  new.active := (new.status = 'active');
  if new.status in ('resigned', 'terminated') then new.end_date := coalesce(new.end_date, current_date);
  else new.end_date := null; end if;
  return new;
end $$;
drop trigger if exists staff_members_sync_status on public.staff_members;
create trigger staff_members_sync_status before insert or update on public.staff_members for each row execute function public.staff_sync_status();

------------------------------------------------------------------
-- Private details (managers only)
------------------------------------------------------------------
create table if not exists public.employee_details (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_id uuid not null,
  email text,
  address text,
  emergency_name text,
  emergency_phone text,
  hire_date date,
  end_reason text,
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, staff_id),
  foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete cascade
);
drop trigger if exists employee_details_updated_at on public.employee_details;
create trigger employee_details_updated_at before update on public.employee_details for each row execute function public.set_updated_at();
drop trigger if exists employee_details_lock_business on public.employee_details;
create trigger employee_details_lock_business before update on public.employee_details for each row execute function public.prevent_business_change();

alter table public.employee_details enable row level security;
drop policy if exists "Managers can view employee details" on public.employee_details;
create policy "Managers can view employee details" on public.employee_details for select
  using (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Managers can add employee details" on public.employee_details;
create policy "Managers can add employee details" on public.employee_details for insert to authenticated
  with check (public.has_business_role(business_id, array['owner','admin','manager']) and created_by = auth.uid());
drop policy if exists "Managers can update employee details" on public.employee_details;
create policy "Managers can update employee details" on public.employee_details for update
  using (public.has_business_role(business_id, array['owner','admin','manager']))
  with check (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Managers can delete employee details" on public.employee_details;
create policy "Managers can delete employee details" on public.employee_details for delete
  using (public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- Appointments: hourly services are priced by duration when no price is given
------------------------------------------------------------------
create or replace function public.save_appointment(
  p_business_id uuid, p_id uuid, p_customer_id uuid, p_staff_id uuid, p_product_id uuid,
  p_service_name text, p_price numeric, p_starts_at timestamptz, p_duration int, p_notes text
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; prod public.products; v_name text; v_price numeric;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_starts_at is null then raise exception 'Choose a date and time'; end if;
  if p_duration is null or p_duration <= 0 or p_duration > 1440 then raise exception 'Duration must be between 1 minute and 24 hours'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;
  if p_staff_id is not null and not exists (select 1 from public.staff_members where id = p_staff_id and business_id = p_business_id) then
    raise exception 'Employee not found in this business'; end if;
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
    values (p_business_id, p_customer_id, p_staff_id, p_product_id, v_name, v_price, p_starts_at, p_duration, nullif(trim(p_notes), ''), uid)
    returning * into a;
  else
    select * into a from public.appointments where id = p_id and business_id = p_business_id for update;
    if not found then raise exception 'Appointment not found'; end if;
    if a.status in ('done', 'cancelled') then raise exception 'A % appointment cannot be edited', case a.status when 'done' then 'completed' else 'cancelled' end; end if;
    update public.appointments
       set customer_id = p_customer_id, staff_id = p_staff_id, product_id = p_product_id, service_name = v_name, price = v_price,
           starts_at = p_starts_at, duration_minutes = p_duration, notes = nullif(trim(p_notes), '')
     where id = p_id returning * into a;
  end if;
  return a;
end $$;
revoke all on function public.save_appointment(uuid, uuid, uuid, uuid, uuid, text, numeric, timestamptz, int, text) from public, anon;
grant execute on function public.save_appointment(uuid, uuid, uuid, uuid, uuid, text, numeric, timestamptz, int, text) to authenticated;
