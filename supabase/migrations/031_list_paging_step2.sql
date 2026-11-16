-- BizPilot migration 031 — paging for long lists, step 2, part 1: Products, Stock on hand, Suppliers, Purchases,
-- Employees, Projects and Appointments page in the database.
-- Run AFTER 030. Safe to re-run. Only adds functions and indexes, so the app version before this keeps working.
--
-- What changes
--   * Each list asks the database for one page at a time, with search, filters and counts worked out over every
--     matching record. Before this, these screens searched a copy of at most 5,000 rows downloaded at sign-in, so older
--     records could not be found (and the Appointments list held the OLDEST 5,000, hiding upcoming ones).
--   * Paging is by position (keyset): "the next page after this row". It stays fast however many rows a business has.
--   * The functions run with the caller's own rights (SECURITY INVOKER): every row-level rule and permission switch from
--     migration 024 still applies (Suppliers and Purchases need "Purchases and suppliers", Projects need "Projects").
--   * Products never return or search cost prices (migration 027 hides them); the app adds costs for people allowed to see them.
--   * Rows carry only the columns the screens use (Security.md rule 18).
--   * A trigram index (pg_trgm) keeps the customer-name lookups fast; other searches scan the business's own rows.
--
-- Each function returns { rows, next_cursor (null on the last page), totals (first page only) }, like list_sales in 030.
-- Search text: at most 100 characters. Page size: 1 to 100 (default 50).
--
-- Rules touched: Security.md 4, 7, 14, 15, 18, 28 · Optimization.md 1, 2, 8, 10.
--
-- IMPORTANT: this migration also replaces the read rule on appointments, appointment_staff and staff_members with a faster
-- form of the same rule (section 1b). If an older migration that creates those policies (016, 021) is ever re-run, run
-- 031 again afterwards, or the slow per-row rule comes back.

------------------------------------------------------------------
-- 1. Text search extension and indexes
------------------------------------------------------------------
create extension if not exists pg_trgm with schema extensions;

-- Keyset paging, in the order each list is shown.
create index if not exists products_page_idx on public.products (business_id, name, id);
create index if not exists suppliers_page_idx on public.suppliers (business_id, name, id);
create index if not exists staff_members_page_idx on public.staff_members (business_id, name, id);
create index if not exists purchases_page_idx on public.purchases (business_id, purchase_date desc, id desc);
create index if not exists projects_page_idx on public.projects (business_id, created_at desc, id desc);
create index if not exists appointments_page_idx on public.appointments (business_id, starts_at, id);

-- "Contains" search on customer names, which the Projects and Appointments searches look up on their own.
-- Other searches combine several columns with OR, so a trigram index on one of them would never be used
-- (checked with EXPLAIN ANALYZE); they scan the business's rows instead. Optimization.md rule 2: no unused indexes.
create index if not exists customers_name_trgm_idx on public.customers using gin (name extensions.gin_trgm_ops);
-- Earlier drafts of this migration created these; drop them if present.
drop index if exists public.products_name_trgm_idx;
drop index if exists public.purchases_description_trgm_idx;
drop index if exists public.appointments_service_trgm_idx;
drop index if exists public.projects_name_trgm_idx;

-- 1b. Faster read rule for the three tables these lists read that still checked membership once PER ROW
-- (is_business_member(business_id)). Same meaning (you must belong to the business), written the way migration 005
-- fixed sales, products and customers: the membership list is worked out once per query. Measured on 30,000 appointments:
-- counting the upcoming ones took 338 ms with the old rule. Other tables with the old form (stock_movements, recipe_lines,
-- unit_conversions) are not read by these lists and are left for later.
drop policy if exists "Members can view appointments" on public.appointments;
create policy "Members can view appointments" on public.appointments for select using (business_id in (select public.my_business_ids()));
drop policy if exists "Members can view appointment staff" on public.appointment_staff;
create policy "Members can view appointment staff" on public.appointment_staff for select using (business_id in (select public.my_business_ids()));
drop policy if exists "Members can view staff" on public.staff_members;
create policy "Members can view staff" on public.staff_members for select using (business_id in (select public.my_business_ids()));

------------------------------------------------------------------
-- 2. Shared checks
------------------------------------------------------------------
-- Signed in, member of the business, search text within limits. Returns the page size to use.
create or replace function public.list_guard(p_business_id uuid, p_q text, p_limit int)
returns int language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_business_id is null or not public.is_business_member(p_business_id) then
    raise exception 'You are not a member of this business' using errcode = '42501';
  end if;
  if length(coalesce(p_q, '')) > 100 then raise exception 'Search text is too long (100 characters at most)' using errcode = '22023'; end if;
  return least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;
revoke all on function public.list_guard(uuid, text, int) from public, anon;
grant execute on function public.list_guard(uuid, text, int) to authenticated;

------------------------------------------------------------------
-- 3. Products (Products & Services, and Stock on hand with p_tracked = true)
------------------------------------------------------------------
-- p_type: 'product' | 'service' | null · p_active: true | false | null · p_category: a category id, 'none', or null
-- p_tracked: only active, stock-tracked products (Stock on hand) · p_stock: 'attention' | 'low' | 'out' | 'ok' | null
-- Stock state as lib/inventory.ts stockState: out = nothing on hand; low = at or below a reorder level above zero.
create or replace function public.list_products(
  p_business_id uuid, p_q text default null, p_type text default null, p_active boolean default null, p_category text default null,
  p_tracked boolean default false, p_stock text default null, p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_pat text; v_amt text; v_cat uuid;
  c_name text := p_cursor ->> 'n'; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if p_type is not null and p_type not in ('product', 'service') then raise exception 'Unknown item type' using errcode = '22023'; end if;
  if p_stock is not null and p_stock not in ('attention', 'low', 'out', 'ok') then raise exception 'Unknown stock filter' using errcode = '22023'; end if;
  if p_category is not null and p_category <> 'none' then
    if p_category !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Unknown category' using errcode = '22023'; end if;
    v_cat := p_category::uuid;
  end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then v_pat := public.like_pattern(p_q); v_amt := public.search_amount_term(p_q); end if;

  -- One statement: f = every match (id and sort key only), pick = this page, count only on the first page. NOT MATERIALIZED
  -- lets Postgres fold f into each use, so the page walks products_page_idx and stops after one page.
  with f as not materialized (
  select p.id, p.name from public.products p
   where p.business_id = p_business_id
     and (p_type is null or p.item_type = p_type)
     and (p_active is null or p.is_active = p_active)
     and (p_category is null or (p_category = 'none' and p.category_id is null) or p.category_id = v_cat)
     and (not coalesce(p_tracked, false) or (p.item_type = 'product' and p.track_stock and p.is_active))
     and (p_stock is null
          or (case when p.stock_qty <= 0 then 'out' when coalesce(p.reorder_level, 0) > 0 and p.stock_qty <= p.reorder_level then 'low' else 'ok' end)
             = p_stock
          or (p_stock = 'attention' and (p.stock_qty <= 0 or (coalesce(p.reorder_level, 0) > 0 and p.stock_qty <= p.reorder_level))))
     -- Search: name, SKU, description, or the selling price. Never the cost price (migration 027).
     and (v_pat is null or p.name ilike v_pat or p.sku ilike v_pat or p.description ilike v_pat
          or (v_amt is not null and (abs(p.selling_price - v_amt::numeric) < 0.005 or to_char(p.selling_price, 'FM999999999990.00') like '%' || v_amt || '%')))),
  pick as (select f.id from f where p_cursor is null or (f.name, f.id) > (c_name, c_id) order by f.name, f.id limit v_limit + 1)
  select (select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'business_id', p.business_id, 'category_id', p.category_id, 'item_type', p.item_type, 'name', p.name,
           'description', p.description, 'sku', p.sku, 'unit', p.unit, 'selling_price', p.selling_price, 'is_active', p.is_active,
           'created_by', p.created_by, 'created_at', p.created_at, 'updated_at', p.updated_at, 'track_stock', p.track_stock,
           'stock_qty', p.stock_qty, 'reorder_level', p.reorder_level, 'is_dish', p.is_dish, 'recipe_yield', p.recipe_yield,
           'default_duration_minutes', p.default_duration_minutes) order by p.name, p.id), '[]'::jsonb)
            from pick join public.products p on p.id = pick.id),
         case when p_cursor is null then (select jsonb_build_object('count', count(*)) from f) end
    into v_rows, v_totals;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('n', v_rows -> (v_limit - 1) ->> 'name', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_products(uuid, text, text, boolean, text, boolean, text, jsonb, int) from public, anon;
grant execute on function public.list_products(uuid, text, text, boolean, text, boolean, text, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 4. Suppliers (needs "Purchases and suppliers"; without it the list is empty, by row-level security)
------------------------------------------------------------------
create or replace function public.list_suppliers(p_business_id uuid, p_q text default null, p_cursor jsonb default null, p_limit int default 50)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_pat text;
  c_name text := p_cursor ->> 'n'; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if nullif(trim(coalesce(p_q, '')), '') is not null then v_pat := public.like_pattern(p_q); end if;
  if p_cursor is null then
    select jsonb_build_object('count', count(*)) into v_totals from public.suppliers s
     where s.business_id = p_business_id
       and (v_pat is null or s.name ilike v_pat or s.contact_person ilike v_pat or s.phone ilike v_pat or s.email ilike v_pat);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'business_id', s.business_id, 'name', s.name, 'contact_person', s.contact_person, 'phone', s.phone,
           'email', s.email, 'address', s.address, 'notes', s.notes, 'is_active', s.is_active, 'created_at', s.created_at,
           'updated_at', s.updated_at) order by s.name, s.id), '[]'::jsonb)
    into v_rows
    from (select * from public.suppliers s
           where s.business_id = p_business_id
             and (v_pat is null or s.name ilike v_pat or s.contact_person ilike v_pat or s.phone ilike v_pat or s.email ilike v_pat)
             and (p_cursor is null or (s.name, s.id) > (c_name, c_id))
           order by s.name, s.id limit v_limit + 1) s;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('n', v_rows -> (v_limit - 1) ->> 'name', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_suppliers(uuid, text, jsonb, int) from public, anon;
grant execute on function public.list_suppliers(uuid, text, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 5. Purchases (needs "Purchases and suppliers")
------------------------------------------------------------------
-- p_status: 'paid' | 'partial' | 'unpaid' | null. Totals: count and amount of the matches, plus what the business owes
-- all its suppliers regardless of filters (owed, owed_count, all_count) for the headline on the Purchases tab.
create or replace function public.list_purchases(
  p_business_id uuid, p_q text default null, p_status text default null, p_from date default null, p_to date default null,
  p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_pat text; v_amt text; v_sup uuid[];
  c_date date := (p_cursor ->> 'd')::date; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if p_status is not null and p_status not in ('paid', 'partial', 'unpaid') then raise exception 'Unknown payment status filter' using errcode = '22023'; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'The From date must be on or before the To date' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then
    v_pat := public.like_pattern(p_q); v_amt := public.search_amount_term(p_q);
    v_sup := array(select s.id from public.suppliers s where s.business_id = p_business_id and s.name ilike v_pat);
  end if;

  with f as not materialized (
  select p.id, p.purchase_date, p.amount from public.purchases p
   where p.business_id = p_business_id
     and (p_status is null or p.payment_status = p_status)
     and (p_from is null or p.purchase_date >= p_from) and (p_to is null or p.purchase_date <= p_to)
     and (v_pat is null or p.reference ilike v_pat or p.description ilike v_pat or p.supplier_id = any (v_sup)
          or (v_amt is not null and (
                abs(p.amount - v_amt::numeric) < 0.005 or to_char(p.amount, 'FM999999999990.00') like '%' || v_amt || '%'
             or abs(p.amount_paid - v_amt::numeric) < 0.005 or to_char(p.amount_paid, 'FM999999999990.00') like '%' || v_amt || '%'
             or abs(round(p.amount - p.amount_paid, 2) - v_amt::numeric) < 0.005
             or to_char(round(p.amount - p.amount_paid, 2), 'FM999999999990.00') like '%' || v_amt || '%')))),
  pick as (select f.id from f where p_cursor is null or (f.purchase_date, f.id) < (c_date, c_id) order by f.purchase_date desc, f.id desc limit v_limit + 1)
  select (select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'business_id', p.business_id, 'supplier_id', p.supplier_id, 'supplier_name', s.name, 'purchase_date', p.purchase_date,
           'reference', p.reference, 'description', p.description, 'amount', p.amount, 'amount_paid', p.amount_paid,
           'payment_status', p.payment_status, 'notes', p.notes, 'created_by', p.created_by, 'created_at', p.created_at, 'updated_at', p.updated_at)
           order by p.purchase_date desc, p.id desc), '[]'::jsonb)
            from pick join public.purchases p on p.id = pick.id
            left join public.suppliers s on s.id = p.supplier_id and s.business_id = p.business_id),
         case when p_cursor is null then (select jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(f.amount), 0), 2)) from f) end
    into v_rows, v_totals;

  if p_cursor is null then
    select v_totals || jsonb_build_object(
             'owed', round(coalesce(sum(p.amount - p.amount_paid) filter (where p.amount > p.amount_paid), 0), 2),
             'owed_count', count(*) filter (where p.amount > p.amount_paid), 'all_count', count(*))
      into v_totals from public.purchases p where p.business_id = p_business_id;
  end if;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('d', v_rows -> (v_limit - 1) ->> 'purchase_date', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_purchases(uuid, text, text, date, date, jsonb, int) from public, anon;
grant execute on function public.list_purchases(uuid, text, text, date, date, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 6. Employees (staff_members; private details stay in employee_details and are not returned)
------------------------------------------------------------------
-- p_view: 'current' | 'former' | 'all'. Former = resigned or terminated. Totals add former and current counts for the whole business.
create or replace function public.list_staff(
  p_business_id uuid, p_q text default null, p_view text default 'current', p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_view text := coalesce(p_view, 'current');
  v_pat text;
  c_name text := p_cursor ->> 'n'; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if v_view not in ('current', 'former', 'all') then raise exception 'Unknown employee filter' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then v_pat := public.like_pattern(p_q); end if;
  if p_cursor is null then
    select jsonb_build_object('count', count(*) filter (where (v_view = 'all' or (v_view = 'former') = (m.status in ('resigned', 'terminated')))
                                                       and (v_pat is null or m.name ilike v_pat or m.title ilike v_pat or m.phone ilike v_pat)),
                              'former', count(*) filter (where m.status in ('resigned', 'terminated')),
                              'current', count(*) filter (where m.status not in ('resigned', 'terminated')))
      into v_totals from public.staff_members m where m.business_id = p_business_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'business_id', m.business_id, 'name', m.name, 'title', m.title, 'phone', m.phone, 'active', m.active,
           'status', m.status, 'end_date', m.end_date, 'user_id', m.user_id, 'created_at', m.created_at, 'updated_at', m.updated_at)
           order by m.name, m.id), '[]'::jsonb)
    into v_rows
    from (select * from public.staff_members m
           where m.business_id = p_business_id
             and (v_view = 'all' or (v_view = 'former') = (m.status in ('resigned', 'terminated')))
             and (v_pat is null or m.name ilike v_pat or m.title ilike v_pat or m.phone ilike v_pat)
             and (p_cursor is null or (m.name, m.id) > (c_name, c_id))
           order by m.name, m.id limit v_limit + 1) m;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('n', v_rows -> (v_limit - 1) ->> 'name', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_staff(uuid, text, text, jsonb, int) from public, anon;
grant execute on function public.list_staff(uuid, text, text, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 7. Projects (needs "Projects"), with billed, collected and expenses per project
------------------------------------------------------------------
-- p_status: 'open' (planned, active, on hold) | 'all' | one status. Billed, collected and expenses use the same basis as
-- lib/projects.ts (collected is capped at each sale's amount) and only the sales and expenses the caller may see.
create or replace function public.list_projects(
  p_business_id uuid, p_q text default null, p_status text default 'open', p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_status text := coalesce(p_status, 'open');
  v_pat text; v_cust uuid[];
  c_ts timestamptz := (p_cursor ->> 't')::timestamptz; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if v_status not in ('open', 'all', 'planned', 'active', 'on_hold', 'completed', 'cancelled') then raise exception 'Unknown project status' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then
    v_pat := public.like_pattern(p_q);
    v_cust := array(select c.id from public.customers c where c.business_id = p_business_id and c.name ilike v_pat);
  end if;
  if p_cursor is null then
    select jsonb_build_object('count', count(*) filter (where (v_status = 'all' or (v_status = 'open' and p.status in ('planned', 'active', 'on_hold')) or p.status = v_status)
                                                       and (v_pat is null or p.name ilike v_pat or p.customer_id = any (v_cust))),
                              'all_count', count(*))
      into v_totals from public.projects p where p.business_id = p_business_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'business_id', p.business_id, 'customer_id', p.customer_id, 'customer_name', c.name, 'name', p.name,
           'description', p.description, 'status', p.status, 'start_date', p.start_date, 'due_date', p.due_date, 'budget', p.budget,
           'notes', p.notes, 'created_by', p.created_by, 'created_at', p.created_at, 'updated_at', p.updated_at,
           'billed', sb.billed, 'collected', sb.collected, 'sales_count', sb.n, 'expenses', ex.total)
           order by p.created_at desc, p.id desc), '[]'::jsonb)
    into v_rows
    from (select * from public.projects p
           where p.business_id = p_business_id
             and (v_status = 'all' or (v_status = 'open' and p.status in ('planned', 'active', 'on_hold')) or p.status = v_status)
             and (v_pat is null or p.name ilike v_pat or p.customer_id = any (v_cust))
             and (p_cursor is null or (p.created_at, p.id) < (c_ts, c_id))
           order by p.created_at desc, p.id desc limit v_limit + 1) p
    left join public.customers c on c.id = p.customer_id and c.business_id = p.business_id
    cross join lateral (select count(*) as n, round(coalesce(sum(s.amount), 0), 2) as billed,
                               round(coalesce(sum(least(s.amount_paid, s.amount)), 0), 2) as collected
                          from public.sales s where s.business_id = p_business_id and s.project_id = p.id) sb
    cross join lateral (select round(coalesce(sum(e.amount), 0), 2) as total
                          from public.expenses e where e.business_id = p_business_id and e.project_id = p.id) ex;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('t', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_projects(uuid, text, text, jsonb, int) from public, anon;
grant execute on function public.list_projects(uuid, text, text, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 8. Appointments
------------------------------------------------------------------
-- p_filter: 'upcoming' (booked or in progress, soonest first) | 'today' (Asia/Manila, not cancelled) | 'done' | 'cancelled'
-- (both newest first) | 'all' (soonest first). Search: service, customer name, or any assigned employee's name.
-- staff_label matches the screen: the main employee first, then the others, with shares only when there are several.
create or replace function public.list_appointments(
  p_business_id uuid, p_q text default null, p_filter text default 'upcoming', p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := public.list_guard(p_business_id, p_q, p_limit);
  v_filter text := coalesce(p_filter, 'upcoming');
  v_desc boolean := coalesce(p_filter, 'upcoming') in ('done', 'cancelled');
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_pat text; v_cust uuid[]; v_staff uuid[]; v_ids uuid[];
  c_ts timestamptz := (p_cursor ->> 't')::timestamptz; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if v_filter not in ('upcoming', 'today', 'done', 'cancelled', 'all') then raise exception 'Unknown appointment filter' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then
    v_pat := public.like_pattern(p_q);
    v_cust := array(select c.id from public.customers c where c.business_id = p_business_id and c.name ilike v_pat);
    v_staff := array(select m.id from public.staff_members m where m.business_id = p_business_id and m.name ilike v_pat);
  end if;

  -- The page: ids in display order. Done and cancelled are newest first, the rest soonest first; each direction has its own
  -- query so it can walk appointments_page_idx and stop after one page.
  if v_desc then
    select array_agg(x.id order by x.starts_at desc, x.id desc) into v_ids from (
      select a.id, a.starts_at from public.appointments a
     where a.business_id = p_business_id
       and (v_filter = 'all'
            or (v_filter = 'upcoming' and a.status in ('booked', 'in_progress'))
            or (v_filter = 'today' and a.status <> 'cancelled' and a.starts_at >= v_day and a.starts_at < v_day + interval '1 day')
            or (v_filter in ('done', 'cancelled') and a.status = v_filter))
       and (v_pat is null or a.service_name ilike v_pat or a.customer_id = any (v_cust) or a.staff_id = any (v_staff)
            or exists (select 1 from public.appointment_staff l
                        where l.appointment_id = a.id and l.business_id = a.business_id and l.staff_id = any (v_staff)))
         and (p_cursor is null or (a.starts_at, a.id) < (c_ts, c_id))
       order by a.starts_at desc, a.id desc limit v_limit + 1) x;
  else
    select array_agg(x.id order by x.starts_at, x.id) into v_ids from (
      select a.id, a.starts_at from public.appointments a
     where a.business_id = p_business_id
       and (v_filter = 'all'
            or (v_filter = 'upcoming' and a.status in ('booked', 'in_progress'))
            or (v_filter = 'today' and a.status <> 'cancelled' and a.starts_at >= v_day and a.starts_at < v_day + interval '1 day')
            or (v_filter in ('done', 'cancelled') and a.status = v_filter))
       and (v_pat is null or a.service_name ilike v_pat or a.customer_id = any (v_cust) or a.staff_id = any (v_staff)
            or exists (select 1 from public.appointment_staff l
                        where l.appointment_id = a.id and l.business_id = a.business_id and l.staff_id = any (v_staff)))
         and (p_cursor is null or (a.starts_at, a.id) > (c_ts, c_id))
       order by a.starts_at, a.id limit v_limit + 1) x;
  end if;
  if p_cursor is null then
    select jsonb_build_object('count', count(*)) into v_totals from public.appointments a
     where a.business_id = p_business_id
       and (v_filter = 'all'
            or (v_filter = 'upcoming' and a.status in ('booked', 'in_progress'))
            or (v_filter = 'today' and a.status <> 'cancelled' and a.starts_at >= v_day and a.starts_at < v_day + interval '1 day')
            or (v_filter in ('done', 'cancelled') and a.status = v_filter))
       and (v_pat is null or a.service_name ilike v_pat or a.customer_id = any (v_cust) or a.staff_id = any (v_staff)
            or exists (select 1 from public.appointment_staff l
                        where l.appointment_id = a.id and l.business_id = a.business_id and l.staff_id = any (v_staff)));
  end if;

  select (select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'business_id', a.business_id, 'customer_id', a.customer_id, 'customer_name', c.name, 'staff_id', a.staff_id,
           'staff_label', coalesce(sl.label, 'Unassigned'), 'product_id', a.product_id, 'service_name', a.service_name, 'price', a.price,
           'starts_at', a.starts_at, 'duration_minutes', a.duration_minutes, 'status', a.status, 'notes', a.notes, 'sale_id', a.sale_id,
           'series_id', a.series_id, 'created_by', a.created_by, 'created_at', a.created_at, 'updated_at', a.updated_at)
           order by pick.ord), '[]'::jsonb)
            from unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality pick(id, ord)
            join public.appointments a on a.id = pick.id
            left join public.customers c on c.id = a.customer_id and c.business_id = a.business_id
            left join lateral (
              select string_agg(coalesce(m.name, 'Former employee')
                                || case when x.cnt > 1 and x.share is not null then ' ' || trim(to_char(x.share, 'FM990.##')) || '%' else '' end,
                                ', ' order by x.main desc, m.name) as label
                from (select ids.staff_id, ids.main, l.share_percent as share, count(*) over () as cnt
                        from (select a.staff_id, true as main where a.staff_id is not null
                              union
                              select l2.staff_id, false from public.appointment_staff l2
                               where l2.appointment_id = a.id and l2.business_id = a.business_id and l2.staff_id is distinct from a.staff_id) ids
                        left join public.appointment_staff l on l.appointment_id = a.id and l.staff_id = ids.staff_id) x
                left join public.staff_members m on m.id = x.staff_id and m.business_id = a.business_id) sl on true)
    into v_rows;

  if p_cursor is null then
    select v_totals || jsonb_build_object('upcoming', count(*)) into v_totals
      from public.appointments a where a.business_id = p_business_id and a.status in ('booked', 'in_progress');
  end if;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('t', v_rows -> (v_limit - 1) ->> 'starts_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_appointments(uuid, text, text, jsonb, int) from public, anon;
grant execute on function public.list_appointments(uuid, text, text, jsonb, int) to authenticated;
