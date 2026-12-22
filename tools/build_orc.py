"""Construit js/bank.js à partir d'Open Recipe Corpus (CC BY-SA 4.0).

Source : https://github.com/Rippy1911/open-recipe-corpus (Wikibooks + sources du domaine public).
python3 tools/build_orc.py     # télécharge les fichiers bruts si absents, génère js/bank.js

Les recettes anglaises du corpus n'ont pas de valeurs nutritionnelles : elles sont estimées
à partir des quantités et d'une table de macros par ingrédient. Les noms d'ingrédients sont
reliés au catalogue de l'appli (js/data.js + js/world.js), sinon à un produit générique.
"""
import json, os, re, sys, time, unicodedata, urllib.parse, urllib.request
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'tools', 'raw')
URLS = {
    'orc-recipes.jsonl': 'https://raw.githubusercontent.com/Rippy1911/open-recipe-corpus/main/data/recipes.jsonl',
    'orc-en.jsonl': 'https://raw.githubusercontent.com/Rippy1911/open-recipe-corpus/main/data/text/en.jsonl',
}

# Nouveaux produits du catalogue pour ces recettes : clé -> (fr, en, rayon, unité, paquet, prix €, nature, allergènes)
BANK_CAT = {
    'cauliflower': ('Chou-fleur', 'Cauliflower', 'veg', 'g', 1000, 2.29, '', []),
    'pear': ('Poires', 'Pears', 'veg', 'g', 1000, 2.99, '', []),
    'rootveg': ('Panais', 'Parsnips', 'veg', 'g', 500, 1.99, '', []),
    'buckwheat': ('Sarrasin', 'Buckwheat groats', 'dry', 'g', 500, 2.79, '', []),
    'whitebeans': ('Haricots blancs (boîte)', 'White beans (tin)', 'dry', 'g', 250, 0.99, '', []),
    'pickles': ('Cornichons', 'Gherkins', 'dry', 'g', 300, 1.49, '', []),
    'jam': ('Confiture', 'Jam', 'dry', 'g', 370, 2.19, '', []),
    'cashews': ('Noix de cajou', 'Cashews', 'dry', 'g', 150, 2.49, '', ['nuts']),
    'duck': ('Cuisse de canard', 'Duck', 'meat', 'g', 500, 7.99, 'meat', []),
    'freshfruit': ('Fruits frais', 'Fresh fruit', 'veg', 'g', 1000, 2.99, '', []),
    'mixedveg': ('Légumes mélangés', 'Mixed vegetables', 'frozen', 'g', 1000, 2.29, '', []),
    'otherveg': ('Légumes divers', 'Assorted vegetables', 'veg', 'g', 1000, 2.49, '', []),
    'othermeat': ('Viande diverse', 'Assorted meat', 'meat', 'g', 500, 6.99, 'meat', []),
    'otherfish': ('Poisson divers', 'Assorted fish', 'meat', 'g', 400, 5.99, 'fish', ['fish']),
    'othercheese': ('Fromage divers', 'Assorted cheese', 'fresh', 'g', 200, 2.49, 'dairy', ['milk']),
    'otherbakery': ('Boulangerie diverse', 'Bakery item', 'bakery', 'g', 400, 2.29, '', ['gluten']),
    'otherdry': ('Épicerie diverse', 'Pantry item', 'dry', 'g', 500, 2.29, '', []),
    'flour': ('Farine de blé', 'Wheat flour', 'dry', 'g', 1000, 1.15, '', ['gluten']),
    'sugar': ('Sucre', 'Sugar', 'dry', 'g', 1000, 1.79, '', []),
    'oil': ('Huile de cuisson', 'Cooking oil', 'dry', 'ml', 1000, 2.49, '', []),
}

# Poids moyen d'une pièce (g)
PIECE_G = {'eggs': 50, 'onion': 150, 'potato': 150, 'tomato': 120, 'carrot': 80, 'apple': 150, 'pear': 160, 'banana': 120,
           'lemon': 100, 'lime': 80, 'orange': 200, 'avocado': 150, 'cucumber': 150, 'pepper': 150, 'zucchini': 200,
           'eggplant': 300, 'sweetpot': 250, 'chicken': 200, 'whitefish': 150, 'salmon': 150, 'mushroom': 20, 'chili': 10,
           'garlic': 5, 'ginger': 20, 'beefcut': 200, 'lamb': 200, 'pork': 200, 'sausage': 80, 'bread': 40, 'tortilla': 35,
           'pita': 80, 'butter': 15, 'pumpkin': 800, 'fennel': 250, 'cauliflower': 800, 'cabbage': 900, 'lettuce': 300,
           'beet': 100, 'scallion': 15, 'shallot': 30, 'leek': 200, 'celery': 400, 'broccoli': 400, 'radish': 15,
           'plantain': 150, 'pomegranate': 250, 'pickles': 30, 'duck': 300, 'parsley': 30, 'cilantro': 30, 'mint': 20,
           'dill': 20, 'basil': 20, 'potato': 150}

# Macros pour 100 g (ou 100 ml) : kcal, protéines, glucides, lipides
MACRO = {
    'onion': (40, 1.1, 9, 0.1), 'garlic': (149, 6.4, 33, 0.5), 'tomato': (18, 0.9, 3.9, 0.2), 'zucchini': (17, 1.2, 3.1, 0.3),
    'pepper': (31, 1, 6, 0.3), 'carrot': (41, 0.9, 10, 0.2), 'broccoli': (34, 2.8, 7, 0.4), 'sweetpot': (86, 1.6, 20, 0.1),
    'potato': (77, 2, 17, 0.1), 'avocado': (160, 2, 9, 15), 'banana': (89, 1.1, 23, 0.3), 'apple': (52, 0.3, 14, 0.2),
    'cucumber': (15, 0.7, 3.6, 0.1), 'lettuce': (15, 1.4, 2.9, 0.2), 'mushroom': (22, 3.1, 3.3, 0.3),
    'eggs': (143, 12.6, 0.7, 10), 'milk': (46, 3.2, 4.8, 1.6), 'greekyog': (97, 9, 4, 5), 'fromblanc': (75, 8, 4, 2.5),
    'feta': (264, 14, 4, 21), 'emmental': (380, 27, 1, 29), 'cream': (292, 2.4, 3, 30), 'tofu': (76, 8, 2, 4.8),
    'hummus': (166, 8, 14, 10), 'chicken': (165, 31, 0, 3.6), 'beef': (137, 21, 0, 5), 'salmon': (208, 20, 0, 13),
    'tuna': (116, 26, 0, 1), 'shrimp': (99, 24, 0.2, 0.3), 'spinach': (23, 2.9, 3.6, 0.4), 'berries': (50, 1, 12, 0.3),
    'rice': (360, 7, 80, 0.6), 'arborio': (360, 7, 80, 0.6), 'pasta': (360, 12, 72, 1.5), 'quinoa': (368, 14, 64, 6),
    'oats': (380, 13, 67, 7), 'oatmilk': (46, 1, 7, 1.5), 'lentils': (350, 25, 60, 1.5), 'chickpeas': (160, 9, 27, 2.6),
    'kidney': (120, 8, 22, 0.5), 'corn': (86, 3, 19, 1), 'coconut': (197, 2, 2.7, 21), 'crushed': (24, 1.2, 4, 0.2),
    'pb': (588, 25, 20, 50), 'almonds': (579, 21, 22, 50), 'honey': (304, 0, 82, 0), 'soy': (53, 8, 5, 0),
    'noodles': (360, 12, 72, 1.5), 'granola': (450, 10, 64, 18), 'choc': (546, 8, 46, 31), 'chia': (486, 17, 42, 31),
    'pesto': (450, 4, 10, 44), 'tortilla': (300, 8, 50, 7), 'bread': (250, 9, 48, 3),
    'butter': (717, 0.9, 0.1, 81), 'lemon': (29, 1.1, 9, 0.3), 'lime': (30, 0.7, 11, 0.2), 'orange': (47, 0.9, 12, 0.1),
    'ginger': (80, 1.8, 18, 0.8), 'parsley': (36, 3, 6, 0.8), 'cilantro': (23, 2.1, 3.7, 0.5), 'mint': (44, 3.3, 8, 0.7),
    'dill': (43, 3.5, 7, 1.1), 'basil': (23, 3.2, 2.7, 0.6), 'cabbage': (25, 1.3, 6, 0.1), 'eggplant': (25, 1, 6, 0.2),
    'scallion': (32, 1.8, 7, 0.2), 'shallot': (72, 2.5, 17, 0.1), 'leek': (61, 1.5, 14, 0.3), 'celery': (16, 0.7, 3, 0.2),
    'beet': (43, 1.6, 10, 0.2), 'pumpkin': (26, 1, 7, 0.1), 'sprouts': (30, 3, 6, 0.2), 'radish': (16, 0.7, 3.4, 0.1),
    'fennel': (31, 1.2, 7, 0.2), 'plantain': (122, 1.3, 32, 0.4), 'cassava': (160, 1.4, 38, 0.3), 'chili': (40, 1.9, 9, 0.4),
    'pomegranate': (83, 1.7, 19, 1.2), 'peas': (81, 5.4, 14, 0.4), 'greenbeans': (31, 1.8, 7, 0.2), 'okra': (33, 1.9, 7, 0.2),
    'favas': (88, 7.6, 18, 0.7), 'yogurt': (63, 3.5, 4.7, 3), 'kefir': (41, 3.3, 4.5, 1), 'parmesan': (431, 38, 4, 29),
    'mozza': (280, 28, 3, 17), 'gruyere': (413, 30, 0, 32), 'lardons': (300, 16, 1, 25), 'ham': (145, 21, 1.5, 6),
    'sausage': (300, 15, 2, 26), 'chorizo': (330, 24, 2, 25), 'beefcut': (180, 21, 0, 11), 'lamb': (250, 17, 0, 20),
    'pork': (200, 20, 0, 13), 'porkbelly': (518, 9, 0, 53), 'ribs': (280, 18, 0, 23), 'porkmince': (240, 18, 0, 18),
    'veal': (172, 24, 0, 8), 'whitefish': (105, 22, 0, 1.5), 'mussels': (86, 12, 4, 2), 'olives': (145, 1, 4, 15),
    'capers': (23, 2.4, 5, 0.9), 'raisins': (299, 3, 79, 0.5), 'dates': (282, 2.5, 75, 0.4), 'apricots': (241, 3.4, 63, 0.5),
    'prunes': (240, 2.2, 64, 0.4), 'walnuts': (654, 15, 14, 65), 'pinenuts': (673, 14, 13, 68), 'pistachio': (560, 20, 28, 45),
    'peanuts': (567, 26, 16, 49), 'sesame': (573, 17, 23, 50), 'tahini': (595, 17, 21, 54), 'sesameoil': (884, 0, 0, 100),
    'fishsauce': (35, 5, 3, 0), 'coconutgrated': (660, 7, 24, 64), 'tomatopaste': (82, 4, 19, 0.5), 'pita': (270, 9, 53, 3),
    'breadcrumbs': (395, 13, 72, 5), 'ricenoodles': (360, 6, 80, 1), 'filo': (350, 8, 60, 8), 'bulgur': (342, 12, 76, 1.5),
    'couscous': (376, 13, 77, 0.6), 'cornmeal': (384, 8, 86, 1), 'barley': (352, 10, 78, 1), 'besan': (387, 22, 58, 6),
    'wine': (85, 0.1, 3, 0), 'beer': (43, 0.5, 3.6, 0), 'mayo': (680, 1, 2, 75), 'ketchup': (100, 1.2, 25, 0.1),
    'mustard': (66, 4, 6, 3), 'mirin': (250, 0, 43, 0), 'dashi': (200, 20, 30, 1), 'harissa': (150, 4, 20, 6),
    'tamarind': (239, 2.8, 62, 0.6), 'condmilk': (321, 7.9, 54, 8.7), 'sauerkraut': (19, 0.9, 4.3, 0.1),
    'vineleaves': (93, 5.9, 17, 2.1), 'lard': (902, 0, 0, 100), 'tripe': (85, 12, 0, 4), 'chestnuts': (213, 2.4, 46, 1.3),
    # produits ajoutés par cette banque
    'cauliflower': (25, 1.9, 5, 0.3), 'pear': (57, 0.4, 15, 0.1), 'rootveg': (75, 1.2, 18, 0.3), 'buckwheat': (343, 13, 72, 3),
    'whitebeans': (114, 7.5, 20, 0.4), 'pickles': (11, 0.5, 2.3, 0.2), 'jam': (250, 0.4, 62, 0.1), 'cashews': (553, 18, 30, 44),
    'duck': (337, 19, 0, 28), 'freshfruit': (55, 0.8, 14, 0.2), 'mixedveg': (45, 2.2, 8, 0.4),
    'otherveg': (35, 1.5, 7, 0.3), 'othermeat': (220, 20, 0, 15), 'otherfish': (140, 20, 0, 7), 'othercheese': (330, 25, 2, 25),
    'otherbakery': (300, 8, 55, 5), 'otherdry': (200, 6, 30, 6),
    'flour': (364, 10, 76, 1), 'sugar': (400, 0, 100, 0), 'oil': (884, 0, 0, 100),
    # quelques clés du monde utilisées par le mapping
    'w_rabbit': (190, 28, 0, 8), 'condmilk': (321, 7.9, 54, 8.7),
}

# Basiques supposés à la maison (non achetés, mais comptés dans les macros)
STAPLE_RX = re.compile(r'\b(salt|sea salt|pepper|black pepper|white pepper|peppercorns?|water|hot water|ice|ice cubes?|'
    r'oil|olive oil|vegetable oil|cooking oil|frying oil|canola oil|rapeseed oil|sunflower oil|coconut oil|palm oil|'
    r'sugar|brown sugar|caster sugar|icing sugar|powdered sugar|granulated sugar|vanilla sugar|fine sugar|sugar cubes?|'
    r'flour|wheat flour|plain flour|all[- ]purpose flour|self[- ]rising flour|rye flour|rice flour|corn flour|potato flour|'
    r'starch|potato starch|cornstarch|corn starch|baking powder|baking soda|bicarbonate( of soda)?|yeast|fresh yeast|dry yeast|'
    r'vinegar|wine vinegar|apple vinegar|cider vinegar|balsamic vinegar|broth|stock|vegetable broth|meat broth|chicken broth|'
    r'bouillon|stock cube|bay leaf|bay leaves|marjoram|thyme|oregano|basil, dried|paper|paprika|sweet paprika|smoked paprika|'
    r'hot paprika|sweet ground paprika|curry powder|curry|cinnamon|cinnamon stick|ground cinnamon|cloves|ground cloves|'
    r'nutmeg|allspice|allspice berries|cardamom|saffron|caraway|caraway seeds|ground ginger|ginger powder|gingerbread spice|'
    r'coriander seeds|ground coriander|mustard seeds|fennel seeds|cumin|ground cumin|turmeric|chilli powder|chili powder|'
    r'cayenne|paprika flakes|vanilla|vanilla pod|vanilla extract|vanilla essence|cocoa powder|cocoa|gelatine|gelatin|agar|'
    r'cream of tartar|food colouring|food coloring|rum|vodka|spirit|rectified spirit|alcohol|liqueur|brandy|cognac|'
    r'mace|potassium nitrate|saltpeter|saltpetre|curing salt|msg|monosodium glutamate|'
    r'lemon zest|orange zest|poppy seeds|sesame seeds, toasted|sesame seeds|sunflower seeds|pumpkin seeds|'
    r'fresh herbs|mixed herbs|dried herbs|herbs|seasoning|to taste|pinch|rosemary|sage|tarragon|juniper|juniper berries|'
    r'cinnamon,? ground|spices?)\b')

# Règles ordonnées : nom normalisé -> clé du catalogue
RULES = [
    # cas particuliers avant les basiques
    (r'bell peppers?|red bell pepper|green bell pepper|yellow bell pepper|bell pepper|peppers?,? (red|green|yellow)|sweet pepper', 'pepper'),
    (r'sweet potato(es)?|sweet potatoes?', 'sweetpot'),
    (r'coconut milk', 'coconut'), (r'coconut (flakes|shredded|desiccated|grated)|(shredded|desiccated|grated) coconut', 'coconutgrated'),
    (r'\bcoconut\b', 'coconut'),
    (r'sesame oil', 'sesameoil'),
    (r'peanut butter', 'pb'),
    # matières grasses / produits laitiers
    (r'margarine|cooking fat|vegetable fat|baking fat|shortening|frying fat', 'butter'), (r'^fat$', 'butter'),
    (r'clarified butter|ghee', 'butter'), (r'buttermilk', 'milk'), (r'butter(, unsalted)?\b|unsalted butter', 'butter'),
    (r'sour cream|creme fraiche|crème fraîche', 'cream'),
    (r'whipping cream|heavy cream|double cream|sweet cream|whipped cream|single cream|cream\b', 'cream'),
    (r'cream cheese', 'fromblanc'),
    (r'farmer.?s cheese|curd cheese|quark|cottage cheese|twarog|twaróg|brined cheese|white cheese|pot cheese|curd\b', 'fromblanc'),
    (r'yog(h)?urt|kefir|matsoni|skyr', 'yogurt'),
    (r'condensed milk', 'condmilk'), (r'oat milk|almond milk|soy milk', 'oatmilk'),
    (r'feta|bryndza|feta cheese', 'feta'), (r'parmesan|pecorino|grana padano', 'parmesan'),
    (r'mozzarella', 'mozza'), (r'gruy[eè]re', 'gruyere'),
    (r'hard cheese|firm cheese|grated cheese|cheese|emmental|cheddar|gouda|edam|comte|beaufort|solan', 'emmental'),
    (r'\bmilk\b', 'milk'),
    # oeufs
    (r'egg yolks?|egg whites?|yolks?|whites of eggs?|eggs?|egg\b', 'eggs'),
    # pains et féculents
    (r'breadcrumbs|bread crumbs|panko', 'breadcrumbs'),
    (r'bread ?rolls?|wheat rolls?|dinner rolls?|bread|baguette|rolls?\b|toast bread', 'bread'),
    (r'tortillas?|taco shells?|corn tortillas?', 'tortilla'), (r'pita|pitta|flatbread|naan|roti|paratha', 'pita'),
    (r'filo|phyllo|puff pastry|pastry dough|shortcrust pastry|pie dough|yufka', 'filo'),
    (r'rice noodles?|vermicelli noodles?', 'ricenoodles'),
    (r'pasta|spaghetti|macaroni|penne|tagliatelle|lasagne|fusilli|farfalle|rigatoni|gnocchi|orzo|bucatini', 'pasta'),
    (r'basmati rice|jasmine rice|long[- ]grain rice|white rice|brown rice|\brice\b', 'rice'),
    (r'risotto rice|arborio', 'arborio'),
    (r'buckwheat groats|buckwheat kasha|kasha|buckwheat\b', 'buckwheat'), (r'barley|pearl barley', 'barley'),
    (r'quinoa', 'quinoa'), (r'bulgur|bulghur', 'bulgur'), (r'couscous', 'couscous'), (r'semolina', 'couscous'),
    (r'cornmeal|polenta', 'cornmeal'), (r'rolled oats|oat flakes|oats\b', 'oats'), (r'cornflakes|breakfast cereal', 'granola'),
    # légumineuses, fruits à coque
    (r'chickpeas?|garbanzo', 'chickpeas'),
    (r'white beans?|butter beans?|cannellini|haricot beans?|navy beans?|black beans?|pinto beans?|baked beans?|^(dried )?beans$', 'whitebeans'),
    (r'kidney beans?|red beans?', 'kidney'), (r'lentils?|lentil', 'lentils'),
    (r'green beans?|string beans?|french beans?', 'greenbeans'), (r'peas\b|garden peas|frozen peas', 'peas'),
    (r'broad beans?|fava beans?|favas?', 'favas'),
    (r'peanuts?|groundnuts?', 'peanuts'), (r'almonds?|almond flakes|almond slices|hazelnuts?', 'almonds'),
    (r'walnuts?|walnut halves', 'walnuts'), (r'pistachios?', 'pistachio'), (r'cashews?', 'cashews'),
    (r'pine nuts?|pignoli', 'pinenuts'),
    # légumes
    (r'red onions?|yellow onions?|white onions?|onions?|onion\b', 'onion'), (r'shallots?', 'shallot'), (r'garlic', 'garlic'),
    (r'tomato paste|tomato pur(e|é)e|tomato concentrate', 'tomatopaste'),
    (r'canned tomatoes?|tinned tomatoes?|chopped tomatoes?|tomato pulp|passata|tomato sauce', 'crushed'),
    (r'tomatoes?|tomato\b|cherry tomatoes?', 'tomato'),
    (r'potatoes?|potato\b|new potatoes?|waxy potatoes?|floury potatoes?', 'potato'),
    (r'carrots?|carrot\b', 'carrot'), (r'parsnips?|parsnip', 'rootveg'),
    (r'celeriac|celery root', 'celery'), (r'celery', 'celery'),
    (r'parsley root|parsley roots', 'rootveg'),
    (r'leeks?', 'leek'), (r'cauliflower', 'cauliflower'), (r'broccoli', 'broccoli'),
    (r'courgette|zucchini', 'zucchini'), (r'eggplants?|aubergines?', 'eggplant'),
    (r'white cabbage|savoy cabbage|red cabbage|green cabbage|cabbage', 'cabbage'), (r'sauerkraut', 'sauerkraut'),
    (r'cucumber', 'cucumber'), (r'\bpickled cucumbers?\b|\bgherkins?\b|\bpickles?\b', 'pickles'),
    (r'lettuce|salad leaves|arugula|rocket|romaine', 'lettuce'), (r'spinach', 'spinach'),
    (r'kale|chard|collard greens?|mustard greens|mixed greens', 'spinach'),
    (r'pumpkin|squash', 'pumpkin'), (r'mushrooms?|button mushrooms?|porcini|chanterelles?', 'mushroom'),
    (r'beetroots?|beets?', 'beet'), (r'radish(es)?|daikon', 'radish'), (r'fennel', 'fennel'),
    (r'okra', 'okra'), (r'plantain', 'plantain'), (r'cassava', 'cassava'), (r'bean sprouts?', 'sprouts'),
    (r'pumpkin seeds?', 'otherdry'), (r'mixed vegetables?|frozen vegetables?|soup vegetables?|soup greens|wloszczyzna|włoszczyzna|vegetable mix', 'mixedveg'),
    (r'sweetcorn|sweet corn|baby corn|canned corn', 'corn'),
    (r'brussels sprouts?|kohlrabi|asparagus|radicchio|artichokes?|salsify', 'otherveg'),
    (r'potato flour', 'otherdry'),
    # herbes fraîches, épices fraîches (les sèches sont passées en basiques avant)
    (r'parsley', 'parsley'), (r'cilantro|fresh coriander|coriander leaves', 'cilantro'), (r'\bmint\b|fresh mint', 'mint'),
    (r'dill', 'dill'), (r'basil', 'basil'), (r'chives|garlic chives', 'scallion'),
    (r'spring onions?|scallions?|green onions?', 'scallion'), (r'\bginger\b', 'ginger'),
    (r'chillies?|chili peppers?|chilies?|jalapeno|jalapeño|hot pepper', 'chili'),
    # fruits
    (r'lemons?|lemon juice', 'lemon'), (r'limes?|lime juice', 'lime'), (r'oranges?|orange juice', 'orange'),
    (r'\bapples?\b', 'apple'), (r'\bpears?\b', 'pear'), (r'\bbananas?\b', 'banana'), (r'\bavocado\b', 'avocado'),
    (r'strawberr(ies|y)|raspberr(ies|y)|blueberr(ies|y)|blackberr(ies|y)|currants?|blackcurrants?|cranberr(ies|y)|'
     r'gooseberr(ies|y)|lingonberr(ies|y)|bilberr(ies|y)|mixed berries|berries|cherries|cherry\b', 'berries'),
    (r'raisins?|sultanas?', 'raisins'), (r'prunes?', 'prunes'), (r'dried apricots?', 'apricots'), (r'apricots?', 'apricots'),
    (r'dates?|date paste', 'dates'), (r'pomegranate', 'pomegranate'),
    (r'peaches?|nectarines?|plums?|grapes?|melons?|watermelons?|rhubarb|figs?|pineapple|mango|kiwi|persimmon', 'freshfruit'),
    # viandes, poissons
    (r'chicken breasts?|chicken fillets?|chicken wings?|chicken legs?|chicken thighs?|chicken', 'chicken'),
    (r'turkey', 'chicken'),
    (r'minced meat|ground meat|mince meat|meat mince|mince\b', 'beef'),
    (r'pork mince|minced pork|ground pork', 'porkmince'),
    (r'beef brisket|beef shin|beef stew|stewing beef|beef\b|brisket|sirloin|steak|roast beef', 'beefcut'),
    (r'pork belly', 'porkbelly'), (r'pork ribs|spare ribs|ribs', 'ribs'),
    (r'pork shoulder|pork loin|pork neck|pork\b', 'pork'),
    (r'bacon|smoked bacon|pancetta|lardons|bacon bits', 'lardons'),
    (r'fatback|pork fat|beef fat|lard|suet', 'lard'), (r'\bham\b|cooked ham|smoked ham', 'ham'),
    (r'sausages?|frankfurters?|bratwurst|kielbasa|kiełbasa|sausage meat', 'sausage'), (r'chorizo|merguez', 'chorizo'),
    (r'lamb|mutton', 'lamb'), (r'veal', 'veal'), (r'duck|goose', 'duck'), (r'rabbit', 'w_rabbit'),
    (r'fish fillets?|cod|pollock|hake|pike|perch|trout|carp|sea bass|bream|tilapia|halibut|codfish|salt cod|stockfish', 'whitefish'),
    (r'salmon', 'salmon'), (r'tuna', 'tuna'), (r'herring|mackerel|sardines?|anchov(y|ies)|whitebait', 'whitefish'),
    (r'shrimps?|prawns?|crayfish', 'shrimp'), (r'mussels?|clams?|oysters?|scallops?|squid|octopus|seafood mix|cuttlefish', 'mussels'),
    # sauces, épicerie
    (r'soy sauce', 'soy'), (r'mayonnaise', 'mayo'), (r'mustard', 'mustard'), (r'ketchup', 'ketchup'), (r'honey', 'honey'),
    (r'dark chocolate|cooking chocolate|chocolate', 'choc'),
    (r'jam|marmalade|fruit preserve|preserve\b', 'jam'),
    (r'white wine|red wine|dry wine|cooking wine|wine\b|champagne|sherry|marsala', 'wine'), (r'beer\b', 'beer'),
    (r'pesto', 'pesto'), (r'hummus', 'hummus'), (r'tofu', 'tofu'), (r'tahini', 'tahini'),
    (r'olives?', 'olives'), (r'capers?', 'capers'), (r'tamarind', 'tamarind'), (r'fish sauce', 'fishsauce'),
    (r'tomato passata', 'crushed'),
]

# Classement par mots-clés pour les ingrédients non reliés (macros + produit générique)
FALLBACK = [
    ('othercheese', re.compile(r'cheese|fromage'), 'dairy'),
    ('othermeat', re.compile(r'\b(meat|beef|pork|ham|bacon|sausage|game|venison|liver|heart|kidney|tongue|blood|tripes?|brain|offal|feet|turkey)\b'), 'meat'),
    ('otherfish', re.compile(r'fish|seafood|roe|caviar'), 'fish'),
    ('otherbakery', re.compile(r'bun|pastry|cake|biscuit|cookie|cracker|wafer|dough|crumb'), 'bakery'),
    ('freshfruit', re.compile(r'fruit|berr(y|ies)|melon|plum|peach|cherry|grape|fig|rhubarb|mango|kiwi|persimmon|quince|elderberr'), 'fruit'),
    ('otherveg', re.compile(r'bean|pea|vegetable|veg\b|lettuce|greens|root|bulb|sprout|cabbage|leek|onion|mushroom|pepper|corn|olive|pickle'), 'veg'),
    ('otherdry', re.compile(r'seed|nut|grain|flour|meal|rice|pasta|noodle|oat|cereal|sugar|spice|powder|pulp|paste|sauce|syrup|oil|vinegar|wine|juice|water|salt|yeast|starch|gelatine|cocoa|chocolate|vanilla|extract|essence|color|colour'), 'other'),
]

UNIT_FALLBACK = {'g', 'ml', 'pc'}

# Un plat dont le titre promet un ingrédient principal doit le contenir dans sa liste.
TITLE_ING = [
    (r'\bchicken\b', {'chicken'}), (r'\bbeef\b', {'beefcut', 'beef'}),
    (r'\bpork\b', {'pork', 'porkmince', 'porkbelly', 'ribs', 'lardons', 'ham', 'sausage', 'chorizo'}),
    (r'\blamb\b', {'lamb'}), (r'\bduck\b', {'duck'}), (r'\bsalmon\b', {'salmon'}), (r'\btuna\b', {'tuna'}),
    (r'\bfish\b', {'whitefish', 'salmon', 'tuna', 'shrimp', 'mussels'}), (r'\b(shrimps?|prawns?)\b', {'shrimp'}),
    (r'\beggs?\b', {'eggs', 'mayo'}), (r'\bcheese\b', {'emmental', 'parmesan', 'mozza', 'gruyere', 'feta', 'fromblanc'}),
    (r'\byog(h)?urt\b', {'yogurt', 'greekyog', 'kefir'}), (r'\btofu\b', {'tofu'}),
    (r'\bpotato(es)?\b', {'potato', 'sweetpot'}), (r'\brice\b', {'rice', 'arborio', 'ricenoodles'}),
    (r'\b(pasta|spaghetti|macaroni|noodles?|lasagn[ae]|gnocchi|penne|risotto)\b', {'pasta', 'noodles', 'ricenoodles', 'arborio', 'couscous', 'bulgur'}),
    (r'\bmushrooms?\b', {'mushroom'}), (r'\bspinach\b', {'spinach'}),
    (r'\btomato(es)?\b', {'tomato', 'crushed', 'tomatopaste'}), (r'\blentils?\b', {'lentils'}),
    (r'\bchickpeas?\b', {'chickpeas'}), (r'\bbeans?\b', {'kidney', 'chickpeas', 'whitebeans', 'greenbeans', 'favas'}),
]

# Ingrédients principaux : s'ils sont cités sans quantité, la recette est incomplète.
CORE_ING = {'chicken', 'beef', 'beefcut', 'pork', 'porkmince', 'porkbelly', 'ribs', 'lardons', 'ham', 'sausage', 'chorizo',
            'lamb', 'veal', 'duck', 'whitefish', 'salmon', 'tuna', 'shrimp', 'mussels', 'eggs', 'milk', 'yogurt', 'greekyog',
            'fromblanc', 'feta', 'emmental', 'parmesan', 'mozza', 'gruyere', 'cream', 'tofu', 'pasta', 'rice', 'arborio',
            'noodles', 'ricenoodles', 'couscous', 'bulgur', 'barley', 'quinoa', 'oats', 'bread', 'breadcrumbs', 'flour', 'potato',
            'sweetpot', 'tomato', 'crushed', 'onion', 'garlic', 'pepper', 'zucchini', 'eggplant', 'cabbage', 'lettuce', 'spinach',
            'carrot', 'mushroom', 'broccoli', 'peas', 'greenbeans', 'corn', 'lentils', 'chickpeas', 'kidney', 'whitebeans',
            'favas', 'banana', 'apple', 'berries', 'orange', 'lemon', 'freshfruit', 'avocado'}

# Recettes écartées : abats et animaux inhabituels, préparations de plusieurs jours ou trop techniques.
BAD_RX = re.compile(r"\b(brain|brains|tongue|tongues|blood|heads?|feet|foot|hearts?|kidneys?|livers?|lungs?|stomachs?|tripe|intestines?|guts?|testicles?|spleen|marrow|offal|pig|boar|hare|pigeon|pigeons|goose|geese|snails?|frogs?|eels?|insects?|worms?|casings?|rennet|tartare|sashimi|sushi|ceviche|venison|horse|horsemeat|mutton|guinea pig|bat|dog|cat|trotter|trotters|cheek|cheeks|giblets?|gizzards?|aspic|jellied|brawn|sweetbreads?|souse)\b", re.I)
PROCESS_RX = re.compile(r'\b(pressure cooker|slow cooker|crock[- ]?pot|smoker|ferment(ed|ing|ation)?|curing|cured|brine for|sourdough starter|cheese ?making|yogurt ?making|canning|sterili[sz]|sausage making|sausage casings?|distill|absinthe|moonshine)\b|\b(\d+|two|three|four|five|six|seven|several|few)\s+(days?|weeks?)\b', re.I)

def bad_recipe(title, ingnames, steps):
    probe = title + ' ' + ingnames
    probe = re.sub(r'kidney beans?|kidney bean|blood oranges?|artichoke hearts?|hearts? of palm|head of (cabbage|lettuce|garlic|cauliflower|broccoli)|heads? of (cabbage|lettuce|garlic|cauliflower|broccoli)', ' ', probe, flags=re.I)
    if BAD_RX.search(probe):
        return 'bizarre'
    if PROCESS_RX.search(title + ' ' + ' '.join(steps)):
        return 'process'
    return None

# Traduction française : cache local + service gratuit de Google (clients5), sans clé.
FR_CACHE = os.path.join(RAW, 'orc-fr.json')

def load_fr_cache():
    try:
        return json.load(open(FR_CACHE, encoding='utf-8'))
    except Exception:
        return {}

def save_fr_cache(cache):
    os.makedirs(RAW, exist_ok=True)
    tmp = FR_CACHE + '.tmp'
    json.dump(cache, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(tmp, FR_CACHE)

def tr_request(texts):
    base = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=fr'
    url = base + ''.join('&q=' + urllib.parse.quote(t) for t in texts)
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 PrepFiction/1.0'})
    raw = urllib.request.urlopen(req, timeout=25).read().decode('utf-8')
    data = json.loads(raw)
    if isinstance(data, dict):
        raise RuntimeError('traduction refusée : ' + str(data)[:120])
    out = []
    for x in data:
        if isinstance(x, list):
            x = ''.join(y if isinstance(y, str) else (y[0] if y else '') for y in x)
        out.append(x if isinstance(x, str) else '')
    if len(out) != len(texts):
        raise RuntimeError(f'réponse inattendue ({len(out)} pour {len(texts)})')
    return out

def translate_all(texts):
    cache = load_fr_cache()
    todo = [t for t in sorted(set(texts)) if t and not cache.get(t)]
    if not todo:
        return cache
    print('traduction :', len(todo), 'textes à traduire')
    batch, size = [], 0
    def flush(batch):
        if not batch:
            return
        for attempt in range(4):
            try:
                res = tr_request(batch)
                for src, dst in zip(batch, res):
                    if dst:
                        cache[src] = dst
                # certaines réponses groupées reviennent vides : on réessaie seules
                for src in [s for s in batch if not cache.get(s)]:
                    time.sleep(0.1)
                    try:
                        one = tr_request([src])
                        if one and one[0]:
                            cache[src] = one[0]
                    except Exception:
                        pass
                save_fr_cache(cache)
                return
            except Exception as e:
                print('  nouvelle tentative', attempt + 1, str(e)[:80])
                time.sleep(1.5 * (attempt + 1))
        raise RuntimeError('traduction impossible (vérifie la connexion)')
    for t in todo:
        enc = len(urllib.parse.quote(t)) + 8
        if batch and (size + enc > 4200 or len(batch) >= 25):
            flush(batch); batch, size = [], 0
            time.sleep(0.1)
        batch.append(t); size += enc
    flush(batch)
    print('traduction :', len(cache), 'textes en cache')
    return cache



def norm(s):
    s = str(s or '')
    for a, b in {'ł': 'l', 'Ł': 'L', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd'}.items():
        s = s.replace(a, b)
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\([^)]*\)', ' ', s)
    s = re.sub(r'[^a-z0-9 ]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def load_catalog():
    """Unités et rayons des produits déjà connus (data.js + world.js)."""
    units, kinds, al = {}, {}, {}
    w = open(os.path.join(ROOT, 'js', 'world.js'), encoding='utf-8').read()
    cat = json.loads(w.split('export const CATALOG = ')[1].split(';\n')[0])
    for k, v in cat.items():
        units[k] = v['u']; kinds[k] = v.get('k', ''); al[k] = v.get('al', [])
    data = open(os.path.join(ROOT, 'js', 'data.js'), encoding='utf-8').read()
    block = data.split('export const ING = {')[1].split('\n};')[0]
    for m in re.finditer(r"^\s*(\w+): \{ n: \[.*?\], a: '(\w+)', u: '(\w+)', p: (\d+), c: ([\d.]+), k: '([^']*)'(?:, al: \[([^\]]*)\])?", block, re.M):
        k = m.group(1)
        units[k] = m.group(3); kinds[k] = m.group(6)
        al[k] = re.findall(r"'(\w+)'", m.group(7) or '')
    for k, v in BANK_CAT.items():
        units[k] = v[3]; kinds[k] = v[6]; al[k] = v[7]
    return units, kinds, al


UNITS, KINDS, AL = load_catalog()


def macro_of(n, key):
    if key in MACRO:
        return MACRO[key]
    if key in KINDS or key in BANK_CAT:
        # macros génériques par nature
        k = KINDS.get(key, '')
        if k == 'meat': return (200, 21, 0, 13)
        if k == 'fish': return (140, 20, 0, 7)
        if k == 'dairy': return (250, 15, 4, 19)
        if k == 'egg': return (143, 12.6, 0.7, 10)
        if k == 'bee': return (304, 0, 82, 0)
        if key in BANK_CAT:
            g = {'veg': (35, 1.5, 7, 0.3), 'fresh': (200, 12, 5, 15), 'meat': (200, 20, 0, 13), 'fish': (140, 20, 0, 7),
                 'dry': (320, 9, 62, 3), 'bakery': (290, 8, 55, 4), 'frozen': (60, 2, 10, 1), 'world': (150, 5, 22, 5)}
            return g.get(next((v[2] for kk, v in BANK_CAT.items() if kk == key), 'dry'), (120, 4, 20, 4))
        return (120, 4, 20, 4)
    # basiques
    if re.search(r'flour|meal', n): return (360, 10, 75, 1.5)
    if re.search(r'sugar|syrup|honey|jam', n): return (390, 0.3, 98, 0)
    if re.search(r'oil|fat|lard|butter', n): return (800, 0, 0, 89)
    if re.search(r'cocoa', n): return (230, 20, 58, 14)
    if re.search(r'starch|cornflour', n): return (350, 0, 85, 0)
    if re.search(r'cream|milk|cheese|yog', n): return (200, 3, 5, 18)
    if re.search(r'meat|beef|pork|chicken|ham|bacon|sausage', n): return (210, 20, 0, 14)
    if re.search(r'fish|cod|herring|salmon|tuna|anchov', n): return (140, 20, 0, 7)
    if re.search(r'egg', n): return (143, 12.6, 0.7, 10)
    if re.search(r'nut|almond|walnut|seed', n): return (560, 18, 20, 46)
    if re.search(r'fruit|berr|apple|pear|plum|cherry|grape', n): return (55, 0.7, 14, 0.2)
    if re.search(r'wine|rum|vodka|spirit|liqueur|beer', n): return (120, 0, 3, 0)
    if re.search(r'broth|stock|bouillon|water|ice|vinegar', n): return (10, 0.3, 1, 0)
    if re.search(r'spice|pepper|salt|cinnamon|cloves|nutmeg|paprika|curry|herb|thyme|oregano|bay|vanilla|baking|yeast|soda', n):
        return (15, 0.5, 2, 0.4)
    return (80, 2, 10, 3)


def staple_macro(n):
    if re.search(r'water|ice|vinegar|broth|stock|bouillon', n): return (8, 0.2, 0.8, 0.1)
    if re.search(r'oil', n): return (884, 0, 0, 100)
    if re.search(r'butter', n): return (717, 0.9, 0.1, 81)
    if re.search(r'flour', n): return (360, 10, 75, 1.5)
    if re.search(r'sugar|syrup', n): return (400, 0, 100, 0)
    if re.search(r'cocoa', n): return (230, 20, 58, 14)
    if re.search(r'starch|cornflour', n): return (350, 0, 85, 0)
    if re.search(r'rum|vodka|spirit|liqueur|brandy', n): return (230, 0, 0, 0)
    if re.search(r'yeast|baking|soda', n): return (100, 8, 20, 1)
    if re.search(r'nut|almond|seed', n): return (560, 18, 20, 46)
    if re.search(r'herb|spice|pepper|salt|paprika|curry|thyme|oregano|bay|vanilla|gelatine|cinnamon|cloves', n):
        return (15, 0.5, 2, 0.4)
    return (60, 1, 10, 1)


def map_ing(name):
    """Renvoie (clé, est_basique). Clé None = basique ignoré."""
    n = norm(name)
    if not n:
        return None, True
    if n in ('water', 'ice', 'ice cubes', 'hot water', 'cold water', 'warm water'):
        return None, True
    # cas particuliers piégeux, avant les règles générales et les basiques
    if re.search(r'\btortillas?\b|\btaco shells?\b', n):
        return 'tortilla', False
    if re.search(r'\b(bell|sweet) peppers?\b', n):
        return 'pepper', False
    if re.search(r'\b(chili|chilli|hot|jalapeno|jalapeño|habanero|poblano|cayenne) peppers?\b|\b(chillies|chilies|jalapenos?|habaneros?|poblanos?)\b', n):
        return 'chili', False
    # poissons et fruits de mer avant les règles « steak » / « beef »
    if re.search(r'\bsalmon\b', n):
        return 'salmon', False
    if re.search(r'\btuna\b', n):
        return 'tuna', False
    if re.search(r'\b(herring|mackerel|sardines?|anchov(y|ies)|whitebait)\b', n):
        return 'whitefish', False
    if re.search(r'\b(fish fillets?|cod|pollock|hake|pike|perch|trout|carp|sea bass|bream|tilapia|halibut|codfish|salt cod|stockfish)\b', n):
        return 'whitefish', False
    if re.search(r'\b(shrimps?|prawns?|crayfish)\b', n):
        return 'shrimp', False
    # viandes spécifiques avant la règle « steak » du bœuf
    if re.search(r'\bbeef\b', n) and re.search(r'\b(pork|chicken)\b', n) and not re.search(r'broth|stock', n):
        return 'beefcut', False
    if re.search(r'\b(pork|lamb|mutton|veal|duck|goose|rabbit)\b', n) or re.search(r'\b(minced|ground)\s+(pork|poultry)\b', n):
        if re.search(r'\b(minced|ground)\s+(pork|poultry)\b|\bpork\s+mince\b', n):
            return ('porkmince' if 'pork' in n else 'chicken'), False
        if re.search(r'pork belly', n): return 'porkbelly', False
        if re.search(r'pork ribs|spare ribs', n): return 'ribs', False
        if re.search(r'(fatback|pork fat|lard)', n): return 'lard', False
        if re.search(r'\bpork\b', n): return 'pork', False
        if re.search(r'\blamb\b|\bmutton\b', n): return 'lamb', False
        if re.search(r'\bveal\b', n): return 'veal', False
        if re.search(r'\b(duck|goose)\b', n): return 'duck', False
        if re.search(r'\brabbit\b', n): return 'w_rabbit', False
    # huile, sucre et farine : achetés comme le reste (plus de calories gratuites)
    if re.search(r'\bsesame oil\b', n):
        return 'sesameoil', False
    if re.search(r'\boil\b', n) and not re.search(r'essential oil|oil of ', n):
        return 'oil', False
    if re.search(r'\bsugar\b', n) and not re.search(r'vanilla sugar|sugar cubes?|sugar snap|barley sugar', n):
        return 'sugar', False
    if re.search(r'\bflour\b', n) and not re.search(r'almond flour|coconut flour|chickpea flour|gram flour|besan', n):
        return 'flour', False
    # basiques évidents d'abord (sauf cas piégeux)
    if re.search(r'\b(coconut oil|palm oil|sunflower oil|vegetable oil|olive oil|cooking oil|frying oil|canola oil|rapeseed oil|oil)\b', n):
        return None, True
    if re.search(r'\b(black pepper|white pepper|ground black pepper|peppercorns?|pepper)\b', n) and 'bell' not in n and 'peppers' not in n and 'red pepper' not in n and 'green pepper' not in n and 'yellow pepper' not in n and 'sweet pepper' not in n and 'chili' not in n and 'chilli' not in n:
        return None, True
    if re.search(r'\b(salt|sea salt|coarse salt|table salt)\b', n):
        return None, True
    if re.search(r'\b(cream of tartar|monosodium glutamate|msg|food colouring|food coloring|essence|vanilla extract|vanilla essence)\b', n):
        return None, True
    if STAPLE_RX.search(n):
        return None, True
    for rx, key in RULES:
        if re.search(rx, n):
            return key, False
    # produit générique selon mots-clés
    for key, rx, cat in FALLBACK:
        if rx.search(n):
            return key, False
    return 'otherdry', False


CN = {'polish': ('PL', 'easteu'), 'italian': ('IT', 'it'), 'french': ('FR', 'fr'), 'greek': ('GR', 'med'),
      'spanish': ('ES', 'med'), 'american': ('US', 'us'), 'chinese': ('CN', 'asian'), 'russian': ('RU', 'easteu'),
      'hungarian': ('HU', 'easteu'), 'middle_eastern': ('LB', 'mideast'), 'nordic': ('SE', 'nordic'),
      'jewish': ('IL', 'mideast'), 'mexican': ('MX', 'mex'), 'german': ('DE', 'eu'), 'indian': ('IN', 'ind'),
      'thai': ('TH', 'asian'), 'british': ('GB', 'eu'), 'japanese': ('JP', 'asian'), 'korean': ('KR', 'asian'),
      'georgian': ('GE', 'easteu'), 'ukrainian': ('UA', 'easteu')}


def meal_of(r):
    dt, cat = r['dish_type'], r['category']
    if dt in ('main', 'soup', 'salad'):
        return 'ld'
    if dt == 'breakfast' or cat == 'breakfast':
        return 'b'
    if dt in ('snack', 'dessert', 'cake', 'cookie'):
        return 's'
    if dt == 'bread' and cat in ('breakfast', 'snack', 'other'):
        return 's'
    return None


def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s[:60] or 'recette'


def to_qty(qty, unit, key):
    """Convertit une quantité du corpus vers l'unité du produit (g, ml ou pc)."""
    if qty is None:
        return None
    unit = unit or ''
    if unit == 'kg':
        qty, unit = qty * 1000.0, 'g'
    if unit == 'l':
        qty, unit = qty * 1000.0, 'ml'
    if unit == 'to_taste' or unit == 'pinch':
        return None
    target = UNITS.get(key, 'g')
    pg = PIECE_G.get(key, 100)
    if unit in ('g', 'ml'):
        if target == 'pc':
            return qty / pg
        return qty
    if unit in ('tbsp', 'tsp'):
        grams = qty * (15 if unit == 'tbsp' else 5)
        return grams if target != 'pc' else grams / pg
    if unit == 'clove':
        grams = qty * 5
        return grams if target != 'pc' else grams / pg
    if unit == 'slice':
        grams = qty * 30
        return grams if target != 'pc' else grams / pg
    if unit == 'bunch':
        return qty if target == 'pc' else qty * 30
    if unit == 'pcs':
        if target == 'pc':
            return qty
        return qty * pg
    return None


def load_raw(name):
    p = os.path.join(RAW, name)
    if not os.path.exists(p):
        os.makedirs(RAW, exist_ok=True)
        print('télécharge', URLS[name])
        req = urllib.request.Request(URLS[name], headers={'User-Agent': 'PrepFiction-Build/1.0'})
        open(p, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
    return p


def world_names():
    w = open(os.path.join(ROOT, 'js', 'world.js'), encoding='utf-8').read()
    world = json.loads(w.split('export const WORLD = ')[1].split(';\n')[0])
    return {norm(r['n'][0]) for r in world}


def main():
    base = {}
    for l in open(load_raw('orc-recipes.jsonl'), encoding='utf-8'):
        if l.strip():
            r = json.loads(l)
            base[r['id']] = r
    en = {}
    for l in open(load_raw('orc-en.jsonl'), encoding='utf-8'):
        if l.strip():
            r = json.loads(l)
            en[r['id']] = r
    print('corpus:', len(base), 'recettes,', len(en), 'en anglais')

    seen = world_names()
    recipes, used_ids = [], set()
    stats = Counter()
    unmapped = Counter()
    skipped = Counter()

    for rid, r in base.items():
        t = en.get(rid)
        if not t:
            continue
        meal = meal_of(r)
        if not meal:
            skipped['repas'] += 1
            continue
        name = (t.get('name') or '').strip()
        native = ''
        # « Kluski na parze (steamed yeast dumplings) » -> titre anglais + nom d'origine en dessous
        nm = re.match(r'^(.+?)\s*\(([^()]+)\)\s*$', name)
        if nm:
            inside, outside = nm.group(2).strip(), nm.group(1).strip()
            if (len(re.findall(r'[A-Za-z]{2,}', inside)) >= 2 and all(ord(ch) < 128 for ch in inside)
                    and not re.match(r'(optional|for |to taste|about|approx|or |serves|makes|enough|\d)', inside, re.I)):
                name, native = inside[0].upper() + inside[1:], outside
        steps = [re.sub(r'\s+', ' ', str(s)).replace('|', '/').strip() for s in (t.get('steps') or [])]
        steps = [s for s in steps if s]
        if len(name) < 3 or len(steps) < 2:
            skipped['incomplet'] += 1
            continue
        nname = norm(name)
        if nname in seen:
            skipped['doublon'] += 1
            continue
        ingnames = ' '.join(((tx or {}).get('name') or '') for tx in (t.get('ingredients') or []))
        bad = bad_recipe(name + ' ' + native, ingnames, steps)
        if bad:
            skipped[bad] += 1
            continue
        base_serv = max(1, int(r.get('servings') or 2))
        ings = {}
        missing = set()
        kcal = prot = carb = fat = 0.0
        sugar_g = 0.0
        allergens, nlines, real = set(), 0, 0
        for b, tx in zip(r.get('ingredients') or [], t.get('ingredients') or []):
            iname = (tx or {}).get('name') or ''
            key, staple = map_ing(iname)
            qty = to_qty(b.get('qty'), b.get('unit'), key) if key else None
            if key and not staple and not key.startswith('other') and (qty is None or qty <= 0):
                missing.add(key)
            if key == 'oil' and qty is not None and qty > 50:
                qty = min(40.0, qty * 0.1)  # huile de friture : seule une petite part est absorbée
            if key == 'sugar' and qty:
                sugar_g += qty
            if key:
                # calories/macros ingrédient
                unit = UNITS.get(key, 'g')
                if qty is not None:
                    grams = qty * PIECE_G.get(key, 100) if unit == 'pc' else qty
                    mk = macro_of(norm(iname), key)
                    kcal += grams * mk[0] / 100; prot += grams * mk[1] / 100
                    carb += grams * mk[2] / 100; fat += grams * mk[3] / 100
                if key in BANK_CAT and key in ('otherdry',) and key not in ('otherdry',):
                    pass
                if not staple and key in ('otherdry',) and re.search(r'flour|sugar|oil|spice|seed|salt|pepper|vinegar|stock|broth|water', norm(iname)):
                    key = None
                if key:
                    ings[key] = ings.get(key, 0.0) + (qty or 0)
                    if not key.startswith('other'):
                        real += 1
                    if qty is not None:
                        nlines += 1
                    for aa in AL.get(key, []):
                        allergens.add(aa)
            else:
                # basique : macros comptées si quantité connue
                q = b.get('qty')
                unit = b.get('unit') or ''
                if q is not None and unit not in ('to_taste', 'pinch', 'pcs', 'bunch', 'slice', 'clove'):
                    if unit == 'kg': q *= 1000
                    if unit == 'l': q *= 1000
                    if unit in ('tbsp', 'tsp'): q *= 15 if unit == 'tbsp' else 5
                    if unit in ('g', 'ml'):
                        mk = staple_macro(norm(iname))
                        kcal += q * mk[0] / 100; prot += q * mk[1] / 100; carb += q * mk[2] / 100; fat += q * mk[3] / 100
        ings = {k: v / base_serv for k, v in ings.items() if v and v / base_serv > 0.01}
        # un ingrédient acheté (au moins 2) et des calories plausibles
        if len([k for k in ings if not k.startswith('other')]) + len([k for k in ings if k.startswith('other')]) < 2:
            skipped['ingredients'] += 1
            continue
        kk, pp, cc, ff = kcal / base_serv, prot / base_serv, carb / base_serv, fat / base_serv
        sugar_serv = sugar_g / base_serv
        if not (70 <= kk <= 950) or pp > 90 or ff < 0 or ff > 180:
            skipped['nutrition'] += 1
            continue
        if kk > 250 and ff * 9 > kk * 0.65:
            skipped['trop_gras'] += 1
            continue
        if sugar_serv > 80 or (meal == 's' and (kk > 650 or sugar_serv > 45)):
            skipped['sucre'] += 1
            continue
        # ingrédients affichés : les génériques « autres » sans intérêt sont retirés s'ils sont mineurs
        ing_list = []
        for key, q in ings.items():
            unit = UNITS.get(key, 'g')
            if unit == 'pc':
                q = round(q, 1 if q < 10 else 0)
            else:
                q = round(q, 1 if q < 10 else 0)
            if q >= 0.1:
                ing_list.append([key, q])
        if len(ing_list) < 2:
            skipped['ingredients'] += 1
            continue
        if any(k.startswith('other') for k, _ in ing_list):
            skipped['generique'] += 1
            continue
        # un ingrédient principal sans quantité fausserait la liste et les calories
        have = {k for k, _ in ing_list}
        if any(k in CORE_ING and k not in have for k in missing):
            skipped['sans_quantite'] += 1
            continue
        title_l = norm(name)
        if any(re.search(rx, title_l) and not (keys & have) for rx, keys in TITLE_ING):
            skipped['titre'] += 1
            continue
        total_time = 0
        tm = r.get('time_min') or {}
        total_time = int(tm.get('prep') or 0) + int(tm.get('cook') or 0)
        if total_time <= 0:
            total_time = 30
        text = ' '.join(steps).lower()
        # conservation
        dt = r.get('dish_type') or ''
        if dt == 'salad' or re.search(r'\braw\b|no[- ]bake|no cooking', text):
            fd = 1 if dt == 'salad' else 3
        elif dt in ('cake', 'cookie') or r.get('category') == 'dessert':
            fd = 4
        elif dt == 'soup' or re.search(r'\b(stew|soup|broth|braise|simmer)\b', name.lower() + ' ' + dt):
            fd = 4
        elif re.search(r'fried|grilled|toast|pancake|omelette|scrambled', name.lower()) or r.get('category') == 'breakfast':
            fd = 2
        else:
            fd = 3
        # appareils
        ap = []
        if re.search(r'\boven\b|\bbake|\bbaking\b|\broast\b', text): ap.append('oven')
        if re.search(r'blend|food processor|liquidiser|liquidize', text): ap.append('blender')
        if re.search(r'\bpan\b|\bpot\b|\bwok\b|boil|simmer|fry|saucepan|skillet|griddle|stew|steam|\bhob\b|stove', text):
            ap.append('stove')
        if not ap and re.search(r'no[- ]cook|no[- ]bake|refrigerat|chill', text):
            ap = []
        # vibes
        v = []
        if total_time <= 20 or 'quick' in (r.get('tags') or []): v.append('quick')
        if re.search(r'one[- ]pot|one[- ]pan|in one pot', text) or (len(steps) <= 4 and fd >= 3 and meal != 'ld'): v.append('onepan')
        if fd >= 4 or dt == 'soup': v.append('batch')
        if any(k in ('lentils', 'chickpeas', 'kidney', 'whitebeans', 'favas', 'peas', 'oats', 'barley', 'bulgur', 'buckwheat') for k in ings):
            v.append('fiber')
        if total_time >= 80 or len(steps) >= 9: v.append('chef')
        elif 30 <= total_time <= 60 and len(steps) <= 6: v.append('couple')
        # difficulté
        if total_time <= 25 or len(steps) <= 4: df = 0
        elif total_time >= 75 or len(steps) >= 9: df = 2
        else: df = 1
        # pays / cuisine
        ctry, cu = CN.get(r.get('cuisine') or '', ('', ''))
        # identifiant
        rid2 = 'o-' + slug(name)
        while rid2 in used_ids:
            rid2 += 'x'
        used_ids.add(rid2); seen.add(nname)
        prov = r.get('provenance') or {}
        at = ' · '.join(x for x in [prov.get('attribution') or 'Open Recipe Corpus', prov.get('url') or ''] if x)
        summary = re.sub(r'\s+', ' ', str(t.get('summary') or '')).strip()
        rec = {
            'id': rid2, 'm': meal, 'n': [name, name], 'nn': native, 'c': ctry, 'cu': cu, 't': total_time, 'fd': fd,
            'ap': ap, 'v': v, 'df': df,
            'k': [round(kk), round(pp), round(cc), round(ff)],
            'al': sorted(allergens),
            'i': ing_list,
            'sm': [None, summary[:320]],
            's': [None, '|'.join(steps)],
            'sr': 1,
            'at': at[:240],
        }
        recipes.append(rec)
        stats[meal] += 1
        if (real / max(1, real + sum(1 for k in ings if k.startswith('other')))) < 0.5:
            stats['generique'] += 1

    # Traduction automatique en français (l'anglais reste disponible dans l'appli).
    texts = []
    for rec in recipes:
        texts.append(rec['n'][1])
        if rec['sm'][1]:
            texts.append(rec['sm'][1])
        texts.extend(rec['s'][1].split('|'))
    fr = translate_all(texts)
    for rec in recipes:
        en = rec['n'][1]
        rec['n'] = [fr.get(en) or en, en]
        sm = rec['sm'][1]
        if sm:
            rec['sm'] = [fr.get(sm), sm]
        st = rec['s'][1].split('|')
        tr = [fr.get(x) for x in st]
        rec['s'] = ['|'.join(x or y for x, y in zip(tr, st)) if all(tr) else None, rec['s'][1]]

    cat = {k: {'n': [v[0], v[1]], 'a': v[2], 'u': v[3], 'p': v[4], 'c': v[5], 'k': v[6], **({'al': v[7]} if v[7] else {})}
           for k, v in BANK_CAT.items() if not k.startswith('other')}
    out = os.path.join(ROOT, 'js', 'bank.js')
    with open(out, 'w', encoding='utf-8') as f:
        f.write('// GÉNÉRÉ par tools/build_orc.py, ne pas modifier à la main.\n')
        f.write('// Recettes : Open Recipe Corpus (Wikibooks et sources du domaine public), CC BY-SA 4.0\n')
        f.write('// https://github.com/Rippy1911/open-recipe-corpus — crédit et lien sur chaque recette (champ at).\n')
        f.write('export const BANK_CAT = ' + json.dumps(cat, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('export const BANK = ' + json.dumps(recipes, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f"{len(recipes)} recettes ajoutées ({dict(stats)}), {len(cat)} produits, {os.path.getsize(out)//1024} Ko")
    print('ignorées :', dict(skipped))
    print('ingrédients génériques :', sum(1 for r in recipes for k, _ in r['i'] if k.startswith('other')),
          'sur', sum(len(r['i']) for r in recipes))
    # top des ingrédients restés génériques : à mapper si fréquent
    gen = Counter()
    for r in recipes:
        for k, _ in r['i']:
            if k.startswith('other'): gen[k] += 1
    print('génériques :', dict(gen))


if __name__ == '__main__':
    main()
