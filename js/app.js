import { STORES, ING, RECIPES, AISLES, KIT, ALLERGENS, CUISINES, VIBES, DIETS } from './data.js';
import * as P from './planner.js';
import { T } from './i18n.js';
import * as C from './cloud.js';

const VERSION = '1.1.0';
const KEY = 'prepfiction.v1';
const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));
const STEPS = ['store', 'people', 'meals', 'days', 'kit', 'diet', 'vibe', 'target', 'allergies', 'dislikes', 'pantry', 'budget'];
const PRESETS = { cut: { kcal: 1800, p: 140 }, maintain: { kcal: 2300, p: 120 }, bulk: { kcal: 2900, p: 160 } };
const DEFAULTS = {
  store: 'leclerc', adults: 2, kids: 0, meals: ['b', 'l', 'd'], days: 10, prep: true, cookDays: [6, 2],
  kit: ['stove', 'oven', 'micro'], diet: 'none', cuisines: [], vibes: [], target: { on: false, kcal: 2300, p: 120 },
  allergies: [], dislikes: [], budget: 80,
};

const fresh = () => ({ lang: (navigator.language || 'fr').startsWith('fr') ? 'fr' : 'en', profile: structuredClone(DEFAULTS), used: false, pantry: {}, runs: [] });
let S = (() => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return fresh(); } })();
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); C.push(S); };

const ui = {
  auth: C.enabled ? 'loading' : 'local', user: null, authErr: '', em: '',
  tab: 'month', run: null, seg: 'days', fseg: 'pantry', wiz: null, sheet: null, sheetAnim: false, setup: null, q: '', toast: '', anim: true,
  fridge: { days: 3, ppl: 2, meals: ['l', 'd'], miss: false, res: null },
};

// ---------- utilitaires ----------
const t = (k, v = {}) => String(T[S.lang][k] ?? T.fr[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const nm = n => n[S.lang === 'fr' ? 0 : 1];
const loc = () => (S.lang === 'fr' ? 'fr-FR' : 'en-GB');
const money = v => new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(v);
const num = (v, d = 0) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(v);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const day = (s, o = { weekday: 'short', day: 'numeric', month: 'short' }) => cap(P.parse(s).toLocaleDateString(loc(), o));
const short = s => day(s, { day: 'numeric', month: 'short' });
const range = r => `${short(r.start)} – ${short(P.addDays(r.start, r.days - 1))}`;
const sum = (a, f = x => x) => a.reduce((s, x) => s + f(x), 0);
const uniq = a => [...new Set(a)];
const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const getP = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);
const setP = (o, k, v) => { const ks = k.split('.'); const last = ks.pop(); ks.reduce((x, y) => x[y], o)[last] = v; };
const scope = s => (s === 'w' ? ui.wiz.a : s === 'f' ? ui.fridge : ui.setup);
const label = (list, id) => nm((list.find(x => x[0] === id) || [null, ['', '']])[1]);
const labels = (list, ids) => ids.map(id => label(list, id)).join(', ') || t('none');
const storeName = a => (STORES.find(s => s.id === a.store) || STORES[0]).name;
const dur = m => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
const pantryCount = () => Object.values(S.pantry).filter(v => v > 0).length;
const top = () => scrollTo(0, 0);

function amount(id, n) {
  const u = ING[id].u;
  if (u === 'pc') return `${num(n, 1)} ${t('pcs')}`;
  if (n >= 1000) return `${num(n / 1000, 2)} ${u === 'g' ? 'kg' : 'L'}`;
  return `${num(n >= 20 ? Math.round(n / 5) * 5 : n, 0)} ${u}`;
}
const packLabel = (id, packs) => `${packs} × ${amount(id, ING[id].p)}`;

const I = Object.fromEntries(Object.entries({
  calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  utensils: '<path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3Zm0 0v7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  fridge: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M5 10h14M9 5v2M9 13v3"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>',
  swap: '<path d="M17 3l4 4-4 4M3 7h18M7 21l-4-4 4-4M21 17H3"/>',
}).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));

// ---------- petits composants ----------
const radio = on => `<span class="radio ${on ? 'on' : ''}">${on ? I.check : ''}</span>`;
const chip = (s, k, v, lab, on, isNum) => `<button class="chip ${on ? 'on' : ''}" data-a="tog" data-s="${s}" data-k="${k}" data-v="${v}" ${isNum ? 'data-num="1"' : ''} aria-pressed="${on}">${lab}</button>`;
const chips = (s, k, list, cur) => `<div class="chips">${list.map(([id, n]) => chip(s, k, id, nm(n), cur.includes(id))).join('')}</div>`;
const stepper = (s, k, lab, v, min, max, d = 1) => `<div class="row"><span class="grow">${lab}</span><div class="stepper">
  <button data-a="inc" data-s="${s}" data-k="${k}" data-d="${-d}" data-min="${min}" data-max="${max}" aria-label="−" ${v <= min ? 'disabled' : ''}>${I.minus}</button>
  <b class="tab">${v}</b>
  <button data-a="inc" data-s="${s}" data-k="${k}" data-d="${d}" data-min="${min}" data-max="${max}" aria-label="+" ${v >= max ? 'disabled' : ''}>${I.plus}</button></div></div>`;
const switchRow = (s, k, lab, desc, on) => `<button class="row" data-a="sw" data-s="${s}" data-k="${k}" role="switch" aria-checked="${on}">
  <span class="grow">${lab}${desc ? `<small>${desc}</small>` : ''}</span><span class="sw ${on ? 'on' : ''}"><i></i></span></button>`;
const segBtn = (k, v, lab) => `<button class="${ui[k] === v ? 'on' : ''}" data-a="seg" data-k="${k}" data-v="${v}">${lab}</button>`;
const search = r => `<label class="search">${I.search}<input type="search" placeholder="${t('search')}" value="${ui.q}" data-in="q" data-r="${r}" autocomplete="off"></label>`;
const empty = (title, desc, btn = '') => `<section class="card empty"><h2 class="h2">${title}</h2><p class="sub">${desc}</p>${btn}</section>`;
const backToMonth = () => `<button class="btn" data-a="tab" data-v="month">${t('tab_month')}</button>`;

// ---------- écrans ----------
function viewMonth() {
  const runs = [...S.runs].sort((a, b) => a.start.localeCompare(b.start));
  const month = runs[0] ? P.parse(runs[0].start) : new Date();
  const head = `<header class="top"><span class="brand">Prep Fiction</span><button class="icon-btn" data-a="settings" aria-label="${t('settings')}">${I.sliders}</button></header>
    <h1 class="lt">${cap(month.toLocaleDateString(loc(), { month: 'long', year: 'numeric' }))}</h1>`;
  const noShop = `<div class="group"><button class="row" data-a="noShop"><span class="grow">${t('noShop')}<small>${t('noShopD')}</small></span>${I.chevR}</button></div>`;
  if (!runs.length) return head + empty(t('emptyT'), t('emptyD'), `<button class="btn" data-a="setup">${t('planMonth')}</button>`) + noShop;
  const planned = runs.filter(r => r.list);
  const spent = sum(planned, r => r.list.total);
  const budget = sum(runs, r => r.budget);
  const saved = sum(planned, r => r.list.pantrySaved + r.list.storeSaved);
  return `${head}
  <section class="card hero">
    <p class="label">${t('monthBudget')}</p>
    <p class="big">${money(spent)}</p>
    <p class="sub">${t('of', { x: money(budget) })}</p>
    <div class="bar"><i style="transform:scaleX(${budget ? Math.min(1, spent / budget) : 0})"></i></div>
    ${saved > 0.005 ? `<p class="saved"><mark>${money(saved)}</mark> ${t('saved')}</p>` : ''}
  </section>
  <h2 class="sh">${t('runs')}</h2>
  <div class="group">${runs.map(r => {
    const st = !r.list ? t('stTodo') : r.list.items.every(x => !x.packs || r.checked[x.id]) ? t('stDone') : t('stReady');
    return `<button class="row" data-a="openRun" data-id="${r.id}"><span class="badge">${r.n}</span>
      <span class="grow">${t('run', { n: r.n })}<small>${range(r)} · ${storeName(r.a || S.profile)}</small></span>
      <span class="end"><b class="tab">${money(r.list ? r.list.total : r.budget)}</b><small>${st}</small></span>${I.chevR}</button>`;
  }).join('')}</div>
  ${noShop}
  <button class="btn ghost" data-a="setup">${t('editMonth')}</button>`;
}

function curRun() {
  const planned = S.runs.filter(r => r.slots).sort((a, b) => a.start.localeCompare(b.start));
  return planned.find(r => r.id === ui.run) || planned[0];
}

function runSwitch(r) {
  const planned = S.runs.filter(x => x.slots).sort((a, b) => a.start.localeCompare(b.start));
  if (planned.length < 2) return '';
  return `<div class="seg">${planned.map(x => `<button class="${x.id === r.id ? 'on' : ''}" data-a="pickRun" data-id="${x.id}">${t('run', { n: x.n })}</button>`).join('')}</div>`;
}

function viewPlan() {
  const r = curRun();
  if (!r) return `<h1 class="lt">${t('tab_plan')}</h1>` + empty(t('noPlanT'), t('noPlanD'), backToMonth());
  const L = r.list, over = L.total - r.budget, saved = L.pantrySaved + L.storeSaved;
  return `${runSwitch(r)}
  <div><h1 class="lt">${t('run', { n: r.n })}</h1><p class="sub">${range(r)} · ${storeName(r.a)}</p></div>
  <section class="ticket">
    <div class="tk-row"><span class="label">${t('total')}</span><span class="label">${t('budgetOf', { x: money(r.budget) })}</span></div>
    <p class="big">${money(L.total)}</p>
    <div class="tk-grid">
      <div><b class="tab">${num(L.servings)}</b><small>${t('portions')}</small></div>
      <div><b class="tab">${money(L.servings ? L.total / L.servings : 0)}</b><small>${t('perServing')}</small></div>
      <div><b class="tab">${uniq(r.slots.map(s => s.r)).length}</b><small>${t('recipes')}</small></div>
    </div>
    ${saved > 0.005 ? `<p class="saved"><mark>${money(saved)}</mark> ${t('saved')}<small>${t('savedHow', { a: money(L.pantrySaved), b: money(L.storeSaved) })}</small></p>` : ''}
  </section>
  ${over > 0.005 ? `<p class="note warn">${t('over', { x: money(over) })}</p>` : ''}
  ${(r.missing || []).length ? `<p class="note warn">${t('noRecipe', { m: r.missing.map(m => t('m_' + m)).join(', ') })}</p>` : ''}
  <div class="seg">${segBtn('seg', 'days', t('days'))}${segBtn('seg', 'sessions', t('sessions'))}</div>
  ${ui.seg === 'days' ? planDays(r) : planSessions(r)}`;
}

function planDays(r) {
  const meals = P.MEALS.filter(m => r.a.meals.includes(m));
  let h = '';
  for (let d = 0; d < r.days; d++) {
    const found = meals.map(m => [m, r.slots.findIndex(s => s.meal === m && s.from <= d && d < s.from + s.len)]).filter(([, i]) => i >= 0);
    const kcal = sum(found, ([, i]) => R[r.slots[i].r].k[0] * r.slots[i].scale);
    h += `<h2 class="sh">${day(P.addDays(r.start, d))}<span class="tab">${num(kcal)} kcal</span></h2><div class="group">${found.map(([m, i]) => {
      const s = r.slots[i], x = R[s.r];
      const meta = s.cook === d ? '' : ' · ' + (r.a.prep ? t('preppedOn', { d: day(P.addDays(r.start, s.cook), { weekday: 'short' }) }) : t('leftovers'));
      return `<button class="row" data-a="slot" data-i="${i}"><span class="meal">${t('m_' + m)}</span>
        <span class="grow">${nm(x.n)}<small>${num(x.k[0] * s.scale)} kcal${meta}</small></span>${I.chevR}</button>`;
    }).join('')}</div>`;
  }
  return h;
}

function planSessions(r) {
  const ppl = P.people(r.a);
  return uniq(r.slots.map(s => s.cook)).sort((a, b) => a - b).map(c => {
    const list = r.slots.map((s, i) => [s, i]).filter(([s]) => s.cook === c);
    const mins = sum(uniq(list.map(([s]) => s.r)), id => R[id].t);
    const done = !!r.done[c];
    return `<section class="card session">
      <div class="tk-row"><h2 class="h2">${t('session', { d: day(P.addDays(r.start, c)) })}</h2><small class="label">${t('cumTime', { x: dur(mins) })}</small></div>
      <div class="group inset">${list.map(([s, i]) => `<button class="row" data-a="slot" data-i="${i}"><span class="meal">${t('m_' + s.meal)}</span>
 <span class="grow">${nm(R[s.r].n)}<small>${t('servingsN', { n: num(s.len * ppl, 1) })}${s.freeze ? ' · ' + t('freeze') : ''}</small></span>${I.chevR}</button>`).join('')}</div>
      <button class="btn ${done ? 'ghost' : ''}" data-a="cooked" data-c="${c}">${done ? t('cookedDone') : t('cooked')}</button>
    </section>`;
  }).join('');
}

function viewList() {
  const r = curRun();
  if (!r) return `<h1 class="lt">${t('tab_list')}</h1>` + empty(t('noPlanT'), t('noPlanD'), backToMonth());
  const buy = r.list.items.filter(x => x.packs > 0), home = r.list.items.filter(x => x.have > 0);
  const left = sum(buy.filter(x => !r.checked[x.id]), x => x.price);
  return `${runSwitch(r)}
  <header class="top"><h1 class="lt">${t('tab_list')}</h1><button class="icon-btn" data-a="share" aria-label="${t('share')}">${I.share}</button></header>
  <section class="card hero"><p class="label">${storeName(r.a)} · ${range(r)}</p><p class="big">${money(r.list.total)}</p><p class="sub">${t('left', { x: money(left) })}</p></section>
  ${AISLES.map(([aid, lab]) => {
    const xs = buy.filter(x => ING[x.id].a === aid);
    if (!xs.length) return '';
    return `<h2 class="sh">${nm(lab)}</h2><div class="group">${xs.map(x => {
      const on = !!r.checked[x.id];
      return `<button class="row check ${on ? 'on' : ''}" data-a="check" data-id="${x.id}" aria-pressed="${on}">${radio(on)}
        <span class="grow">${nm(ING[x.id].n)}<small>${packLabel(x.id, x.packs)}</small></span><span class="tab">${money(x.price)}</span></button>`;
    }).join('')}</div>`;
  }).join('')}
  ${home.length ? `<h2 class="sh">${t('atHome')}</h2><div class="group">${home.map(x => `<div class="row"><span class="grow">${nm(ING[x.id].n)}<small>${amount(x.id, x.have)}</small></span></div>`).join('')}</div>` : ''}
  <p class="foot">${t('basics')}</p>`;
}

function pantryPick() {
  const q = norm(ui.q);
  return AISLES.map(([aid, lab]) => {
    const ids = Object.keys(ING).filter(id => ING[id].a === aid && (!q || norm(nm(ING[id].n)).includes(q)));
    if (!ids.length) return '';
    return `<h2 class="sh">${nm(lab)}</h2><div class="group">${ids.map(id => {
      const h = S.pantry[id] || 0;
      return `<div class="row"><span class="grow">${nm(ING[id].n)}${h ? `<small>${amount(id, h)}</small>` : ''}</span><div class="stepper">
        ${h ? `<button data-a="pan" data-id="${id}" data-d="-1" aria-label="−">${I.minus}</button>` : ''}
        <button data-a="pan" data-id="${id}" data-d="1" aria-label="+">${I.plus}</button></div></div>`;
    }).join('')}</div>`;
  }).join('');
}

function dislikePick(a) {
  const q = norm(ui.q);
  const ids = Object.keys(ING).filter(id => !q || norm(nm(ING[id].n)).includes(q))
    .sort((x, y) => a.dislikes.includes(y) - a.dislikes.includes(x));
  return `<div class="chips">${ids.map(id => chip('w', 'dislikes', id, nm(ING[id].n), a.dislikes.includes(id))).join('')}</div>`;
}

function viewFridge() {
  const n = pantryCount();
  const f = ui.fridge;
  const head = `<h1 class="lt">${t('tab_fridge')}</h1><div class="seg">${segBtn('fseg', 'pantry', t('pantry'))}${segBtn('fseg', 'cook', t('cookNow'))}</div>`;
  if (ui.fseg === 'pantry') return `${head}<p class="sub">${n ? t('inPantry', { n }) : t('pantryEmpty')}</p>${search('pantry')}<div id="pick">${pantryPick()}</div>`;
  return `${head}
  <div class="group">${stepper('f', 'days', t('howManyDays'), f.days, 1, 7)}${stepper('f', 'ppl', t('people'), f.ppl, 1, 8)}</div>
  <div class="chips">${P.MEALS.map(m => chip('f', 'meals', m, t('m_' + m), f.meals.includes(m))).join('')}</div>
  <div class="group">${switchRow('f', 'miss', t('allowMissing'), '', f.miss)}</div>
  <button class="btn" data-a="fridgeGo">${t('whatCanI')}</button>
  ${f.res ? fridgeRes(f.res) : ''}`;
}

function fridgeRes(res) {
  const f = ui.fridge;
  if (!res.out.length) return `<p class="note">${t('nothing')}</p>`;
  const span = x => (x.len > 1 ? t('dayRange', { a: x.from + 1, b: x.from + x.len }) : t('dayOne', { a: x.from + 1 }));
  return `<div class="group">${res.out.map(x => `<button class="row" data-a="frec" data-id="${x.r}" data-n="${x.len * f.ppl}"><span class="meal">${t('m_' + x.meal)}</span>
    <span class="grow">${nm(R[x.r].n)}<small>${span(x)} · ${t('servingsN', { n: x.len * f.ppl })}${x.miss.length ? ' · ' + t('toPick') + ' : ' + x.miss.map(id => nm(ING[id].n)).join(', ') : ''}</small></span>${I.chevR}</button>`).join('')}</div>
  ${Object.entries(res.uncovered).map(([m, n]) => `<p class="note warn">${t('uncovered', { m: t('m_' + m), n })}</p>`).join('')}`;
}

// ---------- questionnaire ----------
const live = a => { const sv = P.people(a) * a.days * a.meals.length; return t('liveBudget', { n: num(sv), x: money(sv ? a.budget / sv : 0) }); };

const STEP = {
  recap: a => `<div class="group">${STEPS.map(s => `<button class="row" data-a="wgo" data-v="${s}"><span class="grow">${t('r_' + s)}<small>${summary(s, a)}</small></span>${I.chevR}</button>`).join('')}</div>`,
  store: a => `<div class="group">${STORES.map(s => `<button class="row" data-a="set" data-s="w" data-k="store" data-v="${s.id}" aria-pressed="${a.store === s.id}">
    <span class="grow">${s.name}</span><small class="label tab">${s.idx === 1 ? t('avg') : `${s.idx < 1 ? '−' : '+'}${Math.round(Math.abs(1 - s.idx) * 100)} %`}</small>${radio(a.store === s.id)}</button>`).join('')}</div>`,
  people: a => `<div class="group">${stepper('w', 'adults', t('adults'), a.adults, 1, 8)}${stepper('w', 'kids', t('kids'), a.kids, 0, 6)}</div>`,
  meals: a => `<div class="group">${P.MEALS.map(m => `<button class="row" data-a="tog" data-s="w" data-k="meals" data-v="${m}" aria-pressed="${a.meals.includes(m)}"><span class="grow">${t('m_' + m)}</span>${radio(a.meals.includes(m))}</button>`).join('')}</div>
    <div class="group">${stepper('w', 'days', t('runDays'), a.days, 2, 16)}</div>`,
  days: a => `<div class="group">${switchRow('w', 'prep', t('prepMode'), a.prep ? t('prepModeD') : t('prepOffD'), a.prep)}</div>
    ${a.prep ? `<div class="chips week">${t('wd').split(',').map((l, k) => chip('w', 'cookDays', k, l, a.cookDays.includes(k), true)).join('')}</div>` : ''}`,
  kit: a => chips('w', 'kit', KIT, a.kit),
  diet: a => `<div class="group">${DIETS.map(([id, n]) => `<button class="row" data-a="set" data-s="w" data-k="diet" data-v="${id}" aria-pressed="${a.diet === id}"><span class="grow">${nm(n)}</span>${radio(a.diet === id)}</button>`).join('')}</div>
    <h2 class="sh">${t('cuisines')}</h2>${chips('w', 'cuisines', CUISINES, a.cuisines)}`,
  vibe: a => chips('w', 'vibes', VIBES, a.vibes),
  target: a => `<div class="group">${switchRow('w', 'target.on', t('targetOn'), '', a.target.on)}</div>
    ${a.target.on ? `<div class="chips">${Object.keys(PRESETS).map(k => `<button class="chip" data-a="preset" data-v="${k}">${t(k)}</button>`).join('')}</div>
    <div class="group">
      <label class="row"><span class="grow">${t('kcalDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="w" data-k="target.kcal" value="${a.target.kcal}"></label>
      <label class="row"><span class="grow">${t('protDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="w" data-k="target.p" value="${a.target.p}"></label>
    </div>` : ''}`,
  allergies: a => chips('w', 'allergies', ALLERGENS, a.allergies),
  dislikes: a => `${search('dislikes')}<div id="pick">${dislikePick(a)}</div>`,
  pantry: () => `<p class="label">${t('inPantry', { n: pantryCount() })}</p>${search('pantry')}<div id="pick">${pantryPick()}</div>`,
  budget: a => `<div class="budget">
      <button class="icon-btn lg" data-a="inc" data-s="w" data-k="budget" data-d="-5" data-min="10" data-max="2000" aria-label="−">${I.minus}</button>
      <label class="bigin"><input type="number" inputmode="decimal" data-in="num" data-s="w" data-k="budget" value="${a.budget}" aria-label="${t('budget')}"><span>€</span></label>
      <button class="icon-btn lg" data-a="inc" data-s="w" data-k="budget" data-d="5" data-min="10" data-max="2000" aria-label="+">${I.plus}</button>
    </div><p class="sub center tab" id="live">${live(a)}</p>`,
};

function summary(s, a) {
  const wd = t('wd').split(',');
  switch (s) {
    case 'store': return storeName(a);
    case 'people': return `${a.adults} ${t('adults').toLowerCase()}${a.kids ? ` · ${a.kids} ${t('kids').toLowerCase()}` : ''}`;
    case 'meals': return `${a.meals.map(m => t('m_' + m)).join(', ') || t('none')} · ${t('daysN', { n: a.days })}`;
    case 'days': return a.prep ? `Meal prep · ${[...a.cookDays].sort().map(k => wd[k]).join(' ')}` : t('noPrep');
    case 'kit': return labels(KIT, a.kit);
    case 'diet': return [label(DIETS, a.diet), ...a.cuisines.map(c => label(CUISINES, c))].join(', ');
    case 'vibe': return labels(VIBES, a.vibes);
    case 'target': return a.target.on ? `${num(a.target.kcal)} kcal · ${a.target.p} g` : t('none');
    case 'allergies': return labels(ALLERGENS, a.allergies);
    case 'dislikes': return a.dislikes.map(id => nm(ING[id].n)).join(', ') || t('none');
    case 'pantry': return t('inPantry', { n: pantryCount() });
    case 'budget': return money(a.budget);
    default: return '';
  }
}

function wizard() {
  const w = ui.wiz, step = w.steps[w.i], last = w.i === w.steps.length - 1;
  const prog = STEPS.indexOf(step) + 1;
  const hint = T[S.lang]['h_' + step];
  const foot = step === 'recap'
    ? `<button class="btn" data-a="generate">${t('generate')}</button><button class="btn ghost" data-a="wnext">${t('reviewAll')}</button>`
    : `<button class="btn" data-a="${last && !w.one ? 'generate' : 'wnext'}">${w.one ? t('done') : last ? t('generate') : t('continue')}</button>`;
  return `<div class="wiz">
    <header class="wiz-top"><button class="icon-btn" data-a="wback" aria-label="${t('back')}">${I.chevL}</button>
      <div class="dots">${STEPS.map((_, k) => `<i class="${k < prog ? 'on' : ''}"></i>`).join('')}</div>
      <span class="label tab count">${prog ? `${prog}/${STEPS.length}` : ''}</span></header>
    <main class="wiz-body${ui.anim ? ' enter' : ''}"><div><h1 class="lt">${t('q_' + step)}</h1>${hint ? `<p class="sub">${hint}</p>` : ''}</div>${STEP[step](w.a)}</main>
    <footer class="wiz-foot">${foot}</footer></div>`;
}

function openWizard(r) {
  const a = structuredClone({ ...DEFAULTS, ...(r.a || S.profile) });
  Object.assign(a, { days: r.days, budget: r.budget });
  ui.wiz = { run: r.id, a, i: 0, steps: S.used ? ['recap', ...STEPS] : STEPS, one: false };
}

function generate() {
  const w = ui.wiz, a = w.a, r = S.runs.find(x => x.id === w.run);
  if (!a.meals.length) return toast(t('needMeal'));
  Object.assign(r, { a, days: a.days, budget: a.budget, snap: { ...S.pantry }, checked: {}, done: {} });
  const res = P.buildPlan(a, r.start, r.snap);
  r.slots = res.slots;
  r.missing = res.missing;
  r.list = P.shopping(r.slots, a, r.snap);
  S.profile = structuredClone(a);
  S.used = true;
  save();
  Object.assign(ui, { wiz: null, run: r.id, tab: 'plan', seg: 'days', anim: true, q: '' });
  top();
}

// ---------- feuilles ----------
function planRuns(when, count) {
  const now = new Date();
  const first = when === 'this' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const total = Math.round((last - first) / 864e5) + 1;
  const n = Math.max(1, Math.min(count, Math.floor(total / 3)));
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, k) => ({
    start: P.iso(new Date(first.getFullYear(), first.getMonth(), first.getDate() + k * base)),
    days: k === n - 1 ? total - base * k : base,
    budget: S.profile.budget,
  }));
}

const SHEETS = {
  setup: () => {
    const st = ui.setup;
    return `<h1 class="lt sm">${t('planMonth')}</h1>
    <div><h2 class="sh">${t('whichMonth')}</h2><div class="seg">${['this', 'next'].map(v => `<button class="${st.when === v ? 'on' : ''}" data-a="setupWhen" data-v="${v}">${t(v + 'Month')}</button>`).join('')}</div></div>
    <div><h2 class="sh">${t('howMany')}</h2><div class="seg">${[1, 2, 3].map(v => `<button class="${st.count === v ? 'on' : ''}" data-a="setupCount" data-v="${v}">${v}</button>`).join('')}</div></div>
    ${st.runs.map((x, k) => `<div><h2 class="sh">${t('run', { n: k + 1 })}<span>${t('daysN', { n: x.days })}</span></h2><div class="group">
      <label class="row"><span class="grow">${day(x.start)}</span><input class="num date" type="date" data-in="date" data-k="runs.${k}.start" value="${x.start}"></label>
      ${stepper('s', `runs.${k}.days`, t('runDays'), x.days, 2, 16)}
      <label class="row"><span class="grow">${t('budget')}</span><input class="num" type="number" inputmode="decimal" data-in="num" data-s="s" data-k="runs.${k}.budget" value="${x.budget}"><span class="label">€</span></label>
    </div></div>`).join('')}
    <p class="sub center tab" id="live">${t('totalBudget', { x: money(sum(st.runs, x => x.budget)) })}</p>
    <button class="btn" data-a="setupSave">${t('save')}</button>`;
  },
  recipe: () => {
    const sh = ui.sheet, x = R[sh.id], n = sh.servings, sc = sh.scale || 1, li = S.lang === 'fr' ? 0 : 1;
    return `<div><h1 class="lt sm">${nm(x.n)}</h1><p class="sub">${t('min', { n: x.t })} · ${t('keeps', { n: x.fd })}</p></div>
    <div class="macros">${[['kcal', x.k[0], ''], [t('prot'), x.k[1], 'g'], [t('carbs'), x.k[2], 'g'], [t('fat'), x.k[3], 'g']]
      .map(([l, v, u]) => `<div><b class="tab">${num(v * sc)}${u ? ' ' + u : ''}</b><small>${l}</small></div>`).join('')}</div>
    <p class="label center">${t('perServingCap')}</p>
    <h2 class="sh">${t('ingredients')}<span>${t('servingsN', { n: num(n, 1) })}</span></h2>
    <div class="group">${x.i.map(([id, q]) => `<div class="row"><span class="grow">${nm(ING[id].n)}</span><span class="label tab">${amount(id, q * sc * n)}</span></div>`).join('')}</div>
    <h2 class="sh">${t('steps')}</h2>
    <ol class="steps">${x.s[li].split('|').map(s => `<li>${s}</li>`).join('')}</ol>
    ${sh.slot !== undefined ? `<button class="btn ghost" data-a="swap">${I.swap}${t('swap')}</button>` : ''}`;
  },
  settings: () => `<h1 class="lt sm">${t('settings')}</h1>
    <div><h2 class="sh">${t('language')}</h2><div class="seg">${[['fr', 'Français'], ['en', 'English']].map(([l, n]) => `<button class="${S.lang === l ? 'on' : ''}" data-a="lang" data-v="${l}">${n}</button>`).join('')}</div></div>
    ${C.enabled ? `<div><h2 class="sh">${t('account')}</h2><div class="group">${ui.user
      ? `<div class="row"><span class="grow">${ui.user.email}<small>${t('syncOn')}</small></span></div><button class="row danger" data-a="logout"><span class="grow">${t('logout')}</span></button>`
      : `<button class="row" data-a="login"><span class="grow">${t('signInSync')}<small>${t('localOnly')}</small></span>${I.chevR}</button>`}</div></div>` : ''}
    <div class="group"><button class="row" data-a="clearPantry"><span class="grow">${t('clearPantry')}</span></button><button class="row danger" data-a="reset"><span class="grow">${t('resetAll')}</span></button></div>
    <p class="foot">${t('about')}</p><p class="foot">Prep Fiction ${VERSION}</p>`,
};

const openSheet = (type, data = {}) => { ui.sheet = { type, ...data }; ui.sheetAnim = true; };

// ---------- actions ----------
function toast(msg) {
  ui.toast = msg;
  renderToast();
  clearTimeout(toast.tm);
  toast.tm = setTimeout(() => { ui.toast = ''; renderToast(); }, 1800);
}

function addPantry(id, delta) {
  const v = Math.max(0, (S.pantry[id] || 0) + delta);
  if (v > 0.01) S.pantry[id] = v; else delete S.pantry[id];
}

const A = {
  tab: d => { Object.assign(ui, { tab: d.v, q: '', anim: true }); top(); },
  set: d => setP(scope(d.s), d.k, d.num ? +d.v : d.v),
  tog: d => { const arr = getP(scope(d.s), d.k), v = d.num ? +d.v : d.v, i = arr.indexOf(v); if (i < 0) arr.push(v); else arr.splice(i, 1); },
  sw: d => { const o = scope(d.s); setP(o, d.k, !getP(o, d.k)); },
  inc: d => { const o = scope(d.s); setP(o, d.k, Math.min(+d.max, Math.max(+d.min, getP(o, d.k) + +d.d))); },
  preset: d => Object.assign(ui.wiz.a.target, PRESETS[d.v]),
  wnext: () => { const w = ui.wiz; if (w.one) { w.i = 0; w.one = false; } else w.i++; Object.assign(ui, { anim: true, q: '' }); top(); },
  wback: () => { const w = ui.wiz; if (w.one) { w.i = 0; w.one = false; } else if (w.i === 0) ui.wiz = null; else w.i--; Object.assign(ui, { anim: true, q: '' }); top(); },
  wgo: d => { Object.assign(ui.wiz, { i: ui.wiz.steps.indexOf(d.v), one: true }); ui.anim = true; top(); },
  generate,
  setup: () => { ui.setup = { when: 'this', count: 3 }; ui.setup.runs = planRuns('this', 3); openSheet('setup'); },
  setupWhen: d => { ui.setup.when = d.v; ui.setup.runs = planRuns(d.v, ui.setup.count); },
  setupCount: d => { ui.setup.count = +d.v; ui.setup.runs = planRuns(ui.setup.when, +d.v); },
  setupSave: () => {
    if (S.runs.some(r => r.slots) && !confirm(t('replaceConfirm'))) return;
    const id = Date.now().toString(36);
    S.runs = ui.setup.runs.map((x, k) => ({ id: id + k, n: k + 1, ...x }));
    ui.sheet = null;
    save();
  },
  openRun: d => {
    const r = S.runs.find(x => x.id === d.id);
    if (r.slots) Object.assign(ui, { run: r.id, tab: 'plan' }); else openWizard(r);
    ui.anim = true;
    top();
  },
  pickRun: d => { ui.run = d.id; },
  seg: d => { ui[d.k] = d.v; },
  slot: d => { const r = curRun(), s = r.slots[+d.i]; openSheet('recipe', { id: s.r, servings: s.len * P.people(r.a), scale: s.scale, slot: +d.i }); },
  frec: d => openSheet('recipe', { id: d.id, servings: +d.n, scale: 1 }),
  swap: () => {
    const r = curRun(), i = ui.sheet.slot;
    if (!P.swap(r.slots, i, r.a, r.snap)) return;
    r.list = P.shopping(r.slots, r.a, r.snap);
    Object.keys(r.checked).forEach(id => { if (!r.list.items.some(x => x.id === id && x.packs)) delete r.checked[id]; });
    Object.assign(ui.sheet, { id: r.slots[i].r, scale: r.slots[i].scale });
    save();
  },
  cooked: d => {
    const r = curRun(), c = +d.c, ppl = P.people(r.a), sign = r.done[c] ? 1 : -1;
    r.done[c] = !r.done[c];
    for (const s of r.slots.filter(x => x.cook === c)) for (const [id, q] of R[s.r].i) addPantry(id, sign * q * s.scale * s.len * ppl);
    save();
  },
  check: d => {
    const r = curRun(), x = r.list.items.find(i => i.id === d.id), qty = x.packs * ING[d.id].p;
    r.checked[d.id] = !r.checked[d.id];
    addPantry(d.id, r.checked[d.id] ? qty : -qty);
    save();
  },
  pan: d => { addPantry(d.id, +d.d * ING[d.id].p); ui.fridge.res = null; save(); },
  fridgeGo: () => { const f = ui.fridge; f.res = P.fromFridge(S.pantry, S.profile, f.days, f.ppl, f.meals, f.miss); },
  noShop: () => { Object.assign(ui, { tab: 'fridge', fseg: 'cook', anim: true }); top(); },
  share: async () => {
    const r = curRun();
    const txt = [`Prep Fiction · ${t('run', { n: r.n })} · ${storeName(r.a)}`,
      ...r.list.items.filter(x => x.packs > 0 && !r.checked[x.id]).map(x => `- ${nm(ING[x.id].n)} (${packLabel(x.id, x.packs)})`)].join('\n');
    try {
      if (navigator.share) await navigator.share({ text: txt });
      else { await navigator.clipboard.writeText(txt); toast(t('copied')); }
    } catch { /* partage annulé */ }
  },
  settings: () => openSheet('settings'),
  lang: d => { S.lang = d.v; save(); },
  clearPantry: () => { if (confirm(t('clearPantry') + ' ?')) { S.pantry = {}; save(); } },
  reset: () => { if (confirm(t('resetConfirm'))) { localStorage.removeItem(KEY); S = fresh(); Object.assign(ui, { sheet: null, tab: 'month', anim: true }); } },
  close: () => { ui.sheet = null; },
  signIn: () => authDo(C.signIn),
  signUp: () => authDo(C.signUp),
  forgot: async () => {
    ui.em = document.getElementById('em').value;
    try { await C.resetPw(ui.em); ui.authErr = ''; toast(t('resetSent')); } catch (e) { ui.authErr = authMsg(e); }
  },
  guest: () => { S.guest = true; save(); },
  login: () => { S.guest = false; ui.sheet = null; save(); },
  logout: async () => {
    await C.signOut();
    S = fresh();
    localStorage.setItem(KEY, JSON.stringify(S));
    Object.assign(ui, { sheet: null, tab: 'month', wiz: null, anim: true });
  },
};

// ---------- compte ----------
function authMsg(e) {
  const code = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found/.test(code)) return t('e_cred');
  if (/email-already-in-use/.test(code)) return t('e_used');
  if (/weak-password/.test(code)) return t('e_weak');
  if (/invalid-email|missing-email/.test(code)) return t('e_email');
  if (/network/.test(code)) return t('e_net');
  return t('e_other');
}

async function authDo(fn) {
  ui.em = document.getElementById('em').value;
  try { await fn(ui.em, document.getElementById('pw').value); ui.authErr = ''; } catch (e) { ui.authErr = authMsg(e); }
}

const splash = () => `<main class="screen auth"><div class="auth-head"><img src="icon.svg" alt="" width="72" height="72"></div></main>`;
const viewAuth = () => `<main class="screen auth enter">
  <div class="auth-head"><img src="icon.svg" alt="" width="72" height="72"><h1 class="lt">Prep Fiction</h1><p class="sub">${t('authPitch')}</p></div>
  <div class="group">
    <label class="row"><input id="em" type="email" autocomplete="email" inputmode="email" placeholder="${t('email')}" value="${ui.em}" aria-label="${t('email')}"></label>
    <label class="row"><input id="pw" type="password" autocomplete="current-password" placeholder="${t('password')}" aria-label="${t('password')}"></label>
  </div>
  ${ui.authErr ? `<p class="note warn">${ui.authErr}</p>` : ''}
  <button class="btn" data-a="signIn">${t('signIn')}</button>
  <button class="btn ghost" data-a="signUp">${t('signUp')}</button>
  <button class="link" data-a="forgot">${t('forgot')}</button>
  <div class="group"><button class="row" data-a="guest"><span class="grow">${t('guest')}<small>${t('guestD')}</small></span>${I.chevR}</button></div>
</main>`;

// ---------- rendu ----------
const VIEWS = { month: viewMonth, plan: viewPlan, list: viewList, fridge: viewFridge };
const TABS = [['month', 'calendar'], ['plan', 'utensils'], ['list', 'list'], ['fridge', 'fridge']];

function renderToast() {
  const el = document.getElementById('toast');
  el.textContent = ui.toast;
  el.classList.toggle('on', !!ui.toast);
}

function render() {
  document.documentElement.lang = S.lang;
  if (ui.auth === 'loading' || (ui.auth === 'out' && !S.guest)) {
    document.getElementById('app').innerHTML = ui.auth === 'loading' ? splash() : viewAuth();
    document.getElementById('sheet').innerHTML = '';
    document.body.classList.remove('locked');
    renderToast();
    return;
  }
  document.getElementById('app').innerHTML = ui.wiz ? wizard()
    : `<main class="screen${ui.anim ? ' enter' : ''}">${VIEWS[ui.tab]()}</main>
      <nav class="tabbar">${TABS.map(([id, ic]) => `<button data-a="tab" data-v="${id}" class="${ui.tab === id ? 'on' : ''}" ${ui.tab === id ? 'aria-current="page"' : ''}>${I[ic]}<span>${t('tab_' + id)}</span></button>`).join('')}</nav>`;
  document.getElementById('sheet').innerHTML = ui.sheet
    ? `<div class="backdrop${ui.sheetAnim ? ' in' : ''}" data-a="close"></div>
      <section class="panel${ui.sheetAnim ? ' up' : ''}" role="dialog" aria-modal="true">
        <header class="sheet-top"><span class="grab"></span><button class="icon-btn" data-a="close" aria-label="${t('close')}">${I.x}</button></header>
        ${SHEETS[ui.sheet.type]()}</section>` : '';
  document.body.classList.toggle('locked', !!ui.sheet);
  ui.anim = false;
  ui.sheetAnim = false;
  renderToast();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled || !A[el.dataset.a]) return;
  await A[el.dataset.a](el.dataset, el);
  render();
});

document.addEventListener('input', e => {
  const el = e.target, kind = el.dataset.in;
  if (kind === 'q') {
    ui.q = el.value;
    const pick = document.getElementById('pick');
    if (pick) pick.innerHTML = el.dataset.r === 'pantry' ? pantryPick() : dislikePick(ui.wiz.a);
  } else if (kind === 'num') {
    const v = parseFloat(el.value);
    if (!isNaN(v) && v >= 0) setP(scope(el.dataset.s), el.dataset.k, v);
    const l = document.getElementById('live');
    if (l) l.textContent = ui.wiz ? live(ui.wiz.a) : t('totalBudget', { x: money(sum(ui.setup.runs, x => x.budget)) });
  } else if (kind === 'date' && el.value) {
    setP(ui.setup, el.dataset.k, el.value);
  }
});

document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.sheet) { ui.sheet = null; render(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
C.init({
  user: u => { ui.user = u ? { email: u.email } : null; ui.auth = u ? 'in' : 'out'; ui.anim = true; render(); },
  data: d => { S = { ...fresh(), ...d }; localStorage.setItem(KEY, JSON.stringify(S)); render(); },
  empty: () => C.push(S),
}).catch(e => { console.error(e); ui.auth = 'local'; render(); });
