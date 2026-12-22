// node tests/planner.test.js   ou, sans Node sur Mac :   jsc -m tests/planner.test.js
import { RECIPES, ING } from '../js/data.js';
import * as P from '../js/planner.js';

const assert = { ok: (v, m) => { if (!v) throw new Error('échec : ' + (m || '')); } };
assert.equal = (a, b, m) => assert.ok(a === b, `${m || ''} (${a} ≠ ${b})`);
const log = typeof console !== 'undefined' ? console.log : print;

const R = Object.fromEntries(RECIPES.map(r => [r.id, r]));
for (const r of RECIPES) for (const [id] of r.i) assert.ok(ING[id], `${r.id} : ingrédient inconnu ${id}`);

const base = {
  store: 'leclerc', adults: 2, kids: 0, meals: ['b', 'l', 's', 'd'], days: 10, prep: true, cookDays: [6, 2],
  kit: ['stove', 'oven', 'micro', 'blender', 'airfryer'], diet: 'none', cuisines: [], vibes: [],
  target: { on: false, kcal: 2300, p: 120 }, allergies: [], dislikes: [], budget: 0,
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
  const a = { ...base, target: { on: true, kcal, p } };
  const s = P.buildPlan(a, start).slots;
  for (let d = 0; d < base.days; d++) {
    const meals = base.meals.map(m => mealOf(s, m, d)).filter(Boolean);
    const gotK = meals.reduce((x, t) => x + R[t.r].k[0] * t.scale, 0);
    const gotP = meals.reduce((x, t) => x + R[t.r].k[1] * t.scale, 0);
    assert.ok(Math.abs(gotK - kcal) <= kcal * 0.05, `jour ${d} : ${Math.round(gotK)} kcal pour un objectif ${kcal}`);
    assert.ok(gotP >= p * 0.98, `jour ${d} : ${Math.round(gotP)} g de protéines pour un objectif ${p}`);
  }
}

// le placard fait baisser la note
const L1 = P.shopping(slots, base, {});
const L2 = P.shopping(slots, base, Object.fromEntries(L1.items.map(x => [x.id, x.need])));
assert.equal(L2.total, 0);
assert.ok(L2.pantrySaved > 0);

// un budget serré donne une liste moins chère qu'aucun budget
const tight = P.shopping(P.buildPlan({ ...base, budget: 1 }, start).slots, base, {});
assert.ok(tight.total <= L1.total, `${tight.total} > ${L1.total}`);

// prep sans courses : 12 œufs, 1 personne, 2 jours de snack → œufs durs
const f = P.fromFridge({ eggs: 12 }, base, 2, 1, ['s'], false);
assert.equal(f.out[0].r, 'boiled');
assert.equal(f.out.reduce((s, x) => s + x.len, 0), 2);

log(`ok · ${RECIPES.length} recettes · plan 10 j = ${L1.total.toFixed(2)} € · budget serré = ${tight.total.toFixed(2)} €`);
