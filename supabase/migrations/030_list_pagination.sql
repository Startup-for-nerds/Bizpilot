-- BizPilot migration 030 — paging for long lists, step 1 (Sales, Expenses, Customers).
-- Run AFTER 029. Safe to re-run.
--
-- What changes
--   * Sales, Expenses and Customers no longer need the whole table in the browser to show a list. Each screen asks the
--     database for 50 rows at a time ("Load more"), with search, filters and totals worked out by the database over the
--     whole filtered set, not only over the rows on screen.
--   * Paging is by position (keyset), not page numbers: "the next 50 after this row". It stays fast however many rows a
--     business has, and a sale added meanwhile never makes a row appear twice.
--   * The functions run with the caller's own rights (SECURITY INVOKER), so every existing access rule applies unchanged:
--     a staff member without "See all sales" still gets only their own sales, and only those count in the totals.
--   * Search matches the same things as before: text (description, customer, vendor, notes, category) or an amount
--     ("1500", "1,500.50", "₱1500": equal to the amount, or contained in it, so "150" finds ₱150.00 and ₱1,500.00).
--
-- Step 2 (later) moves the remaining screens that still add up the full sales list in the browser (projects, staff
-- performance, My work, some Overview tiles, CSV export) into database functions.

------------------------------------------------------------------
-- 1. Indexes for "newest first" paging
------------------------------------------------------------------
create index if not exists sales_page_idx on public.sales (business_id, sale_date desc, created_at desc, id desc);
create index if not exists expenses_page_idx on public.expenses (business_id, expense_date desc, created_at desc, id desc);
create index if not exists customers_page_idx on public.customers (business_id, lower(name), id);

------------------------------------------------------------------
-- 2. Shared helpers for search
------------------------------------------------------------------
-- The search term as an amount ("1,500.50", "₱1500", "php 1500" -> '1500.50' / '1500'), or null when it is not one.
create or replace function public.search_amount_term(p_q text)
returns text language sql immutable set search_path = '' as $$
  select case when t ~ '^\d+(\.\d{0,2})?$' then t end
    from (select regexp_replace(regexp_replace(coalesce(p_q, ''), '[₱\s,]', '', 'g'), '^php', '', 'i') as t) x
$$;

-- Does the amount match the search term? (Reference version of the rule; the list functions inline it for speed.) Same rule as the app: equal (to the centavo), or the term appears in the plain amount.
create or replace function public.amount_matches(p_term text, p_value numeric)
returns boolean language sql immutable set search_path = '' as $$
  select p_term is not null and p_value is not null
     and (abs(p_value - p_term::numeric) < 0.005 or to_char(p_value, 'FM999999999990.00') like '%' || p_term || '%')
$$;

-- "%term%" for ILIKE with % and _ in the term taken literally.
create or replace function public.like_pattern(p_q text)
returns text language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(lower(trim(p_q)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;

------------------------------------------------------------------
-- 3. Sales
------------------------------------------------------------------
-- The filtered set. The search pattern, amount term and matching customers are worked out ONCE by list_sales and passed
-- in, so nothing is recalculated per row (60,000 sales searched in tens of milliseconds). Runs with the caller's rights.
drop function if exists public.sales_filtered(uuid, text, text, date, date, uuid);
create or replace function public.sales_filtered(
  p_business_id uuid, p_pat text, p_amt text, p_cust uuid[], p_status text, p_from date, p_to date, p_customer_id uuid
) returns setof public.sales
language sql stable security invoker set search_path = public, pg_temp as $$
  select s.* from public.sales s
   where s.business_id = p_business_id
     and (p_from is null or s.sale_date >= p_from) and (p_to is null or s.sale_date <= p_to)
     and (p_customer_id is null or s.customer_id = p_customer_id)
     and (coalesce(p_status, 'all') = 'all' or (p_status = 'owing' and s.payment_status <> 'paid') or s.payment_status = p_status)
     and (p_pat is null
          or lower(s.description) like p_pat
          or s.customer_id = any (p_cust)
          or (p_amt is not null and (
                abs(s.amount - p_amt::numeric) < 0.005 or to_char(s.amount, 'FM999999999990.00') like '%' || p_amt || '%'
             or abs(s.amount_paid - p_amt::numeric) < 0.005 or to_char(s.amount_paid, 'FM999999999990.00') like '%' || p_amt || '%'
             or abs(round(s.amount - s.amount_paid, 2) - p_amt::numeric) < 0.005
             or to_char(round(s.amount - s.amount_paid, 2), 'FM999999999990.00') like '%' || p_amt || '%')))
$$;
revoke all on function public.sales_filtered(uuid, text, text, uuid[], text, date, date, uuid) from public, anon;
grant execute on function public.sales_filtered(uuid, text, text, uuid[], text, date, date, uuid) to authenticated;

-- p_status: 'all' | 'owing' (unpaid + partial) | 'paid' | 'partial' | 'unpaid'
-- p_cursor: null for the first page, otherwise the next_cursor of the previous page.
-- Returns { rows, next_cursor (null on the last page), totals (first page only: count, amount, balance) }.
create or replace function public.list_sales(
  p_business_id uuid, p_q text default null, p_status text default 'all', p_from date default null, p_to date default null,
  p_customer_id uuid default null, p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_pat text; v_amt text; v_cust uuid[];
  c_date date; c_created timestamptz; c_id uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if coalesce(p_status, 'all') not in ('all', 'owing', 'paid', 'partial', 'unpaid') then raise exception 'Unknown payment status filter'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then
    v_pat := public.like_pattern(p_q); v_amt := public.search_amount_term(p_q);
    v_cust := array(select c.id from public.customers c where c.business_id = p_business_id and lower(c.name) like v_pat);
  end if;
  if p_cursor is not null then
    c_date := (p_cursor ->> 'd')::date; c_created := (p_cursor ->> 'c')::timestamptz; c_id := (p_cursor ->> 'id')::uuid;
  end if;

  if p_cursor is null then
    select jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(amount), 0), 2), 'balance', round(coalesce(sum(amount - amount_paid), 0), 2))
      into v_totals from public.sales_filtered(p_business_id, v_pat, v_amt, v_cust, p_status, p_from, p_to, p_customer_id);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.sale_date desc, p.created_at desc, p.id desc), '[]'::jsonb) into v_rows
    from (select * from public.sales_filtered(p_business_id, v_pat, v_amt, v_cust, p_status, p_from, p_to, p_customer_id) s
           where p_cursor is null or (s.sale_date, s.created_at, s.id) < (c_date, c_created, c_id)
           order by s.sale_date desc, s.created_at desc, s.id desc
           limit v_limit + 1) p;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;                                  -- drop the extra row; it only told us there is more
    v_next := jsonb_build_object('d', v_rows -> (v_limit - 1) ->> 'sale_date', 'c', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_sales(uuid, text, text, date, date, uuid, jsonb, int) from public, anon;
grant execute on function public.list_sales(uuid, text, text, date, date, uuid, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 4. Expenses
------------------------------------------------------------------
drop function if exists public.expenses_filtered(uuid, text, text, text, date, date);
create or replace function public.expenses_filtered(
  p_business_id uuid, p_pat text, p_amt text, p_category text, p_method text, p_from date, p_to date
) returns setof public.expenses
language sql stable security invoker set search_path = public, pg_temp as $$
  select e.* from public.expenses e
    left join public.categories c on c.id = e.category_id and c.business_id = e.business_id
   where e.business_id = p_business_id
     and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to)
     and (coalesce(p_method, 'all') = 'all' or e.payment_method = p_method)
     and (coalesce(p_category, 'all') = 'all'
          or (p_category = 'none' and e.category_id is null and nullif(trim(coalesce(e.category, '')), '') is null)
          or (p_category not in ('all', 'none') and e.category_id::text = p_category))
     and (p_pat is null
          or lower(e.description) like p_pat or lower(coalesce(e.vendor, '')) like p_pat or lower(coalesce(e.notes, '')) like p_pat
          or lower(coalesce(c.name, nullif(trim(coalesce(e.category, '')), ''), 'Uncategorized')) like p_pat
          or (p_amt is not null and (abs(e.amount - p_amt::numeric) < 0.005 or to_char(e.amount, 'FM999999999990.00') like '%' || p_amt || '%')))
$$;
revoke all on function public.expenses_filtered(uuid, text, text, text, text, date, date) from public, anon;
grant execute on function public.expenses_filtered(uuid, text, text, text, text, date, date) to authenticated;

-- p_category: 'all' | 'none' (uncategorized) | a category id.  p_method: 'all' or a payment method.
create or replace function public.list_expenses(
  p_business_id uuid, p_q text default null, p_category text default 'all', p_method text default 'all',
  p_from date default null, p_to date default null, p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_pat text; v_amt text;
  c_date date; c_created timestamptz; c_id uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if coalesce(p_category, 'all') not in ('all', 'none') and p_category !~ '^[0-9a-fA-F-]{36}$' then raise exception 'Unknown category filter'; end if;
  if nullif(trim(coalesce(p_q, '')), '') is not null then v_pat := public.like_pattern(p_q); v_amt := public.search_amount_term(p_q); end if;
  if p_cursor is not null then
    c_date := (p_cursor ->> 'd')::date; c_created := (p_cursor ->> 'c')::timestamptz; c_id := (p_cursor ->> 'id')::uuid;
  end if;

  if p_cursor is null then
    select jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(amount), 0), 2)) into v_totals
      from public.expenses_filtered(p_business_id, v_pat, v_amt, p_category, p_method, p_from, p_to);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.expense_date desc, p.created_at desc, p.id desc), '[]'::jsonb) into v_rows
    from (select * from public.expenses_filtered(p_business_id, v_pat, v_amt, p_category, p_method, p_from, p_to) e
           where p_cursor is null or (e.expense_date, e.created_at, e.id) < (c_date, c_created, c_id)
           order by e.expense_date desc, e.created_at desc, e.id desc
           limit v_limit + 1) p;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('d', v_rows -> (v_limit - 1) ->> 'expense_date', 'c', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_expenses(uuid, text, text, text, date, date, jsonb, int) from public, anon;
grant execute on function public.list_expenses(uuid, text, text, text, date, date, jsonb, int) to authenticated;

------------------------------------------------------------------
-- 5. Customers, with each customer's sales count, total spent and amount still owed
------------------------------------------------------------------
-- The figures count only the sales the caller may see (a staff member without "See all sales" sees their own).
create or replace function public.list_customers(
  p_business_id uuid, p_q text default null, p_cursor jsonb default null, p_limit int default 50
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_pat text; c_name text; c_id uuid;
  v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if v_q is not null then v_pat := public.like_pattern(v_q); end if;
  if p_cursor is not null then c_name := p_cursor ->> 'n'; c_id := (p_cursor ->> 'id')::uuid; end if;

  if p_cursor is null then
    select jsonb_build_object('count', count(*)) into v_totals
      from public.customers c
     where c.business_id = p_business_id
       and (v_q is null or lower(c.name) like v_pat or lower(coalesce(c.email, '')) like v_pat or lower(coalesce(c.phone, '')) like v_pat
            or lower(coalesce(c.address, '')) like v_pat or lower(coalesce(c.notes, '')) like v_pat);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p.c) || jsonb_build_object('sales_count', p.n, 'spent', p.spent, 'owed', p.owed)
                            order by lower((p.c).name), (p.c).id), '[]'::jsonb) into v_rows
    from (select c, coalesce(st.n, 0) as n, coalesce(st.spent, 0) as spent, coalesce(st.owed, 0) as owed
            from public.customers c
            left join lateral (select count(*) as n, round(sum(s.amount), 2) as spent, round(sum(s.amount - s.amount_paid), 2) as owed
                                 from public.sales s where s.business_id = c.business_id and s.customer_id = c.id) st on true
           where c.business_id = p_business_id
             and (v_q is null or lower(c.name) like v_pat or lower(coalesce(c.email, '')) like v_pat or lower(coalesce(c.phone, '')) like v_pat
                  or lower(coalesce(c.address, '')) like v_pat or lower(coalesce(c.notes, '')) like v_pat)
             and (p_cursor is null or (lower(c.name), c.id) > (c_name, c_id))
           order by lower(c.name), c.id
           limit v_limit + 1) p;

  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('n', lower(v_rows -> (v_limit - 1) ->> 'name'), 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next, 'totals', v_totals);
end $$;
revoke all on function public.list_customers(uuid, text, jsonb, int) from public, anon;
grant execute on function public.list_customers(uuid, text, jsonb, int) to authenticated;
