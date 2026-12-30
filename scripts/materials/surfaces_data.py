"""What build_surfaces.py makes: the groups and the surfaces with names in every language of the program, colours, real sizes and recipes.

tile: width of one picture on the part in mm. Where it differs from the size Poly Haven states, a comment says why.
relief: mm between black and white of the height picture. ball: diameter in mm of the ball on the tile, chosen so that the pattern can be recognised there.
"""

LANGUAGES = ("de", "en", "es", "fr", "it", "ru")


def six(*texts):
    assert len(texts) == 6, texts
    return dict(zip(LANGUAGES, texts))


GROUPS = [
    {"key": "wood", "name": six("Holz", "Wood", "Madera", "Bois", "Legno", "Дерево")},
    {"key": "soft", "name": six("Leder und Stoff", "Leather and fabric", "Cuero y tela", "Cuir et tissu", "Pelle e tessuto", "Кожа и ткань")},
    {"key": "metal", "name": six("Metall", "Metal", "Metal", "Métal", "Metallo", "Металл")},
    {"key": "stone", "name": six("Stein und Beton", "Stone and concrete", "Piedra y hormigón", "Pierre et béton", "Pietra e cemento", "Камень и бетон")},
    {"key": "other", "name": six("Weitere", "Others", "Otros", "Autres", "Altri", "Другое")},
]

WOOD = six("holz furnier maserung", "wood veneer grain", "madera chapa veta", "bois placage veinage", "legno impiallacciatura venatura", "дерево шпон текстура")
LEATHER = six("leder polster sitz", "leather upholstery seat", "cuero piel tapizado asiento", "cuir garniture siège", "pelle cuoio imbottitura sedile", "кожа обивка сиденье")
FABRIC = six("stoff textil gewebe polster", "fabric textile cloth upholstery", "tela textil tejido tapizado", "tissu textile garniture", "tessuto stoffa imbottitura", "ткань текстиль обивка")
BRUSHED = six("metall schliff geschliffen gebürstet", "metal brushed satin", "metal cepillado satinado", "métal brossé satiné", "metallo spazzolato satinato", "металл шлифованный матовый")
ROUGH_METAL = six("metall rau griff", "metal rough grip", "metal rugoso agarre", "métal rugueux prise", "metallo ruvido presa", "металл шероховатый рукоятка")
CONCRETE = six("beton zement grau", "concrete cement grey", "hormigón cemento gris", "béton ciment gris", "cemento calcestruzzo grigio", "бетон цемент серый")
STONE = six("stein platte", "stone slab", "piedra losa", "pierre dalle", "pietra lastra", "камень плита")
PLASTIC = six("kunststoff gehäuse genarbt körnung", "plastic housing textured grain", "plástico carcasa texturizado grano", "plastique boîtier grainé", "plastica involucro goffrata grana", "пластик корпус фактура зерно")

# Sizes that differ from those Poly Haven states: oak_veneer_01 (1830 mm), rosewood_veneer1 (2430 mm), brushed_concrete (2500 mm) and white_stucco (1998 mm) are
# pictures of walls and large panels. At 1024 pixels they would be blurred on a part the size of a chair, so they are laid smaller here.


def photo(asset, files, changes, **recipe):
    return {"kind": "photo", "asset": asset, "files": files, "changes": changes} | recipe


def drawn(draw, files, *values):
    return {"kind": "drawn", "draw": draw, "with": values, "files": files, "changes": "Drawn by scripts/materials/build_surfaces.py."}


def oak(key, dark, light, **more):
    return [
        photo("oak_veneer_01", {"colour": f"oak-{key}"}, "Colours changed, large light and dark patches evened out.", colour=("tones", (dark, light), more)),
        photo("oak_veneer_01", {"height": "oak-height", "roughness": "oak-roughness"}, "Height worked out from the drawing of the grain, roughness evened out.", height="pores", roughness=(0.46, 0.055)),
    ]


def leather(key, target, **more):
    return [
        photo("brown_leather", {"colour": f"leather-{key}"}, "Colour changed, large light and dark patches evened out.", colour=("dyed", (target,), more)),
        photo("brown_leather", {"height": "leather-height", "roughness": "leather-roughness"}, "Large light and dark patches evened out.", height=9, roughness=(0.47, 0.07)),
    ]


def fabric(asset, short, key, target, **more):
    return [
        photo(asset, {"colour": f"{short}-{key}"}, "Colour changed, large light and dark patches evened out.", colour=("dyed", (target,), more)),
        photo(asset, {"height": f"{short}-height"}, "Large light and dark patches evened out.", height=40),
    ]


def concrete(key, dark, light):
    return [
        photo("brushed_concrete", {"colour": f"concrete-{key}"}, "Colours changed, large light and dark patches evened out.", colour=("tones", (dark, light), {"sigma": 110, "keep": 0.35, "contrast": 0.8})),
        photo("brushed_concrete", {"height": "concrete-height", "roughness": "concrete-roughness"}, "Large light and dark patches evened out.", height=30, roughness=(0.78, 0.05)),
    ]


BRUSH = [drawn("brushed", {"height": "brushed-height", "roughness": "brushed-roughness"})]


def surface(key, group, name, search, pictures, tile, relief, ball, roughness, **more):
    return {"key": key, "group": group, "name": name, "search": search, "pictures": pictures, "tile": tile, "relief": relief, "ball": ball, "roughness": roughness} | more


SURFACES = [
    # wood
    surface("oaknatural", "wood", six("Eiche natur", "Oak, natural", "Roble natural", "Chêne naturel", "Rovere naturale", "Дуб натуральный"), WOOD, oak("natural", "#8f6237", "#d3aa76", own=0.3), 1000, 0.12, 330, 0.46),
    surface("oaklight", "wood", six("Eiche hell", "Oak, light", "Roble claro", "Chêne clair", "Rovere chiaro", "Дуб светлый"), WOOD, oak("light", "#b89c7b", "#e6d6bd"), 1000, 0.12, 330, 0.46),
    surface("oaksmoked", "wood", six("Eiche geräuchert", "Oak, smoked", "Roble ahumado", "Chêne fumé", "Rovere affumicato", "Дуб копчёный"), WOOD, oak("smoked", "#3f2a1b", "#80603f"), 1000, 0.12, 330, 0.46),
    surface("oakblack", "wood", six("Eiche schwarz", "Oak, black", "Roble negro", "Chêne noir", "Rovere nero", "Дуб чёрный"), WOOD, oak("black", "#141312", "#35312d"), 1000, 0.14, 330, 0.46),
    surface("walnut", "wood", six("Nussbaum", "Walnut", "Nogal", "Noyer", "Noce", "Орех"), WOOD, oak("walnut", "#3b2417", "#956a48", own=0.2), 1000, 0.10, 330, 0.44),
    surface("rosewood", "wood", six("Palisander", "Rosewood", "Palisandro", "Palissandre", "Palissandro", "Палисандр"), WOOD,
        [photo("rosewood_veneer1", {"colour": "rosewood-color"}, "Colours made calmer, large light and dark patches evened out.", colour=("tones", ("#2b1a13", "#865238"), {"own": 0.2, "keep": 0.4})),
         photo("rosewood_veneer1", {"height": "rosewood-height"}, "Height worked out from the drawing of the grain.", height="pores")], 1100, 0.08, 420, 0.38),
    surface("plywoodface", "wood", six("Sperrholz", "Plywood", "Contrachapado", "Contreplaqué", "Compensato", "Фанера"), WOOD,
        [photo("plywood", {"colour": "plywood-color"}, "Colours made lighter, large light and dark patches evened out.", colour=("tones", ("#a07648", "#dcbd90"), {"own": 0.3, "contrast": 0.9})),
         photo("plywood", {"height": "plywood-height", "roughness": "plywood-roughness"}, "Large light and dark patches evened out.", height=40, roughness=(0.62, 0.05))], 500, 0.18, 190, 0.62),
    # leather and fabric
    surface("leathercognac", "soft", six("Leder cognac", "Leather, cognac", "Cuero coñac", "Cuir cognac", "Pelle cognac", "Кожа коньячная"), LEATHER, leather("cognac", "#9a6240"), 400, 0.35, 120, 0.47),
    surface("leatherbrown", "soft", six("Leder dunkelbraun", "Leather, dark brown", "Cuero marrón oscuro", "Cuir brun foncé", "Pelle marrone scuro", "Кожа тёмно-коричневая"), LEATHER, leather("brown", "#4d3527"), 400, 0.35, 120, 0.47),
    surface("leatherblack", "soft", six("Leder schwarz", "Leather, black", "Cuero negro", "Cuir noir", "Pelle nera", "Кожа чёрная"), LEATHER, leather("black", "#1e1d1d", contrast=0.8, own=0.0), 400, 0.35, 120, 0.47),
    surface("leatherwhite", "soft", six("Leder weiß", "Leather, white", "Cuero blanco", "Cuir blanc", "Pelle bianca", "Кожа белая"), LEATHER, leather("white", "#e4dfd5", contrast=0.35, own=0.0), 400, 0.35, 120, 0.47),
    surface("woolgrey", "soft", six("Wollstoff grau", "Wool fabric, grey", "Tela de lana gris", "Tissu de laine gris", "Tessuto di lana grigio", "Шерстяная ткань серая"), FABRIC, fabric("poly_wool_herringbone", "wool", "grey", "#84837f"), 270, 0.5, 75, 0.95),
    surface("woolblue", "soft", six("Wollstoff blau", "Wool fabric, blue", "Tela de lana azul", "Tissu de laine bleu", "Tessuto di lana blu", "Шерстяная ткань синяя"), FABRIC, fabric("poly_wool_herringbone", "wool", "blue", "#4a5a6c"), 270, 0.5, 75, 0.95),
    surface("woolanthracite", "soft", six("Wollstoff anthrazit", "Wool fabric, anthracite", "Tela de lana antracita", "Tissu de laine anthracite", "Tessuto di lana antracite", "Шерстяная ткань антрацит"), FABRIC, fabric("poly_wool_herringbone", "wool", "anthracite", "#3a3c3f"), 270, 0.5, 75, 0.95),
    surface("linennatural", "soft", six("Leinen natur", "Linen, natural", "Lino natural", "Lin naturel", "Lino naturale", "Лён натуральный"), FABRIC, fabric("rough_linen", "linen", "natural", "#cdbfa8", own=0.0, contrast=0.9), 271, 0.35, 70, 0.93),
    surface("linengreen", "soft", six("Leinen salbeigrün", "Linen, sage green", "Lino verde salvia", "Lin vert sauge", "Lino verde salvia", "Лён шалфейный"), FABRIC, fabric("rough_linen", "linen", "green", "#929c8c", own=0.0, contrast=0.9), 271, 0.35, 70, 0.93),
    surface("corduroysand", "soft", six("Cord sand", "Corduroy, sand", "Pana arena", "Velours côtelé sable", "Velluto a coste sabbia", "Вельвет песочный"), FABRIC, fabric("ribbed_corduroy", "corduroy", "sand", "#b59f80", own=0.2), 266, 1.2, 70, 0.95),
    surface("corduroyrust", "soft", six("Cord rostrot", "Corduroy, rust", "Pana teja", "Velours côtelé rouille", "Velluto a coste ruggine", "Вельвет ржаво-красный"), FABRIC, fabric("ribbed_corduroy", "corduroy", "rust", "#8f5743", own=0.2), 266, 1.2, 70, 0.95),
    # metal
    surface("steelbrushed", "metal", six("Edelstahl gebürstet", "Stainless steel, brushed", "Acero inoxidable cepillado", "Acier inoxydable brossé", "Acciaio inox spazzolato", "Нержавеющая сталь шлифованная"), BRUSHED, BRUSH, 160, 0.02, 90, 0.3, baseColor="#b3aea7", metalness=1),
    surface("aluminiumbrushed", "metal", six("Aluminium gebürstet", "Aluminium, brushed", "Aluminio cepillado", "Aluminium brossé", "Alluminio spazzolato", "Алюминий шлифованный"), BRUSHED, BRUSH, 160, 0.02, 90, 0.3, baseColor="#e3e4e5", metalness=1),
    surface("blackbrushed", "metal", six("Metall schwarz gebürstet", "Black metal, brushed", "Metal negro cepillado", "Métal noir brossé", "Metallo nero spazzolato", "Чёрный металл шлифованный"), BRUSHED, BRUSH, 160, 0.02, 90, 0.3, baseColor="#55565a", metalness=1),
    surface("brassbrushed", "metal", six("Messing gebürstet", "Brass, brushed", "Latón cepillado", "Laiton brossé", "Ottone spazzolato", "Латунь шлифованная"), BRUSHED, BRUSH, 160, 0.02, 90, 0.3, baseColor="#d9b36c", metalness=1),
    surface("aluminiumblasted", "metal", six("Aluminium gestrahlt", "Aluminium, bead-blasted", "Aluminio granallado", "Aluminium microbillé", "Alluminio sabbiato", "Алюминий пескоструйный"), ROUGH_METAL, [drawn("blasted", {"height": "blasted-height"})], 60, 0.035, 26, 0.42, baseColor="#dcdde0", metalness=1),
    surface("steelknurled", "metal", six("Stahl gerändelt", "Steel, knurled", "Acero moleteado", "Acier moleté", "Acciaio zigrinato", "Сталь с накаткой"), ROUGH_METAL, [drawn("knurled", {"height": "knurled-height", "roughness": "knurled-roughness"})], 24, 0.45, 22, 0.32, baseColor="#aaa9a7", metalness=1),
    # stone and concrete
    surface("concretelight", "stone", six("Beton hell", "Concrete, light", "Hormigón claro", "Béton clair", "Cemento chiaro", "Бетон светлый"), CONCRETE, concrete("light", "#98958f", "#cac7c0"), 1000, 0.5, 420, 0.78),
    surface("concretedark", "stone", six("Beton dunkel", "Concrete, dark", "Hormigón oscuro", "Béton foncé", "Cemento scuro", "Бетон тёмный"), CONCRETE, concrete("dark", "#454546", "#74736f"), 1000, 0.5, 420, 0.78),
    surface("stucco", "stone", six("Putz weiß", "Plaster, white", "Revoque blanco", "Crépi blanc", "Intonaco bianco", "Штукатурка белая"), six("putz wand gips", "plaster stucco wall", "revoque yeso pared", "crépi enduit plâtre mur", "intonaco stucco parete", "штукатурка гипс стена"),
        [photo("white_stucco", {"height": "stucco-height"}, "Large light and dark patches evened out.", height=40)], 700, 1.2, 260, 0.9, baseColor="#e9e6e0"),
    surface("terrazzo", "stone", six("Terrazzo hell", "Terrazzo, light", "Terrazo claro", "Terrazzo clair", "Terrazzo chiaro", "Терраццо светлый"), STONE, [drawn("terrazzo", {"colour": "terrazzo-color"})], 400, 0, 200, 0.28),
    surface("marblewhite", "stone", six("Marmor weiß", "Marble, white", "Mármol blanco", "Marbre blanc", "Marmo bianco", "Мрамор белый"), STONE, [drawn("marble", {"colour": "marble-white"}, "#efeeec", "#8f9298", "#dfdfe0", 100)], 900, 0, 560, 0.16),
    surface("marbleblack", "stone", six("Marmor schwarz", "Marble, black", "Mármol negro", "Marbre noir", "Marmo nero", "Мрамор чёрный"), STONE, [drawn("marble", {"colour": "marble-black"}, "#17181a", "#8a8681", "#292a2d", 400, 0.62)], 900, 0, 560, 0.14),
    # others
    surface("carbon", "other", six("Carbon glänzend", "Carbon fibre, glossy", "Fibra de carbono brillante", "Fibre de carbone brillante", "Fibra di carbonio lucida", "Карбон глянцевый"), six("carbon kohlefaser gewebe", "carbon fibre fiber twill weave", "carbono fibra tejido", "carbone fibre tissage", "carbonio fibra trama", "карбон углеволокно плетение"),
        [drawn("carbon", {"colour": "carbon-color", "height": "carbon-height"})], 60, 0.12, 40, 0.42, clearcoat=1),
    surface("carbonmatt", "other", six("Carbon matt", "Carbon fibre, matt", "Fibra de carbono mate", "Fibre de carbone mate", "Fibra di carbonio opaca", "Карбон матовый"), six("carbon kohlefaser gewebe", "carbon fibre fiber twill weave", "carbono fibra tejido", "carbone fibre tissage", "carbonio fibra trama", "карбон углеволокно плетение"),
        [drawn("carbon", {"colour": "carbon-color", "height": "carbon-height"})], 60, 0.12, 40, 0.5),
    surface("plasticgrainblack", "other", six("Kunststoff genarbt schwarz", "Textured plastic, black", "Plástico texturizado negro", "Plastique grainé noir", "Plastica goffrata nera", "Пластик фактурный чёрный"), PLASTIC, [drawn("moulded", {"height": "moulded-height"})], 60, 0.05, 28, 0.55, baseColor="#1d1e20"),
    surface("plasticgraingrey", "other", six("Kunststoff genarbt hellgrau", "Textured plastic, light grey", "Plástico texturizado gris claro", "Plastique grainé gris clair", "Plastica goffrata grigio chiaro", "Пластик фактурный светло-серый"), PLASTIC, [drawn("moulded", {"height": "moulded-height"})], 60, 0.05, 28, 0.55, baseColor="#c9cbcc"),
    surface("cork", "other", six("Kork", "Cork", "Corcho", "Liège", "Sughero", "Пробка"), six("kork granulat unterlage", "cork granules mat", "corcho granulado base", "liège granulé support", "sughero granulato base", "пробка гранулят подложка"), [drawn("cork", {"colour": "cork-color", "height": "cork-height"})], 160, 0.3, 80, 0.88),
    surface("rubberperforated", "other", six("Gummi gelocht", "Rubber, perforated", "Goma perforada", "Caoutchouc perforé", "Gomma forata", "Резина перфорированная"), six("gummi matte löcher griff", "rubber mat holes grip", "goma estera agujeros agarre", "caoutchouc tapis trous prise", "gomma tappeto fori presa", "резина коврик отверстия"),
        [drawn("perforated", {"colour": "rubber-color", "height": "rubber-height"})], 48, 1.2, 36, 0.72),
]
