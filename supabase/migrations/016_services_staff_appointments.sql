-- BizPilot migration 016 — Phase 0.5 (step 4): Service providers — staff, appointments/jobs, staff performance.
-- Run AFTER 015. Safe to re-run.
--
-- Rules
--   * "Services" is an optional module (businesses.modules.services). Professional Services businesses get it by default.
--   * Staff (service providers) are a simple list per business. They do NOT need a login.
--     Only owner/admin/manager can add, edit or remove staff. Staff who have sales or appointments cannot be deleted
--     (deactivate them instead), so history stays correct.
--   * A sale can name the staff member who did the work (sales.staff_id). Performance = revenue and number of sales per
--     staff member, taken from the sales themselves, so it always matches the Sales and Profit reports.
--   * An appointment (job) is a booking: customer, service, staff, start time, price, status
--     booked -> in_progress -> done, or cancelled. Marking it done creates the sale in the same step (complete_appointment),
--     so revenue is recorded once and never twice.
--   * Appointments change only through the functions below (any member), never by direct table writes.

------------------------------------------------------------------
-- Staff
------------------------------------------------------------------
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  title text,
  phone text,
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index if not exists staff_members_business_name_idx on public.staff_members (business_id, name);

drop trigger if exists staff_members_updated_at on public.staff_members;
create trigger staff_members_updated_at before update on public.staff_members for each row execute function public.set_updated_at();
drop trigger if exists staff_members_lock_business on public.staff_members;
create trigger staff_members_lock_business before update on public.staff_members for each row execute function public.prevent_business_change();

alter table public.staff_members enable row level security;
drop policy if exists "Members can view staff" on public.staff_members;
create policy "Members can view staff" on public.staff_members for select using (public.is_business_member(business_id));
drop policy if exists "Managers can add staff" on public.staff_members;
create policy "Managers can add staff" on public.staff_members for insert to authenticated
  with check (public.has_business_role(business_id, array['owner','admin','manager']) and created_by = auth.uid());
drop policy if exists "Managers can update staff" on public.staff_members;
create policy "Managers can update staff" on public.staff_members for update
  using (public.has_business_role(business_id, array['owner','admin','manager']))
  with check (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Managers can delete staff" on public.staff_members;
create policy "Managers can delete staff" on public.staff_members for delete
  using (public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- Who did the work on a sale
------------------------------------------------------------------
alter table public.sales add column if not exists staff_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_staff_fk') then
    alter table public.sales add constraint sales_staff_fk
      foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete restrict;
  end if;
end $$;
create index if not exists sales_staff_idx on public.sales (business_id, staff_id, sale_date);

-- Name the staff member on an existing sale (or clear it with null). Any member, like editing a customer.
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
  update public.sales set staff_id = p_staff_id where id = p_sale_id returning * into s;
  return s;
end $$;
revoke all on function public.set_sale_staff(uuid, uuid) from public, anon;
grant execute on function public.set_sale_staff(uuid, uuid) to authenticated;

------------------------------------------------------------------
-- Appointments / jobs
------------------------------------------------------------------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid,
  staff_id uuid,
  product_id uuid,
  service_name text not null check (length(trim(service_name)) > 0),
  price numeric(14,2) not null default 0 check (price >= 0),
  starts_at timestamptz not null,
  duration_minutes int not null default 60 check (duration_minutes > 0 and duration_minutes <= 1440),
  status text not null default 'booked' check (status in ('booked','in_progress','done','cancelled')),
  notes text,
  sale_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete restrict,
  foreign key (business_id, staff_id) references public.staff_members (business_id, id) on delete restrict,
  foreign key (business_id, product_id) references public.products (business_id, id) on delete restrict,
  foreign key (business_id, sale_id) references public.sales (business_id, id) on delete set null (sale_id)
);
create index if not exists appointments_business_start_idx on public.appointments (business_id, starts_at);
create index if not exists appointments_staff_idx on public.appointments (business_id, staff_id, starts_at);

drop trigger if exists appointments_updated_at on public.appointments;
create trigger appointments_updated_at before update on public.appointments for each row execute function public.set_updated_at();
drop trigger if exists appointments_lock_business on public.appointments;
create trigger appointments_lock_business before update on public.appointments for each row execute function public.prevent_business_change();

alter table public.appointments enable row level security;
drop policy if exists "Members can view appointments" on public.appointments;
create policy "Members can view appointments" on public.appointments for select using (public.is_business_member(business_id));
-- no insert/update/delete policies: appointments change only through the functions below

-- Create (p_id null) or edit a booking. Only booked / in-progress jobs can be edited.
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
    raise exception 'Staff member not found in this business'; end if;
  v_name := nullif(trim(p_service_name), ''); v_price := p_price;
  if p_product_id is not null then
    select * into prod from public.products where id = p_product_id and business_id = p_business_id;
    if not found then raise exception 'Service not found in this business'; end if;
    v_name := coalesce(v_name, prod.name); v_price := coalesce(v_price, prod.selling_price);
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

-- booked -> in_progress, booked/in_progress -> cancelled, cancelled -> booked. (Done is set only by complete_appointment.)
create or replace function public.set_appointment_status(p_appointment_id uuid, p_status text)
returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_status not in ('booked', 'in_progress', 'cancelled') then raise exception 'Use "Mark done" to complete an appointment'; end if;
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found or not public.is_business_member(a.business_id) then raise exception 'Appointment not found'; end if;
  if a.status = 'done' then raise exception 'This appointment is already completed'; end if;
  if a.status = p_status then return a; end if;
  if p_status = 'in_progress' and a.status <> 'booked' then raise exception 'Only a booked appointment can be started'; end if;
  update public.appointments set status = p_status where id = p_appointment_id returning * into a;
  return a;
end $$;
revoke all on function public.set_appointment_status(uuid, text) from public, anon;
grant execute on function public.set_appointment_status(uuid, text) to authenticated;

-- Mark done: records the sale (customer, service, price, staff) and links it. One transaction.
-- p_price lets the final price differ from the booked one (extras, discounts); null keeps the booked price.
create or replace function public.complete_appointment(
  p_appointment_id uuid, p_amount_paid numeric, p_payment_method text, p_sale_date date, p_price numeric default null
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; s public.sales; v_price numeric;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found or not public.is_business_member(a.business_id) then raise exception 'Appointment not found'; end if;
  if a.status = 'done' then raise exception 'This appointment is already completed'; end if;
  if a.status = 'cancelled' then raise exception 'A cancelled appointment cannot be completed. Re-open it first'; end if;
  v_price := coalesce(p_price, a.price);
  if v_price is null or v_price <= 0 then raise exception 'Enter the final price (greater than zero)'; end if;

  s := public.create_sale(
    a.business_id, a.customer_id, coalesce(p_sale_date, current_date), p_payment_method, coalesce(p_amount_paid, 0), 0,
    'Appointment: ' || a.service_name,
    jsonb_build_array(jsonb_build_object('product_id', a.product_id, 'name', a.service_name, 'quantity', 1, 'unit_price', v_price, 'discount', 0)));
  update public.sales set staff_id = a.staff_id where id = s.id;
  update public.appointments set status = 'done', price = v_price, sale_id = s.id where id = p_appointment_id returning * into a;
  return a;
end $$;
revoke all on function public.complete_appointment(uuid, numeric, text, date, numeric) from public, anon;
grant execute on function public.complete_appointment(uuid, numeric, text, date, numeric) to authenticated;

-- Remove an appointment that was never completed (booked or cancelled).
create or replace function public.delete_appointment(p_appointment_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found or not public.is_business_member(a.business_id) then raise exception 'Appointment not found'; end if;
  if a.status in ('done', 'in_progress') then raise exception 'Only booked or cancelled appointments can be deleted. Cancel it first'; end if;
  delete from public.appointments where id = p_appointment_id;
end $$;
revoke all on function public.delete_appointment(uuid) from public, anon;
grant execute on function public.delete_appointment(uuid) to authenticated;

------------------------------------------------------------------
-- Services module defaults
------------------------------------------------------------------
create or replace function public.set_default_modules()
returns trigger language plpgsql as $$
begin
  if new.modules = '{}'::jsonb then
    if new.industry in ('Retail', 'Distribution & Wholesale') then new.modules := '{"inventory": true}'::jsonb;
    elsif new.industry = 'Restaurant & Cafe' then new.modules := '{"inventory": true, "menu": true}'::jsonb;
    elsif new.industry = 'Professional Services' then new.modules := '{"services": true}'::jsonb;
    end if;
  end if;
  return new;
end $$;
