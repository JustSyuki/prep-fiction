// OpenUI Cloud client and dashboard definition, shared by the local server and the Cloudflare Worker.
import { OpenUIClient } from "@openuidev/server";
import spec from "../generated/spec.json" with { type: "json" };
import { dataTools } from "./data.mjs";

export function createOpenUI(env = process.env) {
  const openui = new OpenUIClient({ apiKey: env.THESYS_API_KEY, appId: "prep-fiction" });

  const dashboards = openui.defineDashboard({
    library: spec,
    model: env.OPENUI_DASHBOARD_MODEL || "google/gemini-4-neon-free",
    reasoningEffort: "low",
    tools: dataTools,
    instructions: [
      "Prep Fiction is a meal-prep web app (French and English) with 2,067 recipes and a monthly planner limited to 1 to 3 grocery runs, each with its own budget.",
      "Dashboards are read by people planning monthly meal prep: households, budget-conscious cooks, nutrition-minded eaters.",
      "Recipe fields: meal is b (breakfast), s (snack) or ld (lunch or dinner); cuisine is a code: med, ind, mex, it, asian, fr, easteu, mideast, latam, eu, maghreb, nordic, silk, us, or other; time_min is total time; nutrition is per serving in kcal and grams (protein, carbs, fat).",
      "cost_eur is an estimated cost per serving in euros, from average package prices multiplied by the store price index (1 = Carrefour; a lower index means a cheaper store). protein_per_euro is grams of protein per euro.",
      'Show money in euros (EUR) and label money fields clearly, such as "€" with 2 decimals.',
      "All nutrition and price values are estimates. The app never requires changing store.",
    ].join("\n"),
  });

  return { openui, dashboards };
}
