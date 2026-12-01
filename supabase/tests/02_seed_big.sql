-- Large test business for the scratch database (paging and speed tests). NEVER run on the live project.
-- Creates "Big Test Shop" owned by smoke-owner (from 01_smoke.sql) with:
--   6,000 products (3,000 stock-tracked), 400 suppliers, 20,000 purchases, 300 employees, 3,000 projects,
--   30,000 appointments, 5,000 customers, 60,000 sales and 10,000 expenses.
-- Plus "Other Test Shop" (another owner) with a little data, to prove one business never sees another's rows.
-- Inserted as the database owner, so row-level security and the money functions are bypassed on purpose: this is test data.
-- Safe to re-run (deletes both test businesses first).
\set ON_ERROR_STOP 1
reset role;
select set_config('request.jwt.claims', '', false);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'smoke-owner@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'other-owner@test.local')
on conflict (id) do nothing;

delete from public.businesses where name in ('Big Test Shop', 'Other Test Shop');

-- Businesses through create_business, so the owner membership and default modules are made the normal way.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
select id as big from public.create_business('Big Test Shop', 'Retail') \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
set role authenticated;
select id as other from public.create_business('Other Test Shop', 'Retail') \gset
reset role;
select set_config('request.jwt.claims', '', false);

update public.businesses set modules = coalesce(modules, '{}'::jsonb) || '{"inventory":true,"services":true,"projects":true,"menu":true}'::jsonb
 where id in (:'big', :'other');

\set owner '00000000-0000-0000-0000-00000000000a'

insert into public.customers (business_id, name, email, phone, created_by)
select :'big', 'Customer ' || lpad(g::text, 5, '0') || case when g % 50 = 0 then ' Santos' else '' end,
       'c' || g || '@example.com', '0917' || lpad(g::text, 7, '0'), :'owner'
from generate_series(1, 5000) g;

insert into public.products (business_id, item_type, name, sku, unit, selling_price, cost_price, is_active, created_by, track_stock, stock_qty, reorder_level)
select :'big', case when g % 5 = 0 then 'service' else 'product' end,
       (array['Rice', 'Coffee', 'Bread', 'Soap', 'Noodles', 'Sardines', 'Sugar', 'Cooking oil', 'Egg', 'Milk'])[1 + g % 10] || ' ' || lpad(g::text, 5, '0'),
       'SKU-' || g, 'pc', round((10 + (g % 500))::numeric, 2), round((5 + (g % 300))::numeric, 2), g % 17 <> 0, :'owner',
       g % 5 <> 0 and g % 2 = 0, (g % 40) - 3, case when g % 3 = 0 then 10 else 0 end
from generate_series(1, 6000) g;

insert into public.suppliers (business_id, name, contact_person, phone, email, created_by)
select :'big', 'Supplier ' || lpad(g::text, 4, '0') || case when g % 25 = 0 then ' Davao Trading' else '' end,
       'Contact ' || g, '0922' || lpad(g::text, 7, '0'), 's' || g || '@example.com', :'owner'
from generate_series(1, 400) g;

insert into public.purchases (business_id, supplier_id, purchase_date, reference, description, amount, amount_paid, payment_status, created_by)
select :'big', s.id, current_date - (g % 1500), 'PO-' || g, 'Stock order ' || g,
       round((100 + g % 9000)::numeric, 2),
       case g % 3 when 0 then round((100 + g % 9000)::numeric, 2) when 1 then 0 else round((50 + g % 50)::numeric, 2) end,
       case g % 3 when 0 then 'paid' when 1 then 'unpaid' else 'partial' end, :'owner'
from generate_series(1, 20000) g
join lateral (select id from public.suppliers where business_id = :'big' order by name offset (g % 400) limit 1) s on true;

insert into public.staff_members (business_id, name, title, phone, status, created_by)
select :'big', 'Employee ' || lpad(g::text, 3, '0'), case when g % 4 = 0 then 'Barista' else 'Cashier' end, '0933' || lpad(g::text, 7, '0'),
       case when g % 10 = 0 then 'resigned' when g % 15 = 0 then 'terminated' else 'active' end, :'owner'
from generate_series(1, 300) g;

insert into public.projects (business_id, customer_id, name, status, budget, created_by, created_at)
select :'big', c.id, 'Project ' || lpad(g::text, 4, '0'),
       (array['planned', 'active', 'on_hold', 'completed', 'cancelled'])[1 + g % 5], 10000 + g, :'owner', now() - (g || ' hours')::interval
from generate_series(1, 3000) g
join lateral (select id from public.customers where business_id = :'big' order by name offset (g % 5000) limit 1) c on true;

-- Sales: a tenth of them on a project.
create temp table _p as select id, row_number() over (order by id) as n from public.projects where business_id = :'big';
create temp table _c as select id, row_number() over (order by id) as n from public.customers where business_id = :'big';
insert into public.sales (business_id, description, amount, subtotal, amount_paid, payment_status, payment_method, sale_date, customer_id, project_id, created_by)
select :'big', 'Sale ' || g, round((50 + g % 5000)::numeric, 2), round((50 + g % 5000)::numeric, 2),
       case when g % 4 = 0 then 0 else round((50 + g % 5000)::numeric, 2) end, case when g % 4 = 0 then 'unpaid' else 'paid' end, 'Cash',
       current_date - (g % 730), (select id from _c where n = 1 + g % 5000), case when g % 10 = 0 then (select id from _p where n = 1 + g % 3000) end, :'owner'
from generate_series(1, 60000) g;

-- Line items. Until 23 Nov 2026 this seed made 60,000 sales and 104 sale_items between them, so anything that
-- reads line items - top sellers, the profit report, commissions, and migration 043's fast and slow movers - was
-- being "tested at volume" against an almost empty table. 043 in particular shipped before anyone had run it over
-- more than a handful of rows.
--
-- One line on most sales, two on every third, drawn from the 6,000-product catalogue so a product appears in many
-- sales across the two years. The lines are priced to sum to the sale's own subtotal (within a centavo of
-- rounding), because that is what a real sale's lines do and the reports divide by `amount / subtotal`.
create temp table _pr as
  select id, name, selling_price, cost_price, row_number() over (order by id) as n
    from public.products where business_id = :'big';

insert into public.sale_items (business_id, sale_id, product_id, item_name, item_type, quantity, unit_price, unit_cost)
select :'big', s.id, p.id, p.name, 'product', q.qty,
       round(s.subtotal * q.share / q.qty, 2), p.cost_price
  from (select id, subtotal, row_number() over (order by id) as n
          from public.sales where business_id = :'big') s
  cross join lateral (
        select 1 as k, 1 + (s.n % 4) as qty, case when s.n % 3 = 0 then 0.6 else 1.0 end as share
        union all
        select 2, 1 + (s.n % 2), 0.4 where s.n % 3 = 0
  ) q
  join _pr p on p.n = 1 + ((s.n * 7) + (q.k * 2003)) % (select count(*) from _pr);

insert into public.expenses (business_id, description, amount, expense_date, payment_method, project_id, created_by)
select :'big', 'Expense ' || g, round((20 + g % 2000)::numeric, 2), current_date - (g % 730), 'Cash',
       case when g % 20 = 0 then (select id from _p where n = 1 + g % 3000) end, :'owner'
from generate_series(1, 10000) g;

create temp table _s as select id, row_number() over (order by id) as n from public.staff_members where business_id = :'big';
insert into public.appointments (business_id, customer_id, staff_id, service_name, price, starts_at, duration_minutes, status, created_by)
select :'big', (select id from _c where n = 1 + g % 5000), (select id from _s where n = 1 + g % 300),
       (array['Haircut', 'Massage', 'Manicure', 'Consultation'])[1 + g % 4], 500, now() + ((g % 2000) - 1000) * interval '3 hours', 60,
       case when g % 7 = 0 then 'cancelled' when g % 2 = 0 then 'done' when g % 11 = 0 then 'in_progress' else 'booked' end, :'owner'
from generate_series(1, 30000) g;

-- Other Test Shop: a few rows that must never show up for Big Test Shop's people.
insert into public.products (business_id, name, selling_price, cost_price, created_by) values (:'other', 'Rice OTHER SHOP', 99, 50, '00000000-0000-0000-0000-00000000000c');
insert into public.suppliers (business_id, name, created_by) values (:'other', 'Supplier OTHER SHOP', '00000000-0000-0000-0000-00000000000c');
insert into public.staff_members (business_id, name, created_by) values (:'other', 'Employee OTHER SHOP', '00000000-0000-0000-0000-00000000000c');

analyze;
select (select count(*) from public.sale_items where business_id = :'big') as sale_items,
       (select count(*) from public.products where business_id = :'big') as products,
       (select count(*) from public.purchases where business_id = :'big') as purchases,
       (select count(*) from public.appointments where business_id = :'big') as appointments,
       (select count(*) from public.sales where business_id = :'big') as sales;
