-- BizPilot migration 003 — Phase 0.2 (step 3): sales with line items, discounts, payments, customer link.
-- Run AFTER 002. Supabase Dashboard > SQL Editor. Safe to re-run.
--
-- Accounting rules used by this schema
--   * sales.amount        = sale TOTAL (revenue recognised on the sale date) = subtotal - discount_amount
--   * sale_payments       = cash actually received (one row per payment)
--   * sales.amount_paid / payment_status are maintained automatically from sale_payments (never typed by hand)
--   * outstanding balance = amount - amount_paid
--   * sale_items keep a SNAPSHOT of name, price and cost, so editing a product later never changes history

------------------------------------------------------------------
-- 1. New columns on sales
------------------------------------------------------------------
alter table public.sales add column if not exists customer_id uuid;
alter table public.sales add column if not exists sale_date date;
alter table public.sales add column if not exists subtotal numeric(14,2);
alter table public.sales add column if not exists discount_amount numeric(14,2) not null default 0;
alter table public.sales add column if not exists amount_paid numeric(14,2) not null default 0;
alter table public.sales add column if not exists payment_status text not null default 'unpaid';
alter table public.sales add column if not exists notes text;
alter table public.sales add column if not exists updated_at timestamptz not null default now();

create unique index if not exists sales_business_id_id_key on public.sales (business_id, id);

-- customer must belong to the same business; deleting a customer keeps the sale
alter table public.sales drop constraint if exists sales_customer_fk;
alter table public.sales add constraint sales_customer_fk
  foreign key (business_id, customer_id) references public.customers (business_id, id)
  on delete set null (customer_id);

------------------------------------------------------------------
-- 2. Payments + items tables
------------------------------------------------------------------
create table if not exists public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'Cash',
  paid_at date not null default current_date,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, sale_id) references public.sales (business_id, id) on delete cascade
);
create index if not exists sale_payments_sale_idx on public.sale_payments (sale_id);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null,
  product_id uuid,
  item_name text not null check (length(trim(item_name)) > 0),
  item_type text not null default 'custom' check (item_type in ('product','service','custom')),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),   -- snapshot, for gross profit later
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(14,2) generated always as (round(quantity * unit_price, 2) - discount_amount) stored,
  created_at timestamptz not null default now(),
  check (discount_amount <= round(quantity * unit_price, 2)),
  foreign key (business_id, sale_id) references public.sales (business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products (business_id, id) on delete set null (product_id)
);
create index if not exists sale_items_sale_idx on public.sale_items (sale_id);
create index if not exists sale_items_product_idx on public.sale_items (business_id, product_id);

------------------------------------------------------------------
-- 3. Backfill sales created before this migration (they only had a single amount, assumed fully paid)
------------------------------------------------------------------
with legacy as (
  update public.sales
     set subtotal = amount,
         discount_amount = 0,
         sale_date = (created_at at time zone 'Asia/Manila')::date,
         amount_paid = amount,
         payment_status = 'paid'
   where subtotal is null
  returning id, business_id, amount, payment_method, sale_date, created_by
)
insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
select business_id, id, amount, coalesce(payment_method, 'Cash'), sale_date, created_by from legacy;

update public.sales set sale_date = (created_at at time zone 'Asia/Manila')::date where sale_date is null;
alter table public.sales alter column subtotal set not null;
alter table public.sales alter column sale_date set not null;
alter table public.sales alter column sale_date set default current_date;

------------------------------------------------------------------
-- 4. Integrity constraints on sales
------------------------------------------------------------------
alter table public.sales drop constraint if exists sales_money_consistent;
alter table public.sales add constraint sales_money_consistent check (
  discount_amount >= 0 and subtotal >= 0
  and amount = subtotal - discount_amount
  and amount_paid >= 0 and amount_paid <= amount
);
alter table public.sales drop constraint if exists sales_status_valid;
alter table public.sales add constraint sales_status_valid check (
  (payment_status = 'unpaid'  and amount_paid = 0) or
  (payment_status = 'partial' and amount_paid > 0 and amount_paid < amount) or
  (payment_status = 'paid'    and amount_paid = amount)
);
create index if not exists sales_business_date_idx on public.sales (business_id, sale_date desc);
create index if not exists sales_customer_idx on public.sales (business_id, customer_id);

------------------------------------------------------------------
-- 5. Keep amount_paid / payment_status in sync with payments
------------------------------------------------------------------
create or replace function public.recompute_sale_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.sale_id, old.sale_id); paid numeric(14,2); tot numeric(14,2);
begin
  select amount into tot from public.sales where id = sid;
  if not found then return null; end if;   -- the sale itself is being deleted
  select coalesce(sum(amount), 0) into paid from public.sale_payments where sale_id = sid;
  if paid > tot then raise exception 'Payments (%) would exceed the sale total (%)', paid, tot using errcode = '23514'; end if;
  update public.sales
     set amount_paid = paid,
         payment_status = case when paid = 0 then 'unpaid' when paid >= tot then 'paid' else 'partial' end,
         updated_at = now()
   where id = sid;
  return null;
end $$;
drop trigger if exists sale_payments_recompute on public.sale_payments;
create trigger sale_payments_recompute after insert or update or delete on public.sale_payments
for each row execute function public.recompute_sale_payment();

drop trigger if exists sales_updated_at on public.sales;
create trigger sales_updated_at before update on public.sales for each row execute function public.set_updated_at();

------------------------------------------------------------------
-- 6. RPC: create a sale + its items + first payment in ONE transaction.
--    Totals are computed HERE on the server; the browser's numbers are never trusted.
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

  -- pass 1: validate and total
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

  -- description summary (kept for lists and legacy CSV)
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

  -- pass 2: items (snapshot name / type / cost from the product record)
  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    prod := null;
    if nullif(it->>'product_id', '') is not null then
      select * into prod from public.products where id = (it->>'product_id')::uuid and business_id = p_business_id;
      if not found then raise exception 'A selected product or service was not found in this business'; end if;
      v_name := prod.name; v_type := prod.item_type; v_cost := prod.cost_price;
    else
      v_name := trim(coalesce(it->>'name', '')); v_type := 'custom'; v_cost := null;
      if v_name = '' then raise exception 'Custom items need a name'; end if;
    end if;
    insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost, discount_amount)
    values (p_business_id, s.id, prod.id, v_name, v_type, v_qty, v_price, v_cost, v_disc);
  end loop;

  if p_amount_paid > 0 then
    insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
    values (p_business_id, s.id, p_amount_paid, coalesce(nullif(trim(p_payment_method), ''), 'Cash'), coalesce(p_sale_date, current_date), uid);
  end if;

  select * into s from public.sales where id = s.id;
  return s;
end $$;

------------------------------------------------------------------
-- 7. RPC: record a later payment against a sale
------------------------------------------------------------------
create or replace function public.add_sale_payment(p_sale_id uuid, p_amount numeric, p_method text, p_paid_at date)
returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.sales;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into s from public.sales where id = p_sale_id;
  if not found or not public.is_business_member(s.business_id) then raise exception 'Sale not found' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment must be greater than zero'; end if;
  if p_amount > s.amount - s.amount_paid then
    raise exception 'Payment exceeds the outstanding balance (%)', s.amount - s.amount_paid using errcode = '23514'; end if;
  insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
  values (s.business_id, s.id, p_amount, coalesce(nullif(trim(p_method), ''), 'Cash'), coalesce(p_paid_at, current_date), uid);
  select * into s from public.sales where id = p_sale_id;
  return s;
end $$;

revoke all on function public.create_sale(uuid, uuid, date, text, numeric, numeric, text, jsonb) from public, anon;
revoke all on function public.add_sale_payment(uuid, numeric, text, date) from public, anon;
grant execute on function public.create_sale(uuid, uuid, date, text, numeric, numeric, text, jsonb) to authenticated;
grant execute on function public.add_sale_payment(uuid, numeric, text, date) to authenticated;

------------------------------------------------------------------
-- 8. RLS: money tables are written ONLY through the functions above.
--    (Direct inserts/updates on sales are removed so totals and payments can never disagree.)
------------------------------------------------------------------
drop policy if exists "Members can add sales" on public.sales;
drop policy if exists "Members can update sales" on public.sales;

alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;
drop policy if exists "Members can view sale items" on public.sale_items;
create policy "Members can view sale items" on public.sale_items for select using (public.is_business_member(business_id));
drop policy if exists "Members can view sale payments" on public.sale_payments;
create policy "Members can view sale payments" on public.sale_payments for select using (public.is_business_member(business_id));
drop policy if exists "Managers can delete sale payments" on public.sale_payments;
create policy "Managers can delete sale payments" on public.sale_payments for delete
  using (public.has_business_role(business_id, array['owner','admin','manager']));
-- (sales delete policy from migration 002 still applies and cascades to items and payments)
