-- 035: upper limits on quantities and amounts, and only owners and admins can change prices.
-- Attack tests 10 and 7 (Security.md rules 8, 15, 33, 34), 19 Nov 2026. Safe to re-run.
--
-- 1. Limits. Every quantity is at most 1,000,000 and every peso amount at most 100,000,000, on every way in
--    (app functions and direct table writes), with a plain message. Negative and zero checks stay where they were.
--    Decimals stay allowed (decision D-10).
-- 2. Price lock. Managers and staff:
--    - sell a listed product or service at its saved price (custom items and discounts stay open: owner's choice);
--    - cannot change a product's saved selling price;
--    - book an appointment for a listed service at its price (rate x length for hourly services), and cannot change
--      the price of an existing appointment or its final price when completing it.
--    Owners and admins can do all of these. Calls with no signed-in user (SQL editor, scheduled jobs) are not checked.

-- ===== 1. Limits =====
create or replace function public.check_number_limits()
returns trigger
language plpgsql set search_path = public as $$
declare a text; kind text; col text; v numeric; row_json jsonb := to_jsonb(new);
begin
  foreach a in array tg_argv loop
    kind := split_part(a, ':', 1); col := split_part(a, ':', 2);
    v := (row_json->>col)::numeric;
    if v is null then continue; end if;
    if kind = 'qty' and abs(v) > 1000000 then
      raise exception 'A quantity can be at most 1,000,000. Check for a typing mistake' using errcode = 'P0001';
    elsif kind = 'money' and abs(v) > 100000000 then
      raise exception 'An amount can be at most ₱100,000,000. Check for a typing mistake' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.check_number_limits() from public, anon, authenticated;

do $$
declare t record;
begin
  for t in select * from (values
    ('sale_items',        'qty:quantity,money:unit_price,money:discount_amount'),
    ('sales',             'money:amount,money:subtotal,money:discount_amount'),
    ('sale_payments',     'money:amount'),
    ('expenses',          'money:amount'),
    ('purchase_items',    'qty:quantity,money:unit_cost'),
    ('purchases',         'money:amount'),
    ('purchase_payments', 'money:amount'),
    ('stock_movements',   'qty:quantity,money:unit_cost'),
    ('products',          'money:selling_price,money:cost_price,qty:reorder_level'),
    ('recipe_lines',      'qty:quantity,qty:input_quantity'),
    ('appointments',      'money:price'),
    ('projects',          'money:budget')
  ) as x(tbl, args) loop
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_number_limits', t.tbl);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.check_number_limits(%s)',
                   t.tbl || '_number_limits', t.tbl,
                   (select string_agg(quote_literal(a), ', ') from unnest(string_to_array(t.args, ',')) a));
  end loop;
end $$;

-- ===== 2. Price lock =====
-- Who may change prices: owners and admins (and calls with no signed-in user).
create or replace function public.can_change_prices(p_business_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null or public.has_business_role(p_business_id, array['owner', 'admin'])
$$;
revoke all on function public.can_change_prices(uuid) from public, anon;
grant execute on function public.can_change_prices(uuid) to authenticated;

-- The price of a listed service for a given length: hourly services are rate x length, others the saved price.
create or replace function public.service_price(p_product public.products, p_duration int)
returns numeric
language sql immutable set search_path = public as $$
  select case when lower(trim(coalesce(p_product.unit, ''))) in ('hour', 'hours', 'hr', 'hrs', 'h')
              then round(p_product.selling_price * coalesce(p_duration, 60) / 60.0, 2)
              else p_product.selling_price end
$$;
revoke all on function public.service_price(public.products, int) from public, anon, authenticated;

-- Sale lines: a listed product is sold at its saved price unless the seller may change prices.
-- complete_appointment checks the appointment's price itself and then sets app.price_checked for its own sale.
create or replace function public.guard_sale_item_price()
returns trigger
language plpgsql security definer set search_path = public as $$
declare prod public.products;
begin
  if new.product_id is null or public.can_change_prices(new.business_id)
     or coalesce(current_setting('app.price_checked', true), '') = 'on' then return new; end if;
  select * into prod from public.products where id = new.product_id;
  if found and new.unit_price is distinct from prod.selling_price then
    raise exception 'Only the owner or an admin can change prices. The price of % is ₱%', prod.name, to_char(prod.selling_price, 'FM999,999,990.00')
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_sale_item_price() from public, anon, authenticated;
drop trigger if exists sale_items_price_lock on public.sale_items;
create trigger sale_items_price_lock before insert on public.sale_items for each row execute function public.guard_sale_item_price();

-- Products: only owners and admins change a saved selling price. A new product can be added with its first price.
create or replace function public.guard_product_price()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.selling_price is distinct from old.selling_price and not public.can_change_prices(new.business_id) then
    raise exception 'Only the owner or an admin can change a saved price' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_product_price() from public, anon, authenticated;
drop trigger if exists products_price_lock on public.products;
create trigger products_price_lock before update of selling_price on public.products for each row execute function public.guard_product_price();

-- Appointments: a listed service is booked at its price; an existing price can only be kept or reset to the service's price.
create or replace function public.guard_appointment_price()
returns trigger
language plpgsql security definer set search_path = public as $$
declare prod public.products; expected numeric;
begin
  if public.can_change_prices(new.business_id) then return new; end if;
  if tg_op = 'UPDATE' and new.price is not distinct from old.price then return new; end if;
  if new.product_id is null then
    if tg_op = 'INSERT' then return new; end if;   -- a custom service is priced by whoever books it
    raise exception 'Only the owner or an admin can change the price of an appointment' using errcode = 'P0001';
  end if;
  select * into prod from public.products where id = new.product_id;
  expected := public.service_price(prod, new.duration_minutes);
  if new.price is distinct from expected then
    raise exception 'Only the owner or an admin can change prices. The price of this service is ₱%', to_char(expected, 'FM999,999,990.00')
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_appointment_price() from public, anon, authenticated;
drop trigger if exists appointments_price_lock on public.appointments;
create trigger appointments_price_lock before insert or update of price, product_id, duration_minutes on public.appointments
  for each row execute function public.guard_appointment_price();

-- complete_appointment: same as migration 016, plus the price lock. The final price may only differ from the
-- appointment's price for owners and admins; once checked, its sale line skips the product price check (an hourly
-- service is sold at rate x length, not at the hourly rate).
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
  if v_price is distinct from a.price and not public.can_change_prices(a.business_id) then
    raise exception 'Only the owner or an admin can change the price. The price of this appointment is ₱%', to_char(a.price, 'FM999,999,990.00');
  end if;

  perform set_config('app.price_checked', 'on', true);
  s := public.create_sale(
    a.business_id, a.customer_id, coalesce(p_sale_date, current_date), p_payment_method, coalesce(p_amount_paid, 0), 0,
    'Appointment: ' || a.service_name,
    jsonb_build_array(jsonb_build_object('product_id', a.product_id, 'name', a.service_name, 'quantity', 1, 'unit_price', v_price, 'discount', 0)));
  perform set_config('app.price_checked', 'off', true);
  update public.sales set staff_id = a.staff_id where id = s.id;
  update public.appointments set status = 'done', price = v_price, sale_id = s.id where id = p_appointment_id returning * into a;
  return a;
end $$;
revoke all on function public.complete_appointment(uuid, numeric, text, date, numeric) from public, anon;
grant execute on function public.complete_appointment(uuid, numeric, text, date, numeric) to authenticated;
