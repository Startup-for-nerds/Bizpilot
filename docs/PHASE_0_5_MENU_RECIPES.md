# Phase 0.5 step 3a — Restaurants & food: menu, recipes, food cost

## How it works
- A **dish** is an ordinary product with a recipe (`recipe_lines`): ingredients (other products) with the quantity needed for **one batch**, and `recipe_yield` = servings per batch.
- **Cost per serving** = Σ (ingredient quantity × ingredient cost price) ÷ servings. It is written to the dish's `cost_price` automatically (migration 014 trigger), also whenever an ingredient's cost changes (for example after a purchase updates the average cost). That means sales, profit & loss and profit per unit work for dishes with no other changes.
- **Food cost %** = cost per serving ÷ selling price. Guideline bands: Healthy ≤ 30%, Watch 30–40%, High > 40%.
- Recipes are written only through `set_recipe()` (any business member, like editing a product). Direct table writes are blocked.
- Rules: ingredients must be products (not services, not other dishes); a dish cannot be its own ingredient; an ingredient used in a recipe cannot be deleted; a product used as an ingredient cannot have its own recipe.
- Module key `menu`; new "Restaurant & Cafe" businesses get Menu and Inventory switched on.

## Not included yet (step 3b and later, needs your go-ahead)
- Deducting ingredients from stock when a dish is sold (kept out so the sales logic is unchanged).
- Waste/spoilage tracking, menu-engineering report (popularity vs profit), sub-recipes, unit conversion (g ↔ kg).
- A missing ingredient cost makes the dish cost understated; the Menu shows a warning for that.

## Step 3b — recipe units and ingredient stock (migration 015)
- **One stock unit per ingredient** (products.unit). Recipe lines are written in any unit; `recipe_lines.quantity` is the converted amount in the stock unit, and `input_quantity` / `input_unit` remember what was typed. Quantities are stored to 6 decimals (1 g of salt = 0.001 kg).
- **Automatic conversions** between units of the same kind: mass (mg, g, kg, oz, lb), volume (ml, L, tsp, tbsp, cup), count (pc). Kitchen sizes: 1 tsp = 5 ml, 1 tbsp = 15 ml, 1 cup = 240 ml.
- **Per-ingredient conversions** (`unit_conversions`) for anything else, e.g. 1 cup flour = 0.12 kg or 1 sack = 25 kg. They win over automatic ones. They are asked for once, inside the dish form, and can be edited under the ingredient in Products & Services. Changing one re-converts the recipes that use it and re-costs the dishes.
- **Selling a dish** (`create_sale`) takes servings × quantity ÷ servings-per-batch of each tracked ingredient out of stock and writes "Used in a dish" lines to the stock history. Not done when the dish itself is stock-tracked. Stock may go below zero (warned).
- **Deleting a sale** returns exactly what was taken, read from the stock history.
- **Safety:** an ingredient's stock unit is locked while recipes or conversions use it; the conversion cannot be removed while a recipe depends on it.
- TS and SQL conversion tables must stay identical (`lib/units.ts` and `std_unit()`); checked for the common cases.
- Not included: waste tracking, menu-engineering report, sub-recipes, grams-per-cup defaults for common ingredients, cost of ingredient wastage during prep (yield %).
