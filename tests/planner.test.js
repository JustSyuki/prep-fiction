// node tests/planner.test.js   ou, sans Node sur Mac :   jsc -m tests/planner.test.js
import { RECIPES, ING } from '../js/data.js';
import { NUTRI, PIECE } from '../js/nutrition.js';
import * as P from '../js/planner.js';

const assert = { ok: (v, m) => { if (!v) throw new Error('échec : ' + (m || '')); } };
assert.equal = (a, b, m) => assert.ok(a === b, `${m || ''} (${a} ≠ ${b})`);
const log = typeof console !== 'undefined' ? console.log : print;

const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));
for (const r of RECIPES) for (const [id] of r.i) assert.ok(ING[id], `${r.id} : ingrédient inconnu ${id}`);
assert.ok(RECIPES.length >= 1000, `banque : ${RECIPES.length} recettes (minimum 1000)`);
const bank = RECIPES.filter(r => r.sr);
assert.ok(bank.length >= 500 && bank.every(r => r.at), 'recettes de la banque ouverte avec crédit');
assert.ok(bank.every(r => r.s[0]), 'recettes importées traduites en français');
assert.ok(bank.every(r => r.i.every(([id]) => !id.startsWith('other'))), 'pas d’ingrédients génériques');

const base = {
  store: 'leclerc', kids: 0, who: ['a'], eaters: { a: { name: 'Alex', kcal: 0, p: 0 } },
  meals: ['b', 'l', 's', 'd'], days: 10, prep: true, cookDays: [6, 2],
  kit: ['stove', 'oven', 'micro', 'blender', 'airfryer'], diet: 'none', cuisines: [], vibes: [],
  allergies: [], dislikes: [], budget: 0,
};
const start = '2027-01-04';
const mealOf = (slots, m, d) => slots.find(s => s.meal === m && P.covers(s, d));

// chaque repas de chaque jour est couvert une seule fois
const { slots } = P.buildPlan(base, start);
for (const m of base.meals) for (let d = 0; d < base.days; d++) {
  assert.equal(slots.filter(s => s.meal === m && P.covers(s, d)).length, 1, `${m} jour ${d}`);
}

// variété : en meal prep, deux jours de suite ne servent jamais la même recette
for (let d = 1; d < base.days; d++) for (const m of base.meals) {
  const prev = mealOf(slots, m, d - 1), cur = mealOf(slots, m, d);
  assert.ok(prev && cur && prev.r !== cur.r, `${m} jour ${d} : ${cur && cur.r} deux jours de suite`);
}

// les contraintes dures sont respectées
const strict = { ...base, meals: ['l', 'd'], diet: 'vegan', allergies: ['soy'], dislikes: ['kidney'] };
for (const s of P.buildPlan(strict, start).slots) {
  const r = R[s.r], f = P.info(r);
  assert.ok(f.vegan && !f.al.has('soy') && !r.i.some(([id]) => id === 'kidney'), s.r);
}

// objectif : chaque jour tient le cap des calories et des protéines
for (const [kcal, p] of [[2300, 120], [1800, 140]]) {
  const a = { ...base, eaters: { a: { name: 'Alex', kcal, p } } };
  const s = P.buildPlan(a, start).slots;
  for (let d = 0; d < base.days; d++) {
    const meals = base.meals.map(m => mealOf(s, m, d)).filter(Boolean);
    const gotK = meals.reduce((x, t) => x + R[t.r].k[0] * t.scales.a, 0);
    const gotP = meals.reduce((x, t) => x + R[t.r].k[1] * t.scales.a, 0);
    assert.ok(Math.abs(gotK - kcal) <= kcal * 0.05, `jour ${d} : ${Math.round(gotK)} kcal pour un objectif ${kcal}`);
    assert.ok(gotP >= p * 0.98, `jour ${d} : ${Math.round(gotP)} g de protéines pour un objectif ${p}`);
  }
}

// deux mangeurs avec des objectifs différents : chacun tient le sien
const duoA = { ...base, who: ['a', 'b'], eaters: { a: { name: 'Alex', kcal: 2500, p: 140 }, b: { name: 'Isa', kcal: 1700, p: 100 } } };
const duo = P.buildPlan(duoA, start).slots;
for (let d = 0; d < base.days; d++) {
  const meals = base.meals.map(m => mealOf(duo, m, d)).filter(Boolean);
  for (const id of ['a', 'b']) {
    const t = duoA.eaters[id];
    const gotK = meals.reduce((x, s) => x + R[s.r].k[0] * s.scales[id], 0);
    const gotP = meals.reduce((x, s) => x + R[s.r].k[1] * s.scales[id], 0);
    assert.ok(Math.abs(gotK - t.kcal) <= t.kcal * 0.05, `${id} jour ${d} : ${Math.round(gotK)} kcal pour ${t.kcal}`);
    assert.ok(gotP >= t.p * 0.98, `${id} jour ${d} : ${Math.round(gotP)} g pour ${t.p}`);
  }
}
const duoStats = P.targetStats(duo, duoA);
assert.equal(duoStats.length, 2);
assert.ok(duoStats.every(x => x.ok), 'stats des deux mangeurs OK');

// à chaque course on peut ne prendre qu'un seul mangeur
const soloA = { ...duoA, who: ['a'] };
const solo = P.buildPlan(soloA, start).slots;
assert.ok(solo.every(s => Object.keys(s.scales).join() === 'a'), 'seul le mangeur coché est pris en compte');
const shopBoth = P.shopping(duo, duoA, {}), shopSolo = P.shopping(solo, soloA, {});
assert.ok(shopSolo.total < shopBoth.total, `course solo ${shopSolo.total.toFixed(2)} € < duo ${shopBoth.total.toFixed(2)} €`);
assert.equal(P.people(duoA), 2);
assert.equal(P.people(soloA), 1);
// les enfants comptent pour 0,6 portion
assert.equal(P.slotPortion({ scales: { a: 1 }, len: 1 }, { ...soloA, kids: 2 }), 2.2);

// objectif impossible : l'alerte doit le signaler
const veganA = { ...base, diet: 'vegan', eaters: { a: { name: 'A', kcal: 2000, p: 300 } } };
const veganStats = P.targetStats(P.buildPlan(veganA, start).slots, veganA)[0];
assert.ok(veganStats.pMiss, `objectif protéines vegan 300 g doit être signalé (${Math.round(veganStats.p)} g)`);

// le placard fait baisser la note
const L1 = P.shopping(slots, base, {});
const L2 = P.shopping(slots, base, Object.fromEntries(L1.items.map(x => [x.id, x.need])));
assert.equal(L2.total, 0);
assert.ok(L2.pantrySaved > 0);

// un budget serré donne une liste moins chère qu'aucun budget
const tight = P.shopping(P.buildPlan({ ...base, budget: 1 }, start).slots, base, {});
assert.ok(tight.total <= L1.total, `${tight.total} > ${L1.total}`);

// Auchan, 10 jours, budget 80 €, objectif 2300 kcal / 120 g : cible tenue, budget pas doublé, variété
const auchanA = { ...base, store: 'auchan', meals: ['b', 'l', 'd'], budget: 80, eaters: { a: { name: 'Alex', kcal: 2300, p: 120 } } };
const auchanSlots = P.buildPlan(auchanA, start).slots;
const auchanShop = P.shopping(auchanSlots, auchanA, {});
assert.ok(auchanShop.total <= 80, `Auchan 10 j objectif : ${auchanShop.total.toFixed(2)} € pour 80 €`);
for (let d = 1; d < auchanA.days; d++) for (const m of auchanA.meals) {
  const prev = mealOf(auchanSlots, m, d - 1), cur = mealOf(auchanSlots, m, d);
  assert.ok(prev && cur && prev.r !== cur.r, `Auchan ${m} jour ${d} : ${cur && cur.r} deux jours de suite`);
}
{
  const count = {};
  for (const s of auchanSlots) count[s.r] = (count[s.r] || 0) + 1;
  for (const [id, n] of Object.entries(count)) assert.ok(n <= 2, `Auchan : ${id} servi ${n} fois`);
}
// le même budget doit tenir dans d'autres enseignes (pas de réglage propre à Auchan)
for (const store of ['leclerc', 'carrefour']) {
  const o = { ...auchanA, store };
  const s = P.shopping(P.buildPlan(o, start).slots, o, {});
  assert.ok(s.total <= 80, `${store} 10 j objectif : ${s.total.toFixed(2)} € pour 80 €`);
}
for (let d = 0; d < auchanA.days; d++) {
  const meals = auchanA.meals.map(m => mealOf(auchanSlots, m, d)).filter(Boolean);
  const gotK = meals.reduce((x, s) => x + R[s.r].k[0] * s.scales.a, 0);
  const gotP = meals.reduce((x, s) => x + R[s.r].k[1] * s.scales.a, 0);
  assert.ok(Math.abs(gotK - 2300) <= 2300 * 0.05, `Auchan jour ${d} : ${Math.round(gotK)} kcal`);
  assert.ok(gotP >= 120 * 0.98 - 0.001, `Auchan jour ${d} : ${gotP.toFixed(1)} g de protéines`);
}
// sans objectif, le budget Auchan est tenu simplement
const simple = P.buildPlan({ ...base, store: 'auchan', meals: ['b', 'l', 'd'], budget: 80 }, start);
const simpleShop = P.shopping(simple.slots, { ...base, store: 'auchan' }, {});
assert.ok(simpleShop.total <= 80, `Auchan simple : ${simpleShop.total.toFixed(2)} € pour 80 €`);

// prep sans courses : 12 œufs, 1 personne, 2 jours de snack → œufs durs
const f = P.fromFridge({ eggs: 12 }, base, 2, 1, ['s'], false);
assert.equal(f.out[0].r, 'boiled');
assert.equal(f.out.reduce((s, x) => s + x.len, 0), 2);

// ce soir : un seul repas avec ce qu'on a
const diner = { ...base, kit: ['stove', 'oven', 'micro'], allergies: [], dislikes: [], diet: 'none' };
const t1 = P.tonight({ eggs: 12, potato: 1000, onion: 500 }, diner, { meal: 'd', ppl: 1 });
assert.ok(t1.ready.length > 0, 'recettes prêtes avec œufs, pommes de terre et oignons');
assert.ok(t1.ready.every(x => x.missing.length === 0), 'groupe prêt sans ingrédient manquant');
assert.ok(t1.ready.every(x => P.fitsMeal(x.r, 'd') && P.allowed(x.r, diner)), 'repas et contraintes respectés');
assert.ok(t1.almost.every(x => x.missing.length === 1), 'groupe « à 1 près » avec un seul manquant');
// l'huile est un basique supposé à la maison
const oilR = RECIPES.find(r => r.m === 'ld' && r.i.some(([id]) => id === 'oil') && r.i.filter(([id]) => id !== 'oil').length === 1);
const oilIng = oilR.i.find(([id]) => id !== 'oil')[0];
assert.ok(P.tonight({ [oilIng]: 9999 }, diner, { meal: 'd', ppl: 1 }).ready.some(x => x.r.id === oilR.id), 'huile considérée comme basique');
// le temps et le matériel filtrent
const quickDinner = P.tonight({ eggs: 12, potato: 1000, onion: 500 }, diner, { meal: 'd', ppl: 1, maxTime: 20, allowMissing: false });
assert.ok(quickDinner.ready.every(x => x.r.t <= 20), 'temps max respecté');
const blendR = RECIPES.find(r => r.m === 'ld' && (r.ap || []).includes('blender') && (r.ap || []).includes('stove'));
const full = Object.fromEntries(blendR.i.map(([id, q]) => [id, q * 4]));
assert.ok(P.tonight(full, { ...diner, kit: ['stove', 'blender'] }, { meal: 'd', ppl: 1, allowMissing: false }).ready.some(x => x.r.id === blendR.id), 'blender autorisé');
assert.ok(!P.tonight(full, { ...diner, kit: ['stove'] }, { meal: 'd', ppl: 1, allowMissing: true }).ready.concat(P.tonight(full, { ...diner, kit: ['stove'] }, { meal: 'd', ppl: 1, allowMissing: true }).almost).some(x => x.r.id === blendR.id), 'blender exigé : recette écartée sans blender');
// les portions comptent : 1 œuf ne suffit pas pour 2 portions d'œufs durs
assert.ok(!P.tonight({ eggs: 1 }, { ...diner, kit: ['stove'] }, { meal: 's', ppl: 2, allowMissing: false }).ready.some(x => x.r.id === 'boiled'), 'quantité insuffisante pour 2 portions');
assert.ok(P.tonight({ eggs: 4 }, { ...diner, kit: ['stove'] }, { meal: 's', ppl: 2, allowMissing: false }).ready.some(x => x.r.id === 'boiled'), 'quantité suffisante pour 2 portions');
assert.equal(P.tonight({}, diner, { meal: 'd', ppl: 1 }).ready.length, 0, 'placard vide : rien de prêt');
// régime, allergies et aversions du profil
const veganDinner = P.tonight(full, { ...diner, diet: 'vegan', allergies: ['soy'], dislikes: ['onion'] }, { meal: 'd', ppl: 1, allowMissing: true });
for (const x of [...veganDinner.ready, ...veganDinner.almost]) {
  const inf = P.info(x.r);
  assert.ok(inf.vegan && !inf.al.has('soy') && !x.r.i.some(([id]) => id === 'onion'), 'contraintes du profil respectées : ' + x.r.id);
}

// nutrition et prix par ingrédient : table complète, calcul d'une assiette libre (pâtes + sauce tomate)
for (const id of Object.keys(ING)) {
  assert.ok(Array.isArray(NUTRI[id]) && NUTRI[id].length === 4 && NUTRI[id].every(Number.isFinite), `nutrition manquante : ${id}`);
  if (ING[id].u === 'pc') assert.ok(PIECE[id] > 0, `poids de pièce manquant : ${id}`);
}
for (const r of RECIPES) assert.ok(r.i.length > 0 && r.i.every(([id, q]) => ING[id] && typeof q === 'number' && q > 0), `quantités valides : ${r.id}`);
const plate = P.itemsMacro([['pasta', 500], ['crushed', 200]]);
assert.ok(Math.abs(plate[0] - 1848) < 1, `500 g de pâtes + 200 g de sauce = ${Math.round(plate[0])} kcal`);
assert.ok(Math.abs(plate[1] - 62.4) < 0.5, `protéines assiette = ${plate[1].toFixed(1)} g`);
const plateCost = P.itemsCost([['pasta', 500], ['crushed', 200]], 1);
assert.ok(Math.abs(plateCost - (500 * 1.59 / 1000 + 200 * 0.95 / 400)) < 0.005, `prix assiette = ${plateCost.toFixed(2)} €`);
for (const r of [RECIPES[0], R.bolo, R['w-farikal']]) {
  assert.ok(Math.abs(P.itemsCost(r.i, 1.3) - P.servingCost(r, 1.3)) < 1e-9, `coût recette par ingrédient : ${r.id}`);
}
const eggM = P.ingMacro('eggs', 2);
assert.ok(Math.abs(eggM[0] - 143) < 1, `2 œufs = ${Math.round(eggM[0])} kcal`);

// sans objectif, le plan vise quand même un repère adulte (≈ 1 800 kcal pour p'tit déj + déj + dîner) dans le budget
const noGoal = { ...base, meals: ['b', 'l', 'd'], kit: ['stove', 'oven', 'micro'], budget: 80 };
const ng = P.buildPlan(noGoal, start), ngStat = P.targetStats(ng.slots, noGoal)[0], ngShop = P.shopping(ng.slots, noGoal);
assert.ok(ngStat.kcal > 1600 && ngStat.p > 70, `sans objectif : ${Math.round(ngStat.kcal)} kcal, ${Math.round(ngStat.p)} g / jour`);
assert.ok(!ngStat.on && ngStat.ok, 'sans objectif : aucune alerte affichée');
assert.ok(ngShop.total <= 80, `sans objectif : ${ngShop.total.toFixed(2)} € pour 80 €`);

log(`ok · ${RECIPES.length} recettes · plan 10 j = ${L1.total.toFixed(2)} € · duo = ${shopBoth.total.toFixed(2)} € · solo = ${shopSolo.total.toFixed(2)} € · budget serré = ${tight.total.toFixed(2)} € · Auchan 80 € objectif = ${auchanShop.total.toFixed(2)} € · Auchan 80 € simple = ${simpleShop.total.toFixed(2)} € · assiette pâtes+sauce = ${Math.round(plate[0])} kcal / ${plateCost.toFixed(2)} €`);
