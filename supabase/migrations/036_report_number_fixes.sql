-- 036: report number fixes found in the 19 Nov 2026 site review. Safe to re-run. Changes no existing data.
--
-- 1. Top sellers (Overview, automated reports) now count each item's revenue AFTER the sale discount, the discount
--    shared across the sale's lines by value: the same formula profit_report and sales_report already use.
--    Before: a 3 x 121.00 sale with a 12.00 discount showed 363.00 under Top sellers but 351.00 everywhere else.
-- 2. The old expenses.category text column no longer defaults to 'General'. The app never writes that column
--    (categories live in category_id since migration 004), so every new expense got 'General' there, showed
--    "General" in the Expenses list and was missed by the "Uncategorized" filter.
--    expenses_filtered (Expenses list, search) now reads category_id only: 'none' means no category_id, and
--    search matches the category's name or "Uncategorized". Export data (export_activity) leaves the category blank
--    for an uncategorized expense instead of writing the leftover text. Old rows keep that text; nothing reads it.
-- Security.md rules 4, 7, 14, 18: same membership and permission checks, same security mode and grants, no SQL built
-- from text, same fields returned. Undo: re-run the dashboard_summary body from 027, expenses_filtered from 030,
-- export_activity from 032, and `alter table public.expenses alter column category set default 'General'`.

alter table public.expenses alter column category drop default;

------------------------------------------------------------------
-- 1. Overview numbers: identical to 027 except top_items revenue
------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dashboard_summary(p_business_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $fn$
declare
  gran text;
  res jsonb;
  v_sales numeric;
  v_cogs numeric;
  v_exp numeric;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  select coalesce(sum(amount), 0) into v_sales from sales where business_id = p_business_id and sale_date between p_from and p_to;
  select coalesce(sum(amount), 0) into v_exp from expenses where business_id = p_business_id and expense_date between p_from and p_to;
  select coalesce(sum(i.quantity * i.unit_cost), 0) into v_cogs
    from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
   where s.business_id = p_business_id and s.sale_date between p_from and p_to;

  select jsonb_build_object(
    'granularity', gran,
    'from', p_from, 'to', p_to,

    'sales', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*), 'discounts', round(coalesce(sum(discount_amount), 0), 2))
              from sales where business_id = p_business_id and sale_date between p_from and p_to),

    'cash_received', (select round(coalesce(sum(amount), 0), 2)
                      from sale_payments where business_id = p_business_id and paid_at between p_from and p_to),

    'outstanding', (select jsonb_build_object('total', round(coalesce(sum(amount - amount_paid), 0), 2), 'count', count(*))
                    from sales where business_id = p_business_id and payment_status <> 'paid'),

    'expenses', (select jsonb_build_object('total', round(coalesce(sum(amount), 0), 2), 'count', count(*))
                 from expenses where business_id = p_business_id and expense_date between p_from and p_to),

    'gross_profit', (
      select jsonb_build_object(
        'cogs',   round(v_cogs, 2),
        'profit', round(v_sales - v_cogs, 2),
        'coverage_pct', case when coalesce(sum(case when i.item_type = 'product' then x.net end), 0) = 0 then null
                             else round(100 * coalesce(sum(case when i.item_type = 'product' and i.unit_cost is not null then x.net end), 0)
                                        / sum(case when i.item_type = 'product' then x.net end), 1) end,
        'missing_cost_items', count(*) filter (where i.item_type = 'product' and i.unit_cost is null))
      from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i
      join sales s on s.id = i.sale_id and s.business_id = i.business_id
      cross join lateral (select i.line_total * s.amount / nullif(s.subtotal, 0) as net) x
      where s.business_id = p_business_id and s.sale_date between p_from and p_to),

    'net_profit', round(v_sales - v_cogs - v_exp, 2),

    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.k, 'sales', round(coalesce(sv.v, 0), 2), 'expenses', round(coalesce(ev.v, 0), 2)) order by d.k), '[]'::jsonb)
      from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
            from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) v
                 from sales where business_id = p_business_id and sale_date between p_from and p_to group by 1) sv on sv.k = d.k
      left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) v
                 from expenses where business_id = p_business_id and expense_date between p_from and p_to group by 1) ev on ev.k = d.k),

    'top_items', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select i.item_name as name, round(sum(coalesce(i.line_total * s.amount / nullif(s.subtotal, 0), 0)), 2) as revenue, sum(i.quantity) as quantity
        from (select si.id, si.business_id, si.sale_id, si.item_name, si.item_type, si.quantity, si.line_total, vc.unit_cost
          from public.sale_items si left join public.visible_item_costs(p_business_id, p_from, p_to) vc on vc.sale_item_id = si.id) i join sales s on s.id = i.sale_id and s.business_id = i.business_id
        where s.business_id = p_business_id and s.sale_date between p_from and p_to
        group by i.item_name order by sum(coalesce(i.line_total * s.amount / nullif(s.subtotal, 0), 0)) desc limit 5) t),

    'top_expense_categories', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select coalesce(c.name, 'Uncategorized') as name, round(sum(e.amount), 2) as total
        from expenses e left join categories c on c.id = e.category_id and c.business_id = e.business_id
        where e.business_id = p_business_id and e.expense_date between p_from and p_to
        group by coalesce(c.name, 'Uncategorized') order by sum(e.amount) desc limit 5) t),

    'recent_sales', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select id, description, amount, sale_date, payment_status from sales
        where business_id = p_business_id order by sale_date desc, created_at desc limit 5) t),

    'recent_expenses', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select e.id, e.description, e.amount, e.expense_date, coalesce(c.name, 'Uncategorized') as category
        from expenses e left join categories c on c.id = e.category_id and c.business_id = e.business_id
        where e.business_id = p_business_id order by e.expense_date desc, e.created_at desc limit 5) t)
  ) into res;
  -- People without "See cost prices and profit" get no cost or profit figures (the screens hide those tiles).
  if not public.can_view_costs(p_business_id) then
    res := res || jsonb_build_object('gross_profit', jsonb_build_object('cogs', 0, 'profit', 0, 'coverage_pct', null, 'missing_cost_items', 0),
                                     'net_profit', 0, 'costs_hidden', true);
  end if;
  return res;
end $fn$;

revoke all on function public.dashboard_summary(uuid, date, date) from public, anon;
grant execute on function public.dashboard_summary(uuid, date, date) to authenticated;

------------------------------------------------------------------
-- 2. Expenses list filter and search: identical to 030 except the two category lines
------------------------------------------------------------------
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
          or (p_category = 'none' and e.category_id is null)
          or (p_category not in ('all', 'none') and e.category_id::text = p_category))
     and (p_pat is null
          or lower(e.description) like p_pat or lower(coalesce(e.vendor, '')) like p_pat or lower(coalesce(e.notes, '')) like p_pat
          or lower(coalesce(c.name, 'Uncategorized')) like p_pat
          or (p_amt is not null and (abs(e.amount - p_amt::numeric) < 0.005 or to_char(e.amount, 'FM999999999990.00') like '%' || p_amt || '%')))
$$;
revoke all on function public.expenses_filtered(uuid, text, text, text, text, date, date) from public, anon;

revoke all on function public.expenses_filtered(uuid, text, text, text, text, date, date) from public, anon;
grant execute on function public.expenses_filtered(uuid, text, text, text, text, date, date) to authenticated;

------------------------------------------------------------------
-- 3. Export data: identical to 032 except the expense category line
------------------------------------------------------------------
create or replace function public.export_activity(p_business_id uuid, p_kind text, p_cursor jsonb default null, p_limit int default 1000)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  c_date date := (p_cursor ->> 'd')::date; c_created timestamptz := (p_cursor ->> 'c')::timestamptz; c_id uuid := (p_cursor ->> 'id')::uuid;
  v_rows jsonb; v_next jsonb;
begin
  perform public.list_guard(p_business_id, null, null);
  if p_kind not in ('sales', 'expenses') then raise exception 'Unknown export kind' using errcode = '22023'; end if;
  if p_kind = 'sales' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id, 'date', s.sale_date, 'created_at', s.created_at, 'description', s.description, 'party', coalesce(c.name, ''),
             'payment_method', coalesce(s.payment_method, ''), 'amount', s.amount, 'amount_paid', s.amount_paid,
             'balance', round(s.amount - s.amount_paid, 2), 'payment_status', s.payment_status,
             'receipts', (select count(*) from public.attachments a where a.business_id = p_business_id and a.sale_id = s.id))
             order by s.sale_date desc, s.created_at desc, s.id desc), '[]'::jsonb)
      into v_rows
      from (select * from public.sales s where s.business_id = p_business_id
               and (p_cursor is null or (s.sale_date, s.created_at, s.id) < (c_date, c_created, c_id))
             order by s.sale_date desc, s.created_at desc, s.id desc limit v_limit + 1) s
      left join public.customers c on c.id = s.customer_id and c.business_id = s.business_id;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'date', e.expense_date, 'created_at', e.created_at, 'description', e.description, 'party', coalesce(e.vendor, ''),
             'category', coalesce(cat.name, ''), 'payment_method', coalesce(e.payment_method, ''), 'amount', e.amount,
             'receipts', (select count(*) from public.attachments a where a.business_id = p_business_id and a.expense_id = e.id))
             order by e.expense_date desc, e.created_at desc, e.id desc), '[]'::jsonb)
      into v_rows
      from (select * from public.expenses e where e.business_id = p_business_id
               and (p_cursor is null or (e.expense_date, e.created_at, e.id) < (c_date, c_created, c_id))
             order by e.expense_date desc, e.created_at desc, e.id desc limit v_limit + 1) e
      left join public.categories cat on cat.id = e.category_id and cat.business_id = e.business_id;
  end if;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_next := jsonb_build_object('d', v_rows -> (v_limit - 1) ->> 'date', 'c', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;
revoke all on function public.export_activity(uuid, text, jsonb, int) from public, anon;
grant execute on function public.export_activity(uuid, text, jsonb, int) to authenticated;
