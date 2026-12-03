-- BizPilot migration 012 — Phase 0.5 (step 1): optional modules + Retail inventory.
-- Safe to re-run. Adds: businesses.modules, stock fields on products, suppliers, stock_movements,
-- stock deduction inside create_sale, stock restore when a sale is deleted, record_stock_movement().

------------------------------------------------------------------
-- 1. Optional modules (per business). Owners/admins change them through the existing
--    "Business admins can update business" policy.
------------------------------------------------------------------
alter table public.businesses add column if not exists modules jsonb not null default '{}'::jsonb;

-- New Retail / Wholesale businesses start with Inventory switched on (owner can change it in Settings).
create or replace function public.set_default_modules()
returns trigger language plpgsql as $$
begin
  if new.modules = '{}'::jsonb and new.industry in ('Retail', 'Distribution & Wholesale') then
    new.modules := '{"inventory": true}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists businesses_default_modules on public.businesses;
create trigger businesses_default_modules before insert on public.businesses
  for each row execute function public.set_default_modules();

------------------------------------------------------------------
-- 2. Stock fields on products. stock_qty can only be changed by the functions below.
------------------------------------------------------------------
alter table public.products
  add column if not exists track_stock boolean not null default false,
  add column if not exists stock_qty numeric(14,3) not null default 0,
  add column if not exists reorder_level numeric(14,3) not null default 0 check (reorder_level >= 0);

do $$ begin
  alter table public.products add constraint products_track_stock_only_products check (not track_stock or item_type = 'product');
exception when duplicate_object then null; end $$;

create or replace function public.guard_stock_qty()
returns trigger language plpgsql as $$
declare allowed boolean := coalesce(current_setting('app.stock_write', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.stock_qty <> 0 and not allowed then new.stock_qty := 0; end if;
  elsif new.stock_qty is distinct from old.stock_qty and not allowed then
    raise exception 'Stock quantity can only be changed by recording stock in, stock out or an adjustment' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists products_guard_stock on public.products;
create trigger products_guard_stock before insert or update on public.products
  for each row execute function public.guard_stock_qty();

------------------------------------------------------------------
-- 3. Suppliers
------------------------------------------------------------------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  contact_person text, phone text, email text, address text, notes text,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index if not exists suppliers_unique_name on public.suppliers (business_id, lower(name));

drop trigger if exists suppliers_updated_at on public.suppliers;
create trigger suppliers_updated_at before update on public.suppliers for each row execute function public.set_updated_at();
drop trigger if exists suppliers_lock_business on public.suppliers;
create trigger suppliers_lock_business before update on public.suppliers for each row execute function public.prevent_business_change();
alter table public.suppliers enable row level security;
drop policy if exists "Members can view suppliers" on public.suppliers;
create policy "Members can view suppliers" on public.suppliers for select using (public.is_business_member(business_id));
drop policy if exists "Members can add suppliers" on public.suppliers;
create policy "Members can add suppliers" on public.suppliers for insert to authenticated
  with check (public.is_business_member(business_id) and created_by = auth.uid());
drop policy if exists "Members can update suppliers" on public.suppliers;
create policy "Members can update suppliers" on public.suppliers for update
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
drop policy if exists "Managers can delete suppliers" on public.suppliers;
create policy "Managers can delete suppliers" on public.suppliers for delete
  using (public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- 4. Stock movements (append-only ledger; written only by the functions below)
------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null,
  movement_type text not null check (movement_type in ('stock_in','sale','sale_return','adjustment','damaged')),
  quantity numeric(14,3) not null check (quantity <> 0),            -- signed: + adds stock, - removes stock
  balance_after numeric(14,3) not null,
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),
  supplier_id uuid,
  sale_id uuid,
  movement_date date not null default current_date,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references public.products (business_id, id) on delete cascade,
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id) on delete set null (supplier_id)
);
create index if not exists stock_movements_product_idx on public.stock_movements (business_id, product_id, created_at desc);
create index if not exists stock_movements_business_idx on public.stock_movements (business_id, created_at desc);

alter table public.stock_movements enable row level security;
drop policy if exists "Members can view stock movements" on public.stock_movements;
create policy "Members can view stock movements" on public.stock_movements for select using (public.is_business_member(business_id));
-- no insert/update/delete policies: the ledger is changed only through the security-definer functions

------------------------------------------------------------------
-- 5. record_stock_movement(): stock in, damaged/lost, adjustment
--    stock_in  : any member; quantity > 0; optional unit cost updates the product's average cost
--    damaged   : managers+; quantity > 0 is removed
--    adjustment: managers+; signed difference (e.g. after a physical count)
------------------------------------------------------------------
create or replace function public.record_stock_movement(
  p_business_id uuid, p_product_id uuid, p_type text, p_quantity numeric,
  p_unit_cost numeric default null, p_supplier_id uuid default null, p_note text default null, p_date date default null
) returns public.stock_movements
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  prod public.products; delta numeric; new_qty numeric; new_cost numeric; m public.stock_movements;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_type not in ('stock_in','damaged','adjustment') then raise exception 'Unknown stock movement type'; end if;
  if p_type in ('damaged','adjustment') and not public.has_business_role(p_business_id, array['owner','admin','manager']) then
    raise exception 'Only owners, admins and managers can record damaged stock or adjustments' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity = 0 then raise exception 'Quantity must not be zero'; end if;
  if p_type in ('stock_in','damaged') and p_quantity < 0 then raise exception 'Quantity must be greater than zero'; end if;
  if p_unit_cost is not null and p_unit_cost < 0 then raise exception 'Cost cannot be negative'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id and business_id = p_business_id) then
    raise exception 'Supplier not found in this business'; end if;

  select * into prod from public.products where id = p_product_id and business_id = p_business_id for update;
  if not found then raise exception 'Product not found in this business'; end if;
  if not prod.track_stock then raise exception 'Turn on "Track stock" for this product first'; end if;

  delta := case p_type when 'damaged' then -abs(p_quantity) else p_quantity end;
  new_qty := prod.stock_qty + delta;
  new_cost := prod.cost_price;
  if p_type = 'stock_in' and p_unit_cost is not null then
    -- moving average of the cost, so profit reflects what the stock on hand actually cost
    new_cost := case when prod.stock_qty > 0 and prod.cost_price is not null
      then round((prod.stock_qty * prod.cost_price + p_quantity * p_unit_cost) / (prod.stock_qty + p_quantity), 2)
      else p_unit_cost end;
  end if;

  perform set_config('app.stock_write', 'on', true);
  update public.products set stock_qty = new_qty, cost_price = new_cost where id = prod.id;
  perform set_config('app.stock_write', 'off', true);

  insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, unit_cost, supplier_id, movement_date, note, created_by)
  values (p_business_id, prod.id, p_type, delta, new_qty, case when p_type = 'stock_in' then p_unit_cost end, p_supplier_id,
          coalesce(p_date, current_date), nullif(trim(p_note), ''), uid)
  returning * into m;
  return m;
end $$;
revoke all on function public.record_stock_movement(uuid, uuid, text, numeric, numeric, uuid, text, date) from public, anon;
grant execute on function public.record_stock_movement(uuid, uuid, text, numeric, numeric, uuid, text, date) to authenticated;

------------------------------------------------------------------
-- 6. create_sale(): same rules as migration 003, plus stock deduction for tracked products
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
  s public.sales;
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
  end loop;

  if p_amount_paid > 0 then
    insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
    values (p_business_id, s.id, p_amount_paid, coalesce(nullif(trim(p_payment_method), ''), 'Cash'), coalesce(p_sale_date, current_date), uid);
  end if;

  select * into s from public.sales where id = s.id;
  return s;
end $$;

------------------------------------------------------------------
-- 7. Deleting a sale puts its stock back (runs before the items are cascaded away)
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
  return old;
end $$;
drop trigger if exists sales_restore_stock on public.sales;
create trigger sales_restore_stock before delete on public.sales for each row execute function public.restore_stock_on_sale_delete();
