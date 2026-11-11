-- BizPilot migration 020 — Phase 0.5 (step 5): Agencies & professional services — projects, client billing, profitability.
-- Run AFTER 019 (audit log). Safe to re-run.
--
-- Rules
--   * "Projects" is an optional module (businesses.modules.projects). Professional Services businesses get it by default.
--   * A project belongs to a client (a customer, optional), has a status, dates and a budget (the agreed fee).
--   * Client billing = sales linked to the project. "Bill client" (bill_project) creates the sale and links it in one step, so
--     what you bill shows up in Sales, Receivables, the Profit report and customer history exactly like any other sale.
--     Existing sales can be linked to a project (set_sale_project), and expenses can carry a project (expenses.project_id).
--   * Project profit = what you billed (sale amounts) minus the project's expenses. Collected and outstanding come from the same sales.
--   * Deleting a project never deletes sales or expenses; they just become "not on a project".

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid,
  name text not null check (length(trim(name)) > 0),
  description text,
  status text not null default 'active' check (status in ('planned', 'active', 'on_hold', 'completed', 'cancelled')),
  start_date date,
  due_date date,
  budget numeric(14,2) not null default 0 check (budget >= 0),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete set null (customer_id),
  check (due_date is null or start_date is null or due_date >= start_date)
);
create index if not exists projects_business_status_idx on public.projects (business_id, status);
create index if not exists projects_customer_idx on public.projects (business_id, customer_id);

drop trigger if exists projects_updated_at on public.projects;
create trigger projects_updated_at before update on public.projects for each row execute function public.set_updated_at();
drop trigger if exists projects_lock_business on public.projects;
create trigger projects_lock_business before update on public.projects for each row execute function public.prevent_business_change();

alter table public.projects enable row level security;
drop policy if exists "Members can view projects" on public.projects;
create policy "Members can view projects" on public.projects for select using (public.is_business_member(business_id));
drop policy if exists "Members can add projects" on public.projects;
create policy "Members can add projects" on public.projects for insert to authenticated
  with check (public.is_business_member(business_id) and created_by = auth.uid());
drop policy if exists "Members can update projects" on public.projects;
create policy "Members can update projects" on public.projects for update
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
drop policy if exists "Managers can delete projects" on public.projects;
create policy "Managers can delete projects" on public.projects for delete
  using (public.has_business_role(business_id, array['owner','admin','manager']));

-- Sales and expenses can belong to a project
alter table public.sales add column if not exists project_id uuid;
alter table public.expenses add column if not exists project_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_project_fk') then
    alter table public.sales add constraint sales_project_fk
      foreign key (business_id, project_id) references public.projects (business_id, id) on delete set null (project_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_project_fk') then
    alter table public.expenses add constraint expenses_project_fk
      foreign key (business_id, project_id) references public.projects (business_id, id) on delete set null (project_id);
  end if;
end $$;
create index if not exists sales_project_idx on public.sales (business_id, project_id);
create index if not exists expenses_project_idx on public.expenses (business_id, project_id);

-- Link an existing sale to a project (or clear it with null)
create or replace function public.set_sale_project(p_sale_id uuid, p_project_id uuid)
returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.sales;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into s from public.sales where id = p_sale_id;
  if not found or not public.is_business_member(s.business_id) then raise exception 'Sale not found'; end if;
  if p_project_id is not null and not exists (select 1 from public.projects where id = p_project_id and business_id = s.business_id) then
    raise exception 'Project not found in this business'; end if;
  update public.sales set project_id = p_project_id where id = p_sale_id returning * into s;
  return s;
end $$;
revoke all on function public.set_sale_project(uuid, uuid) from public, anon;
grant execute on function public.set_sale_project(uuid, uuid) to authenticated;

-- Bill the client of a project: records the sale (client, amount, payment) and links it, in one step.
create or replace function public.bill_project(
  p_project_id uuid, p_description text, p_amount numeric, p_sale_date date, p_amount_paid numeric, p_method text
) returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.projects; s public.sales; v_desc text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into pr from public.projects where id = p_project_id;
  if not found or not public.is_business_member(pr.business_id) then raise exception 'Project not found'; end if;
  if pr.status = 'cancelled' then raise exception 'This project is cancelled. Re-open it before billing'; end if;
  v_desc := coalesce(nullif(trim(p_description), ''), 'Project billing');
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount to bill (greater than zero)'; end if;
  s := public.create_sale(
    pr.business_id, pr.customer_id, coalesce(p_sale_date, current_date), p_method, coalesce(p_amount_paid, 0), 0, 'Project: ' || pr.name,
    jsonb_build_array(jsonb_build_object('product_id', null, 'name', v_desc || ' (' || pr.name || ')', 'quantity', 1, 'unit_price', p_amount, 'discount', 0)));
  update public.sales set project_id = pr.id where id = s.id returning * into s;
  return s;
end $$;
revoke all on function public.bill_project(uuid, text, numeric, date, numeric, text) from public, anon;
grant execute on function public.bill_project(uuid, text, numeric, date, numeric, text) to authenticated;

-- Module default: Professional Services get Services and Projects
create or replace function public.set_default_modules()
returns trigger language plpgsql as $$
begin
  if new.modules = '{}'::jsonb then
    if new.industry in ('Retail', 'Distribution & Wholesale') then new.modules := '{"inventory": true}'::jsonb;
    elsif new.industry = 'Restaurant & Cafe' then new.modules := '{"inventory": true, "menu": true}'::jsonb;
    elsif new.industry = 'Professional Services' then new.modules := '{"services": true, "projects": true}'::jsonb;
    end if;
  end if;
  return new;
end $$;

-- Audit log (migration 019): keep a copy of every deleted project, like deleted sales and expenses.
drop trigger if exists projects_audit_delete on public.projects;
create trigger projects_audit_delete after delete on public.projects
  for each row execute function public.audit_on_delete();
