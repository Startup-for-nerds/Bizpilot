-- BizPilot migration 004 — Phase 0.2 (step 4): richer expenses + receipt photo attachments for sales AND expenses.
-- Run AFTER 003. Supabase Dashboard > SQL Editor. Safe to re-run.

------------------------------------------------------------------
-- 1. Expenses: real date, payment method, vendor, notes, shared categories, recurrence preparation
------------------------------------------------------------------
alter table public.expenses add column if not exists expense_date date;
alter table public.expenses add column if not exists payment_method text not null default 'Cash';
alter table public.expenses add column if not exists vendor text;
alter table public.expenses add column if not exists notes text;
alter table public.expenses add column if not exists category_id uuid;
alter table public.expenses add column if not exists recurrence text not null default 'none';
alter table public.expenses add column if not exists next_due_date date;   -- stored now; auto-creation arrives with scheduled jobs (Phase 0.4)
alter table public.expenses add column if not exists updated_at timestamptz not null default now();

-- existing rows: expense_date from when they were entered (Philippine calendar day)
update public.expenses set expense_date = (created_at at time zone 'Asia/Manila')::date where expense_date is null;
alter table public.expenses alter column expense_date set not null;
alter table public.expenses alter column expense_date set default current_date;

-- existing free-text categories become real categories (kind = 'expense')
insert into public.categories (business_id, kind, name, created_by)
select e.business_id, 'expense', min(trim(e.category)), (array_agg(e.created_by order by e.created_at))[1]
from public.expenses e
where e.category is not null and length(trim(e.category)) > 0
group by e.business_id, lower(trim(e.category))
on conflict do nothing;

create unique index if not exists expenses_business_id_id_key on public.expenses (business_id, id);

alter table public.expenses drop constraint if exists expenses_category_fk;
alter table public.expenses add constraint expenses_category_fk
  foreign key (business_id, category_id) references public.categories (business_id, id)
  on delete set null (category_id);

update public.expenses e set category_id = c.id
from public.categories c
where e.category_id is null and e.category is not null
  and c.business_id = e.business_id and c.kind = 'expense' and lower(c.name) = lower(trim(e.category));
-- (the old text column `category` is kept for backward compatibility; the app now reads category_id)

alter table public.expenses drop constraint if exists expenses_recurrence_valid;
alter table public.expenses add constraint expenses_recurrence_valid check (
  recurrence in ('none','weekly','monthly','quarterly','yearly') and (recurrence = 'none' or next_due_date is not null)
);
create index if not exists expenses_business_date_idx on public.expenses (business_id, expense_date desc);

drop trigger if exists expenses_updated_at on public.expenses;
create trigger expenses_updated_at before update on public.expenses for each row execute function public.set_updated_at();

-- an expense may only use an EXPENSE category (not a product category)
create or replace function public.check_expense_category_kind()
returns trigger language plpgsql as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and business_id = new.business_id and kind = 'expense') then
    raise exception 'Expenses can only use expense categories' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists expenses_category_kind on public.expenses;
create trigger expenses_category_kind before insert or update of category_id on public.expenses
for each row execute function public.check_expense_category_kind();

------------------------------------------------------------------
-- 2. Attachments (receipt photos) — metadata table; the files live in Storage bucket "receipts"
------------------------------------------------------------------
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid,
  expense_id uuid,
  file_path text not null unique,           -- "<business_id>/<sales|expenses>/<record_id>/<uuid>.<ext>"
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check ((sale_id is not null)::int + (expense_id is not null)::int = 1),
  check (file_path like business_id::text || '/%'),
  foreign key (business_id, sale_id) references public.sales (business_id, id) on delete cascade,
  foreign key (business_id, expense_id) references public.expenses (business_id, id) on delete cascade
);
create index if not exists attachments_sale_idx on public.attachments (sale_id) where sale_id is not null;
create index if not exists attachments_expense_idx on public.attachments (expense_id) where expense_id is not null;
create index if not exists attachments_business_idx on public.attachments (business_id);

-- at most 5 files per sale / expense
create or replace function public.limit_attachments()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.attachments a
      where (new.sale_id is not null and a.sale_id = new.sale_id)
         or (new.expense_id is not null and a.expense_id = new.expense_id)) >= 5 then
    raise exception 'A record can have at most 5 receipt files' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists attachments_limit on public.attachments;
create trigger attachments_limit before insert on public.attachments for each row execute function public.limit_attachments();

alter table public.attachments enable row level security;
drop policy if exists "Members can view attachments" on public.attachments;
create policy "Members can view attachments" on public.attachments for select using (public.is_business_member(business_id));
drop policy if exists "Members can add attachments" on public.attachments;
create policy "Members can add attachments" on public.attachments for insert to authenticated
  with check (public.is_business_member(business_id) and created_by = auth.uid());
drop policy if exists "Uploader or managers can delete attachments" on public.attachments;
create policy "Uploader or managers can delete attachments" on public.attachments for delete
  using (created_by = auth.uid() or public.has_business_role(business_id, array['owner','admin','manager']));

------------------------------------------------------------------
-- 3. Storage: PRIVATE bucket, 5 MB limit, images + PDF only
------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'];

-- first folder of the object path must be the business id; returns null if it is not a UUID
create or replace function public.storage_business_id(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return (string_to_array(p_name, '/'))[1]::uuid;
exception when others then
  return null;
end $$;

drop policy if exists "Receipts: members can read" on storage.objects;
create policy "Receipts: members can read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_business_member(public.storage_business_id(name)));

drop policy if exists "Receipts: members can upload" on storage.objects;
create policy "Receipts: members can upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_business_member(public.storage_business_id(name)));

-- A file can be removed once its attachment row is gone (the app deletes the row first, which is
-- permission-checked), or by an owner/admin/manager. Staff cannot wipe receipts that are still attached.
drop policy if exists "Receipts: delete orphaned files or as manager" on storage.objects;
create policy "Receipts: delete orphaned files or as manager" on storage.objects for delete to authenticated
  using (
    bucket_id = 'receipts'
    and (
      public.has_business_role(public.storage_business_id(name), array['owner','admin','manager'])
      or (public.is_business_member(public.storage_business_id(name))
          and not exists (select 1 from public.attachments a where a.file_path = name))
    )
  );
