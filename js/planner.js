// Le cerveau : choisit les recettes, cale les sessions de cuisine, calcule la liste et les économies.
import { ING, RECIPES, STORES } from './data.js';

export const MEALS = ['b', 'l', 's', 'd'];
const SHARE = { b: 0.25, l: 0.35, s: 0.1, d: 0.3 };
const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = s => (parse(s).getDay() + 6) % 7; // 0 = lundi
export const people = a => Math.max(1, a.adults + a.kids * 0.6);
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

// Objectif du repas : part des calories et des protéines de la journée.
function mealTarget(a, meal) {
  if (!a.target?.on || !(a.target.kcal > 0)) return null;
  const k = SHARE[meal] / a.meals.reduce((s, m) => s + SHARE[m], 0);
  return { kcal: a.target.kcal * k, p: (a.target.p || 0) * k };
}

function scaleFor(r, meal, a) {
  const want = mealTarget(a, meal);
  if (!want) return 1;
  // La portion suit les calories du repas, dans la limite de 0,7 à 1,6 portion.
  return Math.round(Math.min(1.6, Math.max(0.7, want.kcal / r.k[0])) * 20) / 20;
}

function kcalOk(r, meal, a) {
  const want = mealTarget(a, meal);
  if (!want) return true;
  return Math.abs(r.k[0] * scaleFor(r, meal, a) - want.kcal) <= want.kcal * 0.08;
}

// Écart à l'objectif : les calories d'abord, les protéines en bonus (le surplus d'un repas compense le manque d'un autre).
function macroFit(r, meal, a) {
  const want = mealTarget(a, meal);
  if (!want) return 0;
  const sc = scaleFor(r, meal, a), k = r.k[0] * sc, p = r.k[1] * sc;
  const kErr = Math.min(1, Math.abs(k - want.kcal) / want.kcal);
  const pRatio = want.p > 0 ? p / want.p : 0;
  return -(kErr * 40) - Math.max(0, 1 - pRatio) * 30 + Math.min(1, pRatio) * 20;
}

function macroOk(r, meal, a) {
  const want = mealTarget(a, meal);
  if (!want) return true;
  return kcalOk(r, meal, a) && (want.p <= 0 || r.k[1] * scaleFor(r, meal, a) >= want.p * 0.8);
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
        // meal prep : deux recettes en alternance dans le bloc, jamais deux jours de suite la même
        out.push({ meal, cook: c, from: c, len: Math.ceil(len / 2), step: 2 });
        out.push({ meal, cook: c, from: c + 1, len: Math.floor(len / 2), step: 2 });
      }
    }
  });
  return out;
}

function note(ctx, s, r) {
  ctx.used[r.id] = (ctx.used[r.id] || 0) + 1;
  r.i.forEach(([id]) => ctx.bought.add(id));
  ctx.last[s.meal] = r.id;
  (ctx.block[s.cook] ||= []).push(r.id);
}

function ctxOf(slots, pantry) {
  const ctx = { used: {}, bought: new Set(), pantry, last: {}, block: {} };
  slots.forEach(s => note(ctx, s, R[s.r]));
  return ctx;
}

function pick(s, a, ctx, exclude = []) {
  const idx = storeIdx(a.store);
  const keep = lastDay(s) - s.cook;
  const pool = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && !exclude.includes(r.id));
  if (!pool.length) return null;
  const notLast = pool.filter(r => r.id !== ctx.last[s.meal]); // pas deux jours de suite la même
  const base = notLast.length ? notLast : pool;
  const fresh = base.filter(r => r.fd >= keep);
  let list = fresh.length ? fresh : base;
  if (a.target?.on) {
    // exigeant : ne garder que les recettes qui tiennent les calories du repas, quitte à congeler
    const fit = list.filter(r => kcalOk(r, s.meal, a));
    if (fit.length) list = fit;
    else {
      const fitAll = base.filter(r => kcalOk(r, s.meal, a));
      if (fitAll.length) list = fitAll;
    }
  }
  const score = r => {
    let v = (a.vibes || []).filter(x => vibesOf(r).includes(x)).length * 3;
    if ((a.cuisines || []).includes(r.cu)) v += 3;
    v += r.i.filter(([id]) => ctx.bought.has(id)).length * 1.2; // ingrédients partagés = moins de paquets
    v += r.i.filter(([id]) => (ctx.pantry[id] || 0) > 0).length * 2; // utilise le placard
    v -= servingCost(r, idx) * 1.2;
    v -= (ctx.used[r.id] || 0) * 4;
    if (ctx.last[s.meal] === r.id) v -= 8;
    if ((ctx.block[s.cook] || []).includes(r.id)) v -= 6;
    if (a.target?.on) v += macroFit(r, s.meal, a); // calories et protéines : exigeant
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

export function buildPlan(a, start, pantry = {}) {
  const ctx = ctxOf([], pantry);
  const slots = [];
  const missing = new Set();
  for (const c of chunks(a, start)) {
    const r = pick(c, a, ctx);
    if (!r) { missing.add(c.meal); continue; }
    note(ctx, c, r);
    slots.push({ ...c, r: r.id, scale: scaleFor(r, c.meal, a) });
  }
  fitBudget(slots, a, pantry);
  enforceTargets(slots, a);
  return { slots, missing: [...missing] };
}

// Objectif strict : si un jour manque de protéines, remplace un plat par une recette plus dense
// qui garde les calories du jour dans la cible. Le budget reste indicatif, l'objectif passe avant.
function enforceTargets(slots, a) {
  if (!a.target?.on || !(a.target.p > 0)) return;
  const idx = storeIdx(a.store), tol = a.target.kcal * 0.05;
  const days = Array.from({ length: a.days }, () => ({ k: 0, p: 0 }));
  const grid = {};
  slots.forEach(s => {
    const r = R[s.r];
    for (let d = 0; d < a.days; d++) if (covers(s, d)) {
      days[d].k += r.k[0] * s.scale;
      days[d].p += r.k[1] * s.scale;
      grid[s.meal + d] = s.r;
    }
  });
  const pools = slots.map(s => {
    const keep = lastDay(s) - s.cook;
    return RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && (s.freeze || r.fd >= keep) && kcalOk(r, s.meal, a))
      .sort((x, y) => servingCost(x, idx) - servingCost(y, idx));
  });
  for (let iter = 0; iter < 60; iter++) {
    let worst = -1, low = 0.985;
    days.forEach((m, d) => { if (m.p / a.target.p < low) { low = m.p / a.target.p; worst = d; } });
    if (worst < 0) return;
    let best = null;
    slots.forEach((s, i) => {
      if (!covers(s, worst)) return;
      const cur = R[s.r], curP = cur.k[1] * s.scale;
      for (const r of pools[i]) {
        if (r.id === s.r) continue;
        const sc = scaleFor(r, s.meal, a), dp = r.k[1] * sc - curP;
        if (dp <= 0.05) continue; // uniquement plus de protéines
        const dk = r.k[0] * sc - cur.k[0] * s.scale;
        let ok = true;
        for (let d = 0; d < a.days && ok; d++) {
          if (!covers(s, d)) continue;
          if (Math.abs(days[d].k + dk - a.target.kcal) > tol) ok = false;
          if (grid[s.meal + (d - 1)] === r.id || grid[s.meal + (d + 1)] === r.id) ok = false;
        }
        if (!ok) continue;
        const pct = Math.min(100, (days[worst].p + dp) / a.target.p * 100);
        const val = pct * 2 - servingCost(r, idx); // atteindre l'objectif d'abord, puis le moins cher
        if (!best || val > best.val) best = { i, r, sc, dk, dp, val };
      }
    });
    if (!best) return;
    const s = slots[best.i];
    s.r = best.r.id; s.scale = best.sc;
    s.freeze = best.r.fd < lastDay(s) - s.cook;
    for (let d = 0; d < a.days; d++) if (covers(s, d)) {
      days[d].k += best.dk; days[d].p += best.dp; grid[s.meal + d] = best.r.id;
    }
  }
}

// Tant que la liste dépasse le budget : remplace la recette dont le changement fait gagner le plus.
function fitBudget(slots, a, pantry) {
  if (!a.budget) return;
  const idx = storeIdx(a.store), ppl = people(a);
  // Écart de prix par ingrédient touché, au lieu de recalculer toute la liste à chaque essai.
  const need = {};
  const addSlot = (s, sign) => { const r = R[s.r]; for (const [id, q] of r.i) need[id] = (need[id] || 0) + sign * q * s.scale * s.len * ppl; };
  slots.forEach(s => addSlot(s, 1));
  const priceOf = (id, n) => {
    const g = ING[id], rest = n - Math.min(pantry[id] || 0, n);
    return rest > 1e-6 ? Math.ceil(rest / g.p - 1e-6) * g.c * idx : 0;
  };
  const total = () => Object.entries(need).reduce((t, [id, n]) => t + priceOf(id, n), 0);
  let cur = total();
  if (cur <= a.budget) return;
  // shortcut: seulement les 25 recettes les moins chères par créneau, sinon trop lent avec ~500 recettes sur mobile
  const pools = slots.map(s => {
    const keep = lastDay(s) - s.cook;
    const list = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && (r.fd >= keep || s.freeze));
    const fit = list.filter(r => macroOk(r, s.meal, a));
    return (fit.length ? fit : list).sort((x, y) => servingCost(x, idx) - servingCost(y, idx)).slice(0, 25);
  });
  for (let k = 0; k < 40; k++) {
    let best = null;
    slots.forEach((s, i) => {
      const old = R[s.r];
      for (const r of pools[i]) {
        if (r.id === s.r) continue;
        if (slots.filter(x => x.r === r.id).length >= 3) continue; // garde un minimum de variété
        const sc = scaleFor(r, s.meal, a), delta = {};
        for (const [id, q] of old.i) delta[id] = (delta[id] || 0) - q * s.scale * s.len * ppl;
        for (const [id, q] of r.i) delta[id] = (delta[id] || 0) + q * sc * s.len * ppl;
        let tot = cur;
        for (const [id, d] of Object.entries(delta)) { const n = need[id] || 0; tot += priceOf(id, n + d) - priceOf(id, n); }
        if (tot < cur - 0.01 && (!best || tot < best.tot)) best = { i, r, sc, tot };
      }
    });
    if (!best) return;
    const s = slots[best.i];
    addSlot(s, -1);
    Object.assign(s, { r: best.r.id, scale: best.sc, freeze: best.r.fd < lastDay(s) - s.cook });
    addSlot(s, 1);
    cur = total();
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
  s.scale = scaleFor(r, s.meal, a);
  return true;
}

export function shopping(slots, a, pantry = {}) {
  const idx = storeIdx(a.store);
  const ppl = people(a);
  const need = {};
  for (const s of slots) for (const [id, q] of R[s.r].i) need[id] = (need[id] || 0) + q * s.scale * s.len * ppl;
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
