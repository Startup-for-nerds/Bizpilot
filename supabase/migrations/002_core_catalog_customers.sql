-- BizPilot migration 002 — Phase 0.2 (step 1): hardening + categories, products/services, customers.
-- Run AFTER 001_initial_schema.sql, in Supabase Dashboard > SQL Editor. Safe to re-run.

------------------------------------------------------------------
-- 1. Shared helpers
------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Blocks moving a record from one business to another (cross-tenant tampering).
create or replace function public.prevent_business_change()
returns trigger language plpgsql as $$
begin
  if new.business_id is distinct from old.business_id then
    raise exception 'business_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;

-- Role check used by policies: has_business_role(biz, array['owner','admin'])
create or replace function public.has_business_role(target_business_id uuid, allowed_roles text[])
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.business_members bm
    where bm.business_id = target_business_id and bm.user_id = auth.uid() and bm.role = any(allowed_roles)
  );
$$;

-- Atomic business creation: business + owner membership in ONE transaction
-- (the old two-step client flow could leave an orphan business).
create or replace function public.create_business(p_name text, p_industry text default 'Other')
returns public.businesses language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  b public.businesses;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Business name is required'; end if;
  insert into public.businesses (name, industry, created_by)
    values (trim(p_name), coalesce(nullif(trim(p_industry), ''), 'Other'), uid)
    returning * into b;
  insert into public.business_members (business_id, user_id, role) values (b.id, uid, 'owner');
  return b;
end $$;
revoke all on function public.create_business(text, text) from public, anon;
grant execute on function public.create_business(text, text) to authenticated;

------------------------------------------------------------------
-- 2. Harden existing policies (missing WITH CHECK allowed re-assigning rows to another business)
------------------------------------------------------------------
drop policy if exists "Business admins can update business" on public.businesses;
create policy "Business admins can update business" on public.businesses
for update
using (public.has_business_role(id, array['owner','admin']))
with check (public.has_business_role(id, array['owner','admin']));

drop policy if exists "Members can update sales" on public.sales;
drop policy if exists "Members can delete sales" on public.sales;
drop policy if exists "Managers can delete sales" on public.sales;
create policy "Members can update sales" on public.sales
for update using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "Managers can delete sales" on public.sales
for delete using (public.has_business_role(business_id, array['owner','admin','manager']));

drop policy if exists "Members can update expenses" on public.expenses;
drop policy if exists "Members can delete expenses" on public.expenses;
drop policy if exists "Managers can delete expenses" on public.expenses;
create policy "Members can update expenses" on public.expenses
for update using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "Managers can delete expenses" on public.expenses
for delete using (public.has_business_role(business_id, array['owner','admin','manager']));

drop trigger if exists sales_lock_business on public.sales;
create trigger sales_lock_business before update on public.sales
for each row execute function public.prevent_business_change();
drop trigger if exists expenses_lock_business on public.expenses;
create trigger expenses_lock_business before update on public.expenses
for each row execute function public.prevent_business_change();

------------------------------------------------------------------
-- 3. Categories (kind lets expenses reuse this table in the next step)
------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('product','expense')),
  name text not null check (length(trim(name)) > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)  -- lets other tables use a composite FK that enforces same-business
);
create unique index if not exists categories_unique_name
  on public.categories (business_id, kind, lower(name));

------------------------------------------------------------------
-- 4. Products & services
------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid,
  item_type text not null default 'product' check (item_type in ('product','service')),
  name text not null check (length(trim(name)) > 0),
  description text,
  sku text,
  unit text not null default 'pc',
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  cost_price numeric(14,2) check (cost_price is null or cost_price >= 0),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  -- category must belong to the SAME business; deleting a category only clears category_id
  foreign key (business_id, category_id) references public.categories (business_id, id)
    on delete set null (category_id)
);
create unique index if not exists products_unique_sku
  on public.products (business_id, lower(sku)) where sku is not null;
create index if not exists products_business_name_idx on public.products (business_id, name);
create index if not exists products_business_category_idx on public.products (business_id, category_id);

------------------------------------------------------------------
-- 5. Customers
------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  email text,
  phone text,
  address text,
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index if not exists customers_business_name_idx on public.customers (business_id, name);

------------------------------------------------------------------
-- 6. Triggers + RLS for the new tables
------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['categories','products','customers'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('drop trigger if exists %I on public.%I', t || '_lock_business', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.prevent_business_change()', t || '_lock_business', t);
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists "Members can view %1$s" on public.%1$I', t);
    execute format('create policy "Members can view %1$s" on public.%1$I for select using (public.is_business_member(business_id))', t);

    execute format('drop policy if exists "Members can add %1$s" on public.%1$I', t);
    execute format('create policy "Members can add %1$s" on public.%1$I for insert to authenticated with check (public.is_business_member(business_id) and created_by = auth.uid())', t);

    execute format('drop policy if exists "Members can update %1$s" on public.%1$I', t);
    execute format('create policy "Members can update %1$s" on public.%1$I for update using (public.is_business_member(business_id)) with check (public.is_business_member(business_id))', t);

    execute format('drop policy if exists "Managers can delete %1$s" on public.%1$I', t);
    execute format('create policy "Managers can delete %1$s" on public.%1$I for delete using (public.has_business_role(business_id, array[''owner'',''admin'',''manager'']))', t);
  end loop;
end $$;
