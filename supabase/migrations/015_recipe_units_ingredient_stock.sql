-- BizPilot migration 015 — Phase 0.5 (step 3b): recipe units (cups, tbsp, grams...) and ingredient stock deduction.
-- Run AFTER 014. Safe to re-run.
--
-- Rules
--   * Every ingredient has ONE stock unit (products.unit, e.g. kg). Recipes may be written in other units; BizPilot converts.
--   * Same-kind units convert automatically (mass: mg g kg oz lb; volume: ml l tsp tbsp cup; count: pc). Kitchen sizes used:
--     1 tsp = 5 ml, 1 tbsp = 15 ml, 1 cup = 240 ml, 1 oz = 28.3495 g, 1 lb = 453.592 g.
--   * Different kinds (a cup of flour -> kg) need a conversion you set once per ingredient, e.g. 1 cup = 0.12 kg.
--     A per-ingredient conversion always wins over the automatic one.
--   * recipe_lines.quantity stays the amount in the ingredient's STOCK unit (so costing is unchanged); input_quantity/input_unit
--     remember what was typed. Changing a conversion re-converts the recipes that use it.
--   * Selling a dish takes its ingredients out of stock (servings x quantity / servings per batch), unless the dish itself is
--     stock-tracked (then the ingredients were used when it was made). Stock may go negative (shown as a warning), as for retail.
--   * Deleting a sale puts the ingredients back, exactly as they were taken (read from the stock history).
--   * An ingredient's stock unit cannot be changed while recipes or conversions use it.

------------------------------------------------------------------
-- 1. Finer quantities (1 g of salt in kg is 0.001)
------------------------------------------------------------------
alter table public.recipe_lines alter column quantity type numeric(16,6);
alter table public.products alter column stock_qty type numeric(16,6);
alter table public.stock_movements alter column quantity type numeric(16,6), alter column balance_after type numeric(16,6);
alter table public.recipe_lines add column if not exists input_quantity numeric(16,6) check (input_quantity is null or input_quantity > 0);
alter table public.recipe_lines add column if not exists input_unit text;

alter table public.stock_movements drop constraint if exists stock_movements_movement_type_check;
alter table public.stock_movements add constraint stock_movements_movement_type_check
  check (movement_type in ('stock_in','sale','sale_return','adjustment','damaged','recipe_use'));

------------------------------------------------------------------
-- 2. Per-ingredient conversions: 1 <unit> = <factor> <stock unit>
------------------------------------------------------------------
create table if not exists public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null,
  unit text not null check (length(trim(unit)) between 1 and 20),
  factor numeric(16,6) not null check (factor > 0),
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references public.products (business_id, id) on delete cascade,
  unique (product_id, unit)
);
alter table public.unit_conversions enable row level security;
drop policy if exists "Members can view unit conversions" on public.unit_conversions;
create policy "Members can view unit conversions" on public.unit_conversions for select using (public.is_business_member(business_id));
-- written only through set_unit_conversions()

------------------------------------------------------------------
-- 3. Unit helpers
------------------------------------------------------------------
create or replace function public.std_unit(p_unit text)
returns table (family text, to_base numeric) language sql immutable as $$
  select v.family, v.to_base from (values
    ('mass','mg',0.001),('mass','g',1),('mass','gram',1),('mass','grams',1),('mass','kg',1000),('mass','kilo',1000),('mass','kilos',1000),
    ('mass','kilogram',1000),('mass','kilograms',1000),('mass','oz',28.3495),('mass','ounce',28.3495),('mass','ounces',28.3495),
    ('mass','lb',453.592),('mass','lbs',453.592),('mass','pound',453.592),('mass','pounds',453.592),
    ('volume','ml',1),('volume','milliliter',1),('volume','milliliters',1),('volume','l',1000),('volume','liter',1000),('volume','liters',1000),
    ('volume','litre',1000),('volume','litres',1000),('volume','tsp',5),('volume','teaspoon',5),('volume','teaspoons',5),
    ('volume','tbsp',15),('volume','tablespoon',15),('volume','tablespoons',15),('volume','cup',240),('volume','cups',240),
    ('count','pc',1),('count','pcs',1),('count','piece',1),('count','pieces',1),('count','each',1)
  ) as v(family, name, to_base) where v.name = lower(trim(p_unit))
$$;

-- how many STOCK units one <p_unit> is, for this ingredient; null when no conversion is known
create or replace function public.unit_factor(p_product uuid, p_unit text)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare s text; u text := lower(trim(p_unit)); f numeric; su record; uu record;
begin
  select lower(trim(unit)) into s from public.products where id = p_product;
  if s is null or u is null or u = '' then return null; end if;
  if u = s then return 1; end if;
  select factor into f from public.unit_conversions where product_id = p_product and lower(trim(unit)) = u;
  if found then return f; end if;
  select * into su from public.std_unit(s);
  select * into uu from public.std_unit(u);
  if su.family is not null and su.family = uu.family then return uu.to_base / su.to_base; end if;
  return null;
end $$;
revoke all on function public.unit_factor(uuid, text) from public, anon, authenticated;

------------------------------------------------------------------
-- 4. set_unit_conversions(): replace an ingredient's own conversions. p_items: [{"unit":"cup","factor":0.12}]
------------------------------------------------------------------
create or replace function public.set_unit_conversions(p_business_id uuid, p_product_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); prod public.products; it jsonb; u text; f numeric; seen text[] := '{}'; r record; nq numeric;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  select * into prod from public.products where id = p_product_id and business_id = p_business_id for update;
  if not found then raise exception 'Product not found in this business'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Conversions must be a list'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    u := lower(trim(coalesce(it->>'unit', ''))); f := (it->>'factor')::numeric;
    if u = '' or length(u) > 20 then raise exception 'Every conversion needs a unit name (up to 20 characters)'; end if;
    if f is null or f <= 0 then raise exception 'The conversion for "%" must be greater than zero', u; end if;
    if u = lower(trim(prod.unit)) then raise exception '"%" is already this item''s stock unit', u; end if;
    if u = any(seen) then raise exception 'The unit "%" is listed twice', u; end if;
    seen := seen || u;
  end loop;
  delete from public.unit_conversions where product_id = p_product_id;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.unit_conversions (business_id, product_id, unit, factor)
    values (p_business_id, p_product_id, lower(trim(it->>'unit')), (it->>'factor')::numeric);
  end loop;
  -- recipes written in a converted unit follow the new conversion
  for r in select id, product_id, input_quantity, input_unit from public.recipe_lines where ingredient_id = p_product_id and input_unit is not null loop
    nq := public.unit_factor(p_product_id, r.input_unit);
    if nq is null then raise exception 'A recipe still uses "%" for "%". Keep a conversion for it or change the recipe first', r.input_unit, prod.name; end if;
    update public.recipe_lines set quantity = round(r.input_quantity * nq, 6) where id = r.id;
    perform public.recompute_dish_cost(r.product_id);
  end loop;
end $$;
revoke all on function public.set_unit_conversions(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_unit_conversions(uuid, uuid, jsonb) to authenticated;

------------------------------------------------------------------
-- 5. set_recipe(): same as migration 014, but each line may carry a unit.
--    p_lines: [{"ingredient_id":"...","quantity":2,"unit":"cup"}]   (no unit = the ingredient's stock unit)
------------------------------------------------------------------
create or replace function public.set_recipe(p_business_id uuid, p_product_id uuid, p_yield numeric, p_lines jsonb)
returns public.products
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); dish public.products; ing public.products; it jsonb; q numeric; seen uuid[] := '{}'; iid uuid;
  u text; f numeric; entered boolean;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  select * into dish from public.products where id = p_product_id and business_id = p_business_id for update;
  if not found then raise exception 'Dish not found in this business'; end if;
  if dish.item_type <> 'product' then raise exception 'Only products can have a recipe'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Recipe lines must be a list'; end if;
  if p_yield is null or p_yield <= 0 then raise exception 'Servings per batch must be greater than zero'; end if;

  if jsonb_array_length(p_lines) > 0 and exists (select 1 from public.recipe_lines where ingredient_id = p_product_id) then
    raise exception '"%" is used as an ingredient in another recipe, so it cannot have a recipe itself', dish.name; end if;

  for it in select * from jsonb_array_elements(p_lines) loop
    iid := nullif(it->>'ingredient_id', '')::uuid; q := (it->>'quantity')::numeric;
    if iid is null or q is null or q <= 0 then raise exception 'Every ingredient needs a quantity above zero'; end if;
    if iid = p_product_id then raise exception 'A dish cannot be its own ingredient'; end if;
    if iid = any(seen) then raise exception 'An ingredient is listed twice'; end if;
    seen := seen || iid;
    select * into ing from public.products where id = iid and business_id = p_business_id;
    if not found then raise exception 'An ingredient was not found in this business'; end if;
    if ing.item_type <> 'product' or ing.is_dish then raise exception '"%" cannot be used as an ingredient (it is a service or another dish)', ing.name; end if;
    u := nullif(lower(trim(coalesce(it->>'unit', ''))), '');
    if u is not null and u <> lower(trim(ing.unit)) then
      f := public.unit_factor(iid, u);
      if f is null then raise exception 'No conversion from "%" to "%" for "%". Set one first (for example 1 % = 0.1 %)', u, ing.unit, ing.name, u, ing.unit; end if;
      if round(q * f, 6) <= 0 then raise exception 'The amount of "%" is too small to measure in %', ing.name, ing.unit; end if;
    end if;
  end loop;

  delete from public.recipe_lines where product_id = p_product_id;
  if jsonb_array_length(p_lines) = 0 then
    update public.products set is_dish = false, recipe_yield = 1 where id = p_product_id returning * into dish;
    return dish;
  end if;
  for it in select * from jsonb_array_elements(p_lines) loop
    iid := (it->>'ingredient_id')::uuid; q := (it->>'quantity')::numeric;
    select * into ing from public.products where id = iid;
    u := nullif(lower(trim(coalesce(it->>'unit', ''))), '');
    entered := u is not null and u <> lower(trim(ing.unit));
    f := case when entered then public.unit_factor(iid, u) else 1 end;
    insert into public.recipe_lines (business_id, product_id, ingredient_id, quantity, input_quantity, input_unit)
    values (p_business_id, p_product_id, iid, round(q * f, 6), case when entered then q end, case when entered then u end);
  end loop;
  update public.products set is_dish = true, recipe_yield = p_yield where id = p_product_id;
  perform public.recompute_dish_cost(p_product_id);
  select * into dish from public.products where id = p_product_id;
  return dish;
end $$;
revoke all on function public.set_recipe(uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function public.set_recipe(uuid, uuid, numeric, jsonb) to authenticated;

------------------------------------------------------------------
-- 6. An ingredient's stock unit is locked while recipes or conversions depend on it
------------------------------------------------------------------
create or replace function public.guard_ingredient_unit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.unit is distinct from old.unit and (
       exists (select 1 from public.recipe_lines where ingredient_id = old.id)
    or exists (select 1 from public.unit_conversions where product_id = old.id)) then
    raise exception 'The unit of "%" cannot be changed while it is used in recipes or has unit conversions. Remove those first', old.name using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists products_guard_unit on public.products;
create trigger products_guard_unit before update of unit on public.products for each row execute function public.guard_ingredient_unit();

------------------------------------------------------------------
-- 7. create_sale(): as in migration 012, plus ingredient deduction for dishes
------------------------------------------------------------------
create or replace function public.create_sale(
  p_business_id uuid, p_customer_id uuid, p_sale_date date, p_payment_method text,
  p_amount_paid numeric, p_discount numeric, p_notes text, p_items jsonb
) returns public.sales
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  it jsonb; prod public.products;
  v_name text; v_type text; v_cost numeric; v_qty numeric; v_price numeric; v_disc numeric; v_line numeric;
  subtotal numeric := 0; total numeric; n int := 0; names text[] := '{}'; summary text;
  s public.sales; r record; v_use numeric; v_bal numeric;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to the sale'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if v_price is null or v_price < 0 then raise exception 'Unit price cannot be negative'; end if;
    v_line := round(v_qty * v_price, 2);
    if v_disc < 0 or v_disc > v_line then raise exception 'Line discount must be between 0 and the line amount'; end if;
    subtotal := subtotal + (v_line - v_disc);
  end loop;
  if p_discount is null or p_discount < 0 or p_discount > subtotal then raise exception 'Sale discount must be between 0 and the subtotal'; end if;
  total := subtotal - p_discount;
  if total <= 0 then raise exception 'Sale total must be greater than zero'; end if;
  if p_amount_paid is null or p_amount_paid < 0 or p_amount_paid > total then raise exception 'Amount received must be between 0 and the sale total'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    if n <= 3 then
      if nullif(it->>'product_id', '') is not null then
        select name into v_name from public.products where id = (it->>'product_id')::uuid and business_id = p_business_id;
      else v_name := trim(it->>'name'); end if;
      names := names || coalesce(v_name, 'Item');
    end if;
  end loop;
  summary := array_to_string(names, ', ') || case when n > 3 then format(' +%s more', n - 3) else '' end;

  insert into public.sales (business_id, customer_id, sale_date, description, subtotal, discount_amount, amount,
                            payment_method, notes, created_by)
  values (p_business_id, p_customer_id, coalesce(p_sale_date, current_date), summary, subtotal, p_discount, total,
          coalesce(nullif(trim(p_payment_method), ''), 'Cash'), nullif(trim(p_notes), ''), uid)
  returning * into s;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    prod := null;
    if nullif(it->>'product_id', '') is not null then
      select * into prod from public.products where id = (it->>'product_id')::uuid and business_id = p_business_id for update;
      if not found then raise exception 'A selected product or service was not found in this business'; end if;
      v_name := prod.name; v_type := prod.item_type; v_cost := prod.cost_price;
    else
      v_name := trim(coalesce(it->>'name', '')); v_type := 'custom'; v_cost := null;
      if v_name = '' then raise exception 'Custom items need a name'; end if;
    end if;
    insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost, discount_amount)
    values (p_business_id, s.id, prod.id, v_name, v_type, v_qty, v_price, v_cost, v_disc);

    -- stock-tracked product: take the quantity out of stock (negative stock is allowed and shown as a warning)
    if prod.id is not null and prod.track_stock then
      perform set_config('app.stock_write', 'on', true);
      update public.products set stock_qty = stock_qty - v_qty where id = prod.id returning stock_qty into prod.stock_qty;
      perform set_config('app.stock_write', 'off', true);
      insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
      values (p_business_id, prod.id, 'sale', -v_qty, prod.stock_qty, s.id, s.sale_date, 'Sale', uid);
    end if;

    -- a dish with a recipe (and not stocked as a finished item): take its ingredients out of stock
    if prod.id is not null and prod.is_dish and not prod.track_stock then
      for r in
        select l.ingredient_id, l.quantity, i.name as ingredient_name from public.recipe_lines l
        join public.products i on i.id = l.ingredient_id and i.business_id = l.business_id and i.track_stock
        where l.product_id = prod.id order by l.ingredient_id
      loop
        v_use := round(v_qty * r.quantity / prod.recipe_yield, 6);
        if v_use <> 0 then
          perform set_config('app.stock_write', 'on', true);
          update public.products set stock_qty = stock_qty - v_use where id = r.ingredient_id returning stock_qty into v_bal;
          perform set_config('app.stock_write', 'off', true);
          insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
          values (p_business_id, r.ingredient_id, 'recipe_use', -v_use, v_bal, s.id, s.sale_date, 'Used in ' || prod.name, uid);
        end if;
      end loop;
    end if;
  end loop;

  if p_amount_paid > 0 then
    insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
    values (p_business_id, s.id, p_amount_paid, coalesce(nullif(trim(p_payment_method), ''), 'Cash'), coalesce(p_sale_date, current_date), uid);
  end if;

  select * into s from public.sales where id = s.id;
  return s;
end $$;


------------------------------------------------------------------
-- 8. Deleting a sale also returns the ingredients it used (exactly as recorded in the stock history)
------------------------------------------------------------------
create or replace function public.restore_stock_on_sale_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; q numeric;
begin
  for r in
    select si.product_id, sum(si.quantity) as qty from public.sale_items si
    join public.products p on p.id = si.product_id and p.business_id = si.business_id and p.track_stock
    where si.sale_id = old.id and si.business_id = old.business_id group by si.product_id
  loop
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = stock_qty + r.qty where id = r.product_id returning stock_qty into q;
    perform set_config('app.stock_write', 'off', true);
    insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
    values (old.business_id, r.product_id, 'sale_return', r.qty, q, old.id, current_date, 'Sale deleted', auth.uid());
  end loop;
  for r in
    select m.product_id, sum(-m.quantity) as qty from public.stock_movements m
    where m.sale_id = old.id and m.business_id = old.business_id and m.movement_type = 'recipe_use' group by m.product_id
  loop
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = stock_qty + r.qty where id = r.product_id and business_id = old.business_id returning stock_qty into q;
    perform set_config('app.stock_write', 'off', true);
    if q is not null then
      insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
      values (old.business_id, r.product_id, 'sale_return', r.qty, q, old.id, current_date, 'Sale deleted (ingredients returned)', auth.uid());
    end if;
  end loop;
  return old;
end $$;
