-- BizPilot migration 024 — Build D2: per-person permissions, enforced by the database.
-- Run AFTER 023. Safe to re-run. If an older migration is ever re-run, run this one again last
-- (older migrations re-create some of the access rules this one replaces).
--
-- HOW IT WORKS
--   * The owner and admins always have full access.
--   * Managers and staff start from their role's template: a manager has every permission below ON, a staff member has
--     only "record sales" ON. The owner or an admin can switch any permission on or off for one person.
--   * Every change is written to the audit log (who, for whom, which permission, before and after).
--   * The switches (keys):
--       view_all_sales   see every sale. Without it: only sales they recorded or are credited for (their share of a split counts).
--       record_sales     record sales, complete appointments, bill projects, take payments.
--       view_expenses    see every expense. Without it: only expenses they entered themselves.
--       view_reports     saved reports and report schedules. (Live report screens only ever total what the person may see.)
--       view_purchases   see and record supplier purchases, supplier payments and the supplier list.
--       manage_stock     stock in, stock counts and damaged/lost stock.
--       view_pay         other employees' commissions and pay settings.
--       manage_employees add, edit and remove employee records and their private details.
--       view_projects    projects, their budgets and billing.
--   * NOT in this migration: hiding cost prices and profit ("view_costs"). It needs its own step (see docs/PROGRESS_REPORT.md).
--   * Evaluations are NOT controlled by these switches; their own rule stays (author, assigned employees, owner/admin).
--   * Deleting sales/expenses/purchases stays with owner, admin and manager, as before.

------------------------------------------------------------------
-- 1. Permission store and helpers
------------------------------------------------------------------
create table if not exists public.member_permissions (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Only the switches that differ from the person's role template are stored, e.g. {"view_expenses": true}.
  perms jsonb not null default '{}'::jsonb check (jsonb_typeof(perms) = 'object' and pg_column_size(perms) <= 2048),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (business_id, user_id),
  foreign key (business_id, user_id) references public.business_members (business_id, user_id) on delete cascade
);
alter table public.member_permissions enable row level security;
drop policy if exists "Own permissions or owner/admin" on public.member_permissions;
create policy "Own permissions or owner/admin" on public.member_permissions for select
  using (user_id = auth.uid() or public.has_business_role(business_id, array['owner','admin']));
-- No write policies: changed only through set_member_permissions().
revoke insert, update, delete on public.member_permissions from anon, authenticated;

create or replace function public.permission_keys()
returns text[] language sql immutable set search_path = '' as $$
  select array['view_all_sales','record_sales','view_expenses','view_reports','view_purchases','manage_stock','view_pay','manage_employees','view_projects']
$$;

-- The value of one switch for a role plus that person's stored differences.
create or replace function public.perm_value(p_role text, p_perms jsonb, p_key text)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_role in ('owner','admin') then true
    when p_perms ? p_key and jsonb_typeof(p_perms -> p_key) = 'boolean' then (p_perms ->> p_key)::boolean
    when p_role = 'manager' then true
    when p_role = 'staff' then p_key = 'record_sales'
    else false end
$$;

-- Does the signed-in person have this permission in this business?
create or replace function public.has_perm(p_business_id uuid, p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.perm_value(bm.role, coalesce(mp.perms, '{}'::jsonb), p_key)
      from public.business_members bm
      left join public.member_permissions mp on mp.business_id = bm.business_id and mp.user_id = bm.user_id
     where bm.business_id = p_business_id and bm.user_id = auth.uid()), false)
$$;
revoke all on function public.has_perm(uuid, text) from public, anon;
grant execute on function public.has_perm(uuid, text) to authenticated;

-- The businesses where the signed-in person has this permission (used by the access rules; evaluated once per query).
create or replace function public.my_perm_businesses(p_key text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select bm.business_id
    from public.business_members bm
    left join public.member_permissions mp on mp.business_id = bm.business_id and mp.user_id = bm.user_id
   where bm.user_id = auth.uid() and public.perm_value(bm.role, coalesce(mp.perms, '{}'::jsonb), p_key)
$$;
revoke all on function public.my_perm_businesses(text) from public, anon;
grant execute on function public.my_perm_businesses(text) to authenticated;

-- The employee records linked to the signed-in person's login.
create or replace function public.my_staff_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.staff_members s where s.user_id = auth.uid()
$$;
revoke all on function public.my_staff_ids() from public, anon;
grant execute on function public.my_staff_ids() to authenticated;

-- May the signed-in person see this sale? (Same rule as the sales access rule below; used inside database functions.)
create or replace function public.can_see_sale(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sales s
     where s.id = p_sale_id
       and exists (select 1 from public.business_members bm where bm.business_id = s.business_id and bm.user_id = auth.uid())
       and (public.has_perm(s.business_id, 'view_all_sales')
            or s.created_by = auth.uid()
            or s.staff_id in (select public.my_staff_ids())
            or exists (select 1 from public.sale_staff ss where ss.sale_id = s.id and ss.staff_id in (select public.my_staff_ids()))))
$$;
revoke all on function public.can_see_sale(uuid) from public, anon;
grant execute on function public.can_see_sale(uuid) to authenticated;

------------------------------------------------------------------
-- 2. Reading and changing permissions
------------------------------------------------------------------
-- The signed-in person's own switches, e.g. for the menu.
create or replace function public.my_permissions(p_business_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_object_agg(k, public.has_perm(p_business_id, k)) from unnest(public.permission_keys()) k), '{}'::jsonb)
$$;
revoke all on function public.my_permissions(uuid) from public, anon;
grant execute on function public.my_permissions(uuid) to authenticated;

-- Owner/admin: every member's switches.
create or replace function public.team_permissions(p_business_id uuid)
returns table (user_id uuid, role text, perms jsonb, customized boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_business_role(p_business_id, array['owner','admin']) then return; end if;
  return query
    select bm.user_id, bm.role,
           (select jsonb_object_agg(k, public.perm_value(bm.role, coalesce(mp.perms, '{}'::jsonb), k)) from unnest(public.permission_keys()) k),
           bm.role in ('manager','staff') and coalesce(mp.perms, '{}'::jsonb) <> '{}'::jsonb
      from public.business_members bm
      left join public.member_permissions mp on mp.business_id = bm.business_id and mp.user_id = bm.user_id
     where bm.business_id = p_business_id;
end $$;
revoke all on function public.team_permissions(uuid) from public, anon;
grant execute on function public.team_permissions(uuid) to authenticated;

-- Owner/admin: set one person's switches. p_perms holds the wanted value of any switches, e.g. {"view_expenses": true}.
-- Switches not mentioned keep their current value. Changes apply at once and are written to the audit log.
create or replace function public.set_member_permissions(p_business_id uuid, p_user_id uuid, p_perms jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_role text; cur jsonb; nxt jsonb; k text; v_old boolean; v_new boolean; v_email text; changed int := 0;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then
    raise exception 'Only the owner or an admin can change permissions' using errcode = '42501'; end if;
  if p_user_id = uid then raise exception 'You cannot change your own permissions'; end if;
  select bm.role into v_role from public.business_members bm where bm.business_id = p_business_id and bm.user_id = p_user_id;
  if v_role is null then raise exception 'That person is not a member of this business'; end if;
  if v_role in ('owner','admin') then raise exception 'The owner and admins always have full access'; end if;
  if p_perms is null or jsonb_typeof(p_perms) <> 'object' then raise exception 'Permissions must be a list of switches'; end if;
  for k in select jsonb_object_keys(p_perms) loop
    if not (k = any (public.permission_keys())) then raise exception 'Unknown permission: %', k; end if;
    if jsonb_typeof(p_perms -> k) <> 'boolean' then raise exception 'Permission % must be on or off', k; end if;
  end loop;

  select coalesce(mp.perms, '{}'::jsonb) into cur from public.member_permissions mp where mp.business_id = p_business_id and mp.user_id = p_user_id for update;
  cur := coalesce(cur, '{}'::jsonb);
  nxt := cur;
  select u.email into v_email from auth.users u where u.id = p_user_id;
  foreach k in array public.permission_keys() loop
    if p_perms ? k then
      v_old := public.perm_value(v_role, cur, k);
      v_new := (p_perms ->> k)::boolean;
      -- keep only differences from the role template
      if v_new = public.perm_value(v_role, '{}'::jsonb, k) then nxt := nxt - k; else nxt := nxt || jsonb_build_object(k, v_new); end if;
      if v_new is distinct from v_old then
        changed := changed + 1;
        perform public.audit_write(p_business_id, 'permission_changed', 'member_permissions', null,
          jsonb_build_object('user_id', p_user_id, 'email', v_email, 'role', v_role, 'permission', k, 'from', v_old, 'to', v_new));
      end if;
    end if;
  end loop;
  insert into public.member_permissions (business_id, user_id, perms, updated_by, updated_at)
  values (p_business_id, p_user_id, nxt, uid, now())
  on conflict (business_id, user_id) do update set perms = excluded.perms, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('changed', changed,
    'perms', (select jsonb_object_agg(x, public.perm_value(v_role, nxt, x)) from unnest(public.permission_keys()) x));
end $$;
revoke all on function public.set_member_permissions(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_member_permissions(uuid, uuid, jsonb) to authenticated;

------------------------------------------------------------------
-- 3. Sales: who can see which sale
------------------------------------------------------------------
create index if not exists sales_created_by_idx on public.sales (business_id, created_by);
create index if not exists staff_members_user_idx on public.staff_members (user_id) where user_id is not null;

drop policy if exists "Members can view sale staff" on public.sale_staff;
drop policy if exists "Sale credit: all sales or own share" on public.sale_staff;
create policy "Sale credit: all sales or own share" on public.sale_staff for select
  using (business_id in (select public.my_perm_businesses('view_all_sales'))
         or (business_id in (select public.my_business_ids()) and staff_id in (select public.my_staff_ids())));

drop policy if exists "Members can view sales" on public.sales;
drop policy if exists "Sales: all, or recorded by / credited to me" on public.sales;
create policy "Sales: all, or recorded by / credited to me" on public.sales for select
  using (business_id in (select public.my_perm_businesses('view_all_sales'))
         or (business_id in (select public.my_business_ids())
             and (created_by = auth.uid()
                  or staff_id in (select public.my_staff_ids())
                  or id in (select ss.sale_id from public.sale_staff ss where ss.staff_id in (select public.my_staff_ids())))));

-- Lines and payments follow the sale they belong to.
drop policy if exists "Members can view sale items" on public.sale_items;
drop policy if exists "Sale items follow the sale" on public.sale_items;
create policy "Sale items follow the sale" on public.sale_items for select
  using (business_id in (select public.my_perm_businesses('view_all_sales'))
         or (business_id in (select public.my_business_ids()) and sale_id in (select s.id from public.sales s)));

drop policy if exists "Members can view sale payments" on public.sale_payments;
drop policy if exists "Sale payments follow the sale" on public.sale_payments;
create policy "Sale payments follow the sale" on public.sale_payments for select
  using (business_id in (select public.my_perm_businesses('view_all_sales'))
         or (business_id in (select public.my_business_ids()) and sale_id in (select s.id from public.sales s)));

-- Recording sales and payments needs "record_sales" (checked for every path: sale screen, appointments, project billing).
create or replace function public.guard_record_sales()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if; -- scheduled jobs / SQL editor
  if not public.has_perm(new.business_id, 'record_sales') then
    raise exception 'You do not have permission to record sales or payments' using errcode = '42501';
  end if;
  if tg_table_name = 'sale_payments' then
    if not public.can_see_sale(new.sale_id) then raise exception 'Sale not found' using errcode = '42501'; end if;
  elsif new.project_id is not null then
    if not public.has_perm(new.business_id, 'view_projects') then raise exception 'You do not have permission to use projects' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_record_sales() from public, anon, authenticated;
drop trigger if exists sales_guard_record on public.sales;
create trigger sales_guard_record before insert on public.sales for each row execute function public.guard_record_sales();
drop trigger if exists sale_payments_guard_record on public.sale_payments;
create trigger sale_payments_guard_record before insert on public.sale_payments for each row execute function public.guard_record_sales();

-- Changing who gets the credit for a sale, or which project it belongs to, needs access to that sale (and to projects).
create or replace function public.guard_sale_links()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if new.staff_id is distinct from old.staff_id or new.project_id is distinct from old.project_id then
    if not public.can_see_sale(old.id) then raise exception 'Sale not found' using errcode = '42501'; end if;
    if new.project_id is distinct from old.project_id and not public.has_perm(new.business_id, 'view_projects') then
      raise exception 'You do not have permission to use projects' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_sale_links() from public, anon, authenticated;
drop trigger if exists sales_guard_links on public.sales;
create trigger sales_guard_links before update of staff_id, project_id on public.sales for each row execute function public.guard_sale_links();

------------------------------------------------------------------
-- 4. Expenses
------------------------------------------------------------------
drop policy if exists "Members can view expenses" on public.expenses;
drop policy if exists "Expenses: all, or entered by me" on public.expenses;
create policy "Expenses: all, or entered by me" on public.expenses for select
  using (business_id in (select public.my_perm_businesses('view_expenses'))
         or (business_id in (select public.my_business_ids()) and created_by = auth.uid()));

drop policy if exists "Members can update expenses" on public.expenses;
drop policy if exists "Expenses: edit all, or my own" on public.expenses;
create policy "Expenses: edit all, or my own" on public.expenses for update
  using (public.has_perm(business_id, 'view_expenses') or (public.is_business_member(business_id) and created_by = auth.uid()))
  with check (public.has_perm(business_id, 'view_expenses') or (public.is_business_member(business_id) and created_by = auth.uid()));

-- An expense can be put on a project only by someone who may use projects.
create or replace function public.guard_expense_project()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.project_id is null then return new; end if;
  if (tg_op = 'INSERT' or new.project_id is distinct from old.project_id) and not public.has_perm(new.business_id, 'view_projects') then
    raise exception 'You do not have permission to use projects' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_expense_project() from public, anon, authenticated;
drop trigger if exists expenses_guard_project on public.expenses;
create trigger expenses_guard_project before insert or update of project_id on public.expenses for each row execute function public.guard_expense_project();

-- Receipt records follow the sale or expense they belong to.
drop policy if exists "Members can view attachments" on public.attachments;
drop policy if exists "Receipts follow their sale or expense" on public.attachments;
create policy "Receipts follow their sale or expense" on public.attachments for select
  using (business_id in (select public.my_business_ids())
         and (sale_id is null or sale_id in (select s.id from public.sales s))
         and (expense_id is null or expense_id in (select e.id from public.expenses e)));

-- Receipt files: readable only when the receipt record is visible to you (was: any member of the business).
create or replace function public.can_read_receipt_file(p_name text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.attachments a where a.file_path = p_name)
$$;
revoke all on function public.can_read_receipt_file(text) from public, anon;
grant execute on function public.can_read_receipt_file(text) to authenticated;
drop policy if exists "Receipts: members can read" on storage.objects;
drop policy if exists "Receipts: readable with the record" on storage.objects;
create policy "Receipts: readable with the record" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_business_member(public.storage_business_id(name)) and public.can_read_receipt_file(name));

------------------------------------------------------------------
-- 5. Purchases and suppliers
------------------------------------------------------------------
drop policy if exists "Members can view purchases" on public.purchases;
drop policy if exists "Purchases need permission" on public.purchases;
create policy "Purchases need permission" on public.purchases for select using (business_id in (select public.my_perm_businesses('view_purchases')));
drop policy if exists "Members can view purchase items" on public.purchase_items;
drop policy if exists "Purchase items need permission" on public.purchase_items;
create policy "Purchase items need permission" on public.purchase_items for select using (business_id in (select public.my_perm_businesses('view_purchases')));
drop policy if exists "Members can view purchase payments" on public.purchase_payments;
drop policy if exists "Purchase payments need permission" on public.purchase_payments;
create policy "Purchase payments need permission" on public.purchase_payments for select using (business_id in (select public.my_perm_businesses('view_purchases')));

drop policy if exists "Members can view suppliers" on public.suppliers;
drop policy if exists "Suppliers need permission" on public.suppliers;
create policy "Suppliers need permission" on public.suppliers for select using (business_id in (select public.my_perm_businesses('view_purchases')));
drop policy if exists "Members can add suppliers" on public.suppliers;
drop policy if exists "Suppliers: add with permission" on public.suppliers;
create policy "Suppliers: add with permission" on public.suppliers for insert to authenticated
  with check (public.has_perm(business_id, 'view_purchases') and created_by = auth.uid());
drop policy if exists "Members can update suppliers" on public.suppliers;
drop policy if exists "Suppliers: edit with permission" on public.suppliers;
create policy "Suppliers: edit with permission" on public.suppliers for update
  using (public.has_perm(business_id, 'view_purchases')) with check (public.has_perm(business_id, 'view_purchases'));

create or replace function public.guard_purchases()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if not public.has_perm(new.business_id, 'view_purchases') then
    raise exception 'You do not have permission to record purchases' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_purchases() from public, anon, authenticated;
drop trigger if exists purchases_guard on public.purchases;
create trigger purchases_guard before insert on public.purchases for each row execute function public.guard_purchases();
drop trigger if exists purchase_payments_guard on public.purchase_payments;
create trigger purchase_payments_guard before insert on public.purchase_payments for each row execute function public.guard_purchases();

------------------------------------------------------------------
-- 6. Stock
------------------------------------------------------------------
-- Stock in, counts and damaged/lost need "manage_stock". Stock moved by a sale, a recipe or a purchase is covered by those permissions.
create or replace function public.guard_stock_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.sale_id is not null or new.purchase_id is not null then return new; end if;
  if new.movement_type in ('stock_in','adjustment','damaged') and not public.has_perm(new.business_id, 'manage_stock') then
    raise exception 'You do not have permission to change stock' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_stock_changes() from public, anon, authenticated;
drop trigger if exists stock_movements_guard on public.stock_movements;
create trigger stock_movements_guard before insert on public.stock_movements for each row execute function public.guard_stock_changes();

------------------------------------------------------------------
-- 7. Projects
------------------------------------------------------------------
drop policy if exists "Members can view projects" on public.projects;
drop policy if exists "Projects need permission" on public.projects;
create policy "Projects need permission" on public.projects for select using (business_id in (select public.my_perm_businesses('view_projects')));
drop policy if exists "Members can add projects" on public.projects;
drop policy if exists "Projects: add with permission" on public.projects;
create policy "Projects: add with permission" on public.projects for insert to authenticated
  with check (public.has_perm(business_id, 'view_projects') and created_by = auth.uid());
drop policy if exists "Members can update projects" on public.projects;
drop policy if exists "Projects: edit with permission" on public.projects;
create policy "Projects: edit with permission" on public.projects for update
  using (public.has_perm(business_id, 'view_projects')) with check (public.has_perm(business_id, 'view_projects'));

------------------------------------------------------------------
-- 8. Employees and pay
------------------------------------------------------------------
drop policy if exists "Managers can add staff" on public.staff_members;
drop policy if exists "Employees: add with permission" on public.staff_members;
create policy "Employees: add with permission" on public.staff_members for insert to authenticated
  with check (public.has_perm(business_id, 'manage_employees') and created_by = auth.uid());
drop policy if exists "Managers can update staff" on public.staff_members;
drop policy if exists "Employees: edit with permission" on public.staff_members;
create policy "Employees: edit with permission" on public.staff_members for update
  using (public.has_perm(business_id, 'manage_employees')) with check (public.has_perm(business_id, 'manage_employees'));
drop policy if exists "Managers can delete staff" on public.staff_members;
drop policy if exists "Employees: delete with permission" on public.staff_members;
create policy "Employees: delete with permission" on public.staff_members for delete using (public.has_perm(business_id, 'manage_employees'));

-- Private details (address, contacts, hire date, commission %): people who manage employees or may see pay.
drop policy if exists "Managers can view employee details" on public.employee_details;
drop policy if exists "Employee details: view with permission" on public.employee_details;
create policy "Employee details: view with permission" on public.employee_details for select
  using (public.has_perm(business_id, 'manage_employees') or public.has_perm(business_id, 'view_pay'));
drop policy if exists "Managers can add employee details" on public.employee_details;
drop policy if exists "Employee details: add with permission" on public.employee_details;
create policy "Employee details: add with permission" on public.employee_details for insert to authenticated
  with check (public.has_perm(business_id, 'manage_employees') and created_by = auth.uid());
drop policy if exists "Managers can update employee details" on public.employee_details;
drop policy if exists "Employee details: edit with permission" on public.employee_details;
create policy "Employee details: edit with permission" on public.employee_details for update
  using (public.has_perm(business_id, 'manage_employees')) with check (public.has_perm(business_id, 'manage_employees'));
drop policy if exists "Managers can delete employee details" on public.employee_details;
drop policy if exists "Employee details: delete with permission" on public.employee_details;
create policy "Employee details: delete with permission" on public.employee_details for delete using (public.has_perm(business_id, 'manage_employees'));

-- Only someone who may see pay can change a commission %.
create or replace function public.guard_commission_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if ((tg_op = 'INSERT' and coalesce(new.commission_rate, 0) <> 0) or (tg_op = 'UPDATE' and new.commission_rate is distinct from old.commission_rate))
     and not public.has_perm(new.business_id, 'view_pay') then
    raise exception 'You do not have permission to change commission rates' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_commission_rate() from public, anon, authenticated;
drop trigger if exists employee_details_guard_commission on public.employee_details;
create trigger employee_details_guard_commission before insert or update on public.employee_details for each row execute function public.guard_commission_rate();

drop policy if exists "Managers can view service commissions" on public.service_commissions;
drop policy if exists "Service commissions: view pay" on public.service_commissions;
create policy "Service commissions: view pay" on public.service_commissions for select using (public.has_perm(business_id, 'view_pay'));
drop policy if exists "Managers can add service commissions" on public.service_commissions;
drop policy if exists "Service commissions: add" on public.service_commissions;
create policy "Service commissions: add" on public.service_commissions for insert to authenticated
  with check (public.has_perm(business_id, 'view_pay') and created_by = auth.uid());
drop policy if exists "Managers can update service commissions" on public.service_commissions;
drop policy if exists "Service commissions: edit" on public.service_commissions;
create policy "Service commissions: edit" on public.service_commissions for update
  using (public.has_perm(business_id, 'view_pay')) with check (public.has_perm(business_id, 'view_pay'));
drop policy if exists "Managers can delete service commissions" on public.service_commissions;
drop policy if exists "Service commissions: delete" on public.service_commissions;
create policy "Service commissions: delete" on public.service_commissions for delete using (public.has_perm(business_id, 'view_pay'));

-- Commissions. The calculation moves to an internal function; two doors call it:
--   staff_commissions(): everyone's figures, for people with "view_pay"
--   my_commissions():    only the signed-in person's own figures (their linked employee record)
create or replace function public.commissions_calc(p_business_id uuid, p_from date, p_to date, p_only_staff uuid[] default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  with cr as (
    select sa.id, sa.business_id, sa.amount, sa.amount_paid, x.staff_id, x.share
      from public.sales sa
      cross join lateral (
        select ss.staff_id, ss.share_percent as share from public.sale_staff ss where ss.sale_id = sa.id
        union all
        select sa.staff_id, 100::numeric where sa.staff_id is not null and not exists (select 1 from public.sale_staff ss where ss.sale_id = sa.id)
      ) x
     where sa.business_id = p_business_id
       and (p_from is null or sa.sale_date >= p_from) and (p_to is null or sa.sale_date <= p_to)
       and (p_only_staff is null or x.staff_id = any (p_only_staff))
  ), s as (
    select cr.*, coalesce(ed.commission_rate, 0) as emp_rate,
           (select coalesce(sum(i.line_total), 0) from public.sale_items i where i.sale_id = cr.id) as items_total,
           (select coalesce(sum(i.line_total * coalesce(sc.commission_rate, coalesce(ed.commission_rate, 0))), 0)
              from public.sale_items i left join public.service_commissions sc on sc.business_id = cr.business_id and sc.product_id = i.product_id
             where i.sale_id = cr.id) as weighted
      from cr left join public.employee_details ed on ed.business_id = cr.business_id and ed.staff_id = cr.staff_id
  ), c as (
    select s.*, s.amount * s.share / 100 as part, case when s.items_total > 0 then s.weighted / s.items_total else s.emp_rate end as eff_rate from s
  ), t as (
    select c.staff_id, c.part, case when c.amount > 0 then least(c.amount_paid, c.amount) * c.share / 100 else 0 end as part_paid,
           round(c.part * c.eff_rate / 100, 2) as commission,
           case when c.amount > 0 then round(c.part * c.eff_rate / 100 * least(c.amount_paid, c.amount) / c.amount, 2) else 0 end as earned
      from c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'staff_id', staff_id, 'jobs', jobs, 'revenue', revenue, 'collected', collected, 'commission', commission, 'earned', earned, 'pending', commission - earned)
      order by commission desc), '[]'::jsonb)
    into result
    from (select staff_id, count(*) as jobs, round(sum(part), 2) as revenue, round(sum(part_paid), 2) as collected, sum(commission) as commission, sum(earned) as earned
            from t group by staff_id) g;
  return result;
end $$;
revoke all on function public.commissions_calc(uuid, date, date, uuid[]) from public, anon, authenticated;

create or replace function public.staff_commissions(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_perm(p_business_id, 'view_pay') then
    raise exception 'You do not have permission to see other employees'' commissions' using errcode = '42501'; end if;
  return public.commissions_calc(p_business_id, p_from, p_to, null);
end $$;
revoke all on function public.staff_commissions(uuid, date, date) from public, anon;
grant execute on function public.staff_commissions(uuid, date, date) to authenticated;

create or replace function public.my_commissions(p_business_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ids uuid[]; rate numeric;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  select coalesce(array_agg(s.id), '{}') into ids from public.staff_members s where s.business_id = p_business_id and s.user_id = auth.uid();
  if cardinality(ids) = 0 then return jsonb_build_object('linked', false, 'rows', '[]'::jsonb); end if;
  select max(ed.commission_rate) into rate from public.employee_details ed where ed.business_id = p_business_id and ed.staff_id = any (ids);
  return jsonb_build_object('linked', true, 'rate', coalesce(rate, 0), 'rows', public.commissions_calc(p_business_id, p_from, p_to, ids));
end $$;
revoke all on function public.my_commissions(uuid, date, date) from public, anon;
grant execute on function public.my_commissions(uuid, date, date) to authenticated;

------------------------------------------------------------------
-- 9. Saved reports and schedules
------------------------------------------------------------------
drop policy if exists "Members read report history" on public.report_runs;
drop policy if exists "Saved reports need permission" on public.report_runs;
create policy "Saved reports need permission" on public.report_runs for select using (business_id in (select public.my_perm_businesses('view_reports')));
drop policy if exists "Managers add manual reports" on public.report_runs;
drop policy if exists "Saved reports: add with permission" on public.report_runs;
create policy "Saved reports: add with permission" on public.report_runs for insert to authenticated
  with check (public.has_perm(business_id, 'view_reports') and public.has_perm(business_id, 'view_all_sales') and public.has_perm(business_id, 'view_expenses')
              and trigger = 'manual' and status = 'generated' and created_by = auth.uid() and schedule_id is null);
drop policy if exists "Members read schedules" on public.report_schedules;
drop policy if exists "Report schedules need permission" on public.report_schedules;
create policy "Report schedules need permission" on public.report_schedules for select using (business_id in (select public.my_perm_businesses('view_reports')));
