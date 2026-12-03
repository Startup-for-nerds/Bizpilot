-- BizPilot Phase 0.3: sales report and expense report.
-- Run in the Supabase SQL Editor (safe to re-run). Requires migrations 001-007.
--
-- sales_report(business, from, to, customer, product, status, row_limit)
--   Sales are chosen by sale date and the optional filters:
--     p_customer_id  only that customer          p_product_id  only sales that contain that product or service
--     p_status       paid | partial | unpaid | owing (unpaid + partial)
--   Totals are whole-sale amounts (a sale containing the chosen product counts in full).
--   by_item lists the lines of the chosen product only when a product filter is set; otherwise all lines.
--   Item revenue is after the sale discount (discount shared across lines by value).
-- expense_report(business, from, to, category, method, row_limit)
--   Expenses are chosen by expense date. p_category: null = all, 'none' = uncategorized, or a category id.
-- Both run with the caller's permissions (row level security keeps everything inside the caller's business).
-- row_limit caps the returned list (default 500, maximum 20000); counts and totals always cover every matching record.
------------------------------------------------------------------
create or replace function public.sales_report(
  p_business_id uuid, p_from date, p_to date,
  p_customer_id uuid default null, p_product_id uuid default null, p_status text default null, p_row_limit int default 500)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  lim int := least(greatest(coalesce(p_row_limit, 500), 1), 20000);
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  if p_status is not null and p_status not in ('paid', 'partial', 'unpaid', 'owing') then raise exception 'Invalid payment status'; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  with f as (
    select s.* from sales s
    where s.business_id = p_business_id and s.sale_date between p_from and p_to
      and (p_customer_id is null or s.customer_id = p_customer_id)
      and (p_status is null or (p_status = 'owing' and s.payment_status <> 'paid') or s.payment_status = p_status)
      and (p_product_id is null or exists (select 1 from sale_items i where i.sale_id = s.id and i.business_id = s.business_id and i.product_id = p_product_id)))
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', (select jsonb_build_object(
        'count', count(*), 'subtotal', round(coalesce(sum(subtotal), 0), 2), 'discounts', round(coalesce(sum(discount_amount), 0), 2),
        'total', round(coalesce(sum(amount), 0), 2), 'received', round(coalesce(sum(amount_paid), 0), 2),
        'balance', round(coalesce(sum(amount - amount_paid), 0), 2),
        'average', case when count(*) = 0 then 0 else round(sum(amount) / count(*), 2) end) from f),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.k, 'sales', round(coalesce(v.total, 0), 2), 'count', coalesce(v.n, 0)) order by d.k), '[]'::jsonb)
      from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
            from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      left join (select case when gran = 'day' then sale_date else date_trunc('month', sale_date)::date end as k, sum(amount) total, count(*) n from f group by 1) v on v.k = d.k),
    'by_customer', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select coalesce(c.name, 'Walk-in / no customer') as name, round(sum(f.amount), 2) as total, count(*) as count
        from f left join customers c on c.id = f.customer_id and c.business_id = f.business_id
        group by coalesce(c.name, 'Walk-in / no customer') order by sum(f.amount) desc limit 10) t),
    'by_item', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select i.item_name as name, i.item_type, sum(i.quantity) as quantity,
               round(sum(coalesce(i.line_total * f.amount / nullif(f.subtotal, 0), 0)), 2) as revenue
        from f join sale_items i on i.sale_id = f.id and i.business_id = f.business_id
        where p_product_id is null or i.product_id = p_product_id
        group by i.item_name, i.item_type order by sum(coalesce(i.line_total * f.amount / nullif(f.subtotal, 0), 0)) desc limit 10) t),
    'rows', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select f.id, f.sale_date, coalesce(c.name, 'Walk-in / no customer') as customer, f.description, f.subtotal, f.discount_amount, f.amount,
               f.amount_paid, round(f.amount - f.amount_paid, 2) as balance, f.payment_status
        from f left join customers c on c.id = f.customer_id and c.business_id = f.business_id
        order by f.sale_date desc, f.created_at desc limit lim) t)
  ) into res;
  return res;
end $$;

create or replace function public.expense_report(
  p_business_id uuid, p_from date, p_to date,
  p_category text default null, p_method text default null, p_row_limit int default 500)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  gran text;
  lim int := least(greatest(coalesce(p_row_limit, 500), 1), 20000);
  cat_id uuid;
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Invalid date range'; end if;
  if p_to - p_from > 3660 then raise exception 'Date range is too large (maximum 10 years)'; end if;
  if p_category is not null and p_category <> 'none' then cat_id := p_category::uuid; end if;
  gran := case when p_to - p_from > 92 then 'month' else 'day' end;

  with f as (
    select e.* from expenses e
    where e.business_id = p_business_id and e.expense_date between p_from and p_to
      and (p_category is null or (p_category = 'none' and e.category_id is null) or e.category_id = cat_id)
      and (p_method is null or e.payment_method = p_method))
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'granularity', gran,
    'summary', (select jsonb_build_object('count', count(*), 'total', round(coalesce(sum(amount), 0), 2),
        'average', case when count(*) = 0 then 0 else round(sum(amount) / count(*), 2) end, 'largest', round(coalesce(max(amount), 0), 2)) from f),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.k, 'expenses', round(coalesce(v.total, 0), 2), 'count', coalesce(v.n, 0)) order by d.k), '[]'::jsonb)
      from (select distinct case when gran = 'day' then g::date else date_trunc('month', g)::date end as k
            from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      left join (select case when gran = 'day' then expense_date else date_trunc('month', expense_date)::date end as k, sum(amount) total, count(*) n from f group by 1) v on v.k = d.k),
    'by_category', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select coalesce(c.name, 'Uncategorized') as name, round(sum(f.amount), 2) as total, count(*) as count
        from f left join categories c on c.id = f.category_id and c.business_id = f.business_id
        group by coalesce(c.name, 'Uncategorized') order by sum(f.amount) desc) t),
    'by_method', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select payment_method as name, round(sum(amount), 2) as total, count(*) as count from f group by payment_method order by sum(amount) desc) t),
    'by_vendor', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select vendor as name, round(sum(amount), 2) as total, count(*) as count from f where nullif(trim(vendor), '') is not null
        group by vendor order by sum(amount) desc limit 10) t),
    'rows', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select f.id, f.expense_date, f.description, f.vendor, coalesce(c.name, 'Uncategorized') as category, f.payment_method, f.amount
        from f left join categories c on c.id = f.category_id and c.business_id = f.business_id
        order by f.expense_date desc, f.created_at desc limit lim) t)
  ) into res;
  return res;
end $$;

revoke all on function public.sales_report(uuid, date, date, uuid, uuid, text, int) from public, anon;
grant execute on function public.sales_report(uuid, date, date, uuid, uuid, text, int) to authenticated;
revoke all on function public.expense_report(uuid, date, date, text, text, int) from public, anon;
grant execute on function public.expense_report(uuid, date, date, text, text, int) to authenticated;
