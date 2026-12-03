-- BizPilot migration 047 — seven security findings, fixed in the database where the money, stock and permission
-- logic lives. Safe to re-run: every function is `create or replace`, every trigger and policy is dropped first
-- (`drop ... if exists`), indexes are `if not exists`, and grants are revoked and restated in full.
--
-- Sections, one per finding (each says WHY, WHAT and HOW TO UNDO):
--   1. Admin takeover          business_members self-insert policy dropped; businesses.created_by no longer writable
--   2. Payment race            the sale / purchase row is locked before a payment is checked and summed
--   3. Stock on delete         deleting a sale / purchase reverses the stock it really moved (from stock_movements)
--   4. Product settings        track_stock, unit, is_dish, recipe_yield need "Manage stock"; every change is audited
--   5. Commission grab         changing who gets credit for a sale needs a pay role; changes are audited
--   6. Dates                   sale, payment, purchase, stock and expense dates must be believable
--   7. Report schedules        creating / keeping a schedule needs view_reports + view_all_sales + view_expenses
--   8. Unit conversions        changing an item's unit conversions needs "Manage stock" (follow-up to 4); audited
--   9. Appointment people      changing who does a booked appointment needs a pay role (follow-up to 5); audited
--  10. Invite links            a removed or demoted admin's invite links stop working (follow-up to 1)
--
-- Tested on a scratch Postgres 17 built from 00_supabase_stubs.sql and every migration, never on the live project:
-- supabase/tests/21_test_047_security.sql (attacks refused, the app's own paths still work) and
-- supabase/tests/21b_race_047.sh (two real sessions paying the same balance at the same moment).
--
-- Rules touched: Security.md 7, 8, 15, 23, 28, 29, 35.


------------------------------------------------------------------------------------------------------------------
-- 1. Admin takeover through business_members / businesses.created_by
------------------------------------------------------------------------------------------------------------------
-- WHY. Two holes from 001 that together let someone make themselves owner without an invite:
--   * the insert policy "Business creator can add initial membership" on business_members lets whoever is
--     businesses.created_by insert a membership row for themselves with ANY role (owner included), at any time.
--     A creator who was removed from the shop can walk straight back in as owner.
--   * "Business admins can update business" (002) lets an owner or admin update EVERY column of businesses,
--     created_by included. An admin hands created_by to an accomplice (or themselves) and the first hole does the rest.
-- Since 002 the app needs neither: create_business (SECURITY DEFINER, 002) writes the business and the owner row in
-- one transaction, and invites go through accept_business_invite (SECURITY DEFINER, 022). The only direct write the
-- app makes to these tables is lib/workspace.tsx: .from('businesses').update({ modules }).
--
-- WHAT. Drop the insert policy: business_members is left with no insert policy, so RLS refuses every direct insert
-- from anon/authenticated (the SECURITY DEFINER functions run as the table owner and are unaffected). Replace the
-- table-wide UPDATE grant on businesses with a column grant on name, industry and modules. The update policy stays
-- as it is (owner/admin only), so WHO may update is unchanged; only WHAT they may update shrinks. id, created_by and
-- created_at can no longer be changed through the API. service_role and postgres keep full rights.
--
-- NOTE for later migrations: a column added to businesses is NOT updatable by authenticated until it is named in the
-- grant below. That is on purpose (Security.md 7, 8: allow by name, least privilege).
--
-- HOW TO UNDO.
--   create policy "Business creator can add initial membership" on public.business_members
--     for insert to authenticated with check (user_id = auth.uid() and exists(select 1 from public.businesses b
--     where b.id = business_id and b.created_by = auth.uid()));
--   grant update on public.businesses to anon, authenticated;
--
-- Re-run safe: drop policy if exists; revoking table-level UPDATE also clears column UPDATE grants, and the grant
-- after it puts back exactly the three columns.

drop policy if exists "Business creator can add initial membership" on public.business_members;

revoke update on public.businesses from anon, authenticated;
grant update (name, industry, modules) on public.businesses to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 2. Two payments at once could overpay a sale or a purchase
------------------------------------------------------------------------------------------------------------------
-- WHY. add_sale_payment / add_purchase_payment read the parent row with a plain SELECT, check
-- "p_amount <= amount - amount_paid", then insert. Two payments sent at the same moment (double tap, two cashiers,
-- two tabs) both read the same amount_paid, both pass the check, both insert. The recompute triggers were meant to
-- be the backstop, but they also SUM with a plain SELECT, and under READ COMMITTED neither transaction sees the
-- other's uncommitted payment, so both sums stay under the total and both commit. Reproduced on scratch: a 1000
-- sale ended with 1200 in payment rows while sales.amount_paid said 600.
--
-- WHAT. Lock the parent row before reading it, in all four places:
--   * add_sale_payment / add_purchase_payment: SELECT ... FOR UPDATE. The second caller waits until the first
--     commits, then gets the row as it is AFTER the first payment, so its balance check refuses an overpayment
--     with the usual "Payment exceeds ..." message.
--   * recompute_sale_payment / recompute_purchase_payment: SELECT ... FOR NO KEY UPDATE, then SUM. This covers every
--     other path that writes payment rows (create_sale, create_purchase, the managers' delete policy, service-role
--     inserts). FOR NO KEY UPDATE is the same lock the trigger's own UPDATE of the parent already takes; it is only
--     taken before the SUM instead of after. It is deliberately not FOR UPDATE here: a direct payment insert already
--     holds a FOR KEY SHARE lock on the parent (foreign key check), and two such inserts both upgrading to FOR UPDATE
--     deadlock each other. FOR NO KEY UPDATE does not conflict with FOR KEY SHARE but does conflict with itself and
--     with FOR UPDATE, so the payments queue one after the other instead.
--   Every other line of the four functions is copied unchanged from 003_sales_line_items.sql and 013_purchases.sql
--   (their only definitions). Grants are restated as they were. Triggers are not recreated: they already point at
--   these function names.
--
-- HOW TO UNDO. Re-run the four function bodies from 003 (recompute_sale_payment, add_sale_payment) and 013
-- (recompute_purchase_payment, add_purchase_payment), i.e. the same text without "for update" / "for no key update".

create or replace function public.recompute_sale_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.sale_id, old.sale_id); paid numeric(14,2); tot numeric(14,2);
begin
  -- Lock the sale first, so two payments for the same sale are summed one after the other (047, finding 2).
  select amount into tot from public.sales where id = sid for no key update;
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

create or replace function public.recompute_purchase_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.purchase_id, old.purchase_id); paid numeric(14,2); tot numeric(14,2);
begin
  -- Lock the purchase first, so two payments for the same purchase are summed one after the other (047, finding 2).
  select amount into tot from public.purchases where id = pid for no key update;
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

create or replace function public.add_sale_payment(p_sale_id uuid, p_amount numeric, p_method text, p_paid_at date)
returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.sales;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  -- FOR UPDATE: a second payment waits here and then sees the first one's amount_paid (047, finding 2).
  select * into s from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(s.business_id) then raise exception 'Sale not found' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment must be greater than zero'; end if;
  if p_amount > s.amount - s.amount_paid then
    raise exception 'Payment exceeds the outstanding balance (%)', s.amount - s.amount_paid using errcode = '23514'; end if;
  insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by)
  values (s.business_id, s.id, p_amount, coalesce(nullif(trim(p_method), ''), 'Cash'), coalesce(p_paid_at, current_date), uid);
  select * into s from public.sales where id = p_sale_id;
  return s;
end $$;

create or replace function public.add_purchase_payment(p_purchase_id uuid, p_amount numeric, p_method text, p_paid_at date)
returns public.purchases
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pur public.purchases;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  -- FOR UPDATE: a second payment waits here and then sees the first one's amount_paid (047, finding 2).
  select * into pur from public.purchases where id = p_purchase_id for update;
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

revoke all on function public.add_sale_payment(uuid, numeric, text, date) from public, anon;
revoke all on function public.add_purchase_payment(uuid, numeric, text, date) from public, anon;
grant execute on function public.add_sale_payment(uuid, numeric, text, date) to authenticated;
grant execute on function public.add_purchase_payment(uuid, numeric, text, date) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 3. Deleting a sale or a purchase puts back exactly the stock it moved
------------------------------------------------------------------------------------------------------------------
-- WHY. restore_stock_on_sale_delete (latest: 015 section 8) gave finished products back by reading sale_items and
-- joining products WHERE track_stock IS TRUE NOW. reverse_stock_on_purchase_delete (latest: 013 section 5) did the
-- same from purchase_items. Both answer "what does the product look like today", not "what did this sale/purchase
-- actually move". If "Track stock" was switched after the sale or purchase, the delete gave back stock that was
-- never taken (tracking turned on later: a free stock top-up for anyone who can delete a sale) or left out stock
-- that was taken. The ingredient half of the sale trigger already read the stock history; this makes the
-- finished-product half and the purchase trigger do the same.
--
-- WHAT. Both triggers now read the stock_movements rows written for that sale ('sale', 'recipe_use') or purchase
-- ('stock_in') and reverse exactly those quantities. The new movements are dated public.manila_today() instead of
-- current_date (the database clock is UTC; between 00:00 and 08:00 Manila time current_date is yesterday).
-- Everything else is unchanged: same movement types ('sale_return' for a sale, 'adjustment' for a purchase), same
-- notes, same app.stock_write flag, same SECURITY DEFINER and search_path, same BEFORE DELETE triggers. Each product
-- update is also pinned to the row's business_id (the old purchase loop matched on id alone), and products are
-- visited in id order so two deletes at once lock them in the same order. Two partial indexes make "the movements
-- of this sale/purchase" a direct lookup instead of a scan of the business's whole stock history.
--
-- HOW TO UNDO. Re-run section 8 of 015_recipe_units_ingredient_stock.sql and section 5 of 013_purchases.sql, then
--   drop index if exists public.stock_movements_sale_idx, public.stock_movements_purchase_idx;

create index if not exists stock_movements_sale_idx on public.stock_movements (sale_id) where sale_id is not null;
create index if not exists stock_movements_purchase_idx on public.stock_movements (purchase_id) where purchase_id is not null;

create or replace function public.restore_stock_on_sale_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; q numeric;
begin
  -- what this sale took out, per product, straight from the stock history ('sale' = finished item, 'recipe_use' = ingredient)
  for r in
    select m.product_id, m.movement_type, sum(-m.quantity) as qty from public.stock_movements m
    where m.sale_id = old.id and m.business_id = old.business_id and m.movement_type in ('sale', 'recipe_use')
    group by m.product_id, m.movement_type
    having sum(-m.quantity) <> 0
    order by m.product_id, m.movement_type
  loop
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = stock_qty + r.qty where id = r.product_id and business_id = old.business_id returning stock_qty into q;
    perform set_config('app.stock_write', 'off', true);
    if q is not null then
      insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, sale_id, movement_date, note, created_by)
      values (old.business_id, r.product_id, 'sale_return', r.qty, q, old.id, public.manila_today(),
              case when r.movement_type = 'sale' then 'Sale deleted' else 'Sale deleted (ingredients returned)' end, auth.uid());
    end if;
  end loop;
  return old;
end $$;
drop trigger if exists sales_restore_stock on public.sales;
create trigger sales_restore_stock before delete on public.sales for each row execute function public.restore_stock_on_sale_delete();

create or replace function public.reverse_stock_on_purchase_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; q numeric;
begin
  -- what this purchase put in, per product, straight from the stock history
  for r in
    select m.product_id, sum(m.quantity) as qty from public.stock_movements m
    where m.purchase_id = old.id and m.business_id = old.business_id and m.movement_type = 'stock_in'
    group by m.product_id
    having sum(m.quantity) <> 0
    order by m.product_id
  loop
    perform set_config('app.stock_write', 'on', true);
    update public.products set stock_qty = stock_qty - r.qty where id = r.product_id and business_id = old.business_id returning stock_qty into q;
    perform set_config('app.stock_write', 'off', true);
    if q is not null then
      insert into public.stock_movements (business_id, product_id, movement_type, quantity, balance_after, purchase_id, movement_date, note, created_by)
      values (old.business_id, r.product_id, 'adjustment', -r.qty, q, old.id, public.manila_today(), 'Purchase deleted', auth.uid());
    end if;
  end loop;
  return old;
end $$;
drop trigger if exists purchases_reverse_stock on public.purchases;
create trigger purchases_reverse_stock before delete on public.purchases for each row execute function public.reverse_stock_on_purchase_delete();


------------------------------------------------------------------------------------------------------------------
-- 4. Stock and recipe settings on a product need "Manage stock"
------------------------------------------------------------------------------------------------------------------
-- WHY. The policy "Members can update products" (002) lets ANY member update every column of a product. A staff
-- member could switch track_stock off (sales then stop taking stock out) or on, change the stock unit (so every
-- count means something else), or set is_dish / recipe_yield by hand (bending ingredient use and dish cost), all
-- without the "Manage stock" permission and without leaving a trace.
--
-- WHAT.
--   * products_guard_settings (BEFORE UPDATE OF track_stock, is_dish, recipe_yield, unit): when a signed-in person
--     changes any of those four columns and lacks "manage_stock" in that business, the update is refused (42501).
--     Values sent unchanged (the Edit item form sends every field) are not a change. Scheduled jobs and the SQL
--     editor (no signed-in user) are not affected. Adding a NEW product is not affected.
--   * set_recipe() (reachable only through save_recipe, which checks "view_costs") turns on the transaction flag
--     app.recipe_write around its two updates, so saving a recipe still sets is_dish / recipe_yield without
--     "manage_stock". The flag covers only is_dish and recipe_yield, never track_stock or unit, and it is honoured
--     only for someone who also has "view_costs" - the same people save_recipe lets in - so setting the flag by
--     hand gains nobody anything.
--   * products_audit_settings (AFTER UPDATE OF the same columns): every real change to them is written to audit_log
--     as 'product_settings_changed' with from/to values (recipe saves included).
--   * set_recipe() is otherwise exactly the 015 version and stays not callable directly (as in 027).
--
-- HOW TO UNDO.
--   drop trigger if exists products_guard_settings on public.products;
--   drop trigger if exists products_audit_settings on public.products;
--   drop function if exists public.guard_product_settings(); drop function if exists public.audit_product_settings();
--   then re-run set_recipe from 015_recipe_units_ingredient_stock.sql followed by the set_recipe revoke line of 027.

create or replace function public.guard_product_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  in_recipe boolean := coalesce(current_setting('app.recipe_write', true), '') = 'on'
                       and public.has_perm(new.business_id, 'view_costs');
begin
  if auth.uid() is null then return new; end if;
  if (new.track_stock is distinct from old.track_stock or new.unit is distinct from old.unit
      or (not in_recipe and (new.is_dish is distinct from old.is_dish or new.recipe_yield is distinct from old.recipe_yield)))
     and not (public.has_perm(old.business_id, 'manage_stock') and public.has_perm(new.business_id, 'manage_stock')) then
    raise exception 'You need the "Manage stock" permission to change stock tracking, the unit or recipe settings.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_product_settings() from public, anon, authenticated;
drop trigger if exists products_guard_settings on public.products;
create trigger products_guard_settings before update of track_stock, is_dish, recipe_yield, unit on public.products
  for each row execute function public.guard_product_settings();

create or replace function public.audit_product_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch jsonb := '{}'::jsonb;
begin
  if new.track_stock is distinct from old.track_stock then
    ch := ch || jsonb_build_object('track_stock', jsonb_build_object('from', old.track_stock, 'to', new.track_stock)); end if;
  if new.unit is distinct from old.unit then
    ch := ch || jsonb_build_object('unit', jsonb_build_object('from', left(old.unit, 50), 'to', left(new.unit, 50))); end if;
  if new.is_dish is distinct from old.is_dish then
    ch := ch || jsonb_build_object('is_dish', jsonb_build_object('from', old.is_dish, 'to', new.is_dish)); end if;
  if new.recipe_yield is distinct from old.recipe_yield then
    ch := ch || jsonb_build_object('recipe_yield', jsonb_build_object('from', old.recipe_yield, 'to', new.recipe_yield)); end if;
  if ch <> '{}'::jsonb then
    perform public.audit_write(new.business_id, 'product_settings_changed', 'products', new.id,
      jsonb_build_object('name', left(new.name, 200), 'changes', ch));
  end if;
  return null;
end $$;
revoke all on function public.audit_product_settings() from public, anon, authenticated;
drop trigger if exists products_audit_settings on public.products;
create trigger products_audit_settings after update of track_stock, is_dish, recipe_yield, unit on public.products
  for each row execute function public.audit_product_settings();

-- set_recipe(): the 015 version, plus the app.recipe_write flag around its two is_dish / recipe_yield updates.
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
    perform set_config('app.recipe_write', 'on', true);
    update public.products set is_dish = false, recipe_yield = 1 where id = p_product_id returning * into dish;
    perform set_config('app.recipe_write', 'off', true);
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
  perform set_config('app.recipe_write', 'on', true);
  update public.products set is_dish = true, recipe_yield = p_yield where id = p_product_id;
  perform set_config('app.recipe_write', 'off', true);
  perform public.recompute_dish_cost(p_product_id);
  select * into dish from public.products where id = p_product_id;
  return dish;
end $$;
-- Still reachable only through save_recipe() (027).
revoke all on function public.set_recipe(uuid, uuid, numeric, jsonb) from public, anon, authenticated;


------------------------------------------------------------------------------------------------------------------
-- 5. Who may change the staff credit (commission) on a sale
------------------------------------------------------------------------------------------------------------------
-- WHY. set_sale_staff (last defined in 022) only checked that the caller was a member of the business. Any member,
-- even plain staff, could put their own name on any sale (or wipe someone else's split) and so take the commission.
--
-- WHAT. Changing the credit now needs one of:
--   * role owner, admin or manager, or the "view_pay" permission (people who already manage pay), or
--   * the person who just recorded the sale, naming the staff member right after saving it (the app's create_sale ->
--     set_sale_staff step): created_by = caller, the sale has no staff yet (no staff_id, no sale_staff rows) and it
--     was recorded less than 10 minutes ago.
--   The sale row is locked (FOR UPDATE) so two calls at the same time cannot both use the "just recorded" path.
--   Every change to a sale that already had credit, or that is not the just-recorded step, is written to audit_log
--   (action 'sale_credit_changed', with the old staff, the old split and the new staff). Refused callers get
--   "You do not have permission to change who gets credit for this sale." (42501).
--   Otherwise unchanged from 022 (same name, arguments, return type, messages, grants).
--
-- HOW TO UNDO. Re-run the set_sale_staff definition from 022_pins_access_log_invites_split.sql.

create or replace function public.set_sale_staff(p_sale_id uuid, p_staff_id uuid)
returns public.sales
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.sales; v_old_split jsonb; v_fresh boolean;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into s from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(s.business_id) then raise exception 'Sale not found'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', ss.staff_id, 'share_percent', ss.share_percent) order by ss.staff_id), '[]'::jsonb)
    into v_old_split from public.sale_staff ss where ss.sale_id = p_sale_id;
  v_fresh := s.created_by = uid and s.staff_id is null and v_old_split = '[]'::jsonb
             and s.created_at > now() - interval '10 minutes';
  if not v_fresh
     and not public.has_business_role(s.business_id, array['owner','admin','manager'])
     and not public.has_perm(s.business_id, 'view_pay') then
    raise exception 'You do not have permission to change who gets credit for this sale.' using errcode = '42501';
  end if;
  if p_staff_id is not null and not exists (select 1 from public.staff_members where id = p_staff_id and business_id = s.business_id) then
    raise exception 'Staff member not found in this business'; end if;
  if not v_fresh and (s.staff_id is distinct from p_staff_id or v_old_split <> '[]'::jsonb) then
    perform public.audit_write(s.business_id, 'sale_credit_changed', 'sales', s.id,
      jsonb_build_object('old_staff_id', s.staff_id, 'old_split', v_old_split, 'new_staff_id', p_staff_id));
  end if;
  delete from public.sale_staff where sale_id = p_sale_id;
  update public.sales set staff_id = p_staff_id where id = p_sale_id returning * into s;
  return s;
end $$;
revoke all on function public.set_sale_staff(uuid, uuid) from public, anon;
grant execute on function public.set_sale_staff(uuid, uuid) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 6. Dates must be believable
------------------------------------------------------------------------------------------------------------------
-- WHY. Nothing on the server bounded a record's date. Anyone who can record a sale, payment, purchase, stock move or
-- expense could send 1900-01-01 or 2099-12-31 straight to the API. Such a row quietly drops out of (or lands far
-- ahead of) every report, forecast and receivables age, and a far-past date can hide money from today's totals.
--
-- WHAT. One trigger function, public.check_date_bounds(column, days_ahead), on six columns. On INSERT, and on an
-- UPDATE that names the column, the date must be on or after 1 Jan 2000 and no later than Manila's today plus
-- days_ahead. Sales, payments, purchases and stock moves get +1 (one day of slack for a phone whose clock or zone is
-- a little ahead). Expenses get +366, because a bill can be entered ahead of its due date.
--
-- HOW. The column name comes in as a trigger argument and is read through to_jsonb(new), so one function serves all
-- six tables. An UPDATE that sends the column unchanged is let through, so a row saved before this migration with
-- an out-of-range date can still be edited in other ways; only a NEW out-of-range value is refused. Rows already in
-- the tables are not touched or checked. "Today" is (now() at time zone 'Asia/Manila')::date, the same expression as
-- public.manila_today(); it is written inline so the trigger does not depend on who holds EXECUTE on that helper
-- (service_role and SECURITY DEFINER paths fire it too). The rule binds every caller, service_role included.
-- Error: P0001 with a short plain-English message (rule 28), e.g.
--   "That sale date is in the future. Use today or an earlier date."
--
-- HOW TO UNDO.
--   drop trigger if exists sales_date_bounds on public.sales;
--   drop trigger if exists sale_payments_date_bounds on public.sale_payments;
--   drop trigger if exists purchases_date_bounds on public.purchases;
--   drop trigger if exists purchase_payments_date_bounds on public.purchase_payments;
--   drop trigger if exists stock_movements_date_bounds on public.stock_movements;
--   drop trigger if exists expenses_date_bounds on public.expenses;
--   drop function if exists public.check_date_bounds();

create or replace function public.check_date_bounds()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_col   text := tg_argv[0];
  v_ahead int  := coalesce(tg_argv[1], '1')::int;
  v_label text;
  v_new   date := (to_jsonb(new) ->> v_col)::date;
  v_today date := (now() at time zone 'Asia/Manila')::date;   -- same as public.manila_today()
begin
  if v_new is null then
    return new;                                   -- NOT NULL on the column handles a missing date
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) ->> v_col)::date is not distinct from v_new then
    return new;                                   -- date not changed: leave older rows editable
  end if;
  v_label := case v_col
               when 'sale_date'     then 'sale date'
               when 'paid_at'       then 'payment date'
               when 'purchase_date' then 'purchase date'
               when 'movement_date' then 'stock date'
               when 'expense_date'  then 'expense date'
               else replace(v_col, '_', ' ') end;
  if v_new < date '2000-01-01' then
    raise exception 'That % is too far in the past. Use a date from 1 Jan 2000 onward.', v_label
      using errcode = 'P0001';
  end if;
  if v_new > v_today + v_ahead then
    if v_ahead <= 1 then
      raise exception 'That % is in the future. Use today or an earlier date.', v_label using errcode = 'P0001';
    else
      raise exception 'That % is too far ahead. Use a date within the next year.', v_label using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.check_date_bounds() from public, anon, authenticated;

drop trigger if exists sales_date_bounds on public.sales;
create trigger sales_date_bounds before insert or update of sale_date on public.sales
  for each row execute function public.check_date_bounds('sale_date', '1');

drop trigger if exists sale_payments_date_bounds on public.sale_payments;
create trigger sale_payments_date_bounds before insert or update of paid_at on public.sale_payments
  for each row execute function public.check_date_bounds('paid_at', '1');

drop trigger if exists purchases_date_bounds on public.purchases;
create trigger purchases_date_bounds before insert or update of purchase_date on public.purchases
  for each row execute function public.check_date_bounds('purchase_date', '1');

drop trigger if exists purchase_payments_date_bounds on public.purchase_payments;
create trigger purchase_payments_date_bounds before insert or update of paid_at on public.purchase_payments
  for each row execute function public.check_date_bounds('paid_at', '1');

drop trigger if exists stock_movements_date_bounds on public.stock_movements;
create trigger stock_movements_date_bounds before insert or update of movement_date on public.stock_movements
  for each row execute function public.check_date_bounds('movement_date', '1');

drop trigger if exists expenses_date_bounds on public.expenses;
create trigger expenses_date_bounds before insert or update of expense_date on public.expenses
  for each row execute function public.check_date_bounds('expense_date', '366');


------------------------------------------------------------------------------------------------------------------
-- 7. Scheduled reports only for people who may see everything in them
------------------------------------------------------------------------------------------------------------------
-- WHY. A scheduled report emails whole-business sales, expenses and profit. Its numbers are built by
-- enqueue_due_reports (database owner, row rules bypassed), so they are never trimmed to what the schedule's creator
-- may see. The create/update rules only checked the role (owner, admin or manager), so a manager whose "view
-- expenses" or "view all sales" switch was off could still schedule a full report to any address, and a schedule
-- kept sending after its creator lost those switches. Anyone allowed to edit a schedule could also rewrite
-- created_by to another person, so the report would run as somebody else and dodge a creator check.
--
-- WHAT.
--   a. "Managers create schedules" / "Managers update schedules": the role check stays, and the person must also
--      have view_reports, view_all_sales and view_expenses in that business. Exception (repair round 1): an update
--      that leaves the schedule switched OFF needs only the role, so a manager who lost one of the switches can still
--      press Pause (the change that lowers exposure), just as they can still delete it. Turning it back on, editing
--      it while it is on, or "Send now" on a running schedule still need all three.
--   b. Signed-in users may update only the schedule columns the app changes (name, timing, recipients, sections,
--      enabled, next_run_at for "Send now"); created_by and business_id can no longer be rewritten from the browser.
--   c. enqueue_due_reports: after it signs in as the creator it checks those three switches. If the creator is still
--      a member but lacks any of them, that period's report is recorded as 'skipped' with a plain-English reason and
--      nothing is emailed; the schedule still moves to its next time. A creator who left the business still fails as
--      before. The check sits inside the existing begin/exception block, so one bad schedule never stops the rest.
--      Everything else in the function is unchanged (copied from 011_report_delivery.sql).
--
--   d. A BEFORE trigger gives a refused manager a plain-English reason instead of the generic row-rule error.
--      Repair round 3: the pause exception is pause ONLY. A row rule cannot see the stored row, so a manager without
--      the three switches could still pause a schedule and, in the same update or later while it sat paused, point
--      its recipients at their own address; the owner's next Resume (which sends only enabled=true) then emailed the
--      full report to them, built as the owner. The trigger now compares against the stored row: without the three
--      switches, nothing but enabled may change (and only to off). An owner, admin or manager who has them still
--      edits freely.
--   e. Every change to a schedule's recipients is written to audit_log as 'report_schedule_changed' (who, old and
--      new list), so an owner can see who redirected a report.
--
-- HOW TO UNDO. Re-run the two policies from 010_report_schedules.sql and enqueue_due_reports from
-- 011_report_delivery.sql, then "grant update on public.report_schedules to authenticated;" and
--   drop trigger if exists report_schedules_perm_message on public.report_schedules;
--   drop function if exists public.report_schedule_perm_message();
--   drop trigger if exists report_schedules_audit_recipients on public.report_schedules;
--   drop function if exists public.audit_report_schedule_recipients();

drop policy if exists "Managers create schedules" on public.report_schedules;
create policy "Managers create schedules" on public.report_schedules for insert
  with check (public.has_business_role(business_id, array['owner', 'admin', 'manager']) and created_by = auth.uid()
              and public.has_perm(business_id, 'view_reports') and public.has_perm(business_id, 'view_all_sales')
              and public.has_perm(business_id, 'view_expenses'));
drop policy if exists "Managers update schedules" on public.report_schedules;
create policy "Managers update schedules" on public.report_schedules for update
  using (public.has_business_role(business_id, array['owner', 'admin', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'admin', 'manager'])
              and (not enabled
                   or (public.has_perm(business_id, 'view_reports') and public.has_perm(business_id, 'view_all_sales')
                       and public.has_perm(business_id, 'view_expenses'))));

-- d. The plain-English reason (rule 28). Row rules can only say "new row violates row-level security policy", which
--    the app shows as a generic "You do not have permission". This BEFORE trigger runs first and, for a manager or
--    above who is missing one of the three switches, explains what is needed. It mirrors the two policies above
--    (insert: always; update: when the schedule ends up switched on) and, since repair round 3, also enforces what a
--    policy cannot: without the three switches an update may change only enabled (on to off), every other column must
--    equal the stored row. It runs before report_schedules_prepare (triggers fire in name order), so it sees exactly
--    the values the caller sent. It acts only for signed-in API calls (current_user 'authenticated'):
--    enqueue_due_reports runs as the database owner with the creator's claims set and must never be stopped here.
create or replace function public.report_schedule_perm_message()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'authenticated'
     and public.has_business_role(new.business_id, array['owner', 'admin', 'manager'])
     and not (public.has_perm(new.business_id, 'view_reports') and public.has_perm(new.business_id, 'view_all_sales')
              and public.has_perm(new.business_id, 'view_expenses')) then
    if tg_op = 'INSERT' or new.enabled
       or new.name is distinct from old.name or new.frequency is distinct from old.frequency
       or new.day_of_week is distinct from old.day_of_week or new.day_of_month is distinct from old.day_of_month
       or new.send_time is distinct from old.send_time or new.timezone is distinct from old.timezone
       or new.recipients is distinct from old.recipients or new.sections is distinct from old.sections
       or new.next_run_at is distinct from old.next_run_at then
      raise exception 'You need "See reports", "See all sales" and "See all expenses" to set up, change or turn on report schedules. You can still pause or delete one.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.report_schedule_perm_message() from public, anon, authenticated;
drop trigger if exists report_schedules_perm_message on public.report_schedules;
create trigger report_schedules_perm_message before insert or update on public.report_schedules
  for each row execute function public.report_schedule_perm_message();

-- e. Who changed a schedule's recipients (old and new lists, after cleaning). AFTER UPDATE OF recipients, so it
--    records only stored changes; audit_write skips rows whose business is being deleted.
create or replace function public.audit_report_schedule_recipients()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.recipients is distinct from old.recipients then
    perform public.audit_write(new.business_id, 'report_schedule_changed', 'report_schedules', new.id,
      jsonb_build_object('name', new.name, 'old_recipients', to_jsonb(old.recipients),
                         'new_recipients', to_jsonb(new.recipients), 'created_by', new.created_by));
  end if;
  return null;
end $$;
revoke all on function public.audit_report_schedule_recipients() from public, anon, authenticated;
drop trigger if exists report_schedules_audit_recipients on public.report_schedules;
create trigger report_schedules_audit_recipients after update of recipients on public.report_schedules
  for each row execute function public.audit_report_schedule_recipients();

revoke update on public.report_schedules from anon, authenticated;
grant update (name, frequency, day_of_week, day_of_month, send_time, timezone, recipients, sections, enabled, next_run_at)
  on public.report_schedules to authenticated;

create or replace function public.enqueue_due_reports(p_max int default 50)
returns int
language plpgsql security definer set search_path = public as $$
declare
  s record; l date; pf date; pt date; recips text[]; sm jsonb; n int := 0;
  v_status text; v_err text; recent int;
begin
  for s in
    select * from report_schedules
    where enabled and next_run_at is not null and next_run_at <= now()
    order by next_run_at limit p_max for update skip locked
  loop
    -- period: the last completed day / Monday-Sunday week / calendar month before the scheduled local date
    l := (s.next_run_at at time zone s.timezone)::date;
    if s.frequency = 'daily' then pf := l - 1; pt := l - 1;
    elsif s.frequency = 'weekly' then pf := date_trunc('week', l::timestamp)::date - 7; pt := pf + 6;
    else pf := (date_trunc('month', l::timestamp) - interval '1 month')::date; pt := date_trunc('month', l::timestamp)::date - 1;
    end if;

    -- recipients, minus members who switched off email reports
    recips := coalesce(array(
      select r from unnest(s.recipients) r
      where not exists (
        select 1 from auth.users u
        join business_members bm on bm.user_id = u.id and bm.business_id = s.business_id
        join notification_preferences np on np.business_id = bm.business_id and np.user_id = u.id
        where lower(u.email) = r and np.email_reports = false)), '{}');

    v_status := 'sending'; v_err := null; sm := '{}'::jsonb;
    begin
      -- build the numbers as the person who created the schedule (they must still belong to the business)
      perform set_config('request.jwt.claims', json_build_object('sub', s.created_by, 'role', 'authenticated')::text, true);
      -- 047: and they must still be allowed to see everything the report shows
      if public.is_business_member(s.business_id)
         and not (public.has_perm(s.business_id, 'view_reports') and public.has_perm(s.business_id, 'view_all_sales')
                  and public.has_perm(s.business_id, 'view_expenses')) then
        v_status := 'skipped';
        v_err := 'Not sent: the person who set up this report can no longer see all sales, expenses and reports. An owner or admin can give that access back, or set up the report again.';
      else
        sm := build_report_summary(s.business_id, pf, pt);
      end if;
    exception when others then
      v_status := 'failed'; v_err := 'Could not build the report: ' || sqlerrm;
    end;

    select count(*) into recent from report_runs
      where business_id = s.business_id and trigger = 'scheduled' and created_at > now() - interval '24 hours';
    if v_status = 'sending' and cardinality(recips) = 0 then
      v_status := 'skipped'; v_err := 'Nobody to email: no recipients, or all of them switched off email reports.';
    elsif v_status = 'sending' and recent >= 50 then
      v_status := 'skipped'; v_err := 'Daily limit of 50 scheduled reports per business reached.';
    end if;

    insert into report_runs (business_id, schedule_id, schedule_name, frequency, period_from, period_to, trigger, status,
                             summary, sections, recipients, attempts, last_error, next_attempt_at)
    values (s.business_id, s.id, s.name, s.frequency, pf, pt, 'scheduled', v_status, sm, s.sections, recips, 0, v_err,
            case when v_status = 'sending' then now() end)
    on conflict (schedule_id, period_from, period_to) where trigger = 'scheduled' do nothing;

    update report_schedules
       set last_run_at = now(),
           next_run_at = compute_next_run(s.frequency, s.day_of_week, s.day_of_month, s.send_time, s.timezone, greatest(now(), s.next_run_at))
     where id = s.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.enqueue_due_reports(int) from public, anon, authenticated;
grant execute on function public.enqueue_due_reports(int) to service_role;


------------------------------------------------------------------------------------------------------------------
-- 8. Unit conversions need "Manage stock" (follow-up to finding 4, added in repair round 1)
------------------------------------------------------------------------------------------------------------------
-- WHY. set_unit_conversions (latest: 015 section 4, SECURITY DEFINER, callable by any signed-in user) only checked
-- membership. It rewrites recipe_lines.quantity for every recipe line entered in a converted unit and recomputes the
-- dish cost. So plain staff, refused by section 4 and by save_recipe, could still change "1 g = 0.001 kg" to
-- "1 g = 0.00001 kg": each dish sale then took 100x less flour out of stock (hiding shrinkage) and the dish cost
-- shown to the owner dropped 100x. Nothing was written to audit_log.
--
-- WHAT. Same body as 015, plus, checked after the work is done (a refusal rolls all of it back):
--   * "Manage stock" (has_perm manage_stock) is needed to change, add or remove conversions. One narrow exception
--     keeps the dish editor (Menu.tsx) working for people who may edit recipes: a caller with "See cost prices and
--     profit" (view_costs) may ADD a conversion for a new unit, as long as every existing conversion is kept with the
--     same factor and no existing recipe line changes. That only lets them describe a unit for the recipe they are
--     about to save, which save_recipe already allows them.
--   * If any existing recipe line's quantity changes, "See cost prices and profit" is needed as well (it changes dish
--     costs; matches save_recipe).
--   * Every real change is written to audit_log as 'unit_conversions_changed' with the old and new conversions and
--     how many recipe lines moved.
--   Errors (42501, plain English):
--     'You need the "Manage stock" permission to change unit conversions.'
--     'Recipes use this unit, so changing it also needs the "See cost prices and profit" permission.'
--
-- HOW TO UNDO. Re-run section 4 of 015_recipe_units_ingredient_stock.sql (same name, arguments and grants).

create or replace function public.set_unit_conversions(p_business_id uuid, p_product_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); prod public.products; it jsonb; u text; f numeric; seen text[] := '{}'; r record; nq numeric;
        v_old jsonb; v_new jsonb; v_lines int := 0;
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
  select coalesce(jsonb_object_agg(c.unit, c.factor order by c.unit), '{}'::jsonb) into v_old
    from public.unit_conversions c where c.product_id = p_product_id;
  delete from public.unit_conversions where product_id = p_product_id;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.unit_conversions (business_id, product_id, unit, factor)
    values (p_business_id, p_product_id, lower(trim(it->>'unit')), (it->>'factor')::numeric);
  end loop;
  select coalesce(jsonb_object_agg(c.unit, c.factor order by c.unit), '{}'::jsonb) into v_new
    from public.unit_conversions c where c.product_id = p_product_id;
  -- recipes written in a converted unit follow the new conversion
  for r in select id, product_id, quantity, input_quantity, input_unit from public.recipe_lines
           where ingredient_id = p_product_id and input_unit is not null loop
    nq := public.unit_factor(p_product_id, r.input_unit);
    if nq is null then raise exception 'A recipe still uses "%" for "%". Keep a conversion for it or change the recipe first', r.input_unit, prod.name; end if;
    if round(r.input_quantity * nq, 6) is distinct from r.quantity then
      v_lines := v_lines + 1;
      update public.recipe_lines set quantity = round(r.input_quantity * nq, 6) where id = r.id;
      perform public.recompute_dish_cost(r.product_id);
    end if;
  end loop;
  -- 047: who may do this. Checked after the work so "did a recipe line change" is known; a refusal undoes it all.
  if not public.has_perm(p_business_id, 'manage_stock')
     and not (v_new @> v_old and v_lines = 0 and public.has_perm(p_business_id, 'view_costs')) then
    raise exception 'You need the "Manage stock" permission to change unit conversions.' using errcode = '42501';
  end if;
  if v_lines > 0 and not public.has_perm(p_business_id, 'view_costs') then
    raise exception 'Recipes use this unit, so changing it also needs the "See cost prices and profit" permission.' using errcode = '42501';
  end if;
  if v_old is distinct from v_new or v_lines > 0 then
    perform public.audit_write(p_business_id, 'unit_conversions_changed', 'products', p_product_id,
      jsonb_build_object('product', prod.name, 'old', v_old, 'new', v_new, 'recipe_lines_changed', v_lines));
  end if;
end $$;
revoke all on function public.set_unit_conversions(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_unit_conversions(uuid, uuid, jsonb) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 9. Who may change the people on a booked appointment (follow-up to finding 5, added in repair round 2)
------------------------------------------------------------------------------------------------------------------
-- WHY. An appointment's people (appointments.staff_id and the appointment_staff rows with their shares) become the
-- sale's credit when it is completed: complete_appointment copies staff_id to the sale and the trigger
-- copy_appointment_shares_to_sale fills sale_staff. save_appointment (latest: 029) only checked membership, so plain
-- staff could open a colleague's booked appointment, put their own name on it, complete it and take the commission.
-- That is the commission grab of section 5, one step earlier. Nothing was written to audit_log.
--
-- WHAT. Same body as 029, plus, when an existing appointment's people or shares change (the lead, or the set of
-- staff_id + share pairs, differs from what is saved):
--   * allowed for role owner, admin or manager, or the "view_pay" permission (same people as section 5), or
--   * the person who booked the appointment, while nobody but themselves is on it (no one yet, or only staff
--     records linked to their own login): the "book it, then name who does it" step.
--   Anyone else gets "You do not have permission to change who does this appointment." (42501). Editing the time,
--   customer, notes and so on without touching the people works for every member, as before.
--   Every change to the people on an appointment someone else booked is written to audit_log as
--   'appointment_staff_changed' (old lead and split, new lead and split).
--   New bookings (p_id null, also used by book_recurring_appointments) are unchanged.
--
-- HOW TO UNDO. Re-run the save_appointment definition from 029_recurring_appointments.sql (same name, arguments,
-- grants).

create or replace function public.save_appointment(
  p_business_id uuid, p_id uuid, p_customer_id uuid, p_staff_ids uuid[], p_product_id uuid,
  p_service_name text, p_price numeric, p_starts_at timestamptz, p_duration int, p_notes text, p_shares numeric[] default null
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; prod public.products; v_name text; v_price numeric; ids uuid[]; shares numeric[]; sid uuid; n int; i int;
        v_old jsonb; v_new jsonb;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_starts_at is null then raise exception 'Choose a date and time'; end if;
  if p_duration is null or p_duration <= 0 or p_duration > 1440 then raise exception 'Duration must be between 1 minute and 24 hours'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'Customer not found in this business'; end if;
  ids := coalesce(p_staff_ids, '{}');
  n := cardinality(ids);
  if n > 10 then raise exception 'At most 10 employees on one appointment'; end if;
  if (select count(distinct x) from unnest(ids) x) <> n then raise exception 'Each employee can be listed only once'; end if;
  foreach sid in array ids loop
    if not exists (select 1 from public.staff_members where id = sid and business_id = p_business_id) then raise exception 'Employee not found in this business'; end if;
  end loop;
  if p_shares is null or cardinality(p_shares) = 0 then
    -- nullif: with no employees (n = 0) Postgres would otherwise fail with "division by zero" while planning this line
    shares := array(select case when g = 1 then 100 - trunc(100.0 / nullif(n, 0), 2) * (n - 1) else trunc(100.0 / nullif(n, 0), 2) end from generate_series(1, n) g);
  else
    if cardinality(p_shares) <> n then raise exception 'Give a share for each employee'; end if;
    if exists (select 1 from unnest(p_shares) x where x is null or x <= 0 or x > 100 or x <> round(x, 2)) then raise exception 'Each share must be more than 0%% and at most 100%%, with up to 2 decimals'; end if;
    if (select sum(x) from unnest(p_shares) x) <> 100 then raise exception 'The shares must add up to exactly 100%%'; end if;
    shares := p_shares;
  end if;
  v_name := nullif(trim(p_service_name), ''); v_price := p_price;
  if p_product_id is not null then
    select * into prod from public.products where id = p_product_id and business_id = p_business_id;
    if not found then raise exception 'Service not found in this business'; end if;
    v_name := coalesce(v_name, prod.name);
    if v_price is null then
      if lower(trim(prod.unit)) in ('hour', 'hours', 'hr', 'hrs', 'h') then v_price := round(prod.selling_price * p_duration / 60.0, 2);
      else v_price := prod.selling_price; end if;
    end if;
  end if;
  if v_name is null then raise exception 'Enter the service'; end if;
  if v_price is null or v_price < 0 then raise exception 'Price cannot be negative'; end if;

  if p_id is null then
    insert into public.appointments (business_id, customer_id, staff_id, product_id, service_name, price, starts_at, duration_minutes, notes, created_by)
    values (p_business_id, p_customer_id, ids[1], p_product_id, v_name, v_price, p_starts_at, p_duration, nullif(trim(p_notes), ''), uid)
    returning * into a;
  else
    select * into a from public.appointments where id = p_id and business_id = p_business_id for update;
    if not found then raise exception 'Appointment not found'; end if;
    if a.status in ('done', 'cancelled') then raise exception 'A % appointment cannot be edited', case a.status when 'done' then 'completed' else 'cancelled' end; end if;
    -- 047: who may change the people on it (they become the sale's credit when it is completed)
    select coalesce(jsonb_agg(jsonb_build_object('staff_id', x.staff_id, 'share_percent', x.share_percent) order by x.staff_id), '[]'::jsonb)
      into v_old from public.appointment_staff x where x.appointment_id = a.id;
    if v_old = '[]'::jsonb and a.staff_id is not null then
      v_old := jsonb_build_array(jsonb_build_object('staff_id', a.staff_id, 'share_percent', null)); -- very old row without appointment_staff
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('staff_id', t.sid, 'share_percent', t.sh::numeric(5,2)) order by t.sid), '[]'::jsonb)
      into v_new from unnest(ids, shares) as t(sid, sh);
    if a.staff_id is distinct from ids[1] or v_old <> v_new then
      if not public.has_business_role(p_business_id, array['owner','admin','manager'])
         and not public.has_perm(p_business_id, 'view_pay')
         and not (a.created_by = uid
                  and not exists (select 1 from jsonb_array_elements(v_old) o
                                   where not exists (select 1 from public.staff_members sm
                                                      where sm.id = (o->>'staff_id')::uuid and sm.business_id = p_business_id and sm.user_id = uid))) then
        raise exception 'You do not have permission to change who does this appointment.' using errcode = '42501';
      end if;
      if a.created_by is distinct from uid then
        perform public.audit_write(p_business_id, 'appointment_staff_changed', 'appointments', a.id,
          jsonb_build_object('booked_by', a.created_by, 'old_staff_id', a.staff_id, 'old_split', v_old,
                             'new_staff_id', ids[1], 'new_split', v_new));
      end if;
    end if;
    update public.appointments
       set customer_id = p_customer_id, staff_id = ids[1], product_id = p_product_id, service_name = v_name, price = v_price,
           starts_at = p_starts_at, duration_minutes = p_duration, notes = nullif(trim(p_notes), '')
     where id = p_id returning * into a;
  end if;
  delete from public.appointment_staff where appointment_id = a.id and not (staff_id = any (ids));
  for i in 1 .. n loop
    insert into public.appointment_staff (business_id, appointment_id, staff_id, share_percent) values (p_business_id, a.id, ids[i], shares[i])
    on conflict (appointment_id, staff_id) do update set share_percent = excluded.share_percent;
  end loop;
  return a;
end $$;
revoke all on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[]) from public, anon;
grant execute on function public.save_appointment(uuid, uuid, uuid, uuid[], uuid, text, numeric, timestamptz, int, text, numeric[]) to authenticated;


------------------------------------------------------------------------------------------------------------------
-- 10. Invite links stop working when the person who made them loses the right to invite (follow-up to finding 1,
--     added in repair round 2)
------------------------------------------------------------------------------------------------------------------
-- WHY. Removing someone is the owner's way to cut them off. But invite links an admin made earlier (up to 30 days,
-- with no email, role manager or staff) kept working after the admin was removed or demoted:
-- accept_business_invite (latest: 022) only checked that the invite was not switched off, used or expired. A removed
-- admin could walk straight back in as a manager with a link they had kept.
--
-- WHAT.
--   * remove_business_member (latest: 022): also switches off (revoked_at = now()) every open invite the removed
--     person made for this business.
--   * set_member_role (latest: 028): when an admin is moved to manager or staff, also switches off their open
--     invites (only owners and admins may invite).
--   * accept_business_invite (latest: 022): also refuses an invite whose maker is no longer the owner or an admin of
--     the business (backstop for invites made before this migration, or a role changed some other way). Same
--     plain-English message as any other dead invite.
--   Otherwise each function is unchanged (same name, arguments, return type, messages, grants).
--
-- HOW TO UNDO. Re-run remove_business_member and accept_business_invite from 022_pins_access_log_invites_split.sql
-- and set_member_role from 028_change_member_role.sql. Invites revoked meanwhile stay revoked (make new ones).

create or replace function public.remove_business_member(p_business_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r text;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then raise exception 'Only the owner or an admin can remove people' using errcode = '42501'; end if;
  if p_user_id = uid then raise exception 'You cannot remove yourself'; end if;
  select role into r from public.business_members where business_id = p_business_id and user_id = p_user_id;
  if r is null then raise exception 'That person is not a member of this business'; end if;
  if r = 'owner' then raise exception 'The owner cannot be removed'; end if;
  if r = 'admin' and not public.has_business_role(p_business_id, array['owner']) then raise exception 'Only the owner can remove an admin' using errcode = '42501'; end if;
  delete from public.business_members where business_id = p_business_id and user_id = p_user_id;
  update public.staff_members set user_id = null where business_id = p_business_id and user_id = p_user_id;
  -- 047: their invite links die with their access
  update public.business_invites set revoked_at = now()
   where business_id = p_business_id and created_by = p_user_id and accepted_at is null and revoked_at is null;
end $$;
revoke all on function public.remove_business_member(uuid, uuid) from public, anon;
grant execute on function public.remove_business_member(uuid, uuid) to authenticated;

create or replace function public.set_member_role(p_business_id uuid, p_user_id uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_old text; v_email text; v_cleared jsonb;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_business_role(p_business_id, array['owner','admin']) then
    raise exception 'Only the owner or an admin can change roles' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('admin','manager','staff') then raise exception 'Choose a role: admin, manager or staff'; end if;
  if p_user_id = uid then raise exception 'You cannot change your own role'; end if;
  select bm.role into v_old from public.business_members bm where bm.business_id = p_business_id and bm.user_id = p_user_id for update;
  if v_old is null then raise exception 'That person is not a member of this business'; end if;
  if v_old = 'owner' then raise exception 'The owner''s role cannot be changed'; end if;
  if (v_old = 'admin' or p_role = 'admin') and not public.has_business_role(p_business_id, array['owner']) then
    raise exception 'Only the owner can make someone an admin or change an admin''s role' using errcode = '42501'; end if;
  if v_old = p_role then return jsonb_build_object('changed', false, 'role', v_old); end if;

  update public.business_members set role = p_role where business_id = p_business_id and user_id = p_user_id; -- audit trigger records role_changed
  delete from public.member_permissions mp where mp.business_id = p_business_id and mp.user_id = p_user_id returning mp.perms into v_cleared;
  if v_cleared is not null and v_cleared <> '{}'::jsonb then
    select u.email into v_email from auth.users u where u.id = p_user_id;
    perform public.audit_write(p_business_id, 'permissions_reset', 'member_permissions', null,
      jsonb_build_object('user_id', p_user_id, 'email', v_email, 'reason', 'role changed', 'from_role', v_old, 'to_role', p_role, 'cleared', v_cleared));
  end if;
  -- 047: only owners and admins may invite, so a demoted admin's open invite links are switched off
  if p_role not in ('owner','admin') then
    update public.business_invites bi set revoked_at = now()
     where bi.business_id = p_business_id and bi.created_by = p_user_id and bi.accepted_at is null and bi.revoked_at is null;
  end if;
  return jsonb_build_object('changed', true, 'role', p_role, 'from', v_old);
end $$;
revoke all on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

create or replace function public.accept_business_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.business_invites; v_email text;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into i from public.business_invites where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at <= now()
     -- 047: the person who made it must still be the owner or an admin (auth.uid() is the person accepting, so
     -- has_business_role cannot be used here)
     or not exists (select 1 from public.business_members m
                     where m.business_id = i.business_id and m.user_id = i.created_by and m.role in ('owner','admin')) then
    raise exception 'This invite does not work. It may have expired, been used or been switched off. Ask for a new one'; end if;
  select lower(email) into v_email from auth.users where id = uid;
  if i.email is not null and i.email <> coalesce(v_email, '') then raise exception 'This invite is for a different email address. Sign in with the invited email'; end if;
  if exists (select 1 from public.business_members where business_id = i.business_id and user_id = uid) then raise exception 'You are already a member of this business'; end if;
  insert into public.business_members (business_id, user_id, role) values (i.business_id, uid, i.role);
  if i.staff_id is not null then
    update public.staff_members set user_id = uid where id = i.staff_id and business_id = i.business_id and user_id is null;
  end if;
  update public.business_invites set accepted_at = now(), accepted_by = uid where id = i.id;
  return i.business_id;
end $$;
revoke all on function public.accept_business_invite(text) from public, anon;
grant execute on function public.accept_business_invite(text) to authenticated;
