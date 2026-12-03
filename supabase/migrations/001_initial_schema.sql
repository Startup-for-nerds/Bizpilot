-- BizPilot starter schema. Run this in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  industry text not null default 'Other',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'staff' check (role in ('owner','admin','manager','staff')),
  created_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text default 'Cash',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  category text default 'General',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists sales_business_created_idx on public.sales(business_id, created_at desc);
create index if not exists expenses_business_created_idx on public.expenses(business_id, created_at desc);
create index if not exists business_members_user_idx on public.business_members(user_id);

-- Helper used by RLS policies. SECURITY DEFINER avoids recursive membership-policy checks.
create or replace function public.is_business_member(target_business_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.business_members bm
    where bm.business_id = target_business_id and bm.user_id = auth.uid()
  );
$$;

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.sales enable row level security;
alter table public.expenses enable row level security;

create policy "Users can read own profile" on public.profiles
for select using (id = auth.uid());
create policy "Users can update own profile" on public.profiles
for update using (id = auth.uid()) with check (id = auth.uid());
create policy "Users can create own profile" on public.profiles
for insert with check (id = auth.uid());

create policy "Members can view their businesses" on public.businesses
for select using (public.is_business_member(id) or created_by = auth.uid());
create policy "Authenticated users can create businesses" on public.businesses
for insert to authenticated with check (created_by = auth.uid());
create policy "Business admins can update business" on public.businesses
for update using (
  exists(select 1 from public.business_members bm
    where bm.business_id = id and bm.user_id = auth.uid() and bm.role in ('owner','admin'))
);

create policy "Members can view membership" on public.business_members
for select using (user_id = auth.uid() or public.is_business_member(business_id));
create policy "Business creator can add initial membership" on public.business_members
for insert to authenticated with check (
  user_id = auth.uid() and exists(select 1 from public.businesses b where b.id = business_id and b.created_by = auth.uid())
);

create policy "Members can view sales" on public.sales
for select using (public.is_business_member(business_id));
create policy "Members can add sales" on public.sales
for insert to authenticated with check (public.is_business_member(business_id) and created_by = auth.uid());
create policy "Members can update sales" on public.sales
for update using (public.is_business_member(business_id));
create policy "Members can delete sales" on public.sales
for delete using (public.is_business_member(business_id));

create policy "Members can view expenses" on public.expenses
for select using (public.is_business_member(business_id));
create policy "Members can add expenses" on public.expenses
for insert to authenticated with check (public.is_business_member(business_id) and created_by = auth.uid());
create policy "Members can update expenses" on public.expenses
for update using (public.is_business_member(business_id));
create policy "Members can delete expenses" on public.expenses
for delete using (public.is_business_member(business_id));

-- Note: for production, tighten update/delete permissions by role and add an invitation workflow.
