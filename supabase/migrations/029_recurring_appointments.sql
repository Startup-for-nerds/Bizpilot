-- BizPilot migration 029 — recurring appointments.
-- Run AFTER 028. Safe to re-run.
--
-- How it works
--   * Booking with "Repeat" creates one ordinary appointment per date (weekly, every 2 weeks, or monthly; up to 52),
--     all sharing a series id. Each one is then independent: it can be moved, edited, completed or cancelled on its own.
--   * "Cancel this and all later ones" cancels the booked appointments of the same series from that date on.
--     Completed and already-cancelled ones are left alone.
--   * Same rules as a single booking (any member can book; employees and shares are checked for every date).
--   * Also fixes a bug from migration 022: booking an appointment with NO employee failed with "division by zero".
--   * Dates repeat at the same clock time. The Philippines has no daylight saving time, so no time shifts occur.

-- Bug fix (from 022): an appointment with no employees could not be saved ("division by zero"). Same function, one line changed.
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
    -- nullif: with no employees (n = 0) Postgres would otherwise fail with "division by zero" while planning this line
    shares := array(select case when g = 1 then 100 - trunc(100.0 / nullif(n, 0), 2) * (n - 1) else trunc(100.0 / nullif(n, 0), 2) end from generate_series(1, n) g);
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

alter table public.appointments add column if not exists series_id uuid;
create index if not exists appointments_series_idx on public.appointments (business_id, series_id) where series_id is not null;

create or replace function public.book_recurring_appointments(
  p_business_id uuid, p_customer_id uuid, p_staff_ids uuid[], p_product_id uuid, p_service_name text, p_price numeric,
  p_starts_at timestamptz, p_duration int, p_notes text, p_shares numeric[], p_every text, p_times int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_series uuid := gen_random_uuid(); v_step interval; a public.appointments; n int := 0; v_first uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  v_step := case p_every when 'week' then interval '1 week' when '2weeks' then interval '2 weeks' when 'month' then interval '1 month' end;
  if v_step is null then raise exception 'Choose how often it repeats: every week, every 2 weeks or every month'; end if;
  if p_times is null or p_times < 2 or p_times > 52 then raise exception 'A repeating appointment can have from 2 to 52 dates'; end if;
  for k in 0 .. p_times - 1 loop
    -- save_appointment does all the checks (customer, employees, shares, price, duration) for every date
    a := public.save_appointment(p_business_id, null, p_customer_id, p_staff_ids, p_product_id, p_service_name, p_price,
                                 p_starts_at + v_step * k, p_duration, p_notes, p_shares);
    update public.appointments set series_id = v_series where id = a.id;
    if k = 0 then v_first := a.id; end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n, 'series_id', v_series, 'first_id', v_first);
end $$;
revoke all on function public.book_recurring_appointments(uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[], text, int) from public, anon;
grant execute on function public.book_recurring_appointments(uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[], text, int) to authenticated;

-- Cancel this appointment and every later booked one of the same series. Returns how many were cancelled.
create or replace function public.cancel_appointment_series(p_appointment_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare a public.appointments; n int;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into a from public.appointments where id = p_appointment_id;
  if not found or not public.is_business_member(a.business_id) then raise exception 'Appointment not found'; end if;
  if a.series_id is null then raise exception 'This appointment does not repeat'; end if;
  update public.appointments set status = 'cancelled'
   where business_id = a.business_id and series_id = a.series_id and starts_at >= a.starts_at and status in ('booked', 'in_progress');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.cancel_appointment_series(uuid) from public, anon;
grant execute on function public.cancel_appointment_series(uuid) to authenticated;
