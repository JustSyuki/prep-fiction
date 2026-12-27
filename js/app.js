import { STORES, ING, RECIPES, AISLES, KIT, ALLERGENS, CUISINES, VIBES, DIETS } from './data.js';
import * as P from './planner.js';
import { T } from './i18n.js';
import * as C from './cloud.js';
import { morph } from './morph.js';
import * as TH from './theme.js';
import { splash } from './splash.js';
import { FACTS } from './facts.js';

const VERSION = '2.7.0';
const KEY = 'prepfiction.v1';
const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));
const STEPS = ['store', 'people', 'meals', 'days', 'kit', 'diet', 'vibe', 'target', 'allergies', 'dislikes', 'pantry', 'budget'];
const PRESETS = { cut: { kcal: 1800, p: 140 }, maintain: { kcal: 2300, p: 120 }, bulk: { kcal: 2900, p: 160 } };
const DEFAULTS = {
  store: 'leclerc', kids: 0, who: ['e1'], eaters: { e1: { name: '', kcal: 0, p: 0 } },
  meals: ['b', 'l', 'd'], days: 10, prep: true, cookDays: [6, 2],
  kit: ['stove', 'oven', 'micro'], diet: 'none', cuisines: [], vibes: [], explore: 1,
  allergies: [], dislikes: [], budget: 80,
};

const fresh = () => ({
  lang: (navigator.language || 'fr').startsWith('fr') ? 'fr' : 'en', profile: structuredClone(DEFAULTS), used: false, pantry: {}, runs: [],
  theme: { name: 'glass', accent: 'pulp', calm: false }, taste: { love: [], nope: [], cu: {} }, recent: [], fact: 0, plate: {},
  tour: false, assist: { off: false, tips: {} },
});
// Anciens profils (adultes + objectif global) -> profils de mangeurs e1..en.
function migrateProfile(p) {
  p = p || {};
  if (p.adults !== undefined || p.target !== undefined) {
    const n = Math.max(1, +p.adults || 1), eaters = {}, who = [];
    for (let i = 0; i < n; i++) {
      const id = 'e' + (i + 1);
      eaters[id] = { name: '', kcal: p.target?.on ? +p.target.kcal || 0 : 0, p: p.target?.on ? +p.target.p || 0 : 0 };
      who.push(id);
    }
    const { adults, target, ...rest } = p;
    return { ...structuredClone(DEFAULTS), ...rest, kids: p.kids ?? 0, who, eaters };
  }
  const out = { ...structuredClone(DEFAULTS), ...p };
  if (!out.eaters || typeof out.eaters !== 'object' || !Object.keys(out.eaters).length) out.eaters = { e1: { name: '', kcal: 0, p: 0 } };
  for (const id of Object.keys(out.eaters)) out.eaters[id] = { name: '', kcal: 0, p: 0, ...out.eaters[id] };
  out.who = (Array.isArray(out.who) ? out.who : []).filter(id => out.eaters[id]);
  if (!out.who.length) out.who = [Object.keys(out.eaters)[0]];
  return out;
}
// v2.7.0 : les 1 000 recettes générées (ids « g- ») ont été retirées ; on remplace celles d'un plan déjà fait.
function replaceGone(r) {
  const kept = r.slots.filter(s => R[s.r]);
  for (const s of r.slots.filter(x => !R[x.r])) {
    const arr = [...kept, s];
    if (!P.swap(arr, arr.length - 1, r.a, r.snap || {})) { delete r.slots; delete r.list; return; }
    kept.push(s);
  }
  r.list = P.shopping(r.slots, r.a, r.snap || {});
  r.checked = Object.fromEntries(Object.entries(r.checked || {}).filter(([id]) => r.list.items.some(x => x.id === id && x.packs)));
}
function migrateState(st) {
  st.profile = migrateProfile(st.profile);
  if (!st.plate || typeof st.plate !== 'object' || Array.isArray(st.plate)) st.plate = {};
  if (!st.assist || typeof st.assist !== 'object') st.assist = { off: false, tips: {} };
  if (typeof st.assist.off !== 'boolean') st.assist.off = false;
  if (!st.assist.tips || typeof st.assist.tips !== 'object') st.assist.tips = {};
  if (typeof st.tour !== 'boolean') st.tour = !!st.tour;
  st.runs = (st.runs || []).map(r => {
    if (r.a) r.a = migrateProfile(r.a);
    if (r.slots && r.a && r.slots.some(s => !R[s.r])) replaceGone(r);
    if (r.slots) r.slots = r.slots.map(s => (s.scales ? s : { ...s, scales: P.scalesFor(R[s.r], s.meal, r.a) }));
    return r;
  });
  const known = ids => (Array.isArray(ids) ? ids.filter(id => R[id]) : []);
  if (st.taste) { st.taste.love = known(st.taste.love); st.taste.nope = known(st.taste.nope); }
  st.recent = known(st.recent);
  return st;
}
let S = (() => { try { return migrateState({ ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }); } catch { return fresh(); } })();
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); C.push(S); };

const ui = {
  auth: C.enabled ? 'loading' : 'local', user: null, authErr: '', em: '',
  tab: 'fridge', run: null, seg: 'days', fseg: 'hub', wiz: null, dir: 1, sheet: null, closing: false, setup: null, q: '', toast: '',
  tour: S.tour ? -1 : 0, bubble: null, tipIdx: 0,
  reg: '', emeal: '', elimit: 40, mine: false,
  fridge: { days: 3, ppl: 2, meals: ['l', 'd'], miss: false, res: null },
  tonight: { meal: 'd', ppl: 1, maxTime: 0, miss: true, limit: 6 },
};

// ---------- utilitaires ----------
const t = (k, v = {}) => String(T[S.lang][k] ?? T.fr[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const nm = n => n[S.lang === 'fr' ? 0 : 1] ?? n[1] ?? n[0];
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
const scope = s => (s === 'w' ? ui.wiz.a : s === 'f' ? ui.fridge : s === 'n' ? ui.tonight : s === 's' ? ui.setup : ui.sheet?.draft);
const label = (list, id) => nm((list.find(x => x[0] === id) || [null, ['', '']])[1]);
const labels = (list, ids) => ids.map(id => label(list, id)).join(', ') || t('none');
const storeName = a => (STORES.find(s => s.id === a.store) || STORES[0]).name;
const eaterList = a => Object.keys(a.eaters || {});
const eaterName = (a, id) => { const e = a.eaters?.[id]; return String(e?.name || '').trim() || t('eaterN', { n: Math.max(1, eaterList(a).indexOf(id) + 1) }); };
const goalBits = e => [e?.kcal > 0 ? `${num(e.kcal)} kcal` : t('noGoal'), e?.kcal > 0 && e?.p > 0 ? `${num(e.p)} g` : ''].filter(Boolean).join(' · ');
const dur = m => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
const pantryCount = () => Object.values(S.pantry).filter(v => v > 0).length;
const top = () => scrollTo({ top: 0, behavior: 'instant' });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const calm = () => document.documentElement.classList.contains('calm');
let DN = null;
const country = c => { if (!c) return ''; if (!DN || DN.l !== S.lang) DN = { l: S.lang, f: new Intl.DisplayNames([loc()], { type: 'region' }) }; try { return DN.f.of(c); } catch { return c; } };
const taste = a => ({ ...a, love: S.taste.love, nope: S.taste.nope, loveCu: S.taste.cu, recent: S.recent });

function amount(id, n) {
  const u = ING[id].u;
  if (u === 'pc') return `${num(n, 1)} ${n > 1 ? t('pcs') : t('pcs').replace(/s$/, '')}`;
  if (n >= 1000) return `${num(n / 1000, 2)} ${u === 'g' ? 'kg' : 'L'}`;
  return `${num(n >= 20 ? Math.round(n / 5) * 5 : n, 0)} ${u}`;
}
const packLabel = (id, packs) => `${packs} × ${amount(id, ING[id].p)}`;

const I = Object.fromEntries(Object.entries({
  calendar: '<rect x="3" y="4" width="18" height="18" rx="4"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  utensils: '<path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3Zm0 0v7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  fridge: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M5 10h14M9 5v2M9 13v3"/>',
  plate: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/>',
  basket: '<path d="M4 10h16l-1.5 9h-13ZM8 10l2-6M16 10l-2-6M9 14v2M15 14v2"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path class="ck" d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>',
  swap: '<path d="M17 3l4 4-4 4M3 7h18M7 21l-4-4 4-4M21 17H3"/>',
  heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  ai: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
}).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));

// Chiffres qui défilent : <b data-num="12.5" data-fmt="money">
const FMT = { money, int: v => num(v), kcal: v => num(v) };
function countUp() {
  document.querySelectorAll('[data-num]').forEach(el => {
    const to = +el.dataset.num, from = el._v ?? 0;
    el._v = to;
    if (from === to || calm()) return;
    const f = FMT[el.dataset.fmt || 'int'];
    let t0 = 0;
    const step = now => {
      if (!t0) t0 = now;
      const k = Math.min(1, (now - t0) / 750), e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
      if (el._v !== to) return;
      el.textContent = f(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const N = (v, fmt = 'int') => `<b class="tab" data-num="${v}" data-fmt="${fmt}">${FMT[fmt](v)}</b>`;

// ---------- petits composants ----------
const radio = on => `<span class="radio ${on ? 'on' : ''}">${I.check}</span>`;
const chip = (s, k, v, lab, on, isNum) => `<button class="chip ${on ? 'on' : ''}" data-a="tog" data-s="${s}" data-k="${k}" data-v="${v}" ${isNum ? 'data-num-v="1"' : ''} aria-pressed="${on}">${lab}</button>`;
const chips = (s, k, list, cur) => `<div class="chips">${list.map(([id, n]) => chip(s, k, id, nm(n), cur.includes(id))).join('')}</div>`;
const stepper = (s, k, lab, v, min, max, d = 1) => `<div class="row"><span class="grow">${lab}</span><div class="stepper">
  <button data-a="inc" data-s="${s}" data-k="${k}" data-d="${-d}" data-min="${min}" data-max="${max}" aria-label="−" ${v <= min ? 'disabled' : ''}>${I.minus}</button>
  ${N(v)}
  <button data-a="inc" data-s="${s}" data-k="${k}" data-d="${d}" data-min="${min}" data-max="${max}" aria-label="+" ${v >= max ? 'disabled' : ''}>${I.plus}</button></div></div>`;
const switchRow = (s, k, lab, desc, on) => `<button class="row" data-a="sw" data-s="${s}" data-k="${k}" role="switch" aria-checked="${on}">
  <span class="grow">${lab}${desc ? `<small>${desc}</small>` : ''}</span><span class="sw ${on ? 'on' : ''}"><i></i></span></button>`;
// Contrôle segmenté avec pastille qui glisse
const seg = (key, opts, cur, act = 'seg') => {
  const i = Math.max(0, opts.findIndex(o => o[0] === cur));
  return `<div class="seg" style="--n:${opts.length};--i:${i}"><span class="pill"></span>${opts.map(([v, lab]) => `<button class="${v === cur ? 'on' : ''}" data-a="${act}" data-k="${key}" data-v="${v}">${lab}</button>`).join('')}</div>`;
};
const search = () => `<label class="search">${I.search}<input type="search" placeholder="${t('search')}" value="${esc(ui.q)}" data-in="q" autocomplete="off" enterkeyhint="search"></label>`;
const empty = (title, desc, btn = '') => `<section class="card empty"><h2 class="h2">${title}</h2><p class="sub">${desc}</p>${btn}</section>`;
const backToMonth = () => `<button class="btn" data-a="tab" data-v="month">${t('tab_month')}</button>`;
const photo = (r, cls = '') => (r.ph ? `<img class="${cls}" src="assets/recipes/${r.ph}" alt="" loading="lazy" decoding="async">` : '');
const mealEmoji = m => ({ b: '🥣', l: '🍽️', s: '🍎', d: '🍲' }[m] || '🍴');

// ---------- écran Mois ----------
function viewMonth() {
  const runs = [...S.runs].sort((a, b) => a.start.localeCompare(b.start));
  const month = runs[0] ? P.parse(runs[0].start) : new Date();
  const head = `<header class="top"><span class="brand"><img src="icon.svg" alt="" width="28" height="28">Prep Fiction</span><button class="icon-btn" data-a="settings" aria-label="${t('settings')}">${I.sliders}</button></header>
    <h1 class="lt">${cap(month.toLocaleDateString(loc(), { month: 'long', year: 'numeric' }))}</h1>`;
  if (!runs.length) return head + empty(t('emptyT'), t('emptyD'), `<button class="btn" data-a="setup">${t('planMonth')}</button>`);
  const planned = runs.filter(r => r.list);
  const spent = sum(planned, r => r.list.total);
  const budget = sum(runs, r => r.budget);
  const saved = sum(planned, r => r.list.pantrySaved + r.list.storeSaved);
  return `${head}
  <section class="card hero">
    <p class="label">${t('monthBudget')}</p>
    <p class="big">${N(spent, 'money')}</p>
    <p class="sub">${t('of', { x: money(budget) })}</p>
    <div class="bar"><i style="transform:scaleX(${budget ? Math.min(1, spent / budget) : 0})"></i></div>
    ${saved > 0.005 ? `<p class="saved"><mark>${money(saved)}</mark> ${t('saved')}</p>` : ''}
  </section>
  ${todayCard()}
  <h2 class="sh">${t('runs')}</h2>
  <div class="group">${runs.map(r => {
    const st = !r.list ? t('stTodo') : r.list.items.every(x => !x.packs || r.checked[x.id]) ? t('stDone') : t('stReady');
    return `<button class="row" data-a="openRun" data-id="${r.id}"><span class="badge ${r.list ? 'on' : ''}">${r.n}</span>
      <span class="grow">${t('run', { n: r.n })}<small>${range(r)} · ${storeName(r.a || S.profile)}</small></span>
      <span class="end"><b class="tab">${money(r.list ? r.list.total : r.budget)}</b><small>${st}</small></span>${I.chevR}</button>`;
  }).join('')}</div>
  <button class="btn ghost" data-a="setup">${t('editMonth')}</button>`;
}

function todayCard() {
  const today = P.iso(new Date());
  const r = S.runs.find(x => x.slots && x.start <= today && today <= P.addDays(x.start, x.days - 1));
  if (!r) return '';
  const d = Math.round((P.parse(today) - P.parse(r.start)) / 864e5);
  const items = P.MEALS.filter(m => r.a.meals.includes(m)).map(m => [m, r.slots.findIndex(s => s.meal === m && P.covers(s, d))]).filter(([, i]) => i >= 0);
  if (!items.length) return '';
  return `<h2 class="sh">${t('today')}</h2><div class="rail">${items.map(([m, i]) => {
    const x = R[r.slots[i].r];
    return `<button class="tcard ${x.ph ? '' : 'np'}" data-a="slot" data-run="${r.id}" data-i="${i}">${photo(x) || `<span class="tc-ph">${mealEmoji(x.m)}</span>`}<span class="tc-t"><small>${t('m_' + m)}</small>${esc(nm(x.n))}</span></button>`;
  }).join('')}</div>`;
}

function factCard() {
  const f = FACTS[S.fact % FACTS.length];
  return `<section class="card fact" data-a="fact" role="button" tabindex="0">
    <span class="fi">${I.bulb}</span><p data-key="f${S.fact % FACTS.length}" class="ft">${nm(f)}</p><small class="label">${t('nextFact')}</small></section>`;
}

// ---------- écran Plan ----------
function curRun() {
  const planned = S.runs.filter(r => r.slots).sort((a, b) => a.start.localeCompare(b.start));
  return planned.find(r => r.id === ui.run) || planned[0];
}

function runSwitch(r) {
  const planned = S.runs.filter(x => x.slots).sort((a, b) => a.start.localeCompare(b.start));
  if (planned.length < 2) return '';
  return seg('run', planned.map(x => [x.id, t('run', { n: x.n })]), r.id, 'pickRun');
}

function viewPlan() {
  const r = curRun();
  if (!r) return `<header class="subtop"><button class="icon-btn" data-a="tab" data-v="month" aria-label="${t('back')}">${I.chevL}</button><h1 class="lt sm">${t('tab_plan')}</h1></header>` + empty(t('noPlanT'), t('noPlanD'), backToMonth());
  const L = r.list, over = L.total - r.budget, saved = L.pantrySaved + L.storeSaved;
  const stats = P.targetStats(r.slots, r.a);
  const prot = stats.length ? sum(stats, s => s.p) / stats.length : 0;
  const single = stats.length === 1 ? stats[0] : null;
  const protLabel = single?.on && single.pTarget > 0 ? t('proteinDayGoal', { x: num(single.pTarget) + ' g' }) : t('proteinDay');
  return `<header class="subtop"><button class="icon-btn" data-a="tab" data-v="month" aria-label="${t('back')}">${I.chevL}</button><h1 class="lt sm">${t('run', { n: r.n })}</h1></header>
  ${runSwitch(r)}
  <p class="sub">${range(r)} · ${storeName(r.a)}</p>
  <section class="ticket">
    <div class="tk-row"><span class="label">${t('total')}</span><span class="label">${t('budgetOf', { x: money(r.budget) })}</span></div>
    <p class="big">${N(L.total, 'money')}</p>
    <div class="tk-grid">
      <div>${N(L.servings)}<small>${t('portions')}</small></div>
      <div>${N(L.servings ? L.total / L.servings : 0, 'money')}<small>${t('perServing')}</small></div>
      <div>${N(Math.round(prot))}<small>${protLabel}</small></div>
    </div>
    ${stats.length > 1 ? `<p class="sub">${stats.map(s => `${esc(eaterName(r.a, s.id))} : ${num(Math.round(s.kcal))}${s.on ? ` / ${num(s.kcalTarget)}` : ''} kcal · ${num(Math.round(s.p))}${s.on && s.pTarget ? ` / ${num(s.pTarget)}` : ''} g`).join(' — ')}</p>` : ''}
    ${saved > 0.005 ? `<p class="saved"><mark>${money(saved)}</mark> ${t('saved')}<small>${t('savedHow', { a: money(L.pantrySaved), b: money(L.storeSaved) })}</small></p>` : ''}
  </section>
  ${over > 0.005 ? `<p class="note warn">${t('over', { x: money(over), s: storeName(r.a) })}</p>` : ''}
  ${stats.filter(s => s.kcalMiss || s.pMiss).map(s => `<p class="note warn">${[s.kcalMiss ? t('targetMissK', { n: esc(eaterName(r.a, s.id)), got: num(Math.round(s.kcal)), want: num(s.kcalTarget) }) : '', s.pMiss ? t('targetMissP', { n: esc(eaterName(r.a, s.id)), got: num(Math.round(s.p)), want: num(s.pTarget) }) : ''].filter(Boolean).join(' ')}</p>`).join('')}
  ${(r.missing || []).length ? `<p class="note warn">${t('noRecipe', { m: r.missing.map(m => t('m_' + m)).join(', ') })}</p>` : ''}
  ${seg('seg', [['days', t('days')], ['sessions', t('sessions')]], ui.seg)}
  <div data-key="seg-${ui.seg}" class="stack">${ui.seg === 'days' ? planDays(r) : planSessions(r)}</div>`;
}

function slotRow(r, i, extra = '') {
  const s = r.slots[i], x = R[s.r];
  return `<button class="row rrow" data-a="slot" data-i="${i}">${x.ph ? `<span class="thumb">${photo(x)}</span>` : `<span class="thumb np emoji">${mealEmoji(x.m)}</span>`}
    <span class="grow"><small class="up">${t('m_' + s.meal)}${x.c ? ' · ' + country(x.c) : ''}</small>${esc(nm(x.n))}<small>${extra}</small></span>${I.chevR}</button>`;
}

const slotKcal = (s, a) => {
  const sc = Object.values(s.scales || { _: s.scale ?? 1 });
  if (!sc.length) return '';
  const k = R[s.r].k[0], lo = Math.round(k * Math.min(...sc)), hi = Math.round(k * Math.max(...sc));
  return lo === hi ? num(lo) : `${num(lo)}–${num(hi)}`;
};

function planDays(r) {
  let h = '';
  const meals = P.MEALS.filter(m => r.a.meals.includes(m));
  const who = (r.a.who || []).filter(id => r.a.eaters?.[id]);
  const scOf = (s, id) => s.scales?.[id] ?? s.scale ?? 1;
  for (let d = 0; d < r.days; d++) {
    const found = meals.map(m => r.slots.findIndex(s => s.meal === m && P.covers(s, d))).filter(i => i >= 0);
    let heading;
    if (who.length <= 1) {
      const id = who[0];
      const kcal = sum(found, i => R[r.slots[i].r].k[0] * scOf(r.slots[i], id));
      const e = r.a.eaters?.[id];
      heading = `${num(kcal)}${e && e.kcal > 0 ? ` / ${num(e.kcal)}` : ''} kcal`;
    } else {
      const ks = who.map(id => sum(found, i => R[r.slots[i].r].k[0] * scOf(r.slots[i], id)));
      const lo = Math.round(Math.min(...ks)), hi = Math.round(Math.max(...ks));
      heading = `${lo === hi ? num(lo) : `${num(lo)}–${num(hi)}`} kcal`;
    }
    h += `<h2 class="sh">${day(P.addDays(r.start, d))}<span class="tab">${heading}</span></h2><div class="group">${found.map(i => {
      const s = r.slots[i];
      const meta = s.cook === d ? '' : ' · ' + (r.a.prep ? t('preppedOn', { d: day(P.addDays(r.start, s.cook), { weekday: 'short' }) }) : t('leftovers'));
      return slotRow(r, i, `${slotKcal(s, r.a)} kcal${meta}`);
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
    return `<section class="card session ${done ? 'done' : ''}">
      <div class="tk-row"><h2 class="h2">${t('session', { d: day(P.addDays(r.start, c)) })}</h2><small class="label">${I.clock}${t('cumTime', { x: dur(mins) })}</small></div>
      <div class="group inset">${list.map(([s, i]) => slotRow(r, i, `${t('servingsN', { n: num(s.len * ppl, 1) })}${s.freeze ? ' · ' + t('freeze') : ''}`)).join('')}</div>
      <button class="btn ${done ? 'ghost' : ''}" data-a="cooked" data-c="${c}">${done ? t('cookedDone') : t('cooked')}</button>
    </section>`;
  }).join('');
}

// ---------- écran Liste ----------
function viewList() {
  const r = curRun();
  if (!r) return `<h1 class="lt">${t('tab_list')}</h1>` + empty(t('noPlanT'), t('noPlanD'), backToMonth());
  const buy = r.list.items.filter(x => x.packs > 0), home = r.list.items.filter(x => x.have > 0);
  const left = sum(buy.filter(x => !r.checked[x.id]), x => x.price);
  const done = buy.filter(x => r.checked[x.id]).length;
  return `${runSwitch(r)}
  <header class="top"><h1 class="lt">${t('tab_list')}</h1><button class="icon-btn" data-a="share" aria-label="${t('share')}">${I.share}</button></header>
  <section class="card hero"><p class="label">${storeName(r.a)} · ${range(r)}</p><p class="big">${N(left, 'money')}</p>
    <p class="sub">${t('leftOf', { a: done, b: buy.length, x: money(r.list.total) })}</p>
    <div class="bar"><i style="transform:scaleX(${buy.length ? done / buy.length : 0})"></i></div></section>
  ${AISLES.map(([aid, lab]) => {
    const xs = buy.filter(x => ING[x.id].a === aid);
    if (!xs.length) return '';
    return `<h2 class="sh">${nm(lab)}</h2><div class="group">${xs.map(x => {
      const on = !!r.checked[x.id];
      return `<button class="row check ${on ? 'on' : ''}" data-a="check" data-id="${x.id}" aria-pressed="${on}">${radio(on)}
 <span class="grow">${esc(nm(ING[x.id].n))}<small>${packLabel(x.id, x.packs)}</small></span><span class="tab price">${money(x.price)}</span></button>`;
    }).join('')}</div>`;
  }).join('')}
  ${home.length ? `<h2 class="sh">${t('atHome')}</h2><div class="group">${home.map(x => `<div class="row"><span class="grow">${esc(nm(ING[x.id].n))}<small>${amount(x.id, x.have)}</small></span></div>`).join('')}</div>` : ''}
  <p class="foot">${t('basics')}</p>`;
}

// ---------- écran Explorer ----------
function viewExplore() {
  const q = norm(ui.q);
  const mine = taste(S.profile);
  let list = RECIPES.filter(r => (!ui.reg || r.cu === ui.reg) && (!ui.emeal || P.fitsMeal(r, ui.emeal))
    && (!ui.mine || P.allowed(r, mine))
    && (!q || norm(`${nm(r.n)} ${r.nn || ''} ${country(r.c)}`).includes(q)));
  const love = new Set(S.taste.love);
  list = list.sort((a, b) => love.has(b.id) - love.has(a.id) || !!b.ph - !!a.ph);
  const shown = list.slice(0, ui.elimit);
  const regs = [['', t('allRegions')], ...CUISINES.map(([id, n]) => [id, nm(n)])];
  return `<header class="subtop"><button class="icon-btn" data-a="fhub" aria-label="${t('back')}">${I.chevL}</button><h1 class="lt sm">${t('tab_explore')}</h1></header>
  ${search()}
  <div class="rail chips-rail">${regs.map(([id, lab]) => `<button class="chip ${ui.reg === id ? 'on' : ''}" data-a="reg" data-v="${id}">${lab}</button>`).join('')}</div>
  ${seg('emeal', [['', t('all')], ['b', t('m_b')], ['l', t('mainDish')], ['s', t('m_s')]], ui.emeal)}
  <div class="tk-row"><p class="label">${t('exploreN', { n: num(list.length) })}</p>
    <button class="mini-sw" data-a="mine" role="switch" aria-checked="${ui.mine}"><span class="label">${t('forMe')}</span><span class="sw sm ${ui.mine ? 'on' : ''}"><i></i></span></button></div>
  <div class="grid">${shown.map(r => `<button class="rcard ${r.ph ? '' : 'np'}" data-a="rec" data-id="${r.id}" data-key="${r.id}">
      ${r.ph ? `<span class="rimg">${photo(r)}</span>` : `<span class="rimg np"><span class="rimg-ph">${mealEmoji(r.m)}</span></span>`}
      ${love.has(r.id) ? `<span class="lv">${I.heart}</span>` : ''}
      <span class="rmeta"><b>${esc(nm(r.n))}</b><small>${r.c ? country(r.c) + ' · ' : ''}${r.t} min</small></span></button>`).join('')}</div>
  ${list.length > shown.length ? `<button class="btn ghost" data-a="more">${t('more')}</button>` : ''}
  ${factCard()}
  <p class="foot">${t('creditsShort')}</p>`;
}

// ---------- écran Frigo ----------
function pantryPick() {
  const q = norm(ui.q);
  return AISLES.map(([aid, lab]) => {
    const ids = Object.keys(ING).filter(id => ING[id].a === aid && (aid !== 'world' || S.pantry[id] || q) && (!q || norm(nm(ING[id].n)).includes(q)));
    if (!ids.length) return '';
    return `<h2 class="sh">${nm(lab)}</h2><div class="group">${ids.map(id => {
      const h = S.pantry[id] || 0;
      return `<div class="row"><span class="grow">${esc(nm(ING[id].n))}${h ? `<small>${amount(id, h)}</small>` : ''}</span><div class="stepper">
 ${h ? `<button data-a="pan" data-id="${id}" data-d="-1" aria-label="−">${I.minus}</button>` : ''}
        <button data-a="pan" data-id="${id}" data-d="1" aria-label="+">${I.plus}</button></div></div>`;
    }).join('')}</div>`;
  }).join('');
}

function dislikePick(a) {
  const q = norm(ui.q);
  const ids = Object.keys(ING).filter(id => (ING[id].a !== 'world' || a.dislikes.includes(id) || q) && (!q || norm(nm(ING[id].n)).includes(q)))
    .sort((x, y) => a.dislikes.includes(y) - a.dislikes.includes(x));
  return `<div class="chips">${ids.slice(0, 120).map(id => chip('w', 'dislikes', id, esc(nm(ING[id].n)), a.dislikes.includes(id))).join('')}</div>`;
}

const QUICK_IDS = ['eggs', 'onion', 'garlic', 'tomato', 'pasta', 'rice', 'potato', 'chicken', 'cream', 'emmental', 'milk', 'bread', 'mushroom', 'carrot', 'spinach', 'lentils', 'chickpeas', 'tuna', 'banana', 'oats'];
const PLATE_IDS = ['pasta', 'crushed', 'tomato', 'rice', 'chicken', 'eggs', 'potato', 'onion', 'garlic', 'emmental', 'cream', 'milk', 'bread', 'banana', 'oats', 'oil', 'flour', 'sugar', 'butter', 'lentils', 'chickpeas', 'tuna', 'spinach', 'zucchini'];
const plateDefault = id => {
  const g = ING[id];
  if (g.u === 'pc') return 1;
  if (id === 'oil') return 15;
  if (g.p <= 100) return 10;
  return 100;
};
const plateKey = q => String(Math.round(q * 100) / 100);

function tonightQuick() {
  return QUICK_IDS.filter(id => ING[id] && !(S.pantry[id] > 0)).slice(0, 8);
}

function tonightRow(x, ppl) {
  const { r, missing } = x;
  const miss = missing.map(m => (m.short ? t('shortItem', { x: esc(nm(ING[m.id].n)) }) : esc(nm(ING[m.id].n)))).join(', ');
  const meta = [t('min', { n: r.t }), `${num(r.k[0])} kcal`, `${num(r.k[1])} ${t('protShort')}`].join(' · ');
  return `<button class="row rrow idea" data-a="frec" data-id="${r.id}" data-n="${ppl}">${r.ph ? `<span class="thumb">${photo(r)}</span>` : `<span class="thumb np emoji">${mealEmoji(r.m)}</span>`}
    <span class="grow"><small class="up">${meta}</small><span class="ttl">${esc(nm(r.n))}</span>${missing.length ? `<small class="miss">${t('missingList', { x: miss })}</small>` : ''}</span>
    ${missing.length ? '' : `<span class="tag">${t('readyBadge')}</span>`}${I.chevR}</button>`;
}

function viewTonight() {
  const f = ui.tonight;
  const items = Object.keys(S.pantry).filter(id => S.pantry[id] > 0 && ING[id]);
  const quick = tonightQuick();
  const kit = S.profile.kit || [];
  const sub = `${t('m_' + f.meal)} · ${f.ppl === 1 ? t('oneServing') : t('servingsN', { n: f.ppl })} · ${f.maxTime ? t('minMax', { n: f.maxTime }) : t('anyTime')} · ${labels(KIT, kit)}`;
  let h = `<p class="sub">${t('tonightSub')}</p>
  ${seg('meal', [['d', t('m_d')], ['l', t('m_l')], ['b', t('m_b')], ['s', t('m_s')]], f.meal, 'nseg')}
  <section class="card pantry-card">
    <div class="tk-row"><p class="label">${t('whatIHave')}</p><button class="edit-link" data-a="editPantry">${t('edit')}</button></div>
    ${items.length ? `<div class="chips">${items.slice(0, 6).map(id => `<button class="chip on sm" data-a="editPantry">${esc(nm(ING[id].n))}</button>`).join('')}${items.length > 6 ? `<button class="chip sm" data-a="editPantry">+${items.length - 6}</button>` : ''}</div>` : `<p class="sub">${t('pantryEmptyTonight')}</p>`}
    ${quick.length ? `<div class="quick"><p class="label">${t('quickAdd')}</p><div class="chips">${quick.slice(0, items.length ? 4 : 8).map(id => `<button class="chip add" data-a="nquick" data-id="${id}">${I.plus}${esc(nm(ING[id].n))}</button>`).join('')}</div></div>` : ''}
  </section>`;
  const plateLink = `<div class="group"><button class="row" data-a="goPlate"><span class="grow">${t('plateCard')}<small>${t('plateCardD')}</small></span>${I.chevR}</button></div>`;
  if (!items.length) return `${h}<p class="note">${t('tonightEmptyP')}</p>${plateLink}`;
  const res = P.tonight(S.pantry, taste(S.profile), { meal: f.meal, ppl: f.ppl, maxTime: f.maxTime, allowMissing: f.miss });
  const { ready, almost } = res, lim = f.limit;
  h += `<div class="group"><button class="row" data-a="nfilters"><span class="grow">${t('tonightFilters')}<small>${esc(sub)}</small></span>${I.chevR}</button></div>`;
  if (ready.length) h += `<h2 class="sh">${t('readyNow')}<span class="tab">${ready.length}</span></h2><div class="group">${ready.slice(0, lim).map(x => tonightRow(x, f.ppl)).join('')}</div>`;
  else h += `<p class="note">${almost.length ? t('tonightNoneReady') : t('tonightNone')}</p>`;
  if (almost.length) h += `<h2 class="sh">${t('almostNow')}<span class="tab">${almost.length}</span></h2><div class="group">${almost.slice(0, lim).map(x => tonightRow(x, f.ppl)).join('')}</div>`;
  if (ready.length > lim || almost.length > lim) h += `<button class="btn ghost" data-a="nmore">${t('more')}</button>`;
  h += plateLink + `<p class="foot">${t('tonightProfileNote')}</p>`;
  return h;
}

function viewPlate() {
  const ids = Object.keys(S.plate).filter(id => ING[id] && S.plate[id] > 0);
  const items = ids.map(id => [id, S.plate[id]]);
  const macro = P.itemsMacro(items);
  const idx = P.storeIdx(S.profile.store);
  const cost = P.itemsCost(items, idx);
  const q = norm(ui.q);
  let add;
  if (ui.q) {
    const list = Object.keys(ING).filter(id => norm(nm(ING[id].n)).includes(q))
      .sort((a, b) => (a.startsWith('w_') - b.startsWith('w_')) || nm(ING[a].n).localeCompare(nm(ING[b].n), loc())).slice(0, 40);
    add = list.length ? `<div class="group">${list.map(id => {
      const def = plateDefault(id), cur = S.plate[id];
      return `<button class="row" data-a="padd" data-id="${id}"><span class="grow">${esc(nm(ING[id].n))}<small>${num(Math.round(P.ingMacro(id, def)[0]))} kcal · ${amount(id, def)}</small></span>${cur > 0 ? `<span class="label tab">${amount(id, cur)}</span>` : I.plus}</button>`;
    }).join('')}</div>` : `<p class="note">${t('noMatch')}</p>`;
  } else {
    add = `<div class="quick"><p class="label">${t('plateQuick')}</p><div class="chips">${PLATE_IDS.map(id => `<button class="chip add" data-a="padd" data-id="${id}">${I.plus}${esc(nm(ING[id].n))}</button>`).join('')}</div></div>`;
  }
  return `<p class="sub">${t('plateSub')}</p>
  ${items.length ? `<section class="card hero plate-card">
    <div class="tk-row"><p class="label">${t('plateTotal')}</p><button class="edit-link" data-a="plateClear">${t('plateClear')}</button></div>
    <p class="big">${num(Math.round(macro[0]))}<span class="unit"> kcal</span></p>
    <div class="plate-grid">
      <div><b class="tab">${num(macro[1], 1)} g</b><small>${t('prot')}</small></div>
      <div><b class="tab">${num(macro[2], 1)} g</b><small>${t('carbs')}</small></div>
      <div><b class="tab">${num(macro[3], 1)} g</b><small>${t('fat')}</small></div>
      <div><b class="tab">${money(cost)}</b><small>${t('plateCost')}</small></div>
    </div>
  </section>
  <div class="group">${items.map(([id, qty]) => {
    const m = P.ingMacro(id, qty), c = P.ingCost(id, qty, idx);
    return `<div class="row plate-row"><span class="grow">${esc(nm(ING[id].n))}<small>${num(Math.round(m[0]))} kcal · ${num(m[1], 1)} g ${t('protShort')} · ${money(c)}</small></span>
      <span class="pqty"><input class="num" type="number" inputmode="decimal" min="0" step="${ING[id].u === 'pc' ? 1 : 50}" data-in="plateq" data-id="${id}" value="${plateKey(qty)}" aria-label="${esc(nm(ING[id].n))}"><small>${ING[id].u === 'pc' ? t('pcs') : ING[id].u}</small></span>
      <button class="rm" data-a="premove" data-id="${id}" aria-label="${t('remove')}">${I.x}</button></div>`;
  }).join('')}</div>` : `<p class="note">${t('plateEmpty')}</p>`}
  ${search()}
  ${add}
  <p class="foot">${t('plateFoot')}</p>`;
}

function viewHub() {
  const n = pantryCount();
  return `<header class="top"><h1 class="lt">${t('tab_fridge')}</h1><button class="icon-btn" data-a="settings" aria-label="${t('settings')}">${I.sliders}</button></header>
  <p class="sub">${t('hubSub')}</p>
  <div class="tiles">
    <button class="tile" data-a="goTonight"><span class="ti">${I.utensils}</span><span class="tg">${t('tonight')}</span><small>${t('tonightCardD')}</small>${I.chevR}</button>
    <button class="tile acc" data-a="goPlate"><span class="ti">${I.plate}</span><span class="tg">${t('plateTitle')}</span><small>${t('plateCardD')}</small>${I.chevR}</button>
  </div>
  <div class="group">
    <button class="row" data-a="goPantry"><span class="badge">${I.fridge}</span><span class="grow">${t('myPantry')}${n ? `<small>${t('inPantry', { n })}</small>` : ''}</span>${I.chevR}</button>
    <button class="row" data-a="noShop"><span class="badge">${I.basket}</span><span class="grow">${t('cookNow')}<small>${t('noShopD')}</small></span>${I.chevR}</button>
    <button class="row" data-a="goExplore"><span class="badge">${I.globe}</span><span class="grow">${t('hubExplore')}<small>${t('hubExploreD', { n: num(RECIPES.length) })}</small></span>${I.chevR}</button>
    <button class="row" data-a="goDash"><span class="badge">${I.ai}</span><span class="grow">${t('hubDash')}<small>${t('hubDashD')}</small></span>${I.chevR}</button>
  </div>
  ${factCard()}`;
}

function viewFridge() {
  const n = pantryCount();
  const f = ui.fseg || 'hub';
  if (f === 'hub') return viewHub();
  const titles = { tonight: t('tonight'), cook: t('cookNow'), pantry: t('myPantry'), plate: t('plateTitle') };
  const head = `<header class="subtop"><button class="icon-btn" data-a="fhub" aria-label="${t('back')}">${I.chevL}</button><h1 class="lt sm">${titles[f] || ''}</h1></header>`;
  if (f === 'tonight') return `${head}${viewTonight()}`;
  if (f === 'plate') return `${head}${viewPlate()}`;
  if (f === 'pantry') return `${head}<p class="sub">${n ? t('inPantry', { n }) : t('pantryEmpty')}</p>${search()}<div class="stack" data-key="pantry">${pantryPick()}</div>`;
  const c = ui.fridge;
  return `${head}<p class="sub">${t('noShopD')}</p>
  <div class="group">${stepper('f', 'days', t('howManyDays'), c.days, 1, 7)}${stepper('f', 'ppl', t('people'), c.ppl, 1, 8)}</div>
  <div class="chips">${P.MEALS.map(m => chip('f', 'meals', m, t('m_' + m), c.meals.includes(m))).join('')}</div>
  <div class="group">${switchRow('f', 'miss', t('allowMissing'), '', c.miss)}</div>
  <button class="btn" data-a="fridgeGo">${t('whatCanI')}</button>
  ${c.res ? fridgeRes(c.res) : ''}`;
}

function fridgeRes(res) {
  const f = ui.fridge;
  if (!res.out.length) return `<p class="note">${t('nothing')}</p>`;
  const span = x => (x.len > 1 ? t('dayRange', { a: x.from + 1, b: x.from + x.len }) : t('dayOne', { a: x.from + 1 }));
  return `<div class="group" data-key="fres-${res.out.map(x => x.r).join()}">${res.out.map(x => {
    const r = R[x.r];
    return `<button class="row rrow" data-a="frec" data-id="${x.r}" data-n="${x.len * f.ppl}">${r.ph ? `<span class="thumb">${photo(r)}</span>` : `<span class="thumb np emoji">${mealEmoji(r.m)}</span>`}
    <span class="grow"><small class="up">${t('m_' + x.meal)} · ${span(x)}</small>${esc(nm(r.n))}<small>${t('servingsN', { n: x.len * f.ppl })}${x.miss.length ? ' · ' + t('toPick') + ' : ' + x.miss.map(id => esc(nm(ING[id].n))).join(', ') : ''}</small></span>${I.chevR}</button>`;
  }).join('')}</div>
  ${Object.entries(res.uncovered).map(([m, n]) => `<p class="note warn">${t('uncovered', { m: t('m_' + m), n })}</p>`).join('')}`;
}

// ---------- questionnaire ----------
const live = a => { const sv = P.people(a) * a.days * a.meals.length; return t('liveBudget', { n: num(sv), x: money(sv ? a.budget / sv : 0) }); };

const STEP = {
  recap: a => `<div class="group">${STEPS.map(s => `<button class="row" data-a="wgo" data-v="${s}"><span class="grow">${t('r_' + s)}<small>${esc(summary(s, a))}</small></span>${I.chevR}</button>`).join('')}</div>`,
  store: a => `<div class="group">${STORES.map(s => `<button class="row" data-a="set" data-s="w" data-k="store" data-v="${s.id}" aria-pressed="${a.store === s.id}">
    <span class="grow">${s.name}</span><small class="label tab">${s.idx === 1 ? t('avg') : `${s.idx < 1 ? '−' : '+'}${Math.round(Math.abs(1 - s.idx) * 100)} %`}</small>${radio(a.store === s.id)}</button>`).join('')}</div>`,
  people: a => `<div class="group">${eaterList(a).map(id => `<button class="row" data-a="tog" data-s="w" data-k="who" data-v="${id}" aria-pressed="${a.who.includes(id)}"><span class="grow">${esc(eaterName(a, id))}<small>${goalBits(a.eaters[id])}</small></span>${radio(a.who.includes(id))}</button>`).join('')}
    <button class="row" data-a="eaters" data-base="w"><span class="grow">${t('manageEaters')}</span>${I.chevR}</button></div>
    <div class="group">${stepper('w', 'kids', t('kids'), a.kids, 0, 6)}</div>`,
  meals: a => `<div class="group">${P.MEALS.map(m => `<button class="row" data-a="tog" data-s="w" data-k="meals" data-v="${m}" aria-pressed="${a.meals.includes(m)}"><span class="grow">${t('m_' + m)}</span>${radio(a.meals.includes(m))}</button>`).join('')}</div>
    <div class="group">${stepper('w', 'days', t('runDays'), a.days, 2, 16)}</div>`,
  days: a => `<div class="group">${switchRow('w', 'prep', t('prepMode'), a.prep ? t('prepModeD') : t('prepOffD'), a.prep)}</div>
    ${a.prep ? `<div class="chips week">${t('wd').split(',').map((l, k) => chip('w', 'cookDays', k, l, a.cookDays.includes(k), true)).join('')}</div>` : ''}`,
  kit: a => chips('w', 'kit', KIT, a.kit),
  diet: a => `<div class="group">${DIETS.map(([id, n]) => `<button class="row" data-a="set" data-s="w" data-k="diet" data-v="${id}" aria-pressed="${a.diet === id}"><span class="grow">${nm(n)}</span>${radio(a.diet === id)}</button>`).join('')}</div>
    <h2 class="sh">${t('cuisines')}</h2>${chips('w', 'cuisines', CUISINES, a.cuisines)}`,
  vibe: a => `${chips('w', 'vibes', VIBES, a.vibes)}
    <h2 class="sh">${t('explore_q')}</h2>
    <div class="group">${[0, 1, 2].map(k => `<button class="row" data-a="set" data-s="w" data-k="explore" data-v="${k}" data-num-v="1" aria-pressed="${a.explore === k}"><span class="grow">${t('ex' + k)}<small>${t('ex_d' + k)}</small></span>${radio(a.explore === k)}</button>`).join('')}</div>`,
  target: a => `${a.who.filter(id => a.eaters[id]).map(id => { const e = a.eaters[id]; return `<h2 class="sh">${esc(eaterName(a, id))}<span>${goalBits(e)}</span></h2>
    <div class="group">
      <label class="row"><span class="grow">${t('kcalDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="w" data-k="eaters.${id}.kcal" value="${e.kcal}"></label>
      <label class="row"><span class="grow">${t('protDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="w" data-k="eaters.${id}.p" value="${e.p}"></label>
    </div>
    <div class="chips">${Object.keys(PRESETS).map(k => `<button class="chip" data-a="preset" data-id="${id}" data-v="${k}">${t(k)}</button>`).join('')}</div>`; }).join('') || `<p class="note">${t('needEater')}</p>`}`,
  allergies: a => chips('w', 'allergies', ALLERGENS, a.allergies),
  dislikes: a => `${search()}${dislikePick(a)}`,
  pantry: () => `<p class="label">${t('inPantry', { n: pantryCount() })}</p>${search()}${pantryPick()}`,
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
    case 'people': return `${a.who.filter(id => a.eaters[id]).map(id => eaterName(a, id)).join(', ') || t('none')}${a.kids ? ` · ${a.kids} ${t('kids').toLowerCase()}` : ''}`;
    case 'meals': return `${a.meals.map(m => t('m_' + m)).join(', ') || t('none')} · ${t('daysN', { n: a.days })}`;
    case 'days': return a.prep ? `Meal prep · ${[...a.cookDays].sort().map(k => wd[k]).join(' ')}` : t('noPrep');
    case 'kit': return labels(KIT, a.kit);
    case 'diet': return [label(DIETS, a.diet), ...a.cuisines.map(c => label(CUISINES, c))].join(', ');
    case 'vibe': return [labels(VIBES, a.vibes), t('ex' + (a.explore ?? 1))].join(' · ');
    case 'target': { const xs = a.who.filter(id => a.eaters[id] && a.eaters[id].kcal > 0).map(id => `${eaterName(a, id)} ${num(a.eaters[id].kcal)} kcal${a.eaters[id].p ? ` · ${a.eaters[id].p} g` : ''}`); return xs.join(', ') || t('none'); }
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
  const gen = `<button class="btn" data-a="generate" ${ui.busy ? 'disabled aria-busy="true"' : ''}>${ui.busy ? t('generating') : t('generate')}</button>`;
  const foot = step === 'recap'
    ? `${gen}<button class="btn ghost" data-a="wnext">${t('reviewAll')}</button>`
    : last && !w.one ? gen : `<button class="btn" data-a="wnext">${w.one ? t('done') : t('continue')}</button>`;
  return `<div class="wiz" data-key="wiz">
    <header class="wiz-top"><button class="icon-btn" data-a="wback" aria-label="${t('back')}">${I.chevL}</button>
      <div class="dots" style="--p:${prog / STEPS.length}"><i></i></div>
      <span class="label tab count">${prog ? `${prog}/${STEPS.length}` : ''}</span></header>
    <main class="wiz-body ${ui.dir < 0 ? 'back' : ''}" data-key="step-${step}"><div><h1 class="lt">${t('q_' + step)}</h1>${hint ? `<p class="sub">${hint}</p>` : ''}</div>${STEP[step](w.a)}</main>
    <footer class="wiz-foot">${foot}</footer></div>`;
}

function openWizard(r) {
  const a = structuredClone({ ...DEFAULTS, ...(r.a || S.profile) });
  Object.assign(a, { days: r.days, budget: r.budget });
  ui.wiz = { run: r.id, a, i: 0, steps: S.used ? ['recap', ...STEPS] : STEPS, one: false };
  ui.dir = 1;
}

function generate() {
  const w = ui.wiz, a = w.a, r = S.runs.find(x => x.id === w.run);
  a.who = (a.who || []).filter(id => a.eaters?.[id]);
  if (!a.meals.length) return toast(t('needMeal'));
  if (!a.who.length) return toast(t('needEater'));
  Object.assign(r, { a, days: a.days, budget: a.budget, snap: { ...S.pantry }, checked: {}, done: {} });
  const res = P.buildPlan(taste(a), r.start, r.snap);
  r.slots = res.slots;
  r.missing = res.missing;
  r.list = P.shopping(r.slots, a, r.snap);
  S.recent = uniq([...r.slots.map(s => s.r), ...S.recent]).slice(0, 60);
  S.profile = structuredClone(a);
  S.used = true;
  save();
  Object.assign(ui, { wiz: null, run: r.id, tab: 'plan', seg: 'days', q: '' });
  top();
  react('r_gen');
}

// ---------- feuilles ----------
// Moins de 3 jours par course restants : moins de courses que demandé, et le sélecteur l'affiche.
function setupRuns() { const st = ui.setup; st.runs = planRuns(st.when, st.count); st.count = st.runs.length; }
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

const slotSheet = (r, i) => {
  const s = r.slots[i], sc = Object.values(s.scales || {});
  return { id: s.r, servings: s.len * P.people(r.a), scale: sc[0] ?? s.scale ?? 1, unit: P.slotPortion(s, r.a) / Math.max(1, P.people(r.a)), mult: s.len * P.slotPortion(s, r.a), slot: i, store: r.a.store };
};

const SHEETS = {
  setup: () => {
    const st = ui.setup;
    return `<h1 class="lt sm">${t('planMonth')}</h1>
    <div><h2 class="sh">${t('whichMonth')}</h2>${seg('when', [['this', t('thisMonth')], ['next', t('nextMonth')]], st.when, 'setupWhen')}</div>
    <div><h2 class="sh">${t('howMany')}</h2>${seg('count', [['1', '1'], ['2', '2'], ['3', '3']], String(st.count), 'setupCount')}</div>
    ${st.runs.map((x, k) => `<div><h2 class="sh">${t('run', { n: k + 1 })}<span>${t('daysN', { n: x.days })}</span></h2><div class="group">
      <label class="row"><span class="grow">${day(x.start)}</span><input class="num date" type="date" data-in="date" data-k="runs.${k}.start" value="${x.start}"></label>
      ${stepper('s', `runs.${k}.days`, t('runDays'), x.days, 2, 16)}
      <label class="row"><span class="grow">${t('budget')}</span><input class="num" type="number" inputmode="decimal" data-in="num" data-s="s" data-k="runs.${k}.budget" value="${x.budget}"><span class="label">€</span></label>
    </div></div>`).join('')}
    <p class="sub center tab" id="live">${t('totalBudget', { x: money(sum(st.runs, x => x.budget)) })}</p>
    <button class="btn" data-a="setupSave">${t('save')}</button>`;
  },
  recipe: () => {
    const sh = ui.sheet, x = R[sh.id], fr = S.lang === 'fr';
    const n = Math.max(1, sh.servings || 1), unit = sh.unit ?? sh.scale ?? 1, mult = n * unit;
    const idx = P.storeIdx(sh.store || S.profile.store);
    const steps = x.s[fr ? 0 : 1] ?? x.s[1];
    const loved = S.taste.love.includes(x.id), noped = S.taste.nope.includes(x.id);
    const meta = [x.c && country(x.c), t('min', { n: x.t }), x.df !== undefined && t('diff' + x.df), t('keeps', { n: x.fd })].filter(Boolean).join(' · ');
    const cost = P.itemsCost(x.i, idx) * mult;
    const raw = x.i.map(([id, q]) => [id, q, P.ingMacro(id, q * mult)[0], P.ingCost(id, q * mult, idx)]);
    const rawK = sum(raw, a => a[2]);
    const factor = rawK > 0 ? (x.k[0] * mult) / rawK : 0;
    const per = [x.k[0] * unit, x.k[1] * unit];
    return `${x.ph ? `<figure class="hero-ph">${photo(x)}<figcaption>${t('credit', { a: esc(x.cr || '') })}</figcaption></figure>` : `<figure class="hero-ph np"><span class="hero-ph-emoji">${mealEmoji(x.m)}</span></figure>`}
    <div class="rhead"><h1 class="lt sm">${esc(nm(x.n))}</h1>${x.nn && x.nn !== nm(x.n) ? `<p class="native">${esc(x.nn)}</p>` : ''}<p class="sub">${meta}</p></div>
    ${x.sm ? `<p class="lede">${esc(nm(x.sm))}</p>` : ''}
    <div class="duo">
      <button class="btn ghost love ${loved ? 'on' : ''}" data-a="love" aria-pressed="${loved}">${I.heart}${loved ? t('loved') : t('love')}</button>
      <button class="btn ghost nope ${noped ? 'on' : ''}" data-a="nope" aria-pressed="${noped}">${I.ban}${noped ? t('noped') : t('nope')}</button>
    </div>
    <div class="group"><div class="row rserv"><span class="grow">${t('servings')}</span><div class="stepper">
      <button data-a="rserv" data-d="-1" aria-label="−" ${n <= 1 ? 'disabled' : ''}>${I.minus}</button>${N(n)}
      <button data-a="rserv" data-d="1" aria-label="+" ${n >= 24 ? 'disabled' : ''}>${I.plus}</button></div></div></div>
    <div class="macros">${[['kcal', x.k[0] * mult, ''], [t('prot'), x.k[1] * mult, 'g'], [t('carbs'), x.k[2] * mult, 'g'], [t('fat'), x.k[3] * mult, 'g']]
      .map(([l, v, u]) => `<div><b class="tab">${num(v, 1)}${u ? ' ' + u : ''}</b><small>${l}</small></div>`).join('')}</div>
    <p class="label center">${n > 1 ? t('forPortions', { n: num(n) }) : t('perServingCap')}</p>
    <div class="calc-lines">
      ${n > 1 ? `<p>${t('perPortionLine', { k: num(per[0]), p: num(per[1], 1), c: money(cost / n) })}</p>` : ''}
      <p><b>${t('costIngredients', { x: money(cost) })}</b>${n > 1 ? ` · ${t('perServingCost', { x: money(cost / n) })}` : ''}</p>
    </div>
    <h2 class="sh">${t('ingredients')}</h2>
    <div class="group">${raw.map(([id, q, rk, price]) => `<div class="row ing"><span class="grow">${esc(nm(ING[id].n))}<small>${num(Math.round(rk * factor))} kcal · ${money(price)}</small></span><span class="qty tab">${amount(id, q * mult)}</span></div>`).join('')}</div>
    <p class="foot">${t('basics')}</p>
    <h2 class="sh">${t('steps')}</h2>
    ${fr && !x.s[0] ? `<p class="note">${t('english')}</p>` : ''}
    <ol class="steps">${steps.split('|').map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    ${sh.slot !== undefined ? `<button class="btn ghost" data-a="swap">${I.swap}${t('swap')}</button>` : ''}
    ${x.c ? `<p class="foot">${t('source')}</p>` : ''}${x.sr ? `<p class="foot">${t('sourceOrc', { a: esc(x.at || 'Open Recipe Corpus') })}</p>` : ''}`;
  },
  eaters: () => {
    const sh = ui.sheet, base = sh.base === 'w' && ui.wiz ? ui.wiz.a : S.profile;
    if (sh.edit) {
      const d = sh.draft || {}, isNew = sh.edit === 'new';
      return `<h1 class="lt sm">${t(isNew ? 'eaterNew' : 'eaterEdit')}</h1>
      <div class="group">
        <label class="row"><span class="grow">${t('eaterName')}</span><input class="txt" type="text" maxlength="24" autocomplete="off" placeholder="${t('eaterNamePh')}" value="${esc(d.name || '')}" data-in="text" data-k="name"></label>
        <label class="row"><span class="grow">${t('kcalDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="eater" data-k="kcal" value="${d.kcal || 0}"></label>
        <label class="row"><span class="grow">${t('protDay')}</span><input class="num" type="number" inputmode="numeric" data-in="num" data-s="eater" data-k="p" value="${d.p || 0}"></label>
      </div>
      <p class="sub">${t('targetHint')}</p>
      <div class="chips">${Object.keys(PRESETS).map(k => `<button class="chip" data-a="eaterPreset" data-v="${k}">${t(k)}</button>`).join('')}</div>
      <button class="btn" data-a="eaterSave">${t('save')}</button>
      ${isNew ? '' : `<div class="group"><button class="row danger" data-a="eaterDelete"><span class="grow">${t('eaterDelete')}</span></button></div>`}`;
    }
    return `<h1 class="lt sm">${t('eatersTitle')}</h1><p class="sub">${t('eatersHint')}</p>
      <div class="group">${eaterList(base).map(id => `<button class="row" data-a="eaterEdit" data-id="${id}"><span class="grow">${esc(eaterName(base, id))}<small>${goalBits(base.eaters[id])}</small></span>${I.chevR}</button>`).join('')}
      <button class="row" data-a="eaterNew"><span class="grow">${t('eaterAdd')}</span>${I.plus}</button></div>`;
  },
  pantry: () => `<h1 class="lt sm">${t('myPantry')}</h1><p class="sub">${t('pantryHintTonight')}</p>${search()}<div class="stack">${pantryPick()}</div>`,
  filters: () => {
    const f = ui.tonight;
    const mealOpts = [['d', t('m_d')], ['l', t('m_l')], ['b', t('m_b')], ['s', t('m_s')]];
    return `<h1 class="lt sm">${t('tonightFilters')}</h1>
    <div class="fblock"><h2 class="sh">${t('meal')}</h2>${seg('meal', mealOpts, f.meal, 'nseg')}</div>
    <div class="fblock"><h2 class="sh">${t('servings')}</h2><div class="group">${stepper('n', 'ppl', t('people'), f.ppl, 1, 8)}</div></div>
    <div class="fblock"><h2 class="sh">${t('timeMax')}</h2><div class="chips">${[0, 20, 30, 45, 60].map(v => `<button class="chip ${f.maxTime === v ? 'on' : ''}" data-a="nset" data-k="maxTime" data-v="${v}" aria-pressed="${f.maxTime === v}">${v ? t('minMax', { n: v }) : t('anyTime')}</button>`).join('')}</div></div>
    <div class="fblock"><h2 class="sh">${t('myKitchen')}</h2><p class="sub">${t('kitchenHint')}</p><div class="chips">${KIT.map(([id, n]) => `<button class="chip ${S.profile.kit.includes(id) ? 'on' : ''}" data-a="nkit" data-id="${id}" aria-pressed="${S.profile.kit.includes(id)}">${nm(n)}</button>`).join('')}</div></div>
    <div class="group">${switchRow('n', 'miss', t('showAlmost'), t('showAlmostD'), f.miss)}</div>
    <button class="btn" data-a="close">${t('done')}</button>`;
  },
  settings: () => {
    const th = S.theme;
    const topCu = Object.entries(S.taste.cu).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => label(CUISINES, c)).join(', ');
    return `<h1 class="lt sm">${t('settings')}</h1>
    <div><h2 class="sh">${t('appearance')}</h2>
      <div class="themes">${TH.THEMES.map(n => `<button class="theme-tile t-${n} ${th.name === n ? 'on' : ''}" data-a="theme" data-v="${n}" aria-pressed="${th.name === n}"><span class="tt-prev"><i></i><i></i></span><small>${t('th_' + n)}</small></button>`).join('')}</div></div>
    <div><h2 class="sh">${t('accent')}</h2>
      <div class="swatches">${Object.entries(TH.ACCENTS).map(([k, hex]) => `<button class="sw-dot ${th.accent === k ? 'on' : ''}" style="--c:${hex}" data-a="accent" data-v="${k}" aria-label="${k}" aria-pressed="${th.accent === k}"></button>`).join('')}</div></div>
    <div class="group">${switchRow('t', 'calm', t('calm'), '', th.calm)}</div>
    <div class="group">${switchRow('a', 'off', t('assistantOn'), t('assistantD'), !S.assist.off)}<button class="row" data-a="tourReplay"><span class="grow">${t('tourReplay')}</span>${I.chevR}</button></div>
    <div><h2 class="sh">${t('language')}</h2>${seg('lang', [['fr', 'Français'], ['en', 'English']], S.lang, 'lang')}</div>
    <div><h2 class="sh">${t('eaters')}</h2><div class="group">
      ${eaterList(S.profile).map(id => `<div class="row"><span class="grow">${esc(eaterName(S.profile, id))}<small>${goalBits(S.profile.eaters[id])}</small></span></div>`).join('')}
      <button class="row" data-a="eaters"><span class="grow">${t('manageEaters')}</span>${I.chevR}</button></div></div>
    <div><h2 class="sh">${t('learned')}</h2><div class="group">
      <div class="row"><span class="grow">${t('learnedD', { a: S.taste.love.length, b: S.taste.nope.length })}<small>${topCu || t('learnedHow')}</small></span></div>
      ${S.taste.love.length || S.taste.nope.length ? `<button class="row danger" data-a="forget"><span class="grow">${t('forget')}</span></button>` : ''}</div></div>
    <div><h2 class="sh">${t('account')}</h2><div class="group">${!C.enabled
      ? `<div class="row"><span class="grow">${t('syncOff')}<small>${t('syncOffD')}</small></span></div>`
      : ui.user
      ? `<div class="row"><span class="grow">${esc(ui.user.email)}<small>${t('syncOn')}</small></span></div><button class="row danger" data-a="logout"><span class="grow">${t('logout')}</span></button>`
      : `<button class="row" data-a="login"><span class="grow">${t('signInSync')}<small>${t('localOnly')}</small></span>${I.chevR}</button>`}</div></div>
    <div class="group"><button class="row" data-a="clearPantry"><span class="grow">${t('clearPantry')}</span></button><button class="row danger" data-a="reset"><span class="grow">${t('resetAll')}</span></button></div>
    <p class="foot">${t('about')}</p><p class="foot">${t('creditsD')}</p><p class="foot">Prep Fiction ${VERSION}</p>`;
  },
};

const openSheet = (type, data = {}) => { ui.sheet = { type, ...data, k: Date.now() }; };
function closeSheet() {
  if (!ui.sheet || ui.closing) return;
  if (ui.sheet.type === 'pantry') ui.q = '';
  ui.closing = true;
  setTimeout(() => { ui.sheet = null; ui.closing = false; render(); }, calm() ? 0 : 280);
}

// ---------- Pip l'assistant + tuto ----------
const PIP = `<svg class="pip" viewBox="0 0 48 48" aria-hidden="true">
  <path class="pip-leaf" d="M24 12c0-5 4-8 8-8 0 5-3 8-8 8Z"/>
  <path class="pip-leaf" d="M24 12c0-4-3-7-7-7 0 4 3 7 7 7Z"/>
  <circle class="pip-body" cx="24" cy="27" r="15"/>
  <circle class="pip-eye" cx="18.5" cy="26" r="2"/><circle class="pip-eye" cx="29.5" cy="26" r="2"/>
  <path class="pip-smile" d="M19 32c2.5 2.6 7.5 2.6 10 0"/>
  <circle class="pip-cheek" cx="14.5" cy="31" r="2.2"/><circle class="pip-cheek" cx="33.5" cy="31" r="2.2"/>
</svg>`;
const TIPS = {
  hub: ['a_hub'], month: ['a_month'], plan: ['a_plan'], list: ['a_list'], explore: ['a_explore'],
  tonight: ['a_tonight'], plate: ['a_plate'], pantry: ['a_pantry'], cook: ['a_cook'],
  wiz: ['a_wiz'], 'sheet:recipe': ['a_recipe'], 'sheet:settings': ['a_settings'],
};
const assistCtx = () => (ui.sheet ? 'sheet:' + ui.sheet.type : ui.wiz ? 'wiz' : ui.tab === 'fridge' ? ui.fseg : ui.tab);
let bubbleTm = 0;
function bubble(key, vars, ms = 5200, ai = false) {
  if (!S.assist || S.assist.off) return;
  ui.bubble = { key, vars, id: Date.now(), ctx: assistCtx(), ai };
  renderAssist();
  clearTimeout(bubbleTm);
  bubbleTm = setTimeout(() => { ui.bubble = null; renderAssist(); }, ms);
}
const react = key => bubble(key, {}, 4200);
function renderAssist() {
  const el = document.getElementById('assist');
  if (!el) return;
  const hide = !S.assist || S.assist.off || ui.sheet || ui.wiz || ui.tour >= 0 || ui.auth === 'loading' || (ui.auth === 'out' && !S.guest);
  el.innerHTML = hide ? '' : `${ui.bubble ? `<div class="abubble" role="status" data-key="b-${ui.bubble.id}"><span>${esc(t(ui.bubble.key, ui.bubble.vars || {}))}</span>${ui.bubble.ai ? `<button class="abubble-go" data-a="goDash">${t('askAI')}${I.chevR}</button>` : ''}</div>` : ''}
    <button class="abtn" data-a="assist" aria-label="${t('assistName')}">${PIP}</button>`;
}
// Conseil contextuel la première fois qu'on voit un écran (une fois le tuto fini).
function afterRender() {
  if (ui.bubble && ui.bubble.ctx !== assistCtx()) { clearTimeout(bubbleTm); ui.bubble = null; renderAssist(); }
  if (!S.assist || S.assist.off || !S.tour || ui.sheet || ui.wiz || ui.tour >= 0 || ui.bubble) return;
  const c = assistCtx(), list = TIPS[c];
  if (!list || S.assist.tips[c]) return;
  S.assist.tips[c] = true;
  save();
  bubble(list[0], {}, 5600);
}
const TOUR = ['tour1', 'tour2', 'tour3', 'tour4'];
function tourHtml() {
  if (ui.tour < 0 || ui.wiz || ui.auth === 'loading' || (ui.auth === 'out' && !S.guest)) return '';
  const i = Math.min(ui.tour, TOUR.length - 1), k = TOUR[i], last = i === TOUR.length - 1;
  return `<div class="tour-bd"></div>
  <section class="tour-card" role="dialog" aria-modal="true" aria-label="${t(k + 't')}" data-key="tour-${i}">
    <div class="tour-pip">${PIP}</div>
    <div class="tour-dots">${TOUR.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
    <h2 class="lt">${t(k + 't')}</h2>
    <p class="sub">${t(k + 'b')}</p>
    <div class="tour-actions">
      <button class="btn" data-a="${last ? 'tourDone' : 'tourNext'}">${last ? t('tourStart') : t('tourNext')}</button>
      ${last ? '' : `<button class="link" data-a="tourSkip">${t('tourSkip')}</button>`}
    </div>
  </section>`;
}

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

function applyTheme() { TH.apply(S.theme, S.theme.calm); }

const A = {
  tab: d => {
    if (d.v === 'fridge') ui.fseg = 'hub';
    if (ui.tab !== d.v || d.v === 'fridge') { Object.assign(ui, { tab: d.v, q: '' }); top(); }
  },
  set: d => setP(scope(d.s), d.k, d['numV'] ? +d.v : d.v),
  tog: d => { const arr = getP(scope(d.s), d.k), v = d['numV'] ? +d.v : d.v, i = arr.indexOf(v); if (i < 0) arr.push(v); else arr.splice(i, 1); },
  sw: d => {
    if (d.s === 't') { S.theme.calm = !S.theme.calm; applyTheme(); save(); return; }
    if (d.s === 'a') { S.assist.off = !S.assist.off; if (S.assist.off) ui.bubble = null; save(); return; }
    const o = scope(d.s); setP(o, d.k, !getP(o, d.k));
    if (d.s === 'n') ui.tonight.limit = 6;
  },
  inc: d => { const o = scope(d.s); setP(o, d.k, Math.min(+d.max, Math.max(+d.min, getP(o, d.k) + +d.d))); if (d.s === 'n') ui.tonight.limit = 6; },
  preset: d => { const e = ui.wiz.a.eaters?.[d.id]; if (e && PRESETS[d.v]) Object.assign(e, PRESETS[d.v]); },
  eaterPreset: d => { if (ui.sheet.draft && PRESETS[d.v]) Object.assign(ui.sheet.draft, PRESETS[d.v]); },
  eaters: d => openSheet('eaters', { base: d?.base === 'w' ? 'w' : 'p' }),
  eaterNew: () => { const sh = ui.sheet; sh.edit = 'new'; sh.draft = { name: '', kcal: 0, p: 0 }; },
  eaterEdit: d => { const sh = ui.sheet, base = sh.base === 'w' && ui.wiz ? ui.wiz.a : S.profile; if (!base.eaters[d.id]) return; sh.edit = d.id; sh.draft = structuredClone(base.eaters[d.id]); },
  eaterSave: () => {
    const sh = ui.sheet, base = sh.base === 'w' && ui.wiz ? ui.wiz.a : S.profile, d = sh.draft || {};
    const name = String(d.name || '').trim().slice(0, 24), kcal = Math.max(0, Math.round(+d.kcal || 0)), p = Math.max(0, Math.round(+d.p || 0));
    if (sh.edit === 'new') {
      let id = 'e' + Date.now().toString(36);
      while (base.eaters[id]) id += 'x';
      base.eaters[id] = { name, kcal, p };
      if (!base.who.includes(id)) base.who.push(id);
      if (base !== S.profile) { S.profile.eaters[id] = { name, kcal, p }; if (!S.profile.who.includes(id)) S.profile.who.push(id); }
    } else if (base.eaters[sh.edit]) {
      base.eaters[sh.edit] = { name, kcal, p };
      if (base !== S.profile) S.profile.eaters[sh.edit] = { name, kcal, p };
    }
    sh.edit = null; sh.draft = null;
    save();
  },
  eaterDelete: () => {
    const sh = ui.sheet, base = sh.base === 'w' && ui.wiz ? ui.wiz.a : S.profile, id = sh.edit;
    if (!id || !base.eaters[id] || !confirm(t('eaterDeleteConfirm'))) return;
    const drop = o => {
      delete o.eaters[id]; o.who = o.who.filter(x => x !== id);
      if (!Object.keys(o.eaters).length) { o.eaters = { e1: { name: '', kcal: 0, p: 0 } }; o.who = ['e1']; }
      else if (!o.who.length) o.who = [Object.keys(o.eaters)[0]];
    };
    drop(base);
    if (base !== S.profile) drop(S.profile);
    sh.edit = null; sh.draft = null;
    save();
  },
  wnext: () => { const w = ui.wiz; if (w.one) { w.i = 0; w.one = false; } else w.i++; Object.assign(ui, { dir: 1, q: '' }); top(); },
  wback: () => { const w = ui.wiz; if (w.one) { w.i = 0; w.one = false; } else if (w.i === 0) ui.wiz = null; else w.i--; Object.assign(ui, { dir: -1, q: '' }); top(); },
  wgo: d => { Object.assign(ui.wiz, { i: ui.wiz.steps.indexOf(d.v), one: true }); ui.dir = 1; top(); },
  generate: async () => {
    ui.busy = true;
    render();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
    try { generate(); } finally { ui.busy = false; }
  },
  setup: () => {
    const now = new Date(), left = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    ui.setup = { when: left < 7 ? 'next' : 'this', count: 3 };
    setupRuns();
    openSheet('setup');
  },
  setupWhen: d => { ui.setup.when = d.v; ui.setup.count = 3; setupRuns(); },
  setupCount: d => { ui.setup.count = +d.v; setupRuns(); },
  setupSave: () => {
    if (S.runs.some(r => r.slots) && !confirm(t('replaceConfirm'))) return;
    const id = Date.now().toString(36);
    S.runs = ui.setup.runs.map((x, k) => ({ id: id + k, n: k + 1, ...x }));
    closeSheet();
    save();
  },
  openRun: d => {
    const r = S.runs.find(x => x.id === d.id);
    if (r.slots) Object.assign(ui, { run: r.id, tab: 'plan' }); else openWizard(r);
    top();
  },
  pickRun: d => { ui.run = d.v; },
  seg: d => { ui[d.k] = d.v; if (d.k === 'fseg') ui.q = ''; },
  slot: d => {
    if (d.run) ui.run = d.run;
    const r = curRun();
    openSheet('recipe', slotSheet(r, +d.i));
  },
  frec: d => openSheet('recipe', { id: d.id, servings: Math.max(1, +d.n || 1), scale: 1, unit: 1 }),
  rec: d => openSheet('recipe', { id: d.id, servings: P.people(S.profile), scale: 1, unit: 1 }),
  rserv: d => { const sh = ui.sheet; if (!sh || sh.type !== 'recipe') return; sh.servings = Math.min(24, Math.max(1, (sh.servings || 1) + +d.d)); },
  swap: () => {
    const r = curRun(), i = ui.sheet.slot;
    if (!P.swap(r.slots, i, taste(r.a), r.snap)) return;
    r.list = P.shopping(r.slots, r.a, r.snap);
    Object.keys(r.checked).forEach(id => { if (!r.list.items.some(x => x.id === id && x.packs)) delete r.checked[id]; });
    Object.assign(ui.sheet, { ...slotSheet(r, i), k: Date.now() });
    save();
  },
  love: () => {
    const id = ui.sheet.id, cu = R[id].cu, L = S.taste.love, on = !L.includes(id);
    S.taste.love = on ? [...L, id] : L.filter(x => x !== id);
    S.taste.nope = S.taste.nope.filter(x => x !== id);
    if (cu) S.taste.cu[cu] = Math.max(0, (S.taste.cu[cu] || 0) + (on ? 1 : -1));
    if (on) toast(t('learnLove'));
    save();
  },
  nope: () => {
    const id = ui.sheet.id, on = !S.taste.nope.includes(id);
    S.taste.nope = on ? [...S.taste.nope, id] : S.taste.nope.filter(x => x !== id);
    S.taste.love = S.taste.love.filter(x => x !== id);
    save();
    if (on && ui.sheet.slot !== undefined) { A.swap(); toast(t('learnNope')); }
  },
  forget: () => { S.taste = { love: [], nope: [], cu: {} }; save(); },
  cooked: d => {
    const r = curRun(), c = +d.c, sign = r.done[c] ? 1 : -1;
    r.done[c] = !r.done[c];
    for (const s of r.slots.filter(x => x.cook === c)) for (const [id, q] of R[s.r].i) addPantry(id, sign * q * s.len * P.slotPortion(s, r.a));
    save();
    if (r.done[c]) react('r_cooked');
  },
  check: d => {
    const r = curRun(), x = r.list.items.find(i => i.id === d.id), qty = x.packs * ING[d.id].p;
    r.checked[d.id] = !r.checked[d.id];
    addPantry(d.id, r.checked[d.id] ? qty : -qty);
    save();
    if (r.checked[d.id] && Object.values(r.checked).filter(Boolean).length === 1) react('r_check');
  },
  pan: d => { addPantry(d.id, +d.d * ING[d.id].p); ui.fridge.res = null; ui.tonight.limit = 6; save(); },
  fridgeGo: () => { const f = ui.fridge; f.res = P.fromFridge(S.pantry, taste(S.profile), f.days, f.ppl, f.meals, f.miss); },
  noShop: () => { Object.assign(ui, { tab: 'fridge', fseg: 'cook' }); top(); },
  goTonight: () => { Object.assign(ui, { tab: 'fridge', fseg: 'tonight', q: '' }); top(); },
  nseg: d => { ui.tonight[d.k] = d.v; ui.tonight.limit = 6; },
  nset: d => { ui.tonight[d.k] = +d.v; ui.tonight.limit = 6; },
  nkit: d => { const k = S.profile.kit || (S.profile.kit = []), i = k.indexOf(d.id); if (i < 0) k.push(d.id); else k.splice(i, 1); ui.tonight.limit = 6; save(); },
  nquick: d => { if (ING[d.id]) addPantry(d.id, ING[d.id].p); ui.tonight.limit = 6; save(); },
  nmore: () => { ui.tonight.limit += 12; },
  nfilters: () => openSheet('filters'),
  editPantry: () => { ui.q = ''; openSheet('pantry'); },
  goPlate: () => { Object.assign(ui, { tab: 'fridge', fseg: 'plate', q: '' }); top(); },
  fhub: () => { Object.assign(ui, { tab: 'fridge', fseg: 'hub', q: '' }); top(); },
  goPantry: () => { Object.assign(ui, { tab: 'fridge', fseg: 'pantry', q: '' }); top(); },
  goExplore: () => { Object.assign(ui, { tab: 'explore', q: '' }); top(); },
  goDash: () => { location.href = '/ai/'; },
  assist: () => {
    if (S.assist.off) return;
    if (ui.bubble) { clearTimeout(bubbleTm); ui.bubble = null; renderAssist(); return; }
    const c = assistCtx(), list = TIPS[c] || TIPS.hub, k = list[ui.tipIdx % list.length];
    ui.tipIdx++;
    S.assist.tips[c] = true;
    save();
    bubble(k, {}, 5600, true);
  },
  tourNext: () => { ui.tour = Math.min(TOUR.length - 1, (ui.tour < 0 ? 0 : ui.tour) + 1); },
  tourSkip: () => { ui.tour = -1; S.tour = true; save(); },
  tourDone: () => { ui.tour = -1; S.tour = true; save(); },
  tourReplay: () => { Object.assign(ui, { sheet: null, closing: false, tour: 0, bubble: null }); top(); },
  padd: d => { if (!ING[d.id]) return; const had = S.plate[d.id] > 0; S.plate[d.id] = Math.round(((S.plate[d.id] || 0) + plateDefault(d.id)) * 100) / 100; save(); if (!had) react('r_plate'); },
  premove: d => { delete S.plate[d.id]; save(); },
  plateClear: () => { S.plate = {}; save(); },
  reg: d => { ui.reg = ui.reg === d.v ? '' : d.v; ui.elimit = 40; },
  mine: () => { ui.mine = !ui.mine; ui.elimit = 40; },
  more: () => { ui.elimit += 40; },
  fact: () => { S.fact = (S.fact + 1) % FACTS.length; save(); },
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
  theme: d => { S.theme.name = d.v; applyTheme(); save(); },
  accent: d => { S.theme.accent = d.v; applyTheme(); save(); },
  lang: d => { S.lang = d.v; save(); },
  clearPantry: () => { if (confirm(t('clearPantry') + ' ?')) { S.pantry = {}; save(); } },
  reset: () => { if (confirm(t('resetConfirm'))) { localStorage.removeItem(KEY); S = fresh(); applyTheme(); Object.assign(ui, { sheet: null, tab: 'fridge', fseg: 'hub', tour: 0, bubble: null }); } },
  close: closeSheet,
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
    applyTheme();
    Object.assign(ui, { sheet: null, tab: 'fridge', fseg: 'hub', wiz: null, tour: 0, bubble: null });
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

const viewAuth = () => `<main class="screen auth" data-key="auth">
  <div class="auth-head"><img src="icon.svg" alt="" width="84" height="84"><h1 class="lt">Prep Fiction</h1><p class="sub">${t('authPitch')}</p></div>
  <div class="group">
    <label class="row"><input id="em" type="email" autocomplete="email" inputmode="email" placeholder="${t('email')}" value="${esc(ui.em)}" aria-label="${t('email')}"></label>
    <label class="row"><input id="pw" type="password" autocomplete="current-password" placeholder="${t('password')}" aria-label="${t('password')}"></label>
  </div>
  ${ui.authErr ? `<p class="note warn">${ui.authErr}</p>` : ''}
  <button class="btn" data-a="signIn">${t('signIn')}</button>
  <button class="btn ghost" data-a="signUp">${t('signUp')}</button>
  <button class="link" data-a="forgot">${t('forgot')}</button>
  <div class="group"><button class="row" data-a="guest"><span class="grow">${t('guest')}<small>${t('guestD')}</small></span>${I.chevR}</button></div>
</main>`;

// ---------- rendu ----------
const VIEWS = { month: viewMonth, plan: viewPlan, list: viewList, explore: viewExplore, fridge: viewFridge };
const TABS = [['month', 'calendar'], ['fridge', 'utensils'], ['list', 'list']];
const TAB_OF = { plan: 'month', explore: 'fridge' };
const appEl = document.getElementById('app'), sheetEl = document.getElementById('sheet'), tourEl = document.getElementById('tour');

function renderToast() {
  const el = document.getElementById('toast');
  if (ui.toast) el.textContent = ui.toast;
  el.classList.toggle('on', !!ui.toast);
}

function render() {
  document.documentElement.lang = S.lang;
  let html;
  if (ui.auth === 'loading') html = '<main class="screen auth" data-key="loading"></main>';
  else if (ui.auth === 'out' && !S.guest) html = viewAuth();
  else if (ui.wiz) html = wizard();
  else {
    const ti = TABS.findIndex(x => x[0] === (TAB_OF[ui.tab] || ui.tab));
    html = `<main class="screen" data-key="tab-${ui.tab}">${VIEWS[ui.tab]()}</main>
      <nav class="tabbar" style="--i:${ti};--n:${TABS.length}"><span class="pill"></span>${TABS.map(([id, ic]) => `<button data-a="tab" data-v="${id}" class="${ui.tab === id ? 'on' : ''}" ${ui.tab === id ? 'aria-current="page"' : ''}>${I[ic]}<span>${t('tab_' + id)}</span></button>`).join('')}</nav>`;
  }
  morph(appEl, html);
  const sh = ui.sheet && ui.auth !== 'loading' && !(ui.auth === 'out' && !S.guest);
  morph(sheetEl, sh ? `<div class="backdrop ${ui.closing ? 'out' : ''}" data-a="close" data-key="bd-${ui.sheet.type}"></div>
      <section class="panel ${ui.closing ? 'out' : ''}" role="dialog" aria-modal="true" data-key="sh-${ui.sheet.type}-${ui.sheet.k}">
        <header class="sheet-top"><span class="grab"></span><button class="icon-btn" data-a="close" aria-label="${t('close')}">${I.x}</button></header>
        ${SHEETS[ui.sheet.type]()}</section>` : '');
  const tr = tourHtml();
  morph(tourEl, tr);
  document.body.classList.toggle('locked', !!sh || !!tr);
  countUp();
  renderToast();
  renderAssist();
  afterRender();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled || !A[el.dataset.a]) return;
  if (navigator.vibrate) navigator.vibrate(6);
  await A[el.dataset.a](el.dataset, el);
  render();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ui.sheet) { closeSheet(); render(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-a]')) { e.preventDefault(); e.target.click(); }
});

document.addEventListener('input', e => {
  const el = e.target, kind = el.dataset.in;
  if (kind === 'q') { ui.q = el.value; ui.elimit = 40; render(); }
  else if (kind === 'text') { if (ui.sheet?.draft) ui.sheet.draft[el.dataset.k] = el.value; }
  else if (kind === 'num') {
    const v = parseFloat(el.value);
    if (!isNaN(v) && v >= 0) setP(scope(el.dataset.s), el.dataset.k, v);
    const l = document.getElementById('live');
    if (l) l.textContent = ui.wiz ? live(ui.wiz.a) : t('totalBudget', { x: money(sum(ui.setup.runs, x => x.budget)) });
  } else if (kind === 'plateq') {
    const v = parseFloat(el.value.replace(',', '.'));
    if (!isNaN(v) && v >= 0 && ING[el.dataset.id]) { S.plate[el.dataset.id] = v; save(); render(); }
  } else if (kind === 'date' && el.value) {
    setP(ui.setup, el.dataset.k, el.value);
    render();
  }
});

// Glisser la feuille vers le bas pour la fermer (depuis la poignée)
let drag = null;
sheetEl.addEventListener('pointerdown', e => {
  const head = e.target.closest('.sheet-top');
  if (!head || e.target.closest('button')) return;
  drag = { y: e.clientY, p: head.parentElement, dy: 0 };
  drag.p.classList.add('dragging');
  head.setPointerCapture(e.pointerId);
});
sheetEl.addEventListener('pointermove', e => {
  if (!drag) return;
  drag.dy = Math.max(0, e.clientY - drag.y);
  drag.p.style.transform = `translateY(${drag.dy}px)`;
});
const endDrag = () => {
  if (!drag) return;
  const { p, dy } = drag;
  drag = null;
  p.classList.remove('dragging');
  p.style.transform = '';
  if (dy > 100) { closeSheet(); render(); }
};
sheetEl.addEventListener('pointerup', endDrag);
sheetEl.addEventListener('pointercancel', endDrag);

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

applyTheme();
render();
splash({ word: 'Prep Fiction', tagline: t('tagline'), calm: calm() });
C.init({
  user: u => { ui.user = u ? { email: u.email } : null; ui.auth = u ? 'in' : 'out'; render(); },
  data: d => { S = migrateState({ ...fresh(), ...d }); localStorage.setItem(KEY, JSON.stringify(S)); applyTheme(); render(); },
  empty: () => C.push(S),
}).catch(e => { console.error(e); ui.auth = 'local'; render(); });
