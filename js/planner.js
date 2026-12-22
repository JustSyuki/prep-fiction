// Le cerveau : choisit les recettes, cale les sessions de cuisine, calcule la liste et les économies.
import { ING, RECIPES, STORES } from './data.js';

export const MEALS = ['b', 'l', 's', 'd'];
const SHARE = { b: 0.25, l: 0.35, s: 0.1, d: 0.3 };
const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));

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

// Un profil de mangeur a son objectif (kcal, protéines) ; 0 calorie = pas d'objectif.
const eatersOf = a => (a.who || []).map(id => [id, a.eaters?.[id]]).filter(([, e]) => e);
const targetOf = e => (e && e.kcal > 0 ? { on: true, kcal: e.kcal, p: e.p || 0 } : null);
const targetsOf = a => eatersOf(a).map(([, e]) => targetOf(e)).filter(Boolean);

// Objectif du repas pour un objectif donné : part des calories et des protéines de la journée.
function mealTarget(a, meal, target) {
  if (!target || !(target.kcal > 0)) return null;
  const k = SHARE[meal] / a.meals.reduce((s, m) => s + SHARE[m], 0);
  return { kcal: target.kcal * k, p: (target.p || 0) * k };
}

function scaleFor(r, meal, a, target) {
  const want = mealTarget(a, meal, target);
  if (!want) return 1;
  // La portion suit les calories du repas, dans la limite de 0,7 à 1,6 portion.
  return Math.round(Math.min(1.6, Math.max(0.7, want.kcal / r.k[0])) * 20) / 20;
}

export const scalesFor = (r, meal, a) =>
  Object.fromEntries(eatersOf(a).map(([id, e]) => [id, scaleFor(r, meal, a, targetOf(e))]));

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
        // meal prep : 2 à 4 recettes en alternance dans le bloc (3, ou 4 pour un bloc de 8 jours et plus),
        // jamais deux jours de suite la même et jamais la même toute la semaine
        const k = len >= 8 ? 4 : Math.min(3, len);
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
  const pool = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && !exclude.includes(r.id));
  if (!pool.length) return null;
  const mealUse = ctx.usedMeal[s.meal] || {};
  const notLast = pool.filter(r => r.id !== ctx.last[s.meal]); // pas deux jours de suite la même
  const base = notLast.length ? notLast : pool;
  const fresh = base.filter(r => r.fd >= keep);
  let list = fresh.length ? fresh : base;
  const targets = targetsOf(a);
  if (targets.length) {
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
    v -= servingCost(r, idx) * (a.budget ? 2.6 : 1.2);
    v -= (ctx.used[r.id] || 0) * 6;
    v -= (mealUse[r.id] || 0) * 4;
    if (ctx.last[s.meal] === r.id) v -= 8;
    if ((ctx.block[s.cook] || []).includes(r.id)) v -= 6;
    if (a.budget) {
      // un produit pas encore acheté = un paquet entier à payer
      let packs = 0;
      for (const [id] of r.i) if (!ctx.bought.has(id) && !((ctx.pantry[id] || 0) > 0)) packs += ING[id].c;
      v -= packs * idx * 0.9;
    }
    if (targets.length) v += targets.reduce((x, t) => x + macroFit(r, s.meal, a, t), 0) / targets.length; // calories et protéines : exigeant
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
// Vérifie chaque jour (pas seulement la moyenne) : calories à ±5 %, protéines à 98 %.
function dailyOk(slots, a) {
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e)]).filter(([, t]) => t);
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
  const attempt = cap => {
    const ctx = ctxOf([], pantry);
    ctx.cap = cap || 0;
    const slots = [];
    const missing = new Set();
    for (const c of list) {
      const r = pick(c, a, ctx);
      if (!r) { missing.add(c.meal); continue; }
      note(ctx, c, r);
      slots.push({ ...c, r: r.id, scales: scalesFor(r, c.meal, a) });
    }
    if (hasTargets) enforceTargets(slots, a, cap);
    fitBudget(slots, a, pantry, { cap });
    ensureVariety(slots, a, pantry);
    const L = shopping(slots, a, pantry);
    return { slots, missing: [...missing], total: L.total, okT: targetsStillOk(slots, a) && dailyOk(slots, a) };
  };
  let best = attempt(0);
  if (!a.budget || best.total <= a.budget + 0.005) return { slots: best.slots, missing: best.missing };
  // Encore au-dessus du budget : réessayer en ne prenant que des recettes sous un plafond par portion.
  const servings = Math.max(1, a.days * MEALS.filter(m => a.meals.includes(m)).length * people(a));
  const per = a.budget / servings;
  for (const factor of [0.9, 0.75, 0.6, 0.45, 0.33]) {
    const alt = attempt(per * factor);
    const better = alt.okT !== best.okT ? alt.okT : alt.total < best.total - 0.005;
    if (better) best = alt;
    if (best.total <= a.budget + 0.005 && best.okT) break;
  }
  return { slots: best.slots, missing: best.missing };
}

// Objectif strict : si un jour manque de protéines, remplace un plat par une recette plus dense
// qui garde les calories du jour dans la cible (pour chaque mangeur). Le budget passe après.
function enforceTargets(slots, a, cap = 0) {
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e)]).filter(([, t]) => t);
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
    let all = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && (s.freeze || r.fd >= keep) && tracked.every(([, t]) => kcalOk(r, s.meal, a, t)));
    if (cap) {
      const cheap = all.filter(r => servingCost(r, idx) <= cap);
      if (cheap.length) all = cheap;
    }
    const cost = r => servingCost(r, idx);
    const cheap50 = [...all].sort((x, y) => cost(x) - cost(y)).slice(0, 45);
    const dense35 = [...all].sort((x, y) => (y.k[1] / Math.max(0.3, cost(y))) - (x.k[1] / Math.max(0.3, cost(x)))).slice(0, 35);
    return [...new Map([...cheap50, ...dense35].map(r => [r.id, r])).values()];
  });
  for (let iter = 0; iter < 60; iter++) {
    let worst = null, low = 0.985;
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
          if ((dp[id] || 0) < -0.01 && t.p > 0) { ok = false; break; }
          for (let d = 0; d < a.days && ok; d++) {
            if (!covers(s, d)) continue;
            if (Math.abs(days[d][id].k + (dk[id] || 0) - t.kcal) > t.kcal * 0.05) ok = false;
            if (grid[s.meal + (d - 1)] === r.id || grid[s.meal + (d + 1)] === r.id) ok = false;
          }
          if (!ok) break;
        }
        if (!ok) continue;
        const pct = Math.min(100, (days[worst.d][worst.id].p + dp[worst.id]) / worst.t.p * 100);
        // atteindre l'objectif d'abord, éviter de resservir la même recette, puis le moins cher
        const val = pct * 2 - servingCost(r, idx) - (used[r.id] || 0) * 2;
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

// Tant que la liste dépasse le budget : remplace la recette dont le changement fait gagner le plus,
// en gardant les objectifs des mangeurs, la variété (pas deux jours de suite la même) et sans trop répéter.
function fitBudget(slots, a, pantry, opts = {}) {
  if (!a.budget) return;
  const idx = storeIdx(a.store);
  // Écart de prix par ingrédient touché, au lieu de recalculer toute la liste à chaque essai.
  const need = {};
  const addSlot = (s, sign) => { const r = R[s.r]; for (const [id, q] of r.i) need[id] = (need[id] || 0) + sign * q * slotPortion(s, a) * s.len; };
  slots.forEach(s => addSlot(s, 1));
  const priceOf = (id, n) => {
    const g = ING[id], rest = n - Math.min(pantry[id] || 0, n);
    return rest > 1e-6 ? Math.ceil(rest / g.p - 1e-6) * g.c * idx : 0;
  };
  const total = () => Object.entries(need).reduce((t, [id, n]) => t + priceOf(id, n), 0);
  let cur = total();
  if (cur <= a.budget) return;
  const tracked = eatersOf(a).map(([id, e]) => [id, targetOf(e)]).filter(([, t]) => t);
  const scOf = (s, id) => s.scales?.[id] ?? s.scale ?? 1;
  const days = Array.from({ length: a.days }, () => Object.fromEntries(tracked.map(([id]) => [id, { k: 0, p: 0 }])));
  slots.forEach(s => {
    const r = R[s.r];
    for (let d = 0; d < a.days; d++) if (covers(s, d)) for (const [id] of tracked) {
      const sc = scOf(s, id); days[d][id].k += r.k[0] * sc; days[d][id].p += r.k[1] * sc;
    }
  });
  const pools = slots.map(s => {
    const keep = lastDay(s) - s.cook;
    const base = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && (r.fd >= keep || s.freeze));
    let all = base.filter(r => macroOk(r, s.meal, a));
    if (!all.length) all = base;
    if (opts.cap) {
      const cheap = all.filter(r => servingCost(r, idx) <= opts.cap);
      if (cheap.length) all = cheap;
    }
    return [...all].sort((x, y) => servingCost(x, idx) - servingCost(y, idx)).slice(0, 60);
  });
  for (let k = 0; k < 100 && cur > a.budget + 0.005; k++) {
    let best = null;
    const useCount = {};
    slots.forEach(x => { useCount[x.r] = (useCount[x.r] || 0) + 1; });
    slots.forEach((s, i) => {
      const old = R[s.r];
      const own = useCount[old.id] || 0;
      for (const r of pools[i]) {
        if (r.id === s.r) continue;
        if ((useCount[r.id] || 0) - (r.id === old.id ? 1 : 0) >= 2) continue; // garde un minimum de variété
        if (slots.some(x => x !== s && x.r === r.id && adjacentTo(x, s))) continue;
        const scales = scalesFor(r, s.meal, a);
        if (tracked.length) {
          let ok = true;
          for (let d = 0; d < a.days && ok; d++) {
            if (!covers(s, d)) continue;
            for (const [id, t] of tracked) {
              const o = scOf(s, id), nw = scales[id] ?? 1;
              const nk = days[d][id].k + r.k[0] * nw - old.k[0] * o;
              const np = days[d][id].p + r.k[1] * nw - old.k[1] * o;
              if (Math.abs(nk - t.kcal) > t.kcal * 0.05) { ok = false; break; }
              if (t.p > 0 && np < t.p * 0.983) { ok = false; break; }
            }
          }
          if (!ok) continue;
        }
        const delta = {};
        const newMult = s.len * (Object.values(scales).reduce((x, v) => x + v, 0) + 0.6 * (a.kids || 0));
        for (const [id, q] of old.i) delta[id] = (delta[id] || 0) - q * slotPortion(s, a) * s.len;
        for (const [id, q] of r.i) delta[id] = (delta[id] || 0) + q * newMult;
        let tot = cur;
        for (const [id, d] of Object.entries(delta)) { const n = need[id] || 0; tot += priceOf(id, n + d) - priceOf(id, n); }
        if (tot < cur - 0.01 && (!best || tot < best.tot)) best = { i, r, scales, tot };
      }
    });
    if (!best) return;
    const s = slots[best.i];
    const old = R[s.r];
    addSlot(s, -1);
    if (tracked.length) {
      for (let d = 0; d < a.days; d++) if (covers(s, d)) for (const [id] of tracked) {
        const o = scOf(s, id), nw = best.scales[id] ?? 1;
        days[d][id].k += best.r.k[0] * nw - old.k[0] * o;
        days[d][id].p += best.r.k[1] * nw - old.k[1] * o;
      }
    }
    Object.assign(s, { r: best.r.id, scales: best.scales, freeze: best.r.fd < lastDay(s) - s.cook });
    addSlot(s, 1);
    cur = total();
  }
}

// Filet de sécurité : casse les répétitions deux jours de suite pour un même repas
// sans dépasser le budget (ni casser les objectifs).
function ensureVariety(slots, a, pantry = {}) {
  const idx = storeIdx(a.store);
  const budget = a.budget || 0;
  const counted = new Map();
  slots.forEach(s => counted.set(s.r, (counted.get(s.r) || 0) + 1));
  let curTotal = shopping(slots, a, pantry).total;
  const tracked = targetsOf(a).length > 0;
  for (let pass = 0; pass < 60; pass++) {
    let hit = null;
    outer: for (const meal of a.meals) {
      for (let d = 0; d < a.days - 1; d++) {
        const s1 = slots.find(s => s.meal === meal && covers(s, d));
        const s2 = slots.find(s => s.meal === meal && covers(s, d + 1));
        if (s1 && s2 && s1 !== s2 && s1.r === s2.r) { hit = s2; break outer; }
      }
    }
    if (!hit) return;
    const keep = lastDay(hit) - hit.cook;
    const cands = RECIPES.filter(r => r.id !== hit.r && fitsMeal(r, hit.meal) && allowed(r, a)
      && (r.fd >= keep || hit.freeze) && macroOk(r, hit.meal, a)
      && (counted.get(r.id) || 0) < 2
      && !slots.some(x => x !== hit && x.r === r.id && adjacentTo(x, hit)))
      .sort((x, y) => servingCost(x, idx) - servingCost(y, idx));
    if (!cands.length) return;
    const backup = { r: hit.r, scales: hit.scales, freeze: hit.freeze };
    let done = false;
    for (const r of cands.slice(0, 40)) {
      hit.r = r.id; hit.scales = scalesFor(r, hit.meal, a); hit.freeze = r.fd < keep;
      if (tracked && !targetsStillOk(slots, a)) continue;
      if (tracked && !dailyOk(slots, a)) continue;
      const nt = shopping(slots, a, pantry).total;
      if (budget && nt > Math.max(budget, curTotal) + 0.005) continue;
      counted.set(backup.r, (counted.get(backup.r) || 1) - 1);
      counted.set(r.id, (counted.get(r.id) || 0) + 1);
      curTotal = nt; done = true; break;
    }
    if (!done) Object.assign(hit, backup);
    if (!done) return;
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
      const options = RECIPES.filter(r => fitsMeal(r, meal) && allowed(r, a)).map(r => {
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
