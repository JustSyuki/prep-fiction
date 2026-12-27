// Le cerveau : choisit les recettes, cale les sessions de cuisine, calcule la liste et les économies.
import { ING, RECIPES, STORES } from './data.js';
import { NUTRI, PIECE } from './nutrition.js';

export const MEALS = ['b', 'l', 's', 'd'];
// Cache pour allowed() : clé = id de recette + profil
const ALLOWED_CACHE = new Map();
function allowedCached(r, a) {
  const key = r.id + '|' + JSON.stringify(a);
  let v = ALLOWED_CACHE.get(key);
  if (v === undefined) { v = allowed(r, a); ALLOWED_CACHE.set(key, v); }
  return v;
}
const SHARE = { b: 0.25, l: 0.35, s: 0.1, d: 0.3 };
const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));
// Pré-calcul des recettes par type de repas
const BY_MEAL = { b: [], l: [], s: [], d: [] };
for (const r of RECIPES) {
  if (r.m === 'b') BY_MEAL.b.push(r);
  else if (r.m === 's') BY_MEAL.s.push(r);
  else if (r.m === 'ld') { BY_MEAL.l.push(r); BY_MEAL.d.push(r); }
}

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = s => (parse(s).getDay() + 6) % 7; // 0 = lundi
export const people = a => Math.max(1, (a.who || []).length + (a.kids || 0) * 0.6);
// Un créneau peut couvrir un jour sur deux (step = 2) pour alterner deux recettes.
export const lastDay = s => s.from + (s.len - 1) * (s.step || 1);
export const covers = (s, d) => d >= s.from && d <= lastDay(s) && (d - s.from) % (s.step || 1) === 0;
export const storeIdx = id => (STORES.find(s => s.id === id) || { idx: 1 }).idx;
export const unitCost = (id, idx) => (ING[id].c / ING[id].p) * idx;
// Quantité en grammes (ou ml) : les produits vendus à la pièce utilisent leur poids moyen.
export const ingGrams = (id, qty) => qty * (ING[id].u === 'pc' ? (PIECE[id] ?? 100) : 1);
// Valeurs nutritionnelles d'une quantité d'un ingrédient : [kcal, protéines, glucides, lipides].
export function ingMacro(id, qty) {
  const n = NUTRI[id] || [0, 0, 0, 0], g = ingGrams(id, qty) / 100;
  return [n[0] * g, n[1] * g, n[2] * g, n[3] * g];
}
// Somme des valeurs nutritionnelles d'une liste [[id, quantité], ...].
export function itemsMacro(items) {
  const out = [0, 0, 0, 0];
  for (const [id, q] of items) {
    if (!ING[id] || !(q > 0)) continue;
    const m = ingMacro(id, q);
    for (let i = 0; i < 4; i++) out[i] += m[i];
  }
  return out;
}
// Prix de la quantité consommée d'un ingrédient (pas du paquet entier).
export const ingCost = (id, qty, idx = 1) => qty * unitCost(id, idx);
export function itemsCost(items, idx = 1) {
  let s = 0;
  for (const [id, q] of items) if (ING[id] && q > 0) s += ingCost(id, q, idx);
  return s;
}
const COST = new Map();
export const servingCost = (r, idx, scale = 1) => {
  const key = r.id + '|' + idx;
  let c = COST.get(key);
  if (c === undefined) { c = r.i.reduce((s, [id, q]) => s + q * unitCost(id, idx), 0); COST.set(key, c); }
  return c * scale;
};
export const fitsMeal = (r, m) => r.m === m || (r.m === 'ld' && (m === 'l' || m === 'd'));
const vibesOf = r => (r.t <= 20 ? [...r.v, 'quick'] : r.v);

// Deux créneaux du même repas se touchent-ils (jours voisins) ?
const adjacentTo = (x, s) => {
  if (x.meal !== s.meal) return false;
  const a0 = s.from, a1 = lastDay(s), b0 = x.from, b1 = lastDay(x);
  if (a1 < b0 - 1 || b1 < a0 - 1) return false;
  for (let d = a0; d <= a1; d++) if (covers(s, d)) {
    if (covers(x, d - 1) || covers(x, d + 1)) return true;
  }
  return false;
};
const adjBad = (ctx, s, rid) => {
  const mine = { meal: s.meal, from: s.from, len: s.len, step: s.step, r: rid };
  return (ctx.mealSlots[s.meal] || []).some(x => x.r === rid && adjacentTo(x, mine));
};
// Deux créneaux de repas différents (déjeuner / dîner) ne servent jamais le même plat le même jour.
const overlaps = (x, s) => {
  if (x.meal === s.meal) return false;
  const a0 = s.from, a1 = lastDay(s), b0 = x.from, b1 = lastDay(x);
  if (a1 < b0 || b1 < a0) return false;
  for (let d = a0; d <= a1; d++) if (covers(s, d) && covers(x, d)) return true;
  return false;
};
const sameDayUsed = (ctx, s, rid) => Object.values(ctx.mealSlots).some(list => list.some(x => x.r === rid && overlaps(x, s)));

export function info(r) {
  let f = INFO.get(r);
  if (f) return f;
  const kinds = r.i.map(([id]) => ING[id].k);
  f = {
    vegan: kinds.every(k => !k),
    veg: kinds.every(k => k !== 'meat' && k !== 'fish'),
    pesc: kinds.every(k => k !== 'meat'),
    keto: r.k[2] <= 15,
    al: new Set(r.i.flatMap(([id]) => ING[id].al || [])),
  };
  INFO.set(r, f);
  return f;
}
const INFO = new Map();

export function allowed(r, a) {
  if (a.nope && a.nope.includes(r.id)) return false;
  const f = info(r);
  if (a.diet && a.diet !== 'none' && !f[a.diet]) return false;
  if ((a.allergies || []).some(x => f.al.has(x))) return false;
  if (r.i.some(([id]) => (a.dislikes || []).includes(id))) return false;
  return (r.ap || []).every(need => need.split('|').some(x => (a.kit || []).includes(x)));
}

// Un profil de mangeur a son objectif (kcal, protéines) ; 0 calorie = pas d'objectif affiché.
// Sans objectif, le planificateur vise quand même un repère adulte (2 000 kcal, 80 g de protéines,
// au prorata des repas choisis) : sinon le moins cher gagne et le plan finit en crêpes à 1 400 kcal.
const eatersOf = a => (a.who || []).map(id => [id, a.eaters?.[id]]).filter(([, e]) => e);
const REF = { kcal: 2000, p: 80 };
function targetOf(e, a) {
  if (!e) return null;
  if (e.kcal > 0) return { on: true, kcal: e.kcal, p: e.p || 0 };
  const share = (a.meals || []).reduce((s, m) => s + (SHARE[m] || 0), 0) || 1;
  return { on: true, soft: true, kcal: Math.round(REF.kcal * share), p: Math.round(REF.p * share) };
}
const targetsOf = a => eatersOf(a).map(([, e]) => targetOf(e, a)).filter(Boolean);

// Objectif du repas pour un objectif donné : part des calories et des protéines de la journée.
function mealTarget(a, meal, target) {
  if (!target || !(target.kcal > 0)) return null;
  const k = SHARE[meal] / a.meals.reduce((s, m) => s + SHARE[m], 0);
  return { kcal: target.kcal * k, p: (target.p || 0) * k };
}

function scaleFor(r, meal, a, target) {
  const want = mealTarget(a, meal, target);
  if (!want) return 1;
  // La portion suit les calories du repas, dans la limite de 0,5 à 2,5 portions
  // (un plat léger peut doubler, un plat très dense peut être réduit).
  return Math.round(Math.min(2.5, Math.max(0.5, want.kcal / r.k[0])) * 20) / 20;
}

export const scalesFor = (r, meal, a) =>
  Object.fromEntries(eatersOf(a).map(([id, e]) => [id, scaleFor(r, meal, a, targetOf(e, a))]));

// Quantité totale pour un jour de ce créneau : somme des portions des mangeurs + 0,6 par enfant.
export const slotPortion = (s, a) => {
  const base = s.scales ? Object.values(s.scales).reduce((x, v) => x + v, 0) : (s.scale ?? 1) * Math.max(1, (a.who || []).length);
  return base + 0.6 * (a.kids || 0);
};

function kcalOk(r, meal, a, target) {
  const want = mealTarget(a, meal, target);
  if (!want) return true;
  return Math.abs(r.k[0] * scaleFor(r, meal, a, target) - want.kcal) <= want.kcal * 0.08;
}

// Écart à l'objectif : les calories d'abord, les protéines en bonus (le surplus d'un repas compense le manque d'un autre).
function macroFit(r, meal, a, target) {
  const want = mealTarget(a, meal, target);
  if (!want) return 0;
  const sc = scaleFor(r, meal, a, target), k = r.k[0] * sc, p = r.k[1] * sc;
  const kErr = Math.min(1, Math.abs(k - want.kcal) / want.kcal);
  const pRatio = want.p > 0 ? p / want.p : 0;
  return -(kErr * 40) - Math.max(0, 1 - pRatio) * 30 + Math.min(1, pRatio) * 20;
}

function macroOk(r, meal, a) {
  return targetsOf(a).every(t => {
    const want = mealTarget(a, meal, t);
    return kcalOk(r, meal, a, t) && (want.p <= 0 || r.k[1] * scaleFor(r, meal, a, t) >= want.p * 0.8);
  });
}

// Découpe la course en "chunks" : un repas, un jour de cuisine, une plage de jours mangée.
export function chunks(a, start) {
  const n = a.days;
  const cook = [0]; // le jour des courses compte comme jour de cuisine
  for (let i = 1; i < n; i++) {
    if (a.prep ? a.cookDays.includes(weekday(addDays(start, i))) : i % 2 === 0) cook.push(i);
  }
  const out = [];
  cook.forEach((c, k) => {
    const end = (cook[k + 1] ?? n) - 1;
    const len = end - c + 1;
    for (const meal of MEALS.filter(m => a.meals.includes(m))) {
      if (!a.prep || len === 1) {
        // sans meal prep : restes du lendemain ; bloc d'un jour : une seule recette
        const size = Math.ceil(len / Math.ceil(len / 2));
        for (let f = c; f <= end; f += size) out.push({ meal, cook: c, from: f, len: Math.min(size, end - f + 1), step: 1 });
      } else {
        // meal prep : 2 à 4 recettes en alternance dans le bloc (4 dès qu'un bloc dure 4 jours ou plus),
        // jamais deux jours de suite la même et jamais la même toute la semaine
        const k = len === 4 || len >= 8 ? 4 : Math.min(3, len);
        for (let j = 0; j < k; j++) {
          const n = Math.ceil((len - j) / k);
          if (n > 0) out.push({ meal, cook: c, from: c + j, len: n, step: k });
        }
      }
    }
  });
  return out;
}

function note(ctx, s, r) {
  ctx.used[r.id] = (ctx.used[r.id] || 0) + 1;
  (ctx.usedMeal[s.meal] ||= {})[r.id] = ((ctx.usedMeal[s.meal] ||= {})[r.id] || 0) + 1;
  r.i.forEach(([id]) => ctx.bought.add(id));
  ctx.last[s.meal] = r.id;
  (ctx.block[s.cook] ||= []).push(r.id);
  (ctx.mealSlots[s.meal] ||= []).push({ ...s, r: r.id });
}

function ctxOf(slots, pantry) {
  const ctx = { used: {}, usedMeal: {}, bought: new Set(), pantry, last: {}, block: {}, mealSlots: {} };
  slots.forEach(s => note(ctx, s, R[s.r]));
  return ctx;
}

function pick(s, a, ctx, exclude = []) {
  const idx = storeIdx(a.store);
  const keep = lastDay(s) - s.cook;
  const pool = BY_MEAL[s.meal].filter(r => allowedCached(r, a) && !exclude.includes(r.id));
  if (!pool.length) return null;
  const mealUse = ctx.usedMeal[s.meal] || {};
  const notLast = pool.filter(r => r.id !== ctx.last[s.meal]); // pas deux jours de suite la même
  const base = notLast.length ? notLast : pool;
  const fresh = base.filter(r => r.fd >= keep);
  let list = fresh.length ? fresh : base;
  const targets = targetsOf(a);
  if (targets.length && !ctx.budgetMode) {
    // exigeant : ne garder que les recettes qui tiennent les calories du repas, quitte à congeler
    const kOk = r => targets.every(t => kcalOk(r, s.meal, a, t));
    const fit = list.filter(kOk);
    if (fit.length) list = fit;
    else {
      const fitAll = base.filter(kOk);
      if (fitAll.length) list = fitAll;
    }
  }
  // jamais la même recette deux jours de suite pour ce repas (même après un ajustement)
  const noAdj = list.filter(r => !adjBad(ctx, s, r.id));
  if (noAdj.length) list = noAdj;
  // jamais le même plat au déjeuner et au dîner le même jour
  const noDay = list.filter(r => !sameDayUsed(ctx, s, r.id));
  if (noDay.length) list = noDay;
  // essai « budget » : ne garder que les recettes sous un plafond par portion
  if (ctx.cap) {
    const cheap = list.filter(r => servingCost(r, idx) <= ctx.cap);
    if (cheap.length) list = cheap;
  }
  const score = r => {
    let v = (a.vibes || []).filter(x => vibesOf(r).includes(x)).length * 3;
    if ((a.cuisines || []).includes(r.cu)) v += 3;
    v += r.i.filter(([id]) => ctx.bought.has(id)).length * 1.2; // ingrédients partagés = moins de paquets
    v += r.i.filter(([id]) => (ctx.pantry[id] || 0) > 0).length * 2; // utilise le placard
    v -= servingCost(r, idx) * (ctx.costW ?? (a.budget ? 2.6 : 1.2));
    v -= (ctx.used[r.id] || 0) * 6;
    v -= (mealUse[r.id] || 0) * 4;
    if (ctx.last[s.meal] === r.id) v -= 8;
    if (sameDayUsed(ctx, s, r.id)) v -= 12;
    if ((ctx.block[s.cook] || []).includes(r.id)) v -= 6;
    if (a.budget) {
      // un produit pas encore acheté = un paquet entier à payer
      let packs = 0;
      for (const [id] of r.i) if (!ctx.bought.has(id) && !((ctx.pantry[id] || 0) > 0)) packs += ING[id].c;
      v -= packs * idx * (ctx.packW ?? 0.9);
    }
    if (targets.length) v += targets.reduce((x, t) => x + macroFit(r, s.meal, a, t), 0) / targets.length * 4; // calories et protéines : prioritaire
    if (ctx.budgetMode) v += (r.k[1] / Math.max(0.1, servingCost(r, idx))) * 2.2; // budget serré : protéines par euro
    // ce que l'appli a appris de toi
    if (a.love && a.love.includes(r.id)) v += 5;
    if (a.loveCu && r.cu) v += Math.min(3, a.loveCu[r.cu] || 0);
    if (a.recent && a.recent.includes(r.id)) v -= 3;
    // envie de voyager : 0 classique, 1 curieux, 2 tour du monde
    const ex = a.explore ?? 1;
    v -= r.i.filter(([id]) => ING[id].a === 'world').length * [3, 1.2, 0.4][ex];
    if (r.c && ex === 2) v += 2.5;
    if (r.c && ex === 0 && !['fr', 'it', 'med', 'eu'].includes(r.cu)) v -= 4;
    return v;
  };
  const ranked = list.map(r => [score(r), r]).sort((x, y) => y[0] - x[0]);
  const chosen = ranked[0][1];
  s.freeze = chosen.fd < keep;
  return chosen;
}

const targetsStillOk = (slots, a) => targetStats(slots, a).every(x => x.ok);
// Écart total aux objectifs : somme des manques par jour et par mangeur (0 = tout est tenu).
function targetMiss(slots, a) {
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e, a)]).filter(([, t]) => t);
  if (!tracked.length) return 0;
  let v = 0;
  for (let d = 0; d < a.days; d++) for (const [id, t] of tracked) {
    let k = 0, p = 0;
    for (const s of slots) if (covers(s, d)) {
      const sc = s.scales?.[id] ?? s.scale ?? 1;
      k += R[s.r].k[0] * sc; p += R[s.r].k[1] * sc;
    }
    if (t.p > 0) v += Math.max(0, t.p - p) / t.p;
    v += Math.max(0, Math.abs(k - t.kcal) - t.kcal * 0.05) / t.kcal;
  }
  return v;
}

// Vérifie chaque jour (pas seulement la moyenne) : calories à ±5 %, protéines à 98 %.
function dailyOk(slots, a) {
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e, a)]).filter(([, t]) => t);
  if (!tracked.length) return true;
  for (let d = 0; d < a.days; d++) for (const [id, t] of tracked) {
    let k = 0, p = 0;
    for (const s of slots) if (covers(s, d)) {
      const r = R[s.r], sc = s.scales?.[id] ?? s.scale ?? 1;
      k += r.k[0] * sc; p += r.k[1] * sc;
    }
    if (Math.abs(k - t.kcal) > t.kcal * 0.05) return false;
    if (t.p > 0 && p < t.p * 0.98 - 0.001) return false;
  }
  return true;
}

export function buildPlan(a, start, pantry = {}) {
  const list = chunks(a, start);
  const hasTargets = targetsOf(a).length > 0;
  const attempt = (cap, opts = {}) => {
    const ctx = ctxOf([], pantry);
    ctx.cap = cap || 0;
    ctx.costW = opts.costW;
    ctx.packW = opts.packW;
    ctx.budgetMode = !!opts.budgetMode;
    const slots = [];
    const missing = new Set();
    for (const c of list) {
      const r = pick(c, a, ctx);
      if (!r) { missing.add(c.meal); continue; }
      note(ctx, c, r);
      slots.push({ ...c, r: r.id, scales: scalesFor(r, c.meal, a) });
    }
    if (hasTargets && !opts.budgetMode) enforceTargets(slots, a, cap);
    fitBudget(slots, a, pantry, { cap, budgetMode: !!opts.budgetMode });
    ensureVariety(slots, a, pantry);
    const L = shopping(slots, a, pantry);
    return { slots, missing: [...missing], total: L.total, okT: targetsStillOk(slots, a) && dailyOk(slots, a), miss: targetMiss(slots, a) };
  };
  let best = attempt(0);
  if (!a.budget || best.total <= a.budget + 0.005) return { slots: best.slots, missing: best.missing };
  // Encore au-dessus du budget : essayer un départ plus économe, puis des plafonds par portion.
  const servings = Math.max(1, a.days * MEALS.filter(m => a.meals.includes(m)).length * people(a));
  const per = a.budget / servings;
  const tries = [[0, { costW: 8, packW: 2 }], [0, { budgetMode: true, costW: 0.8, packW: 0.4 }], [0, { costW: 0.3, packW: 0.1 }], [0, { budgetMode: true, costW: 0.3, packW: 0.1 }], ...([0.8, 0.5, 0.3].map(f => [per * f, {}]))];
  // Score unique : le coût, une grosse pénalité au-dessus du budget, et la valeur des objectifs manqués.
  // Un plan à 100 € avec un peu moins de protéines passe avant un plan à 318 € parfait.
  const score = x => x.total + OW * Math.max(0, x.total - a.budget) + VW * x.miss;
  for (const [cap, opts] of tries) {
    const alt = attempt(cap, opts);
    if (score(alt) < score(best) - 0.005) best = alt;
    if (best.total <= a.budget + 0.005 && best.okT && best.miss < 1e-9) break;
  }
  return { slots: best.slots, missing: best.missing };
}

// Poids du budget et des objectifs dans le choix final : 1 € au-dessus du budget coûte 3,
// et un écart d'objectif (fraction manquée par jour et par mangeur) coûte VW.
const OW = 5, VW = 50;

// Objectif strict : si un jour manque de protéines, remplace un plat par une recette plus dense
// qui garde les calories du jour dans la cible (pour chaque mangeur). Le budget passe après.
function enforceTargets(slots, a, cap = 0) {
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e, a)]).filter(([, t]) => t);
  const guarded = tracked.filter(([, t]) => t.p > 0);
  if (!guarded.length) return;
  const idx = storeIdx(a.store);
  const scOf = (s, id) => s.scales?.[id] ?? s.scale ?? 1;
  const days = Array.from({ length: a.days }, () => Object.fromEntries(tracked.map(([id]) => [id, { k: 0, p: 0 }])));
  const grid = {};
  slots.forEach(s => {
    const r = R[s.r];
    for (let d = 0; d < a.days; d++) if (covers(s, d)) {
      grid[s.meal + d] = s.r;
      for (const [id] of tracked) { const sc = scOf(s, id); days[d][id].k += r.k[0] * sc; days[d][id].p += r.k[1] * sc; }
    }
  });
  const pools = slots.map(s => {
    const keep = lastDay(s) - s.cook;
    let all = BY_MEAL[s.meal].filter(r => allowedCached(r, a) && (s.freeze || r.fd >= keep) && tracked.every(([, t]) => kcalOk(r, s.meal, a, t)));
    if (cap) {
      const cheap = all.filter(r => servingCost(r, idx) <= cap);
      if (cheap.length) all = cheap;
    }
    const cost = r => servingCost(r, idx);
    const cheap50 = [...all].sort((x, y) => cost(x) - cost(y)).slice(0, 10);
    const dense45 = [...all].sort((x, y) => (y.k[1] / Math.max(0.3, cost(y))) - (x.k[1] / Math.max(0.3, cost(x)))).slice(0, 5);
    // macro-first : recettes dont les calories sont proches de l'objectif du repas
    const macro30 = [...all].sort((x, y) => {
      const want = mealTarget(a, s.meal, tracked[0]?.[1]);
      const xErr = want ? Math.abs(x.k[0] - want.kcal) / want.kcal : 0;
      const yErr = want ? Math.abs(y.k[0] - want.kcal) / want.kcal : 0;
      return xErr - yErr;
    }).slice(0, 5);
    return [...new Map([...cheap50, ...dense45, ...macro30].map(r => [r.id, r])).values()];
  });
  for (let iter = 0; iter < 10; iter++) {
    let worst = null, low = 1;
    for (let d = 0; d < a.days; d++) for (const [id, t] of guarded) {
      const m = days[d][id];
      if (m.p / t.p < low) { low = m.p / t.p; worst = { d, id, t }; }
    }
    if (!worst) return;
    let best = null;
    const used = {};
    Object.values(grid).forEach(id => { used[id] = (used[id] || 0) + 1; });
    slots.forEach((s, i) => {
      if (!covers(s, worst.d)) return;
      const cur = R[s.r];
      for (const r of pools[i]) {
        if (r.id === s.r) continue;
        const scales = scalesFor(r, s.meal, a), dk = {}, dp = {};
        for (const [id] of tracked) {
          const oldSc = scOf(s, id), newSc = scales[id] ?? 1;
          dk[id] = r.k[0] * newSc - cur.k[0] * oldSc;
          dp[id] = r.k[1] * newSc - cur.k[1] * oldSc;
        }
        if ((dp[worst.id] || 0) <= 0.05) continue; // uniquement plus de protéines pour le mangeur visé
        let ok = true;
        for (const [id, t] of tracked) {
          for (let d = 0; d < a.days && ok; d++) {
            if (!covers(s, d)) continue;
            const before = days[d][id].p, after = before + (dp[id] || 0);
            if (t.p > 0 && after < Math.min(before, t.p * 0.985) - 1e-6) ok = false;
            if (Math.abs(days[d][id].k + (dk[id] || 0) - t.kcal) > t.kcal * 0.05) ok = false;
            if (grid[s.meal + (d - 1)] === r.id || grid[s.meal + (d + 1)] === r.id) ok = false;
            if (a.meals.some(m => m !== s.meal && grid[m + d] === r.id)) ok = false;
          }
          if (!ok) break;
        }
        if (!ok) continue;
        const pct = Math.min(100, (days[worst.d][worst.id].p + dp[worst.id]) / worst.t.p * 100);
        // atteindre l'objectif d'abord, éviter de resservir la même recette, puis le moins cher
        const val = pct * 2 - servingCost(r, idx) * (a.budget ? 2 : 1) - (used[r.id] || 0) * 4;
        if (!best || val > best.val) best = { i, r, scales, dk, dp, val };
      }
    });
    if (!best) return;
    const s = slots[best.i];
    s.r = best.r.id; s.scales = best.scales;
    s.freeze = best.r.fd < lastDay(s) - s.cook;
    for (let d = 0; d < a.days; d++) if (covers(s, d)) {
      grid[s.meal + d] = best.r.id;
      for (const [id] of tracked) { days[d][id].k += best.dk[id] || 0; days[d][id].p += best.dp[id] || 0; }
    }
  }
}

// Tant que la liste dépasse le budget : échange des recettes en gardant les objectifs des mangeurs,
// la fraîcheur et la variété (pas deux jours de suite la même, deux fois au plus).
// Le coût exact (paquets compris) guide la recherche ; les petits écarts aux objectifs sont tolérés
// pendant la recherche avec une pénalité, pour pouvoir changer plusieurs recettes d'affilée.
function fitBudget(slots, a, pantry, opts = {}) {
  if (!a.budget) return;
  const idx = storeIdx(a.store);
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e, a)]).filter(([, t]) => t);
  const hasT = tracked.length > 0;
  const LIMK = 0.049, LIMP = 0.981, SOFT = 0.08;
  const need = {};
  const addNeed = (s, sign) => {
    const r = R[s.r], mult = s.len * slotPortion(s, a);
    for (const [id, q] of r.i) need[id] = (need[id] || 0) + sign * q * mult;
  };
  slots.forEach(s => addNeed(s, 1));
  const priceOf = (id, n) => {
    const g = ING[id], rest = n - Math.min(pantry[id] || 0, n);
    return rest > 1e-6 ? Math.ceil(rest / g.p - 1e-6) * g.c * idx : 0;
  };
  const total = () => Object.entries(need).reduce((t, [id, n]) => t + priceOf(id, n), 0);
  const frac = () => Object.entries(need).reduce((t, [id, n]) => t + n * unitCost(id, idx), 0);
  let cur = total(), curFrac = frac();
  if (cur <= a.budget) return;
  const scOf = (s, id) => s.scales?.[id] ?? s.scale ?? 1;
  const days = Array.from({ length: a.days }, () => Object.fromEntries(tracked.map(([id]) => [id, { k: 0, p: 0 }])));
  const sDays = slots.map(s => {
    const out = [];
    for (let d = 0; d < a.days; d++) if (covers(s, d)) out.push(d);
    return out;
  });
  const pen = (k, p, t) => {
    let v = 0;
    if (t.p > 0) { const lo = t.p * LIMP; if (p < lo) v += (lo - p) / t.p; }
    const dk = Math.abs(k - t.kcal) - t.kcal * LIMK;
    if (dk > 0) v += dk / t.kcal;
    return v;
  };
  const totalViol = () => {
    if (!hasT) return 0;
    let v = 0;
    for (let d = 0; d < a.days; d++) for (const [id, t] of tracked) v += pen(days[d][id].k, days[d][id].p, t);
    return v;
  };
  slots.forEach((s, i) => {
    const r = R[s.r];
    for (const d of sDays[i]) for (const [id] of tracked) {
      const sc = scOf(s, id); days[d][id].k += r.k[0] * sc; days[d][id].p += r.k[1] * sc;
    }
  });
  let viol = totalViol();
  const useCount = {};
  slots.forEach(s => { useCount[s.r] = (useCount[s.r] || 0) + 1; });
  const scaleCache = new Map();
  const scalesForSlot = (r, meal) => {
    const key = r.id + '|' + meal;
    let sc = scaleCache.get(key);
    if (!sc) { sc = scalesFor(r, meal, a); scaleCache.set(key, sc); }
    return sc;
  };
  const pools = slots.map(s => {
    const keep = lastDay(s) - s.cook;
    const base = BY_MEAL[s.meal].filter(r => allowedCached(r, a) && (r.fd >= keep || s.freeze));
    // budget serré : on ouvre tout le catalogue (le score arbitre coût / objectifs)
    let all = hasT && !opts.budgetMode ? base.filter(r => macroOk(r, s.meal, a)) : base;
    if (!all.length) all = base;
    if (opts.cap) {
      const cheap = all.filter(r => servingCost(r, idx) <= opts.cap);
      if (cheap.length) all = cheap;
    }
    all.sort((x, y) => servingCost(x, idx) - servingCost(y, idx));
    if (!hasT) return all.slice(0, 10);
    const list = all.slice(0, 10);
    const dense = [...all].sort((x, y) => (y.k[1] / Math.max(0.15, servingCost(y, idx))) - (x.k[1] / Math.max(0.15, servingCost(x, idx)))).slice(0, 5);
    // macro-first : recettes dont les calories sont proches de l'objectif du repas
    const macro = [...all].sort((x, y) => {
      const want = mealTarget(a, s.meal, tracked[0]?.[1]);
      const xErr = want ? Math.abs(x.k[0] - want.kcal) / want.kcal : 0;
      const yErr = want ? Math.abs(y.k[0] - want.kcal) / want.kcal : 0;
      return xErr - yErr;
    }).slice(0, 5);
    return [...new Map([...list, ...dense, ...macro].map(r => [r.id, r])).values()];
  });
  const evalMove = (i, r) => {
    const s = slots[i];
    if (r.id === s.r) return null;
    if ((useCount[r.id] || 0) >= 2) return null;
    if (slots.some((x, j) => j !== i && x.r === r.id && (adjacentTo(x, s) || overlaps(x, s)))) return null;
    const scales = scalesForSlot(r, s.meal);
    const old = R[s.r];
    let dv = 0;
    if (hasT) {
      for (const [id, t] of tracked) {
        const o = scOf(s, id), nw = scales[id] ?? 1;
        const dkA = r.k[0] * nw - old.k[0] * o, dpA = r.k[1] * nw - old.k[1] * o;
        for (const d of sDays[i]) {
          const dd = days[d][id];
          dv += pen(dd.k + dkA, dd.p + dpA, t) - pen(dd.k, dd.p, t);
        }
      }
    }
    const oldMult = s.len * slotPortion(s, a);
    const newMult = s.len * (Object.values(scales).reduce((x, v) => x + v, 0) + 0.6 * (a.kids || 0));
    const delta = {};
    for (const [id, q] of old.i) delta[id] = (delta[id] || 0) - q * oldMult;
    for (const [id, q] of r.i) delta[id] = (delta[id] || 0) + q * newMult;
    let tot = cur, df = 0;
    for (const [id, d] of Object.entries(delta)) {
      const n = need[id] || 0;
      tot += priceOf(id, n + d) - priceOf(id, n);
      df += d * unitCost(id, idx);
    }
    const nv = viol + dv;
    return { i, r, scales, tot, nv, soft: tot + OW * Math.max(0, tot - a.budget) + SOFT * (curFrac + df) + VW * nv };
  };
  const softOf = () => cur + OW * Math.max(0, cur - a.budget) + SOFT * curFrac + VW * viol;
  const applyMove = mv => {
    const s = slots[mv.i], old = R[s.r];
    addNeed(s, -1);
    for (const d of sDays[mv.i]) for (const [id] of tracked) {
      const o = scOf(s, id), nw = mv.scales[id] ?? 1;
      days[d][id].k += mv.r.k[0] * nw - old.k[0] * o;
      days[d][id].p += mv.r.k[1] * nw - old.k[1] * o;
    }
    useCount[old.id]--;
    useCount[mv.r.id] = (useCount[mv.r.id] || 0) + 1;
    const keep = lastDay(s) - s.cook;
    Object.assign(s, { r: mv.r.id, scales: mv.scales, freeze: mv.r.fd < keep });
    addNeed(s, 1);
    cur = total(); curFrac = frac(); viol = totalViol();
  };
  const snap = () => slots.map(s => ({ r: s.r, scales: s.scales, freeze: s.freeze }));
  const restore = st => {
    for (let i = 0; i < slots.length; i++) Object.assign(slots[i], st[i]);
    for (const k of Object.keys(need)) delete need[k];
    for (const id of Object.keys(useCount)) delete useCount[id];
    for (const d of days) for (const [id] of tracked) { d[id].k = 0; d[id].p = 0; }
    slots.forEach((s, i) => {
      const r = R[s.r]; addNeed(s, 1); useCount[s.r] = (useCount[s.r] || 0) + 1;
      for (const d of sDays[i]) for (const [id] of tracked) { const sc = scOf(s, id); days[d][id].k += r.k[0] * sc; days[d][id].p += r.k[1] * sc; }
    });
    cur = total(); curFrac = frac(); viol = totalViol();
  };
  const initSnap = snap();
  // On garde le meilleur plan rencontré selon le score (coût + dépassement + objectifs manqués).
  let bestSnap = initSnap, bestSoft = softOf();
  const consider = () => { const k = softOf(); if (k < bestSoft - 0.005) { bestSoft = k; bestSnap = snap(); } };
  const done = () => viol < 1e-9 && cur <= a.budget - 0.25;
  // 1) descente sur coût + part consommée + pénalité d'objectif
  for (let k = 0; k < 60; k++) {
    let best = null, curSoft = softOf();
    for (let i = 0; i < slots.length; i++) {
      for (const r of pools[i]) {
        const mv = evalMove(i, r);
        if (mv && mv.soft < curSoft - 0.002 && (!best || mv.soft < best.soft)) best = mv;
      }
    }
    if (!best) break;
    applyMove(best);
    consider();
    if (done()) { restore(bestSnap); return; }
  }
  // 2) réchauffages : on accepte des échanges un peu moins bons pour sortir des impasses
  let seed = 0x9e3779b9;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ROUNDS = 1, STEPS = 500;
  for (let round = 0; round < ROUNDS && !done(); round++) {
    restore(bestSnap);
    let stale = 0;
    for (let it = 0; it < STEPS; it++) {
      const T = 0.9 * Math.pow(0.015 / 0.9, it / STEPS);
      const i = Math.floor(rnd() * slots.length);
      const pool = pools[i];
      if (!pool.length) continue;
      const r = rnd() < 0.65 ? pool[Math.floor(rnd() * Math.min(30, pool.length))] : pool[Math.floor(rnd() * pool.length)];
      const mv = evalMove(i, r);
      if (!mv) continue;
      const d = mv.soft - softOf();
      if (d <= 0 || rnd() < Math.exp(-d / T)) {
        applyMove(mv);
        const before = bestSoft;
        consider();
        if (bestSoft < before - 0.005) stale = 0;
        else stale++;
        if (done()) break;
        if (stale > 1400) break;
      }
    }
  }
  restore(bestSnap);
}

// Filet de sécurité : casse les répétitions deux jours de suite pour un même repas
// et limite une recette à deux passages dans le plan, sans dépasser le budget ni casser les objectifs.
function ensureVariety(slots, a, pantry = {}) {
  const idx = storeIdx(a.store);
  const budget = a.budget || 0;
  const counted = new Map();
  slots.forEach(s => counted.set(s.r, (counted.get(s.r) || 0) + 1));
  let curTotal = shopping(slots, a, pantry).total;
  const tracked = targetsOf(a).length > 0;
  let curMiss = tracked ? targetMiss(slots, a) : 0;
  const trySlot = (hit) => {
    const keep = lastDay(hit) - hit.cook;
    const cands = BY_MEAL[hit.meal].filter(r => r.id !== hit.r && allowedCached(r, a)
      && (r.fd >= keep || hit.freeze)
      && (counted.get(r.id) || 0) < 2
      && !slots.some(x => x !== hit && x.r === r.id && (adjacentTo(x, hit) || overlaps(x, hit))))
      .sort((x, y) => servingCost(x, idx) - servingCost(y, idx));
    const backup = { r: hit.r, scales: hit.scales, freeze: hit.freeze };
    for (const r of cands.slice(0, 40)) {
      hit.r = r.id; hit.scales = scalesFor(r, hit.meal, a); hit.freeze = r.fd < keep;
      if (tracked) {
        const nm = targetMiss(slots, a);
        if (nm > curMiss + 1e-9) continue;
      }
      const nt = shopping(slots, a, pantry).total;
      if (budget && nt > Math.max(budget, curTotal) + 0.005) continue;
      counted.set(backup.r, (counted.get(backup.r) || 1) - 1);
      counted.set(r.id, (counted.get(r.id) || 0) + 1);
      curTotal = nt;
      if (tracked) curMiss = targetMiss(slots, a);
      return true;
    }
    Object.assign(hit, backup);
    return false;
  };
  for (let pass = 0; pass < 120; pass++) {
    let changed = false;
    // deux jours de suite le même plat : on remplace l'un des deux
    for (const meal of a.meals) {
      for (let d = 0; d < a.days - 1 && !changed; d++) {
        const s1 = slots.find(s => s.meal === meal && covers(s, d));
        const s2 = slots.find(s => s.meal === meal && covers(s, d + 1));
        if (s1 && s2 && s1 !== s2 && s1.r === s2.r) changed = trySlot(s2) || trySlot(s1);
      }
      if (changed) break;
    }
    if (changed) continue;
    // même plat au déjeuner et au dîner (ou snack / p'tit déj) le même jour : on remplace l'un des deux
    for (let d = 0; d < a.days && !changed; d++) {
      const seen = {};
      for (const meal of a.meals) {
        const s = slots.find(x => x.meal === meal && covers(x, d));
        if (!s) continue;
        if (seen[s.r] && trySlot(s)) { changed = true; break; }
        seen[s.r] = true;
      }
    }
    if (changed) continue;
    // recette servie plus de deux fois : on remplace l'un de ses passages
    const many = [...counted.entries()].filter(([, c]) => c > 2).sort((x, y) => y[1] - x[1]);
    for (const [rid] of many) {
      for (const s of slots.filter(x => x.r === rid)) if (trySlot(s)) { changed = true; break; }
      if (changed) break;
    }
    if (!changed) return;
  }
}

export function swap(slots, i, a, pantry = {}) {
  const s = slots[i];
  s.tried = [...new Set([...(s.tried || []), s.r])];
  const ctx = ctxOf(slots.filter((_, j) => j !== i), pantry);
  let r = pick(s, a, ctx, s.tried);
  if (!r) { s.tried = [s.r]; r = pick(s, a, ctx, s.tried); } // on a tout vu : on recommence le tour
  if (!r) return false;
  s.r = r.id;
  s.scales = scalesFor(r, s.meal, a);
  return true;
}

export function shopping(slots, a, pantry = {}) {
  const idx = storeIdx(a.store);
  const ppl = people(a);
  const need = {};
  for (const s of slots) {
    const mult = s.len * slotPortion(s, a);
    for (const [id, q] of R[s.r].i) need[id] = (need[id] || 0) + q * mult;
  }
  const items = [];
  let total = 0, avg = 0, pantrySaved = 0;
  for (const [id, n] of Object.entries(need)) {
    const g = ING[id];
    const have = Math.min(pantry[id] || 0, n);
    const rest = n - have;
    const packs = rest > 1e-6 ? Math.ceil(rest / g.p - 1e-6) : 0;
    const price = packs * g.c * idx;
    total += price;
    avg += packs * g.c;
    pantrySaved += have * unitCost(id, idx);
    items.push({ id, need: n, have, packs, price });
  }
  const servings = slots.reduce((s, x) => s + x.len * ppl, 0);
  return { items, total, avg, pantrySaved, storeSaved: Math.max(0, avg - total), servings };
}

// Bilan par mangeur : moyennes par jour, pour l'affichage et l'alerte d'objectif impossible.
export function targetStats(slots, a) {
  const days = Math.max(1, a.days);
  return eatersOf(a).map(([id, e]) => {
    let k = 0, p = 0;
    for (const s of slots) {
      const sc = s.scales?.[id] ?? s.scale ?? 1;
      k += R[s.r].k[0] * sc * s.len;
      p += R[s.r].k[1] * sc * s.len;
    }
    const kcal = k / days, prot = p / days, on = e.kcal > 0;
    const kcalMiss = on && Math.abs(kcal - e.kcal) > e.kcal * 0.06;
    const pMiss = on && (e.p || 0) > 0 && prot < e.p * 0.95;
    return { id, kcal, p: prot, on, kcalTarget: e.kcal || 0, pTarget: e.p || 0, kcalMiss, pMiss, ok: !kcalMiss && !pMiss };
  });
}

// Meal prep sans courses : uniquement avec le placard.
export function fromFridge(pantry, a, days, ppl, meals, allowMissing) {
  const left = { ...pantry };
  const out = [];
  const uncovered = {};
  for (const meal of MEALS.filter(m => meals.includes(m))) {
    let d = 0, last = null;
    while (d < days) {
      const options = BY_MEAL[meal].filter(r => allowedCached(r, a)).map(r => {
        const miss = r.i.filter(([id, q]) => (left[id] || 0) < q * ppl - 1e-6).map(([id]) => id);
        const have = r.i.filter(([id]) => !miss.includes(id));
 const cov = Math.min(days - d, r.fd + 1, 3, ...have.map(([id, q]) => Math.floor((left[id] || 0) / (q * ppl) + 1e-6)));
        return { r, miss, cov };
      }).filter(x => x.miss.length <= (allowMissing ? 1 : 0) && x.miss.length < x.r.i.length && x.cov >= 1)
        .sort((x, y) => (x.r.id === last) - (y.r.id === last) || x.miss.length - y.miss.length || y.cov - x.cov || y.r.i.length - x.r.i.length);
      const best = options[0];
      if (!best) { uncovered[meal] = days - d; break; }
      for (const [id, q] of best.r.i) if (!best.miss.includes(id)) left[id] -= q * ppl * best.cov;
      out.push({ meal, from: d, len: best.cov, r: best.r.id, miss: best.miss });
      last = best.r.id;
      d += best.cov;
    }
  }
  return { out, uncovered, missing: [...new Set(out.flatMap(x => x.miss))] };
}

// Un seul repas avec ce qu'on a déjà : recettes prêtes, puis celles à un ingrédient près.
// L'huile est un basique supposé à la maison (comme le sel et les épices), elle ne compte pas comme manquante.
export function tonight(pantry, a, opts = {}) {
  const meal = opts.meal || 'd', ppl = Math.max(1, +opts.ppl || 1);
  const maxTime = +opts.maxTime || 0, allowMissing = opts.allowMissing !== false;
  const have = pantry || {};
  const ready = [], almost = [];
  for (const r of BY_MEAL[meal]) {
    if (!allowedCached(r, a) || (maxTime && r.t > maxTime)) continue;
    const needs = new Map();
    for (const [id, q] of r.i) {
      if (id === 'oil') continue;
      needs.set(id, (needs.get(id) || 0) + q * ppl);
    }
    if (!needs.size) continue;
    const missing = [];
    for (const [id, need] of needs) {
      const stock = have[id] || 0;
      if (stock > 0 && stock + 1e-6 < need) missing.push({ id, short: true, need, stock });
      else if (stock <= 0) missing.push({ id, short: false, need, stock: 0 });
    }
    if (!missing.length) ready.push({ r, missing });
    else if (allowMissing && missing.length === 1) almost.push({ r, missing });
  }
  const love = new Set(a.love || []), cu = a.loveCu || {};
  const recent = new Map((a.recent || []).map((id, i) => [id, i]));
  const rank = (x, y) => (Number(love.has(y.r.id)) - Number(love.has(x.r.id)))
    || ((cu[y.r.cu] || 0) - (cu[x.r.cu] || 0))
    || ((x.r.t || 0) - (y.r.t || 0))
    || (x.r.i.length - y.r.i.length)
    || ((recent.get(y.r.id) ?? 999) - (recent.get(x.r.id) ?? 999))
    || String(x.r.id).localeCompare(y.r.id);
  ready.sort(rank); almost.sort(rank);
  return { ready, almost };
}
