// Data tools for OpenUI Dashboards. They read the app's static recipe catalog.
import { z } from "zod";
import { RECIPES, STORES, ING, CUISINES, AISLES } from "../js/data.js";
import { servingCost, info } from "../js/planner.js";

const DEFAULT_STORE = "carrefour";
const storeIndex = (id) => (STORES.find((s) => s.id === id) || STORES.find((s) => s.id === DEFAULT_STORE)).idx;
const storeId = (value) => (typeof value === "string" && STORES.some((s) => s.id === value) ? value : DEFAULT_STORE);
const cuisineLabel = Object.fromEntries(CUISINES.map(([id, n]) => [id, n[1] || n[0]]));
const MEAL_LABEL = { b: "breakfast", s: "snack", ld: "lunch_or_dinner" };
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const mean = (list, f) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : 0);
const matchesDiet = (r, diet) => {
  if (!diet || diet === "none") return true;
  const i = info(r);
  return Boolean(i[diet]);
};

const filters = {
  store: z.string().nullish().describe(`Store id. One of: ${STORES.map((s) => s.id).join(", ")}. Default: ${DEFAULT_STORE}.`),
  meal: z.enum(["b", "s", "ld", "all", ""]).nullish().describe("Meal type: b (breakfast), s (snack), ld (lunch or dinner), or all. Default: all."),
  cuisine: z.string().nullish().describe(`Cuisine code: ${Object.keys(cuisineLabel).filter(Boolean).join(", ")}, or other (no cuisine set), or all. Default: all.`),
  diet: z.enum(["none", "veg", "vegan", "pesc", "keto", ""]).nullish().describe("Diet filter: veg (vegetarian or vegan), vegan, pesc (no meat), keto (<= 15 g carbs per serving), none, or empty for all. Default: none."),
  max_time: z.number().nullish().describe("Maximum total time in minutes, or empty for no limit."),
};

function filtered(args) {
  const m = args.meal && args.meal !== "all" ? args.meal : null;
  const cu = args.cuisine && args.cuisine !== "all" ? args.cuisine : null;
  const maxT = Number.isFinite(+args.max_time) && args.max_time !== null && args.max_time !== "" ? +args.max_time : null;
  return RECIPES.filter((r) => {
    if (m && r.m !== m) return false;
    if (cu && (r.cu || "other") !== cu) return false;
    if (args.diet && args.diet !== "none" && !matchesDiet(r, args.diet)) return false;
    if (maxT !== null && r.t > maxT) return false;
    return true;
  });
}

const statsSchema = z.object({
  group_by: z.enum(["meal", "cuisine"]).nullish().describe("Group results by meal type or by cuisine code. Default: meal."),
  ...filters,
});

const catalogSchema = z.object({
  ...filters,
  limit: z.number().nullish().describe("Maximum rows to return, 1 to 300. Default: 50."),
  sort: z.enum(["cost_asc", "protein_per_euro_desc", "kcal_asc", "time_asc"]).nullish().describe("Sort order. Default: cost_asc."),
});

const storesSchema = z.object({});

const ingredientsSchema = z.object({
  store: filters.store,
  aisle: z.string().nullish().describe(`Aisle id, one of: ${AISLES.map((a) => a[0]).join(", ")}. Empty or null for all.`),
  limit: z.number().nullish().describe("Maximum rows to return, 1 to 100. Default: 25."),
});

export const dataTools = {
  get_recipe_stats: {
    description:
      "Recipe counts and average nutrition, cost in euros per serving, and protein per euro, grouped by meal type or by cuisine. Filters: meal, cuisine, diet, max_time, store. Averages are over the filtered recipes.",
    parameters: z.toJSONSchema(statsSchema),
    output: {
      group_by: "meal",
      store: "carrefour",
      currency: "EUR",
      rows: [
        {
          group: "b",
          label: "breakfast",
          recipes: 312,
          avg_kcal: 385.4,
          avg_protein_g: 17.2,
          avg_carbs_g: 44.8,
          avg_fat_g: 14.1,
          avg_cost_eur: 1.32,
          avg_protein_per_euro: 13.8,
        },
      ],
    },
    execute: async (args) => {
      const a = statsSchema.parse(args);
      const store = storeId(a.store);
      const idx = storeIndex(store);
      const groupBy = a.group_by || "meal";
      const rows = filtered(a);
      const groups = new Map();
      for (const r of rows) {
        const key = groupBy === "meal" ? r.m : r.cu || "other";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      const out = [...groups.entries()].map(([key, list]) => {
        const costs = list.map((r) => servingCost(r, idx));
        const avgProtein = mean(list, (r) => r.k[1]);
        const avgCost = mean(list, (r) => servingCost(r, idx));
        return {
          group: key,
          label: groupBy === "meal" ? MEAL_LABEL[key] || key : cuisineLabel[key] || key,
          recipes: list.length,
          avg_kcal: round(mean(list, (r) => r.k[0]), 1),
          avg_protein_g: round(avgProtein, 1),
          avg_carbs_g: round(mean(list, (r) => r.k[2]), 1),
          avg_fat_g: round(mean(list, (r) => r.k[3]), 1),
          avg_cost_eur: round(avgCost, 2),
          avg_protein_per_euro: round(avgCost > 0 ? avgProtein / avgCost : 0, 2),
        };
      });
      out.sort((x, y) => y.recipes - x.recipes);
      return { group_by: groupBy, store, currency: "EUR", rows: out };
    },
  },

  get_recipe_catalog: {
    description:
      "Individual recipes with meal type, cuisine, total time, nutrition per serving (kcal, protein, carbs, fat in grams), estimated cost in euros per serving at a store, protein per euro, and diet flags. Filters: meal, cuisine, diet, max_time, store. Use for rankings, tables and filters; results are capped by limit (default 50, max 300) and the result says if it was truncated. cost_eur is an estimate from average package prices times the store price index.",
    parameters: z.toJSONSchema(catalogSchema),
    output: {
      store: "carrefour",
      currency: "EUR",
      total: 2067,
      truncated: false,
      recipes: [
        {
          id: "oats",
          name: "Berry overnight oats",
          meal: "breakfast",
          cuisine: "other",
          time_min: 5,
          difficulty: 4,
          kcal: 420,
          protein_g: 20,
          carbs_g: 60,
          fat_g: 11,
          cost_eur: 1.24,
          protein_per_euro: 16.1,
          vegan: false,
          vegetarian: true,
          pescatarian: true,
          keto: false,
        },
      ],
    },
    execute: async (args) => {
      const a = catalogSchema.parse(args);
      const store = storeId(a.store);
      const idx = storeIndex(store);
      const limit = Math.min(300, Math.max(1, Math.trunc(Number(a.limit) || 50)));
      let rows = filtered(a).map((r) => {
        const cost = servingCost(r, idx);
        const i = info(r);
        return {
          id: r.id,
          name: r.n[1] || r.n[0],
          meal: MEAL_LABEL[r.m] || r.m,
          cuisine: r.cu || "other",
          time_min: r.t,
          difficulty: r.fd,
          kcal: r.k[0],
          protein_g: r.k[1],
          carbs_g: r.k[2],
          fat_g: r.k[3],
          cost_eur: round(cost, 2),
          protein_per_euro: round(cost > 0 ? r.k[1] / cost : 0, 2),
          vegan: i.vegan,
          vegetarian: i.veg,
          pescatarian: i.pesc,
          keto: i.keto,
        };
      });
      const sort = a.sort || "cost_asc";
      const cmp = {
        cost_asc: (x, y) => x.cost_eur - y.cost_eur,
        protein_per_euro_desc: (x, y) => y.protein_per_euro - x.protein_per_euro,
        kcal_asc: (x, y) => x.kcal - y.kcal,
        time_asc: (x, y) => x.time_min - y.time_min,
      }[sort];
      rows.sort(cmp);
      const total = rows.length;
      return { store, currency: "EUR", total, truncated: total > limit, recipes: rows.slice(0, limit) };
    },
  },

  get_store_prices: {
    description:
      "List of stores with their price index (1 = Carrefour reference; lower means cheaper estimates) and the average recipe cost in euros per serving at that store. No parameters.",
    parameters: z.toJSONSchema(storesSchema),
    output: {
      currency: "EUR",
      stores: [{ id: "leclerc", name: "E.Leclerc", price_index: 0.92, avg_recipe_cost_eur: 1.42 }],
    },
    execute: async () => {
      const stores = STORES.map((s) => ({
        id: s.id,
        name: s.name,
        price_index: s.idx,
        avg_recipe_cost_eur: round(mean(RECIPES, (r) => servingCost(r, s.idx)), 2),
      }));
      stores.sort((x, y) => x.price_index - y.price_index);
      return { currency: "EUR", stores };
    },
  },

  get_ingredient_costs: {
    description:
      "Ingredient purchase costs at a store: aisle, unit (g, ml or pc), package price in euros, package size, estimated cost per 100 g/ml in euros, number of recipes that use it, and average grams per serving across those recipes. Filters: store, aisle (veg, meat, fish, dairy, dry, etc.), limit (default 25, max 100).",
    parameters: z.toJSONSchema(ingredientsSchema),
    output: {
      store: "carrefour",
      currency: "EUR",
      total: 635,
      truncated: false,
      ingredients: [
        {
          id: "onion",
          name: "Onions",
          aisle: "veg",
          unit: "g",
          pack_price_eur: 1.79,
          pack_size: 1000,
          cost_per_100_eur: 0.18,
          recipes_using: 812,
          avg_grams_per_serving: 42.5,
        },
      ],
    },
    execute: async (args) => {
      const a = ingredientsSchema.parse(args);
      const store = storeId(a.store);
      const idx = storeIndex(store);
      const limit = Math.min(100, Math.max(1, Math.trunc(Number(a.limit) || 25)));
      const aisle = a.aisle || null;
      const use = new Map();
      for (const r of RECIPES) {
        for (const [id, qty] of r.i) {
          if (!ING[id]) continue;
          const cur = use.get(id) || { count: 0, grams: 0 };
          cur.count += 1;
          cur.grams += ING[id].u === "pc" ? qty * 100 : qty;
          use.set(id, cur);
        }
      }
      let rows = Object.entries(ING)
        .filter(([, ing]) => !aisle || ing.a === aisle)
        .map(([id, ing]) => {
          const u = use.get(id) || { count: 0, grams: 0 };
          return {
            id,
            name: ing.n[1] || ing.n[0],
            aisle: ing.a,
            unit: ing.u,
            pack_price_eur: round(ing.c * idx, 2),
            pack_size: ing.p,
            cost_per_100_eur: round((ing.c / ing.p) * idx * 100, 2),
            recipes_using: u.count,
            avg_grams_per_serving: u.count ? round(u.grams / u.count, 1) : 0,
          };
        });
      rows.sort((x, y) => y.recipes_using - x.recipes_using || x.name.localeCompare(y.name));
      const total = rows.length;
      return { store, currency: "EUR", total, truncated: total > limit, ingredients: rows.slice(0, limit) };
    },
  },
};
