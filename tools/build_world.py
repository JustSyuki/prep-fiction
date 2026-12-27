"""Construit js/world.js à partir du dataset UniTools World Recipes (CC BY-SA 4.0, theunitools.com).

python3 tools/build_world.py          # télécharge le dataset si absent, génère js/world.js
python3 tools/build_world.py --photos # + télécharge et réduit les photos dans assets/recipes/

Chaque ingrédient du dataset est soit :
- un basique supposé à la maison (sel, huile, épices...) : ignoré dans la liste de courses ;
- relié à un produit du catalogue (prix, rayon, allergènes) via ALIAS ;
- sinon un produit "épicerie du monde" au prix générique, allergènes devinés par mots-clés.
"""
import json, os, re, subprocess, sys, urllib.request
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'tools', 'raw', 'unitools.json')
URL = 'https://theunitools.com/data/unitools-recipes-v1.json'

# Nouveaux produits du catalogue : clé -> (fr, en, rayon, unité, paquet, prix €, nature, allergènes)
CAT = {
  'butter': ('Beurre', 'Butter', 'fresh', 'g', 250, 2.49, 'dairy', ['milk']),
  'lemon': ('Citrons', 'Lemons', 'veg', 'pc', 4, 1.99, '', []),
  'lime': ('Citrons verts', 'Limes', 'veg', 'pc', 4, 1.99, '', []),
  'orange': ('Oranges', 'Oranges', 'veg', 'g', 2000, 2.99, '', []),
  'ginger': ('Gingembre', 'Ginger', 'veg', 'g', 150, 1.49, '', []),
  'parsley': ('Persil', 'Parsley', 'veg', 'pc', 1, 0.99, '', []),
  'cilantro': ('Coriandre fraîche', 'Fresh coriander', 'veg', 'pc', 1, 0.99, '', []),
  'mint': ('Menthe', 'Mint', 'veg', 'pc', 1, 0.99, '', []),
  'dill': ('Aneth', 'Dill', 'veg', 'pc', 1, 0.99, '', []),
  'basil': ('Basilic', 'Basil', 'veg', 'pc', 1, 1.29, '', []),
  'cabbage': ('Chou', 'Cabbage', 'veg', 'pc', 1, 1.99, '', []),
  'eggplant': ('Aubergines', 'Aubergines', 'veg', 'g', 1000, 2.99, '', []),
  'scallion': ('Oignons nouveaux', 'Spring onions', 'veg', 'pc', 1, 1.19, '', []),
  'shallot': ('Échalotes', 'Shallots', 'veg', 'g', 250, 1.69, '', []),
  'leek': ('Poireaux', 'Leeks', 'veg', 'g', 1000, 2.49, '', []),
  'celery': ('Céleri', 'Celery', 'veg', 'pc', 1, 1.79, '', []),
  'beet': ('Betteraves cuites', 'Cooked beetroot', 'veg', 'g', 500, 1.49, '', []),
  'pumpkin': ('Courge', 'Squash', 'veg', 'g', 1000, 2.49, '', []),
  'sprouts': ('Pousses de soja', 'Bean sprouts', 'veg', 'g', 200, 1.49, '', []),
  'radish': ('Radis', 'Radishes', 'veg', 'pc', 1, 1.29, '', []),
  'fennel': ('Fenouil', 'Fennel', 'veg', 'g', 500, 2.29, '', []),
  'plantain': ('Bananes plantain', 'Plantains', 'veg', 'pc', 2, 1.99, '', []),
  'cassava': ('Manioc', 'Cassava', 'veg', 'g', 1000, 3.49, '', []),
  'chili': ('Piments', 'Chillies', 'veg', 'g', 100, 1.49, '', []),
  'pomegranate': ('Grenade', 'Pomegranate', 'veg', 'pc', 1, 1.49, '', []),
  'peas': ('Petits pois', 'Garden peas', 'frozen', 'g', 1000, 2.49, '', []),
  'greenbeans': ('Haricots verts', 'Green beans', 'frozen', 'g', 1000, 2.29, '', []),
  'okra': ('Gombos', 'Okra', 'frozen', 'g', 500, 3.99, '', []),
  'favas': ('Fèves', 'Broad beans', 'frozen', 'g', 1000, 2.99, '', []),
  'yogurt': ('Yaourt nature', 'Plain yogurt', 'fresh', 'g', 500, 1.29, 'dairy', ['milk']),
  'kefir': ('Kéfir', 'Kefir', 'fresh', 'ml', 1000, 2.49, 'dairy', ['milk']),
  'parmesan': ('Parmesan', 'Parmesan', 'fresh', 'g', 100, 2.99, 'dairy', ['milk']),
  'mozza': ('Mozzarella', 'Mozzarella', 'fresh', 'g', 125, 0.99, 'dairy', ['milk']),
  'gruyere': ('Gruyère', 'Gruyère', 'fresh', 'g', 200, 3.49, 'dairy', ['milk']),
  'lardons': ('Lardons fumés', 'Smoked bacon lardons', 'fresh', 'g', 200, 2.29, 'meat', []),
  'ham': ('Jambon', 'Ham', 'fresh', 'g', 240, 2.79, 'meat', []),
  'sausage': ('Saucisses', 'Sausages', 'meat', 'g', 400, 4.49, 'meat', []),
  'chorizo': ('Chorizo', 'Chorizo', 'fresh', 'g', 200, 2.99, 'meat', []),
  'beefcut': ('Bœuf à mijoter', 'Stewing beef', 'meat', 'g', 1000, 13.9, 'meat', []),
  'lamb': ('Agneau', 'Lamb', 'meat', 'g', 1000, 15.9, 'meat', []),
  'pork': ('Échine de porc', 'Pork shoulder', 'meat', 'g', 1000, 8.9, 'meat', []),
  'porkbelly': ('Poitrine de porc', 'Pork belly', 'meat', 'g', 1000, 9.9, 'meat', []),
  'ribs': ('Travers de porc', 'Pork ribs', 'meat', 'g', 1000, 9.5, 'meat', []),
  'porkmince': ('Porc haché', 'Minced pork', 'meat', 'g', 500, 4.29, 'meat', []),
  'veal': ('Veau', 'Veal', 'meat', 'g', 1000, 18.9, 'meat', []),
  'whitefish': ('Poisson blanc', 'White fish fillets', 'meat', 'g', 400, 6.99, 'fish', ['fish']),
  'mussels': ('Moules', 'Mussels', 'meat', 'g', 1000, 4.99, 'fish', ['crust']),
  'olives': ('Olives', 'Olives', 'dry', 'g', 150, 1.99, '', []),
  'capers': ('Câpres', 'Capers', 'dry', 'g', 90, 1.49, '', []),
  'raisins': ('Raisins secs', 'Raisins', 'dry', 'g', 250, 1.99, '', []),
  'dates': ('Dattes', 'Dates', 'dry', 'g', 250, 2.49, '', []),
  'apricots': ('Abricots secs', 'Dried apricots', 'dry', 'g', 250, 2.99, '', []),
  'prunes': ('Pruneaux', 'Prunes', 'dry', 'g', 250, 2.49, '', []),
  'walnuts': ('Noix', 'Walnuts', 'dry', 'g', 200, 3.29, '', ['nuts']),
  'pinenuts': ('Pignons de pin', 'Pine nuts', 'dry', 'g', 100, 3.99, '', ['nuts']),
  'pistachio': ('Pistaches', 'Pistachios', 'dry', 'g', 125, 3.49, '', ['nuts']),
  'peanuts': ('Cacahuètes', 'Peanuts', 'dry', 'g', 200, 1.99, '', ['peanut']),
  'sesame': ('Graines de sésame', 'Sesame seeds', 'dry', 'g', 100, 1.49, '', ['sesame']),
  'tahini': ('Tahini', 'Tahini', 'dry', 'g', 300, 3.49, '', ['sesame']),
  'sesameoil': ('Huile de sésame', 'Sesame oil', 'dry', 'ml', 250, 3.49, '', ['sesame']),
  'fishsauce': ('Sauce poisson', 'Fish sauce', 'dry', 'ml', 200, 2.29, 'fish', ['fish']),
  'coconutgrated': ('Noix de coco râpée', 'Desiccated coconut', 'dry', 'g', 200, 1.99, '', []),
  'tomatopaste': ('Concentré de tomate', 'Tomato paste', 'dry', 'g', 140, 0.89, '', []),
  'pita': ('Pains pita', 'Pitta breads', 'bakery', 'pc', 6, 1.79, '', ['gluten']),
  'breadcrumbs': ('Chapelure', 'Breadcrumbs', 'dry', 'g', 250, 1.29, '', ['gluten']),
  'ricenoodles': ('Nouilles de riz', 'Rice noodles', 'dry', 'g', 250, 1.99, '', []),
  'filo': ('Pâte filo', 'Filo pastry', 'fresh', 'g', 250, 2.49, '', ['gluten']),
  'bulgur': ('Boulgour', 'Bulgur', 'dry', 'g', 500, 1.99, '', ['gluten']),
  'couscous': ('Semoule', 'Couscous', 'dry', 'g', 1000, 1.79, '', ['gluten']),
  'cornmeal': ('Farine de maïs', 'Cornmeal', 'dry', 'g', 1000, 2.29, '', []),
  'barley': ('Orge perlé', 'Pearl barley', 'dry', 'g', 500, 1.99, '', ['gluten']),
  'besan': ('Farine de pois chiche', 'Chickpea flour', 'dry', 'g', 500, 2.49, '', []),
  'wine': ('Vin de cuisine', 'Cooking wine', 'dry', 'ml', 750, 3.99, '', []),
  'beer': ('Bière', 'Beer', 'dry', 'ml', 330, 1.29, '', ['gluten']),
  'mayo': ('Mayonnaise', 'Mayonnaise', 'dry', 'g', 235, 1.79, 'egg', ['egg']),
  'ketchup': ('Ketchup', 'Ketchup', 'dry', 'g', 500, 1.79, '', []),
  'mustard': ('Moutarde', 'Mustard', 'dry', 'g', 210, 1.29, '', []),
  'mirin': ('Mirin', 'Mirin', 'dry', 'ml', 150, 2.99, '', []),
  'dashi': ('Dashi en poudre', 'Dashi powder', 'dry', 'g', 50, 3.49, 'fish', ['fish']),
  'harissa': ('Harissa', 'Harissa', 'dry', 'g', 120, 1.69, '', []),
  'tamarind': ('Tamarin', 'Tamarind', 'dry', 'g', 200, 2.49, '', []),
  'condmilk': ('Lait concentré sucré', 'Condensed milk', 'dry', 'g', 397, 1.79, 'dairy', ['milk']),
  'sauerkraut': ('Choucroute', 'Sauerkraut', 'fresh', 'g', 500, 2.49, '', []),
  'vineleaves': ('Feuilles de vigne', 'Vine leaves', 'dry', 'g', 300, 3.49, '', []),
  'lard': ('Saindoux', 'Lard', 'fresh', 'g', 250, 1.99, 'meat', []),
  'tripe': ('Tripes', 'Tripe', 'meat', 'g', 1000, 6.99, 'meat', []),
  'chestnuts': ('Châtaignes', 'Chestnuts', 'dry', 'g', 200, 2.99, '', []),
}

# id du dataset -> clé du catalogue (existant dans js/data.js ou ajouté ci-dessus)
ALIAS = {
  'onion': 'onion', 'onions': 'onion', 'redonion': 'onion', 'garlic': 'garlic', 'tomato': 'tomato', 'tomatoes': 'tomato',
  'courgette': 'zucchini', 'zucchini': 'zucchini', 'sweetpepper': 'pepper', 'peppers': 'pepper', 'bellpepper': 'pepper',
  'carrot': 'carrot', 'carrots': 'carrot', 'broccoli': 'broccoli', 'sweetpotato': 'sweetpot', 'potato': 'potato', 'potatoes': 'potato',
  'avocado': 'avocado', 'banana': 'banana', 'apple': 'apple', 'apples': 'apple', 'cucumber': 'cucumber', 'lettuce': 'lettuce',
  'mushrooms': 'mushroom', 'mushroom': 'mushroom', 'shiitake': 'mushroom', 'egg': 'eggs', 'eggs': 'eggs', 'yolks': 'eggs',
  'eggyolk': 'eggs', 'eggwhite': 'eggs', 'milk': 'milk', 'feta': 'feta', 'cheese': 'emmental', 'cream': 'cream',
  'sourcream': 'cream', 'curd': 'fromblanc', 'curdcheese': 'fromblanc', 'tofu': 'tofu', 'hummus': 'hummus',
  'chicken': 'chicken', 'beef': 'beefcut', 'beefmince': 'beef', 'mince': 'beef', 'salmon': 'salmon', 'tuna': 'tuna',
  'prawns': 'shrimp', 'shrimp': 'shrimp', 'crayfish': 'shrimp', 'spinach': 'spinach', 'collard': 'spinach', 'berries': 'berries',
  'rice': 'rice', 'pasta': 'pasta', 'spaghetti': 'pasta', 'quinoa': 'quinoa', 'oats': 'oats', 'lentils': 'lentils',
  'chickpeas': 'chickpeas', 'beans': 'kidney', 'redbeans': 'kidney', 'corn': 'corn', 'coconutmilk': 'coconut',
  'tomatosauce': 'crushed', 'peanutbutter': 'pb', 'almonds': 'almonds', 'honey': 'honey', 'soy': 'soy', 'soysauce': 'soy',
  'darksoy': 'soy', 'noodles': 'noodles', 'vermicelli': 'noodles', 'chocolate': 'choc', 'cocoa': 'choc', 'bread': 'bread',
  'ryebread': 'bread', 'baguette': 'bread', 'flatbread': 'pita', 'pita': 'pita', 'yogurt': 'yogurt', 'yoghurt': 'yogurt',
  'ghee': 'butter', 'pecorino': 'parmesan', 'mozzarella': 'mozza', 'pancetta': 'lardons', 'guanciale': 'lardons',
  'bacon': 'lardons', 'mutton': 'lamb', 'porkshoulder': 'pork', 'smokedribs': 'ribs', 'porkribs': 'ribs', 'fish': 'whitefish',
  'aubergine': 'eggplant', 'spring': 'scallion', 'springonion': 'scallion', 'shallots': 'shallot', 'celeriac': 'celery',
  'beetroot': 'beet', 'longbeans': 'greenbeans', 'broadbeans': 'favas', 'beansprouts': 'sprouts', 'daikon': 'radish',
  'greenchili': 'chili', 'chillies': 'chili', 'chilli': 'chili', 'scotchbonnet': 'chili', 'greenchilli': 'chili',
  'driedchili': 'chili', 'aji': 'chili', 'guajillo': 'chili', 'crackedwheat': 'bulgur', 'masa': 'cornmeal',
  'chickpeaflour': 'besan', 'whitewine': 'wine', 'redwine': 'wine', 'mayonnaise': 'mayo', 'gingergarlic': 'ginger',
  'culantro': 'cilantro', 'icingsugar': None,
}
ALIAS.update({k: k for k in CAT})

# Basiques supposés à la maison
STAPLE = re.compile(r'^(salt|coarsesalt|pepper|blackpepper|peppercorns|water|icewater|oil|oliveoil|fryoil|fat|sugar|brownsugar|'
      r'icingsugar|palmsugar|rocksugar|flour|ryeflour|vinegar|stock|stockcube|broth|bayleaf|bay|cumin|cinnamon|'
      r'turmeric|paprika|cardamom|oregano|thyme|nutmeg|allspice|caraway|curry|currypowder|garammasala|fenugreek|'
      r'coriander|cloves?|staranise|aniseed|saffron|sumac|baharat|nigella|chiliflakes|chilliflakes|marjoram|herbs|'
      r'vanilla|garlicpowder|bakingpowder|soda|yeast|cornflour|starch|potatostarch|rosewater|orangeblossom|'
      r'lemonzest|orangezest|annatto|achiote)$')

GUESS_AL = [('gluten', r'wheat|flour|bread|pasta|noodle|couscous|bulgur|semolina|barley|rye|filo|pastry|dough|seitan|biscuit|cracker|bun'),
     ('milk', r'milk|cheese|cream|butter|yog|ghee|kefir|curd|paneer|halloumi|bryndza|mascarpone|ricotta|matsoni|skyr|quark'),
     ('egg', r'egg'), ('peanut', r'peanut|groundnut'), ('nuts', r'walnut|almond|hazel|pistach|cashew|pecan|pine ?nut|macadamia'),
     ('sesame', r'sesame|tahini'), ('soy', r'soy|miso|tofu|edamame'),
     ('fish', r'fish|anchov|cod|tilapia|trout|salmon|sardine|herring|mackerel|tuna|bonito|katsuobushi|carp|perch|capitaine'),
     ('crust', r'shrimp|prawn|crab|lobster|crayfish|clam|mussel|oyster|squid|octopus|conch|scallop|cuttlefish')]
MEAT = re.compile(r'beef|pork|lamb|mutton|chicken|turkey|duck|rabbit|veal|goat|sausage|bacon|ham|salo|lard|tripe|liver|kidney|'
    r'meat|mince|speck|chorizo|merguez|oxtail|reindeer|horse|blood|tail ?fat|tailfat|guanciale')

# Pays -> famille de cuisine (les filtres de l'appli)
REGION = {}
for k, codes in {
  'it': 'IT', 'fr': 'FR BE LU CH', 'med': 'GR CY MT ES PT HR AL ME',
  'eu': 'DE AT NL GB IE', 'nordic': 'SE NO DK FI IS', 'easteu': 'RU UA PL CZ SK HU RO BG RS BA SI LT LV EE BY MD MK XK GE AM AZ',
  'silk': 'KZ UZ KG TJ TM AF MN', 'mideast': 'TR LB SY IL JO IQ IR SA AE OM YE KW',
  'maghreb': 'MA TN DZ EG SD LY', 'africa': 'NG ET KE ZA GH SN CM CI TZ MZ MG UG ZW CD ML',
  'asian': 'CN JP KR TH VN ID MY SG PH TW MM KH LA', 'ind': 'IN PK BD LK NP BT MV', 'mex': 'MX',
  'latam': 'PE BR AR CO CL VE BO EC CU JM DO TT CR GT HN NI PA PY UY', 'us': 'US CA AU NZ',
}.items():
  for c in codes.split():
    REGION[c] = k

# Poids moyen d'une pièce (g). Sert à convertir les unités du dataset (g, pièce, c. à soupe...).
PIECE_G = {'onion': 150, 'potato': 150, 'tomato': 120, 'carrot': 80, 'zucchini': 200, 'eggplant': 300, 'apple': 150,
           'banana': 120, 'shallot': 30, 'leek': 200, 'sweetpot': 250, 'chicken': 250, 'whitefish': 150, 'salmon': 150,
           'mushroom': 20, 'chili': 10, 'orange': 200, 'beet': 100, 'garlic': 5, 'ginger': 20, 'beefcut': 200, 'lamb': 200,
           'pork': 200, 'sausage': 80, 'bread': 30, 'tortilla': 35, 'shrimp': 15, 'butter': 15, 'pumpkin': 800, 'fennel': 250,
           'pepper': 150, 'avocado': 150, 'cucumber': 150, 'lettuce': 300, 'eggs': 50, 'pita': 80, 'lemon': 100,
           'lime': 80, 'parsley': 30, 'cilantro': 30, 'mint': 20, 'dill': 20, 'basil': 20, 'cabbage': 900, 'eggplant': 300,
           'scallion': 15, 'celery': 400, 'radish': 15, 'plantain': 150, 'pomegranate': 250, 'cauliflower': 800,
           'broccoli': 400, 'shallot': 30, 'leek': 200, 'corn': 150, 'olives': 3, 'veal': 200, 'apricots': 8,
           'ham': 25, 'chestnuts': 8, 'walnuts': 5}
# Herbes vendues en botte (~30 g) : les convertir en pièces par 30 g, pas en poids.
HERB = {'parsley', 'cilantro', 'mint', 'dill', 'basil'}


def load():
  if not os.path.exists(RAW):
    os.makedirs(os.path.dirname(RAW), exist_ok=True)
    urllib.request.urlretrieve(URL, RAW)
  return json.load(open(RAW, encoding='utf-8'))


def unit_of(key, auto_unit):
  if key in CAT:
    return CAT[key][3]
  return BASE_UNITS.get(key, auto_unit)


# Unités des produits déjà définis dans js/data.js
BASE_UNITS = {'pepper': 'pc', 'avocado': 'pc', 'cucumber': 'pc', 'lettuce': 'pc', 'eggs': 'pc', 'tortilla': 'pc',
'milk': 'ml', 'oatmilk': 'ml', 'coconut': 'ml', 'soy': 'ml'}


def convert(qty, unit, target, key):
  """Quantité du dataset -> unité du catalogue (g, ml ou pc)."""
  if qty is None:
    return None
  if unit == 'kg' or unit == 'l':
    qty, unit = qty * 1000, ('g' if unit == 'kg' else 'ml')
  if unit in ('tbsp', 'tsp'):
    qty, unit = qty * (15 if unit == 'tbsp' else 5), 'g'
  if unit == 'clove':
    qty, unit = qty * 5, 'g'
  if unit == 'slice':
    qty, unit = qty * 30, 'g'
  if unit == 'sprig':
    return qty * 0.1 if target == 'pc' else qty * 3
  if unit == 'pinch':
    return None
  if target == 'pc':
    if unit == 'piece':
      return qty
    if key in HERB:
      return qty / 30
    return qty / PIECE_G.get(key, 120)
  if unit == 'piece':
    return qty * PIECE_G.get(key, 100)
  return qty  # g <-> ml à 1:1


def heur(r, text):
  name = r['name']['en'].lower()
  t = (prep := r['prepMinutes'] or 0) + (r['cookMinutes'] or 0)
  ap = []
  if re.search(r'\boven\b|\bbake|\broast(?!ed peanut)', text): ap.append('oven')
  if re.search(r'blend|food processor|liquidi', text): ap.append('blender')
  if re.search(r'\bpan\b|\bpot\b|\bwok\b|boil|simmer|fry|saucepan|skillet|griddle|stew|steam', text) and 'oven' not in ap: ap.append('stove')
  elif re.search(r'\bpan\b|\bpot\b|boil|simmer|fry|wok', text): ap.append('stove')
  if re.search(r'grill|barbecue|charcoal|skewer', text) and not ap: ap.append('stove|oven')
  fish = any(a in ('fish', 'crust') for a in r['_al'])
  if re.search(r'fried|tempura|chips|crisp|schnitzel|fritter|croquet|waffle|pancake|toast|flatbread|bao|roll', name) or r['category'] == 'salad':
    fd = 1
  elif fish:
    fd = 2
  elif r['category'] == 'soup' or re.search(r'stew|curry|dal|dahl|tagine|chili|goulash|braise|ragu|bolognese|plov|pilaf|biryani|wat\b|bean', name + ' ' + text[:600]):
    fd = 4
  elif r['category'] in ('dessert', 'snack', 'breakfast'):
    fd = 3 if r['category'] == 'dessert' else 2
  else:
    fd = 3
  v = []
  if fd >= 4: v.append('batch')
  if re.search(r'one[- ]pot|one[- ]pan|sheet pan|single pan', text) or (len([s for s in r['steps']]) <= 4 and fd >= 3): v.append('onepan')
  if r['_fiber']: v.append('fiber')
  if r['difficulty'] == 'hard': v.append('chef')
  if r['difficulty'] == 'medium' and t <= 60 and fd <= 3: v.append('couple')
  return t, ap, fd, v


def main():
  d = load()
  meal_of = {'breakfast': 'b', 'snack': 's', 'dessert': 's', 'main': 'ld', 'soup': 'ld', 'salad': 'ld'}
  auto, recipes, unmapped = {}, [], Counter()
  for r in d['recipes']:
    if r['category'] not in meal_of:
      continue
    base = r['baseServings'] or 4
    ings, al, fiber = {}, set(), False
    for i in r['ingredients']:
      iid = i['id']
      if STAPLE.match(iid) or i['unit'] in ('toTaste', 'pinch'):
        continue
      key = ALIAS.get(iid, '__auto__')
      if key is None:
        continue
      if key == '__auto__':
        key = 'w_' + iid
        unmapped[iid] += 1
        nm = i['name']['en']
        u = 'ml' if i['unit'] in ('ml', 'l') else 'pc' if i['unit'] == 'piece' else 'g'
        if key not in auto:
          blob = (iid + ' ' + nm).lower()
          als = [a for a, rx in GUESS_AL if re.search(rx, blob)]
          kind = 'fish' if 'fish' in als or 'crust' in als else 'meat' if MEAT.search(blob) else 'dairy' if 'milk' in als else 'egg' if 'egg' in als else ''
          auto[key] = {'n': [nm, nm], 'a': 'world', 'u': u, 'p': 1 if u == 'pc' else 250, 'c': 2.99, 'k': kind, **({'al': als} if als else {})}
        target = auto[key]['u']
      else:
        target = unit_of(key, 'g')
      q = convert(i['quantity'], i['unit'], target, key)
      if not q:
        continue
      ings[key] = ings.get(key, 0) + q / base
      if key in CAT:
        al.update(CAT[key][7])
      elif key in auto:
        al.update(auto[key].get('al', []))
      if key in ('lentils', 'chickpeas', 'kidney', 'favas', 'peas', 'oats', 'barley', 'bulgur') or re.search(r'bean|lentil|pea', key):
        fiber = True
    if not ings:
      continue
    diets = r['diets']
    if 'gluten-free' in diets:
      al.discard('gluten')
    r['_al'], r['_fiber'] = al, fiber
    text = ' '.join(s['text']['en'] for s in r['steps']).lower()
    t, ap, fd, v = heur(r, text)
    n = r['nutritionPerServing']
    ph = r.get('photo') or None
    recipes.append({
      'id': r['slug'], 'm': meal_of[r['category']], 'n': [r['name']['en'], r['name']['en']], 'nn': r.get('nativeName') or '',
      'c': r['country'], 'cu': REGION.get(r['country'], ''), 't': t, 'fd': fd, 'ap': ap, 'v': v,
      'df': {'easy': 0, 'medium': 1, 'hard': 2}[r['difficulty']],
      'k': [n['calories'], n['protein'], n['carbs'], n['fat']],
      'd': [x for x in diets if x != 'gluten-free'], 'al': sorted(al),
      'i': [[k, round(q, 1 if q < 10 else 0)] for k, q in ings.items() if round(q, 1 if q < 10 else 0) > 0],
      'sm': [None, r['summary']['en']],
      's': [None, '|'.join(s['text']['en'].replace('|', '/') for s in r['steps'])],
      **({'ph': r['slug'] + '.jpg', 'cr': f"{ph.get('author') or '?'} · {ph.get('license') or ''}"} if ph else {}),
    })

  # Résumés et étapes en français (même cache et même service que tools/build_orc.py).
  sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
  from build_orc import translate_all
  steps_of = lambda r: r['s'][1].split('|')
  fr = translate_all([r['sm'][1] for r in recipes] + [x for r in recipes for x in steps_of(r)])
  for r in recipes:
    if fr.get(r['sm'][1]):
      r['sm'][0] = fr[r['sm'][1]]
    parts = [fr.get(x) for x in steps_of(r)]
    if all(parts):
      r['s'][0] = '|'.join(x.replace('|', '/') for x in parts)

  cat = {k: {'n': [v[0], v[1]], 'a': v[2], 'u': v[3], 'p': v[4], 'c': v[5], 'k': v[6], **({'al': v[7]} if v[7] else {})} for k, v in CAT.items()}
  out = os.path.join(ROOT, 'js', 'world.js')
  with open(out, 'w', encoding='utf-8') as f:
    f.write('// GÉNÉRÉ par tools/build_world.py, ne pas modifier à la main.\n')
    f.write('// Recettes : UniTools World Recipes, CC BY-SA 4.0, https://theunitools.com/en/data\n')
    f.write('export const CATALOG = ' + json.dumps(cat, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('export const WORLD_ING = ' + json.dumps(auto, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('export const WORLD = ' + json.dumps(recipes, ensure_ascii=False, separators=(',', ':')) + ';\n')
  meals = Counter(r['m'] for r in recipes)
  print(f"{len(recipes)} recettes ({dict(meals)}), {len(set(r['c'] for r in recipes))} pays, "
        f"{len(cat)} produits catalogue, {len(auto)} produits épicerie du monde, {os.path.getsize(out) // 1024} Ko")
  print('non reliés les plus fréquents :', ', '.join(f'{k}({v})' for k, v in unmapped.most_common(30)))

  if '--photos' in sys.argv:
    dest = os.path.join(ROOT, 'assets', 'recipes')
    os.makedirs(dest, exist_ok=True)
    jobs = [(r['slug'], r['photo']['url']) for r in d['recipes'] if r.get('photo') and r['slug'] in {x['id'] for x in recipes}]
    todo = [(s, u) for s, u in jobs if not os.path.exists(os.path.join(dest, s + '.jpg'))]
    print(f'photos : {len(jobs)} au total, {len(todo)} à télécharger')
    for slug, url in todo:
      p = os.path.join(dest, slug + '.jpg')
      try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15'})
        open(p, 'wb').write(urllib.request.urlopen(req, timeout=30).read())
        subprocess.run(['sips', '-Z', '560', '-s', 'format', 'jpeg', '-s', 'formatOptions', '62', p, '--out', p], capture_output=True)
      except Exception as e:
        print('  échec', slug, e)
    print('photos ok :', len(os.listdir(dest)))


if __name__ == '__main__':
  main()
