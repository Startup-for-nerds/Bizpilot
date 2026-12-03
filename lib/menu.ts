import { round2 } from "./format";
import type { Product, RecipeLine } from "./types";

export type DishCost = {
  batchCost: number; perServing: number; foodCostPct: number | null; profit: number; missingCost: string[]; lines: number;
};

/** Cost of one serving from the recipe and the ingredients' current cost prices. */
export function dishCost(dish: Product, lines: RecipeLine[], products: Product[]): DishCost {
  const own = lines.filter((l) => l.product_id === dish.id);
  let batch = 0; const missing: string[] = [];
  for (const l of own) {
    const ing = products.find((p) => p.id === l.ingredient_id);
    if (!ing || ing.cost_price == null) missing.push(ing?.name ?? "Unknown ingredient");
    batch += Number(l.quantity) * (ing?.cost_price ?? 0);
  }
  const per = round2(batch / Math.max(0.001, Number(dish.recipe_yield ?? 1)));
  return { batchCost: round2(batch), perServing: per, foodCostPct: dish.selling_price > 0 ? Math.round((per / dish.selling_price) * 1000) / 10 : null, profit: round2(dish.selling_price - per), missingCost: missing, lines: own.length };
}

/** General restaurant guideline: about 28-35% of the selling price is a normal food cost. */
export type FoodCostBand = "healthy" | "watch" | "high" | "unknown";
export const foodCostBand = (pct: number | null): FoodCostBand => (pct == null ? "unknown" : pct <= 30 ? "healthy" : pct <= 40 ? "watch" : "high");
