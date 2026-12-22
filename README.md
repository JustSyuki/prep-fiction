<p align="center"><img src="icon.svg" width="96" alt="Prep Fiction"></p>

<h1 align="center">Prep Fiction</h1>

<p align="center">Meal prep au mois : 3 courses max, un budget par course, la liste qui va avec.<br>
<em>Monthly meal prep: three grocery runs at most, one budget per run, the shopping list that goes with it.</em></p>

---

## Ce que ça fait

- **Mois** : tu choisis 1, 2 ou 3 courses, leurs dates et un budget pour chacune.
- **Profils de mangeurs** : chaque personne a son prénom et son objectif calories/protéines ; à chaque course, tu coches seulement qui mange (pas obligé de nourrir tout le monde).
- **Questionnaire par course** : magasin, qui mange, quels repas (p'tit déj, déjeuner, snack, dîner), jours de cuisine et *meal prep mode*, équipement, régime et cuisines, vibe, objectifs par mangeur, allergies, ce que vous n'aimez pas, ce que tu as déjà, budget.
- **Plan** : les repas jour par jour, les sessions de cuisine, le prix par portion, les calories/protéines par mangeur et ce que tu économises. Si un objectif n'est pas atteignable, l'appli le dit.
- **1 560 recettes** : 34 maison, 461 recettes du monde (UniTools) et 1 065 recettes de la banque ouverte (Open Recipe Corpus), dont 685 plats/soupes/salades, 322 snacks/desserts et 58 p'tits déj. En meal prep, chaque bloc alterne 2 à 4 recettes pour ne jamais remanger la même deux jours de suite ; le planificateur choisit d'abord les recettes simples et peu chères qui tiennent les objectifs, et ne propose jamais de changer de magasin.
- **Liste de courses** rangée par rayon, à cocher et à partager.
- **Placard automatique** : ce que tu coches entre dans le placard, ce que tu cuisines en sort. Plus besoin de se demander au magasin ce qu'il reste à la maison.
- **Sans courses** : un meal prep de 1 à 7 jours avec seulement ce que tu as.
- Français et anglais, thème clair et sombre, installable sur iPhone et Android (PWA).

> Les prix sont des **estimations** : un prix moyen par produit multiplié par un indice par enseigne. Ce ne sont pas des relevés en direct. Les valeurs nutritionnelles sont approximatives ; celles des recettes de la banque ouverte sont estimées à partir des ingrédients. Les recettes de la banque ouverte sont traduites automatiquement depuis l'anglais.

## Essayer en local

Aucune installation, aucun build.

```sh
git clone https://github.com/JustSyuki/prep-fiction.git
cd prep-fiction
python3 -m http.server 8080
```

Ouvre `http://localhost:8080`. Sans configuration Firebase, l'appli tourne en **mode local** : les données restent dans le navigateur.

## Mettre ta propre version en ligne

1. **Fork** ce dépôt.
2. **Cloudflare** → Workers & Pages → Create → *Import a repository* → ton fork. Build command : vide. Deploy command : `npx wrangler deploy`. C'est en ligne en ~1 min.
3. **Firebase** (facultatif, pour les comptes et la synchro entre appareils) :
   - Créer un projet, puis activer **Authentication > Sign-in method > Email/Password** (l'appli n'utilise pas Google).
   - Créer une base *Firestore* (mode production), coller [`firestore.rules`](firestore.rules) dans l'onglet Règles.
   - **Config Web** : ⚙ *Paramètres du projet > Général > Vos applications >* `</>` (Web) > *SDK setup and configuration > Config*. Copier les valeurs dans [`js/firebase-config.js`](js/firebase-config.js) (créer l'app Web si elle n'existe pas encore).
   - *Authentication > Settings > Authorized domains* : ajouter l'adresse Cloudflare.
   - Sans `apiKey`, l'appli reste en mode local : pas d'écran de compte.

Chaque `git push` redéploie le site automatiquement.

## Structure

| Fichier | Rôle |
|---|---|
| [`js/data.js`](js/data.js) | Enseignes et indices de prix, ingrédients (taille et prix du paquet), recettes |
| [`js/world.js`](js/world.js) | 461 recettes du monde (généré par `tools/build_world.py`, UniTools, CC BY-SA 4.0) |
| [`js/bank.js`](js/bank.js) | 1 065 recettes de la banque ouverte (généré par `tools/build_orc.py`, Open Recipe Corpus, CC BY-SA 4.0) |
| [`js/planner.js`](js/planner.js) | Choix des recettes, sessions de cuisine, respect du budget, liste, économies |
| [`js/app.js`](js/app.js) | Écrans et interactions |
| [`js/i18n.js`](js/i18n.js) | Tous les textes FR/EN |
| [`js/cloud.js`](js/cloud.js) | Comptes et synchro Firebase (un document par compte) |
| [`css/app.css`](css/app.css) | Styles |
| [`sw.js`](sw.js) | Hors ligne : réseau d'abord, cache sinon |

**Ajouter une recette** : une entrée dans `RECIPES` de `js/data.js`, avec ses ingrédients par portion (ingrédients déclarés dans `ING`). Le régime, les allergènes et le coût sont calculés automatiquement.

**Tests** : `node tests/planner.test.js` (Node 18+).

**Régénérer les banques** : `python3 tools/build_world.py` (recettes UniTools) et `python3 tools/build_orc.py` (Open Recipe Corpus, télécharge le corpus dans `tools/raw/`).

## Crédits

- Recettes du monde : [UniTools](https://theunitools.com), CC BY-SA 4.0.
- Banque ouverte : [Open Recipe Corpus](https://github.com/Rippy1911/open-recipe-corpus) (Wikibooks et autres sources libres), CC BY-SA 4.0 ; attribution et lien sur chaque recette.
- Photos : Wikimedia Commons, auteur et licence sur chaque recette.

## Licence

[MIT](LICENSE). Fais-en ce que tu veux, une mention fait plaisir.
