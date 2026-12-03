-- BizPilot migration 013 — Phase 0.5 (step 2): supplier purchases (for distributors, wholesalers and any shop that restocks).
-- Run AFTER 012. Safe to re-run.
--
-- Accounting rules
--   * A purchase is stock bought from a supplier. It adds stock (average cost is updated) and is NOT an expense:
--     the cost reaches your profit when the goods are SOLD (cost of goods sold). Do not also enter it under Expenses.
--   * What you pay a supplier is money out in Cash flow, counted on the payment date.
--   * What you have not paid yet is "owed to suppliers".
--   * Only stock-tracked products can be purchased (turn on "Track stock" first).
--   * purchases are written ONLY through create_purchase / add_purchase_payment (owner, admin, manager).

------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_id uuid,
  purchase_date date not null default current_date,
  reference text,
  description text not null default '',
  amount numeric(14,2) not null check (amount > 0),   -- purchase total
  amount_paid numeric(14,2) not null default 0,
  payment_status text not null default 'unpaid',
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id) on delete set null (supplier_id),
  constraint purchases_paid_valid check (amount_paid >= 0 and amount_paid <= amount),
  constraint purchases_status_valid check (
    (payment_status = 'unpaid'  and amount_paid = 0) or
    (payment_status = 'partial' and amount_paid > 0 and amount_paid < amount) or
    (payment_status = 'paid'    and amount_paid = amount))
);
create index if not exists purchases_business_date_idx on public.purchases (business_id, purchase_date desc);
create index if not exists purchases_supplier_idx on public.purchases (business_id, supplier_id);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_id uuid not null,
  product_id uuid,
  item_name text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  line_total numeric(14,2) generated always as (round(quantity * unit_cost, 2)) stored,
  created_at timestamptz not null default now(),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products (business_id, id) on delete set null (product_id)
);
create index if not exists purchase_items_purchase_idx on public.purchase_items (purchase_id);

create table if not exists public.purchase_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'Cash',
  paid_at date not null default current_date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id) on delete cascade
);
create index if not exists purchase_payments_purchase_idx on public.purchase_payments (purchase_id);
create index if not exists purchase_payments_business_idx on public.purchase_payments (business_id, paid_at);

alter table public.stock_movements add column if not exists purchase_id uuid;

drop trigger if exists purchases_updated_at on public.purchases;
create trigger purchases_updated_at before update on public.purchases for each row execute function public.set_updated_at();

------------------------------------------------------------------
-- 2. Keep amount_paid / payment_status in sync with payments
------------------------------------------------------------------
create or replace function public.recompute_purchase_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.purchase_id, old.purchase_id); paid numeric(14,2); tot numeric(14,2);
begin
  select amount into tot from public.purchases where id = pid;
  if not found then return null; end if;   -- the purchase itself is being deleted
  select coalesce(sum(amount), 0) into paid from public.purchase_payments where purchase_id = pid;
  if paid > tot then raise exception 'Payments (%) would exceed the purchase amount (%)', paid, tot using errcode = '23514'; end if;
  update public.purchases
     set amount_paid = paid,
         payment_status = case when paid = 0 then 'unpaid' when paid >= tot then 'paid' else 'partial' end,
         updated_at = now()
   where id = pid;
  return null;
end $$;
drop trigger if exists purchase_payments_recompute on public.purchase_payments;
create trigger purchase_payments_recompute after insert or update or delete on public.purchase_payments
for each row execute function public.recompute_purchase_payment();

------------------------------------------------------------------
-- 3. RLS: members read; managers delete; nobody writes directly
------------------------------------------------------------------
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.purchase_payments enable row level security;
drop policy if exists "Members can view purchases" on public.purchases;
create policy "Members can view purchases" on public.purchases for select using (public.is_business_member(business_id));
drop policy if exists "Managers can delete purchases" on public.purchases;
create policy "Managers can delete purchases" on public.purchases for delete using (public.has_business_role(business_id, array['owner','admin','manager']));
drop policy if exists "Members can view purchase items" on public.purchase_items;
create policy "Members can view purchase items" on public.purchase_items for select using (public.is_business_member(business_id));
drop policy if exists "Members can view purchase payments" on public.purchase_payments;
create policy "Members can view purchase payments" on public.purchase_payments for select using (public.is_business_member(business_id));
drop policy if exists "Managers can delete purchase payments" on public.purchase_payments;
create policy "Managers can delete purchase payments" on public.purchase_payments for delete using (public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- 4. create_purchase(): purchase + items + stock in + first payment in ONE transaction
--    p_items: [{"product_id": "...", "quantity": 12, "unit_cost": 35.5}, ...]
------------------------------------------------------------------
drop function if exists public.create_purchase(uuid, uuid, date, text, numeric, text, text, jsonb);
create or replace function public.create_purchase(
  p_business_id uuid, p_supplier_id uuid, p_purchase_date date, p_reference text,
  p_amount_paid numeric, p_payment_method text, p_notes text, p_items jsonb
) returns public.purchases
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); it jsonb; prod public.products; pur public.purchases;
  v_qty numeric; v_cost numeric; total numeric := 0; new_qty numeric; new_cost numeric;
  names text[] := '{}'; n int := 0; summary text;
  d date := coalesce(p_purchase_date, current_date);
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin','manager']) then
    raise exception 'Only owners, admins and managers can record purchases' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to the purchase'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id and business_id = p_business_id) then
    raise exception 'Supplier not found in this business'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_cost := (it->>'unit_cost')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if v_cost is null or v_cost < 0 then raise exception 'Cost cannot be negative'; end if;
    total := total + round(v_qty * v_cost, 2);
    n := n + 1;
    if n <= 3 then
      names := names || coalesce((select name from public.products where id = nullif(it->>'product_id', '')::uuid and business_id = p_business_id), 'Item');
    end if;
  end loop;
  summary := array_to_string(names, ', ') || case when n > 3 then format(' +%s more', n - 3) else '' end;
  if total <= 0 then raise exception 'The purchase total must be greater than zero'; end if;
  if p_amount_paid is null or p_amount_paid < 0 or p_amount_paid > total then raise exception 'Amount paid must be between 0 and the purchase total'; end if;

  insert into public.purchases (business_id, supplier_id, purchase_date, reference, description, amount, notes, created_by)
  values (p_business_id, p_supplier_id, d, nullif(trim(p_reference), ''), summary, total, nullif(trim(p_notes), ''), uid)
  returning * into pur;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'quantity')::numeric; v_cost := (it->>'unit_cost')::numeric;
    select * into prod from public.products where id = nullif(it->>'product_id', '')::uuid and business_id = p_business_id for update;
    if not found then raise exception 'A selected product was not found in this business'; end if;
    if not prod.track_stock then raise exception '"%" is not stock-tracked. Turn on "Track stock" for it first', prod.name; end if;

    new_qty := prod.stock_qty + v_qty;
    new_cost := case when prod.stock_qty > 0 and prod.cost_price is not null
      then round((prod.stock_qty * prod.cost_price + v_qty * v_cost) / (prod.stock_qty + v_qty), 2) else v_cost end;
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = new_qty, cost_price = new_cost where id = prod.id;
    perform set_config('app.stock_write', 'off', true);

    insert into public.purchase_items (business_id, purchase_id, product_id, item_name, quantity, unit_cost)
    values (p_business_id, pur.id, prod.id, prod.name, v_qty, v_cost);
    insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, unit_cost, supplier_id, purchase_id, movement_date, note, created_by)
    values (p_business_id, prod.id, 'stock_in', v_qty, new_qty, v_cost, p_supplier_id, pur.id, d,
            'Purchase' || coalesce(' ' || nullif(trim(p_reference), ''), ''), uid);
  end loop;

  if p_amount_paid > 0 then
    insert into public.purchase_payments (business_id, purchase_id, amount, method, paid_at, created_by)
    values (p_business_id, pur.id, p_amount_paid, coalesce(nullif(trim(p_payment_method), ''), 'Cash'), d, uid);
  end if;
  select * into pur from public.purchases where id = pur.id;
  return pur;
end $$;

create or replace function public.add_purchase_payment(p_purchase_id uuid, p_amount numeric, p_method text, p_paid_at date)
returns public.purchases
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pur public.purchases;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into pur from public.purchases where id = p_purchase_id;
  if not found or not public.has_business_role(pur.business_id, array['owner','admin','manager']) then
    raise exception 'Purchase not found or you cannot pay it' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment must be greater than zero'; end if;
  if p_amount > pur.amount - pur.amount_paid then
    raise exception 'Payment exceeds the amount still owed (%)', pur.amount - pur.amount_paid using errcode = '23514'; end if;
  insert into public.purchase_payments (business_id, purchase_id, amount, method, paid_at, created_by)
  values (pur.business_id, pur.id, p_amount, coalesce(nullif(trim(p_method), ''), 'Cash'), coalesce(p_paid_at, current_date), uid);
  select * into pur from public.purchases where id = p_purchase_id;
  return pur;
end $$;

revoke all on function public.create_purchase(uuid, uuid, date, text, numeric, text, text, jsonb) from public, anon;
revoke all on function public.add_purchase_payment(uuid, numeric, text, date) from public, anon;
grant execute on function public.create_purchase(uuid, uuid, date, text, numeric, text, text, jsonb) to authenticated;
grant execute on function public.add_purchase_payment(uuid, numeric, text, date) to authenticated;

------------------------------------------------------------------
-- 5. Deleting a purchase takes its stock back out (the average cost is not rewound)
------------------------------------------------------------------
create or replace function public.reverse_stock_on_purchase_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; q numeric;
begin
  for r in
    select pi.product_id, sum(pi.quantity) as qty from public.purchase_items pi
    join public.products p on p.id = pi.product_id and p.business_id = pi.business_id and p.track_stock
    where pi.purchase_id = old.id and pi.business_id = old.business_id group by pi.product_id
  loop
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = stock_qty - r.qty where id = r.product_id returning stock_qty into q;
    perform set_config('app.stock_write', 'off', true);
    insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, purchase_id, movement_date, note, created_by)
    values (old.business_id, r.product_id, 'adjustment', -r.qty, q, old.id, current_date, 'Purchase deleted', auth.uid());
  end loop;
  return old;
end $$;
drop trigger if exists purchases_reverse_stock on public.purchases;
create trigger purchases_reverse_stock before delete on public.purchases for each row execute function public.reverse_stock_on_purchase_delete();

------------------------------------------------------------------
-- 6. cash_flow(): money out now also includes supplier payments (by payment date)
--    New summary fields: supplier_payments, supplier_payments_count; new top-level: purchases_on_credit
------------------------------------------------------------------
create or replace function public.cash_flow(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  v_in numeric; v_exp numeric; v_sup numeric; v_in_n int; v_exp_n int; v_sup_n int;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0), count(*) into v_in, v_in_n
    from sale_payments where business_id = p_business_id and paid_at between p_from and p_to;
  select coalesce(sum(amount), 0), count(*) into v_exp, v_exp_n
    from expenses where business_id = p_business_id and expense_date between p_from and p_to;
  select coalesce(sum(amount), 0), count(*) into v_sup, v_sup_n
    from purchase_payments where business_id = p_business_id and paid_at between p_from and p_to;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', jsonb_build_object('cash_in', round(v_in, 2), 'cash_out', round(v_exp + v_sup, 2), 'net_cash_flow', round(v_in - v_exp - v_sup, 2),
                                  'payments_count', v_in_n, 'expenses_count', v_exp_n,
                                  'supplier_payments', round(v_sup, 2), 'supplier_payments_count', v_sup_n),
    'sales_on_credit', (select round(coalesce(sum(amount - amount_paid), 0), 2) from sales
                        where business_id = p_business_id and sale_date between p_from and p_to and amount - amount_paid > 0),
    'purchases_on_credit', (select round(coalesce(sum(amount - amount_paid), 0), 2) from purchases
                        where business_id = p_business_id and purchase_date between p_from and p_to and amount - amount_paid > 0),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', x.k, 'cash_in', x.i, 'cash_out', x.o, 'net', x.i - x.o,
                                                   'running_net', x.run) order by x.k), '[]'::jsonb)
      from (
        select z.k, z.i, z.o, sum(z.i - z.o) over (order by z.k) as run from (
        select d.k, round(coalesce(pi.v, 0), 2) as i, round(coalesce(eo.v, 0), 2) as o
        from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
              from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
        left join (select case when gran = 'day' then paid_at else date_trunc('month', paid_at)::date end as k, sum(amount) v
                   from sale_payments where business_id = p_business_id and paid_at between p_from and p_to group by 1) pi on pi.k = d.k
        left join (select case when gran = 'day' then dt else date_trunc('month', dt)::date end as k, sum(amount) v from (
                     select expense_date as dt, amount from expenses where business_id = p_business_id and expense_date between p_from and p_to
                     union all
                     select paid_at, amount from purchase_payments where business_id = p_business_id and paid_at between p_from and p_to) oo group by 1) eo on eo.k = d.k) z) x),
    'by_method', (
      select coalesce(jsonb_agg(t order by t.cash_in + t.cash_out desc), '[]'::jsonb) from (
        select m as method, round(coalesce(sum(i), 0), 2) as cash_in, round(coalesce(sum(o), 0), 2) as cash_out from (
          select coalesce(nullif(trim(method), ''), 'Other') as m, amount as i, 0::numeric as o
            from sale_payments where business_id = p_business_id and paid_at between p_from and p_to
          union all
          select coalesce(nullif(trim(payment_method), ''), 'Other'), 0, amount
            from expenses where business_id = p_business_id and expense_date between p_from and p_to
          union all
          select coalesce(nullif(trim(method), ''), 'Other'), 0, amount
            from purchase_payments where business_id = p_business_id and paid_at between p_from and p_to) u
        group by m) t));
end $$;
revoke all on function public.cash_flow(uuid, date, date) from public, anon;
grant execute on function public.cash_flow(uuid, date, date) to authenticated;
