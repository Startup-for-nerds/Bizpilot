-- BizPilot migration 014 — Phase 0.5 (step 3a): Restaurants & food — menu, recipes and food cost.
-- Run AFTER 013. Safe to re-run.
--
-- Rules
--   * A dish is an ordinary product with a recipe: a list of ingredients (other products) and the quantity of each
--     needed for one batch, plus how many servings one batch makes (recipe_yield).
--   * Cost per serving = sum(ingredient quantity x ingredient cost price) / servings. The dish's cost_price is kept equal
--     to it automatically (also when an ingredient's cost changes), so profit and the profit-per-unit figures just work.
--   * Food cost % = cost per serving / selling price.
--   * Selling a dish does NOT deduct ingredients from stock yet (planned as a later step). Ingredients are bought and
--     counted with the Inventory module as usual.
--   * Recipes are written ONLY through set_recipe() (any member, like editing a product).

alter table public.products
  add column if not exists is_dish boolean not null default false,
  add column if not exists recipe_yield numeric(14,3) not null default 1 check (recipe_yield > 0);

create table if not exists public.recipe_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null,
  ingredient_id uuid not null,
  quantity numeric(14,3) not null check (quantity > 0),
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references public.products (business_id, id) on delete cascade,
  foreign key (business_id, ingredient_id) references public.products (business_id, id) on delete restrict,
  unique (product_id, ingredient_id),
  check (product_id <> ingredient_id)
);
create index if not exists recipe_lines_ingredient_idx on public.recipe_lines (ingredient_id);

alter table public.recipe_lines enable row level security;
drop policy if exists "Members can view recipe lines" on public.recipe_lines;
create policy "Members can view recipe lines" on public.recipe_lines for select using (public.is_business_member(business_id));
-- no insert/update/delete policies: recipes change only through set_recipe()

------------------------------------------------------------------
-- Cost of one serving, written onto the dish
------------------------------------------------------------------
create or replace function public.recompute_dish_cost(p_dish uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.products d
     set cost_price = round(coalesce((
           select sum(l.quantity * coalesce(i.cost_price, 0)) from public.recipe_lines l
           join public.products i on i.id = l.ingredient_id where l.product_id = d.id), 0) / d.recipe_yield, 2)
   where d.id = p_dish and d.is_dish;
end $$;
revoke all on function public.recompute_dish_cost(uuid) from public, anon, authenticated;

-- when an ingredient's cost changes (e.g. after a purchase), every dish that uses it follows
create or replace function public.recipes_follow_ingredient_cost()
returns trigger language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  if new.cost_price is distinct from old.cost_price then
    for d in select distinct product_id from public.recipe_lines where ingredient_id = new.id loop
      perform public.recompute_dish_cost(d);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists products_recipe_cost on public.products;
create trigger products_recipe_cost after update of cost_price on public.products
  for each row execute function public.recipes_follow_ingredient_cost();

------------------------------------------------------------------
-- set_recipe(): replace a dish's recipe in one step.  p_lines: [{"ingredient_id": "...", "quantity": 0.25}, ...]
-- An empty list removes the recipe (the dish becomes an ordinary product again; its cost price is kept as it was).
------------------------------------------------------------------
create or replace function public.set_recipe(p_business_id uuid, p_product_id uuid, p_yield numeric, p_lines jsonb)
returns public.products
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); dish public.products; ing public.products; it jsonb; q numeric; seen uuid[] := '{}'; iid uuid;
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
  end loop;

  delete from public.recipe_lines where product_id = p_product_id;
  if jsonb_array_length(p_lines) = 0 then
    update public.products set is_dish = false, recipe_yield = 1 where id = p_product_id returning * into dish;
    return dish;
  end if;
  for it in select * from jsonb_array_elements(p_lines) loop
    insert into public.recipe_lines (business_id, product_id, ingredient_id, quantity)
    values (p_business_id, p_product_id, (it->>'ingredient_id')::uuid, (it->>'quantity')::numeric);
  end loop;
  update public.products set is_dish = true, recipe_yield = p_yield where id = p_product_id;
  perform public.recompute_dish_cost(p_product_id);
  select * into dish from public.products where id = p_product_id;
  return dish;
end $$;
revoke all on function public.set_recipe(uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function public.set_recipe(uuid, uuid, numeric, jsonb) to authenticated;

------------------------------------------------------------------
-- New Restaurant & Cafe businesses start with the Menu and Inventory modules on
------------------------------------------------------------------
create or replace function public.set_default_modules()
returns trigger language plpgsql as $$
begin
  if new.modules = '{}'::jsonb then
    if new.industry in ('Retail', 'Distribution & Wholesale') then new.modules := '{"inventory": true}'::jsonb;
    elsif new.industry = 'Restaurant & Cafe' then new.modules := '{"inventory": true, "menu": true}'::jsonb;
    end if;
  end if;
  return new;
end $$;
