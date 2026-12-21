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
export const storeIdx = id => (STORES.find(s => s.id === id) || { idx: 1 }).idx;
export const unitCost = (id, idx) => (ING[id].c / ING[id].p) * idx;
export const servingCost = (r, idx, scale = 1) => r.i.reduce((s, [id, q]) => s + q * scale * unitCost(id, idx), 0);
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

function scaleFor(r, meal, a) {
  if (!a.target?.on) return 1;
  const total = a.meals.reduce((s, m) => s + SHARE[m], 0);
  const want = (a.target.kcal * SHARE[meal]) / total;
  return Math.round(Math.min(1.6, Math.max(0.7, want / r.k[0])) * 20) / 20;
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
      const max = !a.prep ? 2 : meal === 'b' || meal === 's' ? 5 : 3; // au-delà, on varie
      const size = Math.ceil(len / Math.ceil(len / max));
      for (let f = c; f <= end; f += size) out.push({ meal, cook: c, from: f, len: Math.min(size, end - f + 1) });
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
  const keep = s.from + s.len - 1 - s.cook;
  const pool = RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && !exclude.includes(r.id));
  if (!pool.length) return null;
  const fresh = pool.filter(r => r.fd >= keep);
  const score = r => {
    let v = (a.vibes || []).filter(x => vibesOf(r).includes(x)).length * 3;
    if ((a.cuisines || []).includes(r.cu)) v += 3;
    v += r.i.filter(([id]) => ctx.bought.has(id)).length * 1.2; // ingrédients partagés = moins de paquets
    v += r.i.filter(([id]) => (ctx.pantry[id] || 0) > 0).length * 2; // utilise le placard
    v -= servingCost(r, idx) * 1.2;
    v -= (ctx.used[r.id] || 0) * 4;
    if (ctx.last[s.meal] === r.id) v -= 8;
    if ((ctx.block[s.cook] || []).includes(r.id)) v -= 6;
    if (a.target?.on) v += Math.min((r.k[1] / r.k[0]) * 100, 12) * 0.5; // densité en protéines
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
  const ranked = (fresh.length ? fresh : pool).map(r => [score(r), r]).sort((x, y) => y[0] - x[0]);
  s.freeze = !fresh.length;
  return ranked[0][1];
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
  return { slots, missing: [...missing] };
}

// Tant que la liste dépasse le budget : remplace la recette dont le changement fait gagner le plus.
function fitBudget(slots, a, pantry) {
  if (!a.budget) return;
  const idx = storeIdx(a.store);
  // shortcut: seulement les 25 recettes les moins chères par créneau, sinon trop lent avec ~500 recettes sur mobile
  const pools = slots.map(s => {
    const keep = s.from + s.len - 1 - s.cook;
    return RECIPES.filter(r => fitsMeal(r, s.meal) && allowed(r, a) && (r.fd >= keep || s.freeze))
      .sort((x, y) => servingCost(x, idx) - servingCost(y, idx)).slice(0, 25);
  });
  for (let k = 0; k < 40; k++) {
    const cur = shopping(slots, a, pantry).total;
    if (cur <= a.budget) return;
    let best = null;
    slots.forEach((s, i) => {
      const old = { r: s.r, scale: s.scale };
      for (const r of pools[i]) {
        if (r.id === s.r) continue;
        if (slots.filter(x => x.r === r.id).length >= 3) continue; // garde un minimum de variété
 s.r = r.id;
 s.scale = scaleFor(r, s.meal, a);
 const tot = shopping(slots, a, pantry).total;
 if (tot < cur - 0.01 && (!best || tot < best.tot)) best = { i, id: r.id, scale: s.scale, tot };
      }
      Object.assign(s, old);
    });
    if (!best) return;
    Object.assign(slots[best.i], { r: best.id, scale: best.scale });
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
