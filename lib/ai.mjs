// Simple recipe chat assistant: answers plain-text questions about the recipe catalog.
// Shared by the local server (server.mjs) and the Cloudflare Worker (worker.mjs).
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { RECIPES, STORES, ING, CUISINES } from "../js/data.js";
import { servingCost, info } from "../js/planner.js";

const DEFAULT_STORE = "carrefour";
const MEALS = { b: ["petit-déjeuner", "breakfast"], s: ["collation", "snack"], ld: ["déjeuner ou dîner", "lunch or dinner"] };
const CUISINE_LABEL = Object.fromEntries(CUISINES.map(([code, n]) => [code, { fr: n[0], en: n[1] }]));
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const nameOf = (r, lang) => (lang === "en" ? r.n[1] || r.n[0] : r.n[0] || r.n[1]);
const ingName = (id, lang) => {
  const n = ING[id]?.n;
  if (!n) return id;
  return lang === "en" ? n[1] || n[0] : n[0] || n[1];
};
const storeOf = (id) => STORES.find((s) => s.id === id) || STORES.find((s) => s.id === DEFAULT_STORE);
const dietOf = (r) => {
  const i = info(r);
  return i.vegan ? "vegan" : i.veg ? "vegetarian" : i.pesc ? "pescatarian" : "omnivore";
};
const stepsOf = (r, lang) => {
  const s = r.s || [];
  const fr = s[0];
  const en = s[1];
  const raw = lang === "en" ? en || fr : fr || en;
  return String(raw || "").split("|").map((x) => x.trim()).filter(Boolean);
};

function matchCuisine(r, wanted) {
  if (!wanted || wanted === "all" || wanted === "any") return true;
  const w = norm(wanted);
  if (r.cu === w) return true;
  const labels = CUISINE_LABEL[r.cu || "other"];
  if (!labels) return w === "other";
  return norm(labels.fr).includes(w) || norm(labels.en).includes(w);
}

const searchSchema = z.object({
  query: z.string().nullish().describe("Optional words to find in the recipe name or its ingredients, e.g. 'poulet' or 'pasta tomato'."),
  meal: z.enum(["any", "breakfast", "snack", "meal"]).nullish().describe("breakfast, snack, or meal (lunch or dinner). Default: any."),
  diet: z.enum(["none", "veg", "vegan", "pesc", "keto"]).nullish().describe("Diet filter: veg (vegetarian or vegan), vegan, pesc (no meat), keto (<= 15 g carbs per serving), none."),
  cuisine: z.string().nullish().describe("Cuisine code or name, e.g. 'it' or 'italian'; 'all' for no filter."),
  min_kcal: z.number().nullish().describe("Minimum calories per serving."),
  max_kcal: z.number().nullish().describe("Maximum calories per serving."),
  min_protein_g: z.number().nullish().describe("Minimum protein grams per serving."),
  max_cost_eur: z.number().nullish().describe("Maximum estimated cost per serving in euros."),
  max_time_min: z.number().nullish().describe("Maximum total time in minutes."),
  avoid: z.array(z.string()).nullish().describe("Foods or ingredients the person does not want, e.g. ['pork', 'mushrooms']."),
  exclude_ids: z.array(z.string()).nullish().describe("Recipe ids to skip (already suggested ones)."),
  sort: z.enum(["best", "protein_desc", "cost_asc", "kcal_asc", "time_asc", "protein_per_euro_desc"]).nullish().describe("Sort order. Default: best (most protein first)."),
  limit: z.number().nullish().describe("How many recipes to return, 1 to 10. Default: 6."),
});

const recipeSchema = z.object({ id: z.string().describe("Recipe id from search_recipes.") });

export function createTools({ store = DEFAULT_STORE, lang = "fr" } = {}) {
  const st = storeOf(store);
  const tools = {
    search_recipes: tool({
      description:
        "Search Prep Fiction's 2,067 recipes by calories, protein, cost per serving, time, meal, diet, cuisine or ingredients. Returns at most 10 short recipe cards (per serving estimates).",
      inputSchema: searchSchema,
      execute: async (args) => {
        const tokens = norm(args.query).split(/\s+/).filter((t) => t.length >= 2);
        const avoid = (args.avoid || []).map(norm).filter(Boolean);
        const excluded = new Set(args.exclude_ids || []);
        const mealMap = { breakfast: "b", snack: "s", meal: "ld" };
        const wantedMeal = mealMap[args.meal] || null;
        const rows = [];
        for (const r of RECIPES) {
          // Only suggest the 1,067 curated recipes (hand-made, world, open bank): the generated ones have odd mixes.
          if (r.id.startsWith("g-") || excluded.has(r.id)) continue;
          if (wantedMeal && r.m !== wantedMeal) continue;
          if (args.diet && args.diet !== "none" && !info(r)[args.diet === "veg" ? "veg" : args.diet === "pesc" ? "pesc" : args.diet]) continue;
          if (!matchCuisine(r, args.cuisine)) continue;
          const kcal = r.k[0], prot = r.k[1];
          if (Number.isFinite(args.min_kcal) && kcal < args.min_kcal) continue;
          if (Number.isFinite(args.max_kcal) && kcal > args.max_kcal) continue;
          if (Number.isFinite(args.min_protein_g) && prot < args.min_protein_g) continue;
          if (Number.isFinite(args.max_time_min) && r.t > args.max_time_min) continue;
          const cost = servingCost(r, st.idx);
          if (Number.isFinite(args.max_cost_eur) && cost > args.max_cost_eur) continue;
          const hayName = norm(r.n.join(" "));
          const hayIng = norm(r.i.map(([id]) => ING[id]?.n.join(" ") || "").join(" "));
          if (tokens.some((t) => !hayName.includes(t) && !hayIng.includes(t))) continue;
          if (avoid.some((t) => hayName.includes(t) || hayIng.includes(t))) continue;
          rows.push({ r, cost });
        }
        const sorters = {
          best: (a, b) => b.r.k[1] - a.r.k[1] || a.cost - b.cost,
          protein_desc: (a, b) => b.r.k[1] - a.r.k[1],
          cost_asc: (a, b) => a.cost - b.cost,
          kcal_asc: (a, b) => a.r.k[0] - b.r.k[0],
          time_asc: (a, b) => a.r.t - b.r.t,
          protein_per_euro_desc: (a, b) => b.r.k[1] / Math.max(b.cost, 0.01) - a.r.k[1] / Math.max(a.cost, 0.01),
        };
        rows.sort(sorters[args.sort || "best"] || sorters.best);
        const limit = Math.min(10, Math.max(1, Math.trunc(Number(args.limit) || 6)));
        return {
          store: st.name,
          currency: "EUR",
          total_matches: rows.length,
          truncated: rows.length > limit,
          note: "All nutrition and cost values are estimates per serving. cost_eur is an estimate at this store.",
          recipes: rows.slice(0, limit).map(({ r, cost }) => ({
            id: r.id,
            name: nameOf(r, lang),
            name_en: nameOf(r, "en"),
            meal: MEALS[r.m]?.[lang === "en" ? 1 : 0] || r.m,
            cuisine: CUISINE_LABEL[r.cu]?.[lang === "en" ? "en" : "fr"] || "other",
            time_min: r.t,
            difficulty: r.fd,
            kcal: r.k[0],
            protein_g: r.k[1],
            carbs_g: r.k[2],
            fat_g: r.k[3],
            cost_eur: round(cost, 2),
            protein_per_euro: round(r.k[1] / Math.max(cost, 0.01), 1),
            diet: dietOf(r),
            main_ingredients: r.i.slice(0, 6).map(([id]) => ingName(id, lang)),
          })),
        };
      },
    }),

    get_recipe: tool({
      description: "Get one recipe in full: per-serving nutrition, cost estimate, ingredient list with quantities, and steps.",
      inputSchema: recipeSchema,
      execute: async ({ id }) => {
        const r = RECIPES.find((x) => x.id === id);
        if (!r) return { error: "Recipe not found." };
        const steps = stepsOf(r, lang).slice(0, 14).map((s) => s.slice(0, 260));
        return {
          id: r.id,
          name: nameOf(r, lang),
          name_en: nameOf(r, "en"),
          meal: MEALS[r.m]?.[lang === "en" ? 1 : 0] || r.m,
          cuisine: CUISINE_LABEL[r.cu]?.[lang === "en" ? "en" : "fr"] || "other",
          time_min: r.t,
          difficulty: r.fd,
          store: st.name,
          per_serving: { kcal: r.k[0], protein_g: r.k[1], carbs_g: r.k[2], fat_g: r.k[3], cost_eur: round(servingCost(r, st.idx), 2) },
          ingredients: r.i.map(([id, qty]) => ({ name: ingName(id, lang), quantity: qty, unit: ING[id]?.u || "g" })),
          steps,
          steps_truncated: stepsOf(r, lang).length > steps.length,
          note: "Estimates per serving.",
        };
      },
    }),

    compare_stores: tool({
      description: "Compare the 15 stores by price index (1 = Carrefour reference; lower means cheaper estimates) and average recipe cost per serving.",
      inputSchema: z.object({}),
      execute: async () => ({
        currency: "EUR",
        note: "Price index is an estimate, not live prices.",
        stores: [...STORES]
          .sort((a, b) => a.idx - b.idx)
          .map((s) => ({
            name: s.name,
            price_index: s.idx,
            avg_recipe_cost_eur: round(RECIPES.reduce((sum, r) => sum + servingCost(r, s.idx), 0) / RECIPES.length, 2),
          })),
      }),
    }),
  };
  return tools;
}

export const SYSTEM_PROMPT = [
  "You are the cooking assistant inside Prep Fiction, a French meal-prep app with 2,067 recipes.",
  "Reply in the same language as the user's latest message. Default to French. In French, address the user with 'tu' (informal), like the rest of the app.",
  "Before answering about recipes, always call search_recipes with sensible filters taken from what the user asked (calories, protein, cost, time, meal, diet, cuisine, foods to avoid). If the user asks for details, ingredients or steps, call get_recipe. Use compare_stores only when the user asks which store is cheapest.",
  "Only suggest recipes returned by the tools. Never invent a dish, a number, a price or a nutrition value.",
  "Write for a phone screen: short plain text, no tables, no headings, no long lists.",
  "Give at most 3 recipes. For each one: the name in bold (**Recipe name**), then one short line with calories, protein, estimated cost per serving and time (example: 480 kcal · 32 g protéines · 1,40 € · 20 min), then one short sentence explaining why it fits the request.",
  "End with one short question or suggestion to go further (for example offer the recipe steps or a variant).",
  "If no recipe matches, say it simply and suggest which criterion to relax, then search again with fewer filters.",
  "Prices are estimates in euros per serving at the user's store; nutrition values are estimates per serving. Say so briefly if you give numbers.",
  "The user cannot see your searches or tool results, so answer as if you already knew the recipes.",
].join("\n");

export function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 3000) }));
}

export function createChat(env, { messages, store, lang, signal }) {
  const gateway = createOpenAI({ apiKey: env.THESYS_API_KEY, baseURL: "https://api.thesys.dev/v1" });
  const model = env.PF_AI_MODEL || env.OPENUI_MODEL || "google/gemini-4-hydrogen-free";
  return streamText({
    model: gateway.chat(model),
    system: SYSTEM_PROMPT,
    messages: cleanMessages(messages),
    tools: createTools({ store, lang: lang === "en" ? "en" : "fr" }),
    stopWhen: stepCountIs(5),
    abortSignal: signal,
    onError: ({ error }) => console.error("[ai stream]", error),
  });
}
