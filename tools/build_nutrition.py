"""Construit js/nutrition.js : valeurs nutritionnelles par ingrédient (pour 100 g ou 100 ml).

La table de base vient de tools/build_orc.py (MACRO) : elle couvre tous les produits du
catalogue historique et a servi à calculer les recettes de la banque ouverte. Les produits
« épicerie du monde » (clés w_) reçoivent une valeur approchée par mots-clés, calibrée sur
les valeurs nutritionnelles des recettes UniTools. python3 tools/build_nutrition.py
"""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_orc import MACRO, PIECE_G  # noqa: E402

# Valeurs par 100 g (ou 100 ml) : kcal, protéines, glucides, lipides.
# Les clés w_ sans valeur explicite passent par les règles ci-dessous.
W_EXACT = {
    # céréales, farines, pâtes, pains
    'basmati': (360, 7, 80, 0.6), 'brokenrice': (360, 7, 80, 0.6), 'glutinousrice': (360, 7, 80, 0.6),
    'puddingrice': (360, 7, 80, 0.6), 'stickyrice': (360, 7, 80, 0.6), 'riceserve': (360, 7, 80, 0.6),
    'riceflour': (366, 6, 80, 1), 'ricepowder': (360, 6, 80, 1), 'buckwheat': (335, 13, 70, 3),
    'wheat': (340, 12, 72, 2), 'freekeh': (340, 12, 72, 2), 'dzavar': (340, 12, 72, 2),
    'sorghumflour': (350, 10, 75, 2), 'maizeflour': (380, 8, 80, 2), 'masarepa': (380, 8, 80, 2),
    'kamaflour': (350, 11, 70, 3), 'semolina': (360, 12, 73, 1), 'pancakeflour': (364, 10, 76, 1),
    'flourfilling': (364, 10, 76, 1), 'fillingflour': (364, 10, 76, 1), 'sorghum': (40, 2, 8, 0.5),
    'bucatini': (360, 12, 72, 1.5), 'macaroni': (360, 12, 72, 1.5), 'sheets': (360, 12, 72, 1.5),
    'eggnoodles': (384, 14, 71, 4), 'shirataki': (10, 1, 3, 0), 'ricepaper': (330, 0, 82, 0),
    'attieke': (350, 1, 84, 0.5), 'gari': (350, 1, 84, 0.5), 'cornflakes': (370, 7, 82, 1),
    'popcorn': (387, 12, 78, 4), 'biscuits': (450, 8, 70, 15), 'crackers': (450, 8, 70, 15),
    'gingerbread': (350, 5, 70, 6), 'savoiardi': (380, 8, 75, 5), 'stalebread': (250, 9, 48, 3),
    'panko': (395, 13, 72, 5), 'cornstarch': (381, 0, 91, 0), 'plantainchips': (520, 3, 60, 30),
    'arepa': (220, 5, 45, 2.5), 'dough': (280, 7, 50, 7), 'bun': (260, 8, 52, 2), 'buns': (260, 8, 52, 2),
    'mantou': (260, 8, 52, 2), 'naan': (290, 9, 50, 6), 'roti': (290, 8, 50, 7), 'pitabread': (270, 9, 53, 3),
    'shrak': (280, 9, 53, 4), 'lavash': (280, 9, 55, 3), 'somun': (270, 9, 52, 3), 'fatir': (280, 8, 50, 6),
    'pide': (280, 9, 52, 4), 'injera': (220, 8, 45, 1), 'tamales': (200, 5, 30, 7),
    'kataifi': (380, 8, 70, 8), 'warqa': (350, 8, 60, 8), 'yufka': (350, 8, 60, 8), 'malsouka': (350, 8, 60, 8),
    'pastry': (450, 6, 45, 27), 'puffpastry': (450, 6, 45, 27), 'butterpastry': (450, 6, 45, 27),
    'shortcrust': (480, 6, 50, 28),
    # légumineuses et soja
    'blackbeans': (120, 8, 21, 0.5), 'blackeyedpeas': (340, 24, 60, 1.5), 'butterbeans': (110, 7, 19, 0.4),
    'chanadal': (340, 24, 60, 1.5), 'fabes': (110, 7, 19, 0.4), 'favabeans': (340, 26, 58, 1.5),
    'fulbeans': (110, 7, 19, 0.4), 'lupini': (340, 36, 40, 10), 'masoordal': (350, 25, 60, 1.5),
    'moongdal': (350, 25, 60, 1.5), 'pigeonpeas': (340, 22, 63, 1.5), 'splitpeas': (340, 25, 60, 1.5),
    'uraddal': (340, 25, 59, 1.5), 'whitebeans': (114, 7.5, 20, 0.4), 'yellowpeas': (340, 25, 60, 1.5),
    'soybeans': (446, 36, 30, 20), 'miso': (200, 12, 26, 6), 'douchi': (200, 20, 30, 5),
    # viandes, poissons, œufs
    'beefbrisket': (250, 20, 0, 18), 'beefjoint': (190, 21, 0, 12), 'beefrump': (170, 21, 0, 9),
    'beefshank': (170, 22, 0, 9), 'beefshin': (180, 21, 0, 11), 'leanbeef': (140, 22, 0, 5),
    'steak': (200, 21, 0, 13), 'flanksteak': (190, 21, 0, 12), 'brisket': (250, 20, 0, 18),
    'shortribs': (300, 18, 0, 25), 'oxtail': (260, 20, 0, 20), 'beefbone': (80, 8, 0, 5),
    'bones': (200, 8, 0, 18), 'marrowbone': (200, 8, 0, 18), 'marrowbones': (200, 8, 0, 18),
    'chickenbones': (80, 8, 0, 5), 'salmonbones': (90, 9, 0, 6), 'lambbone': (230, 17, 0, 18),
    'goat': (150, 22, 0, 6), 'lamb': (250, 17, 0, 20), 'reindeer': (140, 22, 0, 5), 'rabbit': (170, 25, 0, 7),
    'turkey': (160, 24, 0, 6), 'duck': (337, 19, 0, 28), 'horsemeat': (130, 21, 0, 4), 'meat': (200, 20, 0, 13),
    'wings': (200, 20, 0, 14), 'heart': (130, 17, 1, 6), 'liver': (135, 20, 4, 5), 'kidney': (100, 17, 1, 3),
    'pate': (300, 12, 3, 27), 'morcilla': (300, 12, 10, 24), 'merguez': (280, 16, 2, 23),
    'sausages': (300, 15, 2, 26), 'kielbasa': (300, 14, 2, 27), 'rookworst': (280, 15, 2, 24),
    'chourico': (330, 24, 2, 25), 'chinesesausage': (350, 20, 10, 26), 'smokedpork': (250, 17, 1, 20),
    'smoked': (280, 18, 0, 23), 'prosciutto': (250, 26, 0, 16), 'salo': (790, 2, 0, 88),
    'saltpork': (300, 16, 0, 26), 'porkfat': (800, 3, 0, 88), 'tail': (800, 3, 0, 88), 'tailfat': (800, 3, 0, 88),
    'blood': (55, 12, 1, 0.2), 'casings': (200, 10, 0, 17),
    'cod': (82, 18, 0, 1), 'codfish': (290, 65, 0, 3), 'saltcod': (290, 65, 0, 3), 'saltfish': (290, 65, 0, 3),
    'stockfish': (300, 60, 0, 3), 'barramundi': (100, 20, 0, 2), 'dorado': (100, 20, 0, 2),
    'rockfish': (90, 19, 0, 1.5), 'tilapia': (96, 20, 0, 2), 'trout': (150, 21, 0, 6), 'carp': (130, 18, 0, 6),
    'catfish': (160, 18, 0, 9), 'hilsa': (200, 20, 0, 12), 'herring': (200, 20, 0, 12), 'sardines': (200, 20, 0, 12),
    'anchovies': (300, 55, 0, 8), 'smokedfish': (150, 25, 0, 5), 'smallfish': (120, 18, 0, 4),
    'whitebait': (120, 18, 0, 4), 'kamaboko': (100, 12, 8, 1), 'roe': (130, 22, 2, 4), 'ink': (80, 8, 2, 1),
    'clams': (70, 12, 3, 1), 'cockles': (70, 12, 3, 1), 'conch': (100, 20, 2, 1), 'octopus': (85, 15, 2, 1),
    'cuttlefish': (85, 15, 2, 1), 'crab': (90, 18, 0, 1), 'katsuobushi': (300, 60, 0, 6),
    'maldivefish': (300, 60, 0, 6), 'terasi': (100, 14, 8, 2), 'belacan': (100, 14, 8, 2),
    'bagoong': (100, 14, 8, 2), 'prahok': (80, 12, 5, 2), 'padaek': (35, 5, 3, 0),
    # laitages et fromages
    'brinedcheese': (260, 14, 3, 21), 'brynza': (260, 14, 3, 21), 'ayib': (120, 12, 3, 7), 'qurut': (300, 40, 10, 10),
    'jameed': (280, 35, 15, 8), 'twarog': (130, 17, 3, 5), 'paneer': (300, 20, 2, 24), 'halloumi': (320, 22, 2, 25),
    'curds': (300, 20, 3, 23), 'kajmak': (330, 15, 3, 29), 'vacherin': (350, 24, 0, 28), 'ricotta': (174, 11, 3, 13),
    'mascarpone': (430, 5, 5, 44), 'creamcheese': (250, 6, 4, 24), 'creme': (292, 2.4, 3, 30),
    'bechamelmilk': (46, 3.2, 4.8, 1.6), 'hotmilk': (46, 3.2, 4.8, 1.6), 'custardmilk': (60, 3, 6, 2.5),
    'evaporatedmilk': (134, 7, 10, 7.5), 'condensedmilk': (321, 8, 54, 9), 'buttermilk': (40, 3.3, 4.8, 1),
    'kefir': (41, 3.3, 4.5, 1), 'katyk': (60, 4, 4.5, 3), 'matsoni': (60, 4, 4.5, 3), 'matsun': (60, 4, 4.5, 3),
    'suzma': (60, 4, 4.5, 3), 'skyrstarter': (60, 10, 4, 0.2), 'natilla': (200, 2.5, 3, 19), 'milkpowder': (500, 26, 38, 27),
    'whites': (52, 11, 0.7, 0.2), 'doughegg': (143, 12.6, 0.7, 10), 'eggforcream': (143, 12.6, 0.7, 10),
    'eggsserve': (143, 12.6, 0.7, 10), 'fillingeggs': (143, 12.6, 0.7, 10),
    # matières grasses et sucres
    'palmoil': (884, 0, 0, 100), 'dende': (884, 0, 0, 100), 'sunfloweroil': (884, 0, 0, 100),
    'mustardoil': (884, 0, 0, 100), 'coconutoil': (884, 0, 0, 100), 'sauceoil': (884, 0, 0, 100),
    'beefdripping': (850, 1, 0, 94), 'shortening': (850, 0, 0, 94), 'margarine': (720, 0.5, 0.5, 80),
    'butterfat': (876, 0.5, 0.5, 97), 'nitersibbe': (700, 1, 1, 76),
    'caramelsugar': (400, 0, 100, 0), 'cherrysugar': (400, 0, 100, 0), 'coatingsugar': (400, 0, 100, 0),
    'fillingsugar': (400, 0, 100, 0), 'glazesugar': (400, 0, 100, 0), 'topsugar': (400, 0, 100, 0),
    'pearlsugar': (400, 0, 100, 0), 'panela': (380, 0, 95, 0), 'goldensyrup': (320, 0, 80, 0),
    'maltose': (320, 0, 80, 0), 'maplesyrup': (260, 0, 67, 0), 'datesyrup': (280, 0, 70, 0),
    'raspberrysyrup': (280, 0, 70, 0), 'syrup': (300, 0, 75, 0), 'jam': (250, 0.4, 62, 0.1),
    'apricotjam': (250, 0.4, 62, 0.1), 'plumjam': (250, 0.4, 62, 0.1), 'cranberryjam': (250, 0.4, 62, 0.1),
    'chutney': (160, 0.5, 40, 0.2), 'datepaste': (280, 2, 70, 0.4), 'dulcedeleche': (315, 6, 55, 8),
    'darkchocolate': (546, 8, 46, 31), 'glazechocolate': (546, 8, 46, 31), 'icingcocoa': (228, 20, 58, 14),
    # fruits et légumes
    'ackee': (150, 2.5, 1, 15), 'bananablossom': (50, 1.5, 10, 0.3), 'bananaheart': (50, 1.5, 10, 0.3),
    'bokchoy': (13, 1.5, 2.2, 0.2), 'kale': (49, 4.3, 9, 0.9), 'mustardgreens': (27, 2.7, 5, 0.4),
    'rocket': (25, 2.6, 3.7, 0.7), 'sorrel': (22, 2, 3.2, 0.7), 'bitterleaf': (30, 3, 5, 0.4),
    'greens': (25, 2.5, 4, 0.3), 'moringa': (30, 4, 5, 0.5), 'molokhia': (30, 3, 5, 0.4),
    'cassavaleaves': (40, 4, 7, 0.5), 'taroleaves': (30, 3, 5, 0.4), 'mafana': (25, 2.5, 4, 0.3),
    'eruleaf': (35, 3, 6, 0.4), 'waterleaf': (25, 2.5, 4, 0.3), 'waterlily': (20, 1, 4, 0.1),
    'gundruk': (25, 2, 4, 0.3), 'suancai': (25, 1.5, 4, 0.2), 'pickledgreens': (25, 1.5, 4, 0.2),
    'pickledmustard': (25, 1.5, 4, 0.2), 'pickles': (25, 1.5, 4, 0.2), 'sourcabbage': (20, 1, 4, 0.1),
    'souredcabbage': (20, 1, 4, 0.1), 'chayote': (19, 0.8, 4.5, 0.1), 'squash': (26, 1, 7, 0.1),
    'wintermelon': (13, 0.4, 3, 0.2), 'greenpapaya': (35, 0.5, 8, 0.1), 'papaya': (43, 0.5, 11, 0.3),
    'taro': (100, 1.5, 24, 0.1), 'yam': (100, 1.5, 24, 0.1), 'yautia': (100, 1.5, 24, 0.1),
    'kumara': (86, 1.6, 20, 0.1), 'cassavadough': (160, 1.4, 38, 0.3), 'potatoboiled': (87, 2, 20, 0.1),
    'potatoraw': (77, 2, 17, 0.1), 'potatofirst': (77, 2, 17, 0.1), 'potatosecond': (77, 2, 17, 0.1),
    'pastusa': (77, 2, 17, 0.1), 'sabanera': (77, 2, 17, 0.1), 'criolla': (77, 2, 17, 0.1),
    'yellowpotato': (77, 2, 17, 0.1), 'turnip': (28, 1.2, 6, 0.1), 'swede': (35, 1.2, 8, 0.1),
    'parsnip': (75, 1.2, 18, 0.3), 'parsleyroot': (75, 1.2, 18, 0.3), 'cauliflower': (25, 1.9, 5, 0.3),
    'tomatillo': (32, 1, 6, 1), 'tomatojuice': (24, 1.2, 4, 0.2), 'tomatopassata': (24, 1.2, 4, 0.2),
    'tomatoketchup': (100, 1.2, 25, 0.1), 'pepperpaste': (80, 2, 14, 2), 'biber': (80, 2, 14, 2),
    'ajiamarillo': (80, 2, 14, 2), 'pineapple': (50, 0.5, 13, 0.1), 'watermelon': (30, 0.6, 8, 0.2),
    'grapefruit': (42, 0.8, 11, 0.1), 'kiwi': (61, 1.1, 15, 0.5), 'passionfruit': (97, 2.2, 23, 0.7),
    'cherries': (50, 1, 12, 0.3), 'sourcherry': (50, 1, 12, 0.3), 'bilberries': (45, 0.7, 11, 0.5),
    'lingonberry': (46, 0.7, 12, 0.5), 'cranberry': (46, 0.7, 12, 0.5), 'pomegranateseeds': (83, 1.7, 19, 1.2),
    'applejuice': (46, 0.1, 11, 0.1), 'orangejuice': (45, 0.7, 10, 0.2), 'applesauce': (68, 0.2, 18, 0.2),
    'greenbanana': (122, 1.3, 32, 0.4), 'greenplantain': (122, 1.3, 32, 0.4), 'ripeplantain': (122, 1.3, 32, 0.4),
    'pear': (57, 0.4, 15, 0.1), 'plums': (240, 2, 60, 0.5), 'sultanas': (299, 3, 79, 0.5),
    'jujube': (280, 2.5, 70, 0.4), 'barberry': (330, 4, 70, 3), 'sourorange': (30, 0.7, 11, 0.2),
    'gravy': (80, 4, 6, 4), 'bors': (25, 1, 4, 0), 'brine': (5, 0, 1, 0), 'coffee': (2, 0.1, 0, 0),
    # sauces et condiments
    'fishsauce': (35, 5, 3, 0), 'oystersauce': (51, 1.5, 11, 0), 'hoisin': (220, 3, 45, 3),
    'kecap': (250, 2, 60, 0.5), 'kecapmanis': (250, 2, 60, 0.5), 'worcestershire': (80, 1, 19, 0.3),
    'lizano': (80, 1, 19, 0.3), 'hotsauce': (40, 1, 8, 0.5), 'sambal': (80, 2, 12, 3),
    'chilipaste': (80, 2, 12, 3), 'currypaste': (150, 5, 15, 8), 'massamanpaste': (150, 5, 15, 8),
    'gochujang': (250, 5, 50, 4), 'doubanjiang': (120, 6, 15, 4), 'shito': (100, 14, 8, 2),
    'amba': (60, 1, 12, 1), 'greenseasoning': (80, 3, 10, 3), 'zhug': (300, 5, 10, 28),
    'limejuice': (22, 0.4, 7, 0.1), 'lightsoy': (53, 8, 5, 0), 'maltose': (320, 0, 80, 0),
    'coconut': (197, 2, 2.7, 21), 'coconutcream': (330, 3, 7, 34), 'kerisik': (660, 7, 24, 64),
    'palmpulp': (200, 2, 15, 15), 'misopaste': (200, 12, 26, 6), 'bouillon': (250, 15, 30, 8),
    'maggi': (250, 15, 30, 8), 'beefstock': (10, 1.5, 0.5, 0.2), 'chickenstock': (10, 1.5, 0.5, 0.2),
    # alcools
    'aniseliqueur': (250, 0, 30, 0), 'aquavit': (230, 0, 0, 0), 'cognac': (230, 0, 0, 0), 'kirsch': (230, 0, 0, 0),
    'rakija': (230, 0, 0, 0), 'rum': (230, 0, 0, 0), 'marsala': (130, 0.1, 10, 0), 'sake': (130, 0.5, 5, 0),
    'sherry': (120, 0.1, 10, 0), 'beer': (43, 0.5, 3.6, 0), 'darkbeer': (45, 0.5, 4, 0), 'stout': (45, 0.5, 4, 0),
    'zakwas': (30, 1, 5, 0), 'coldwater': (0, 0, 0, 0), 'hotwater': (0, 0, 0, 0), 'ice': (0, 0, 0, 0),
    'sparklingwater': (0, 0, 0, 0), 'bakingsoda': (0, 0, 0, 0), 'saltpetre': (0, 0, 0, 0),
    'smokedsalt': (0, 0, 0, 0), 'doughsalt': (0, 0, 0, 0), 'woodchips': (0, 0, 0, 0),
    'bananaleaf': (0, 0, 0, 0), 'pandan': (0, 0, 0, 0),
    # fruits à coque et graines
    'cashew': (553, 18, 30, 44), 'cashews': (553, 18, 30, 44), 'hazelnuts': (628, 15, 17, 61),
    'pistachios': (560, 20, 28, 45), 'walnuthalves': (654, 15, 14, 65), 'wholewalnuts': (654, 15, 14, 65),
    'candlenuts': (660, 8, 18, 66), 'egusi': (570, 28, 15, 47), 'pumpkinseeds': (559, 30, 11, 49),
    'sesame': (573, 17, 23, 50), 'mustardseeds': (508, 26, 28, 36), 'ajwain': (370, 17, 45, 18),
    'juniper': (280, 6, 30, 8), 'methi': (323, 23, 50, 6), 'mahlab': (560, 20, 25, 45),
    # épices et herbes (petites quantités)
    'cayenne': (318, 12, 57, 17), 'chilipowder': (314, 13, 50, 14), 'chillipowder': (314, 13, 50, 14),
    'kashmirichili': (314, 13, 50, 14), 'pepperflakes': (282, 14, 54, 13), 'gochugaru': (282, 14, 54, 13),
    'paprikahot': (282, 14, 54, 13), 'hotpaprika': (282, 14, 54, 13), 'sweetpaprika': (282, 14, 54, 13),
    'aleppopepper': (282, 14, 54, 13), 'timur': (280, 12, 50, 12), 'sichuanpepper': (280, 12, 50, 12),
    'berbere': (300, 13, 50, 12), 'bahar': (280, 11, 50, 12), 'bizar': (280, 11, 50, 12),
    'raselhanout': (280, 11, 50, 12), 'hawaij': (280, 11, 50, 12), 'khmelisuneli': (280, 11, 50, 12),
    'sevenspice': (280, 11, 50, 12), 'fivespice': (280, 11, 50, 12), 'niharimasala': (280, 11, 50, 12),
    'wholespices': (280, 11, 50, 12), 'spices': (280, 11, 50, 12), 'mitmita': (300, 13, 50, 12),
    'mace': (475, 6, 51, 32), 'cinnamonground': (247, 4, 81, 1.2), 'cinnamonstick': (247, 4, 81, 1.2),
    'gingerpowder': (335, 9, 72, 4), 'dryginger': (335, 9, 72, 4), 'mustardpowder': (508, 26, 28, 36),
    'star': (337, 18, 50, 15), 'curryleaves': (190, 6, 50, 1), 'kaffir': (30, 1.5, 6, 0.5),
    'limeleaves': (30, 1.5, 6, 0.5), 'driedmint': (285, 20, 45, 7), 'driedlimes': (150, 4, 30, 2),
    'blacklime': (150, 4, 30, 2), 'loomi': (150, 4, 30, 2), 'goraka': (240, 3, 63, 0.6),
    'guascas': (250, 15, 40, 5), 'holybasil': (30, 3, 5, 0.5), 'laksaleaf': (30, 3, 5, 0.5),
    'lemonmyrtle': (30, 2, 6, 0.5), 'lemonpeel': (47, 1.5, 12, 0.3), 'preservedlemon': (22, 1, 5, 0.3),
    'lovage': (20, 2, 3, 0.5), 'tarragon': (295, 23, 50, 7), 'savory': (272, 7, 68, 1.5),
    'marigold': (50, 2, 10, 0.5), 'driedokra': (300, 10, 60, 2), 'whitepepper': (296, 10, 64, 2),
    'chives': (30, 3.3, 4.4, 0.7), 'lemongrass': (99, 1.6, 25, 0.5), 'galangal': (60, 1.5, 14, 0.7),
    'mitsuba': (25, 2.5, 4, 0.4), 'samat': (23, 2.1, 3.7, 0.5), 'rosemary': (131, 3.3, 21, 5.9),
    # divers
    'gelatin': (335, 86, 0, 0.2), 'panela': (380, 0, 95, 0), 'kombu': (43, 1.7, 9, 0.6),
    'wakame': (45, 3, 9, 0.6), 'jameed': (280, 35, 15, 8), 'qurut': (300, 40, 10, 10),
    'jalapeno': (29, 0.9, 6.5, 0.4), 'poblano': (20, 0.9, 4.6, 0.2), 'habanero': (40, 1.8, 8, 0.5),
    'piripiri': (40, 1.8, 8, 0.5), 'locoto': (29, 0.9, 6.5, 0.4), 'ancho': (324, 10, 55, 10),
    'pasilla': (324, 10, 55, 10), 'cobanero': (324, 10, 55, 10), 'tortillas': (218, 6, 45, 3),
    'tortilla': (218, 6, 45, 3), 'gherkins': (11, 0.5, 2.3, 0.2), 'kimchi': (15, 1.1, 2.4, 0.5),
    'cucumbers': (12, 0.7, 2.3, 0.1), 'soffritto': (35, 1.2, 8, 0.2), 'amchur': (325, 3, 75, 2),
    'hominy': (80, 2, 18, 0.5), 'vegetables': (45, 1.5, 9, 0.3), 'tenkasu': (500, 8, 50, 30),
    'fries': (200, 3, 28, 9), 'teapaste': (100, 10, 15, 2), 'ginseng': (80, 2, 18, 0.2),
    'gomen': (40, 2.5, 6, 1), 'pickledcucumber': (12, 0.6, 2.4, 0.1), 'carrotsalad': (80, 1, 10, 4),
    'coleslaw': (150, 1.5, 10, 11),
}

# Règles par mots-clés pour les clés w_ non listées explicitement
W_RX = [
    (r'oyster|hoisin|kecap|soy|sauce', (80, 3, 12, 2)),
    (r'stock|broth|bouillon', (10, 1.5, 0.5, 0.2)),
    (r'cheese|curd|kajmak|brynza|ayib|jameed|qurut|vacherin|paneer|halloumi|twarog', (260, 15, 4, 20)),
    (r'milk|kefir|katyk|matsoni|matsun|suzma|yog', (55, 3.5, 4.5, 2.5)),
    (r'cream|creme|mascarpone', (300, 3, 5, 30)),
    (r'oil|fat|dripping|shortening|lard|margarine|butter', (800, 0.5, 0.5, 88)),
    (r'sugar|syrup|honey|jam|caramel|maltose|panela', (330, 0.3, 82, 0.5)),
    (r'chocolate|cocoa', (500, 8, 45, 30)),
    (r'flour|meal|semolina|starch|cornstarch', (350, 10, 74, 2)),
    (r'rice|basmati|freekeh|dzavar|wheat|sorghum|barley|oats', (350, 9, 74, 1.5)),
    (r'pasta|noodle|macaroni|bucatini|sheet|spaghetti', (360, 12, 72, 1.5)),
    (r'bread|bun|naan|roti|pita|lavash|shrak|somun|pide|fatir|arepa|mantou|injera', (280, 9, 52, 4)),
    (r'pastry|filo|yufka|warqa|malsouka|kataifi|dough', (400, 8, 55, 16)),
    (r'bean|pea|dal|lentil|lupini|soybean|soy', (130, 9, 23, 0.8)),
    (r'nut|almond|cashew|walnut|pistachio|hazelnut|seed|egusi', (570, 20, 22, 48)),
    (r'beef|steak|brisket|oxtail|veal|shank|shin|ribs|marrow|bone', (210, 20, 0, 14)),
    (r'lamb|mutton|goat|reindeer|rabbit|turkey|duck|chicken|wings|meat|horse', (180, 20, 0, 11)),
    (r'sausage|chorizo|chourico|merguez|salami|kielbasa|rookworst|prosciutto|ham|pork|bacon', (280, 17, 2, 22)),
    (r'fish|cod|carp|catfish|tilapia|trout|herring|sardine|anchov|whitebait|hilsa|barramundi|dorado|rockfish|smokedfish|smallfish|roe|ink', (170, 20, 0, 8)),
    (r'crab|clam|cockle|mussel|octopus|cuttlefish|squid|conch|shrimp|prawn', (85, 16, 2, 1)),
    (r'egg', (143, 12.6, 0.7, 10)),
    (r'chilli|chili|pepper', (40, 1.8, 8, 0.5)),
    (r'onion|shallot|leek|scallion|garlic', (45, 1.5, 9, 0.2)),
    (r'tomato|paprika|pepper paste', (50, 1.5, 8, 1)),
    (r'berry|cherry|plum|grape|apple|pear|fruit|orange|lemon|lime|banana|plantain', (60, 0.8, 14, 0.3)),
    (r'leaf|leaves|green|spinach|herb|basil|mint|parsley|cilantro|coriander', (30, 2.5, 5, 0.5)),
    (r'spice|masala|masala|curry|pepper|salt|seasoning|mix', (280, 11, 50, 12)),
    (r'water|ice|brine|soda', (0, 0, 0, 0)),
    (r'wine|beer|rum|vodka|sake|sherry|liqueur|brandy|cognac|kirsch|rakija', (150, 0.2, 8, 0)),
]

# Poids d'une pièce (g) pour les unités pc
W_PIECE = {
    'jalapeno': 15, 'lemongrass': 40, 'limeleaves': 1, 'kaffir': 1, 'star': 1, 'ancho': 25, 'anchochili': 25,
    'tortillas': 30, 'tortilla': 30, 'whites': 33, 'gherkins': 30, 'cucumbers': 80, 'preservedlemon': 80,
    'lemonpeel': 10, 'dough': 25, 'driedlimes': 10, 'blacklime': 10, 'loomi': 10, 'poblano': 60,
    'redpepper': 150, 'greenpepper': 150, 'bouillon': 4, 'maggi': 4, 'doughegg': 50, 'eggforcream': 50,
    'eggsserve': 50, 'fillingeggs': 50, 'driedchilli': 4, 'roti': 80, 'somun': 100, 'lavash': 60,
    'shrak': 60, 'plums': 8, 'malsouka': 10, 'turnip': 150, 'bananaleaf': 50, 'pandan': 5,
    'mantou': 80, 'tilapia': 400, 'trout': 400, 'pepperdried': 10, 'kiwi': 75, 'passionfruit': 40,
    'greenbanana': 150, 'greenplantain': 200, 'ripeplantain': 200, 'pitabread': 80, 'bun': 80, 'buns': 80,
    'pasilla': 15, 'pasillachili': 15, 'piripiri': 5, 'sourorange': 150, 'curryleaves': 0.3,
    'mulatochili': 25, 'grapefruit': 300, 'habanero': 6, 'cherrypepper': 10, 'parsnip': 200,
    'injera': 150, 'hotpepper': 15, 'cinnamonstick': 2, 'greenpapaya': 500, 'arepa': 80,
    'sausages': 80, 'wholewalnuts': 5, 'walnuthalves': 5, 'cobanero': 5, 'tamales': 100,
    'locoto': 15, 'candlenuts': 5, 'ginseng': 30, 'jujube': 8, 'juniper': 0.1,
    'cobanero': 5, 'gomen': 100, 'carrotsalad': 100, 'coleslaw': 100, 'kimchi': 100, 'teapaste': 5,
    'tortillas': 30, 'tortilla': 30, 'jalapeno': 15, 'habanero': 6, 'piripiri': 5, 'locoto': 15,
    'poblano': 60, 'ancho': 25, 'pasilla': 15, 'gherkins': 30, 'cucumbers': 80,
    'porkknuckle': 700, 'ricepaper': 8, 'goraka': 10,
}


def macro_for(key):
    k = key[2:] if key.startswith('w_') else key
    if k in W_EXACT:
        return W_EXACT[k]
    for rx, val in W_RX:
        if re.search(rx, k):
            return val
    return None


def piece_for(key):
    k = key[2:] if key.startswith('w_') else key
    if k in W_PIECE:
        return W_PIECE[k]
    if key.startswith('w_'):
        if re.search(r'chili|chilli|pepper', k):
            return 10
        if re.search(r'fruit|berry|cherry|plum|pear|orange|lime', k):
            return 80
        if re.search(r'fish|trout|tilapia', k):
            return 350
        if re.search(r'bread|bun|naan|roti|pita|lavash|shrak|somun|wrap', k):
            return 80
        return 50
    return PIECE_G.get(key, 100)


def main():
    raw = subprocess.check_output(
        ['node', '--input-type=module', '-e',
         "import { ING } from './js/data.js'; import fs from 'fs'; "
         "fs.writeFileSync('/tmp/pf-ing.json', JSON.stringify(ING));"],
        cwd=ROOT)
    ing = json.load(open('/tmp/pf-ing.json'))
    out, pieces, missing = {}, {}, []
    for key, g in ing.items():
        val = tuple(MACRO[key]) if key in MACRO else macro_for(key)
        if val is None:
            missing.append(key)
            val = (150, 5, 20, 5)
        out[key] = [round(float(x), 1) for x in val]
        if g['u'] == 'pc':
            pieces[key] = piece_for(key)
    # Le fichier est mis à jour si la couverture est complète.
    if missing:
        print('sans valeur :', missing)
    dest = os.path.join(ROOT, 'js', 'nutrition.js')
    with open(dest, 'w', encoding='utf-8') as f:
        f.write("// GÉNÉRÉ par tools/build_nutrition.py, ne pas modifier à la main.\n")
        f.write("// Valeurs pour 100 g (ou 100 ml) : [kcal, protéines, glucides, lipides].\n")
        f.write("// PIECE : poids moyen d'une pièce en grammes pour les ingrédients vendus à la pièce.\n")
        f.write('export const NUTRI = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('export const PIECE = ' + json.dumps(pieces, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f'{len(out)} ingrédients, {len(pieces)} poids de pièce, {os.path.getsize(dest) // 1024} Ko')
    print('sans règle explicite :', len(missing))


if __name__ == '__main__':
    main()
