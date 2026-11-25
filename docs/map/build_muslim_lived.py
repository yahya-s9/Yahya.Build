# Lighter green: regions with long-established Muslim communities that no Muslim state ruled, built from
# Natural Earth province borders (public domain). Also adds Muslim-ruled states the historical-basemaps data
# leaves out to the dark-green layer. Run after build_muslim_rule.py.
# Usage: python3 build_muslim_lived.py <ne_10m_admin_1_states_provinces.geojson> ../../public/map  (needs shapely)
import json, sys
from shapely.geometry import shape, mapping, MultiPolygon
from shapely.ops import unary_union
from shapely import set_precision

# Muslims lived here, under non-Muslim rule. {country (Natural Earth "admin"): [provinces]}
LIVED = {
    "Vietnam": ["Ninh Thuận", "Bình Thuận", "An Giang"],                   # Cham
    "Cambodia": ["Kâmpóng Cham", "Kâmpóng Chhnang"],                       # Cham
    "China": ["Ningxia", "Gansu", "Qinghai", "Yunnan", "Xinjiang"],        # Hui, Uyghurs and other Turkic peoples
    "Mongolia": ["Bayan-Ölgiy"],                                           # Kazakhs
    "Myanmar": ["Rakhine"],                                                # Rohingya
    "India": ["Kerala", "Lakshadweep"],                                    # Mappilas, islanders
    "Sri Lanka": ["Ampāra", "Maḍakalapuva", "Trikuṇāmalaya", "Puttalama"], # Sri Lankan Moors
    "Russia": ["Bashkortostan", "Kabardin-Balkar", "Karachay-Cherkess", "Adygey"],
    "Ethiopia": ["Afar", "Somali", "Harari People", "Dire Dawa"],
    "Eritrea": ["Semenawi Keyih Bahri", "Debubawi Keyih Bahri", "Anseba", "Gash Barka"],
    "Nigeria": ["Oyo", "Osun", "Ogun", "Lagos", "Kwara", "Kogi"],          # Yoruba Muslims and Ilorin
    "Benin": ["Alibori", "Borgou", "Donga"],
    "Togo": ["Centre", "Kara"],
    "Ghana": ["Northern", "Upper East", "Upper West"],                     # Dagomba, Wa
    "Ivory Coast": ["Savanes", "Denguélé", "Bafing", "Worodougou"],
    "Kenya": ["North-Eastern", "Coast"],
    "Malawi": ["Mangochi"],                                                # Yao
    "Mozambique": ["Nampula", "Cabo Delgado", "Niassa"],
    "Madagascar": ["Boeny"],                                               # Antalaotra of Mahajanga
}
# Muslim-ruled states missing from historical-basemaps: they go into the dark-green layer.
RULED = {
    "Philippines": ["Sulu", "Tawi-Tawi", "Basilan", "Maguindanao", "Lanao del Sur", "Cotabato", "Sultan Kudarat"],
    "Thailand": ["Pattani", "Yala", "Narathiwat", "Satun"],               # Pattani sultanate; Satun under Kedah
    "Maldives": None, "Comoros": None,                                     # None = the whole country
    "Malaysia": None,                                                      # Malay sultanates; Sabah and Sarawak under Sulu and Brunei
    "Russia": ["Dagestan", "Chechnya", "Ingush"],                          # Shamkhalate of Tarki, Imamate of Shamil
}

def pick(features, table):
    geoms, found = [], set()
    for f in features:
        p = f["properties"]
        names = table.get(p["admin"], [])
        if p["admin"] in table and (names is None or p["name"] in names):
            geoms.append(shape(f["geometry"]).buffer(0)); found.add((p["admin"], p["name"]))
    for admin, names in table.items():
        for n in names or []:
            if (admin, n) not in found: sys.exit(f"not found in Natural Earth: {admin} / {n}")
    return unary_union(geoms)

def tidy(g):
    g = set_precision(g.simplify(0.02, preserve_topology=True), 0.001)
    polys = list(getattr(g, "geoms", [g]))
    return MultiPolygon([p for p in polys if p.geom_type == "Polygon" and p.area > 0.002])

admin1, out = sys.argv[1], sys.argv[2]
features = json.load(open(admin1, encoding="utf-8"))["features"]
rule_fc = json.load(open(f"{out}/muslim-rule.geojson", encoding="utf-8"))
rule = unary_union([shape(f["geometry"]) for f in rule_fc["features"]] + [pick(features, RULED)])
lived = pick(features, LIVED).difference(rule)        # only where it isn't already dark green

rule_fc["features"] = [{"type": "Feature", "properties": {"name": "Lands under Muslim rule at some point"},
                        "geometry": mapping(tidy(rule))}]
rule_fc["license"] += "; plus Natural Earth provinces (public domain) for states it lacks"
json.dump(rule_fc, open(f"{out}/muslim-rule.geojson", "w"), separators=(",", ":"))
json.dump({"type": "FeatureCollection", "license": "Natural Earth (public domain)",
           "features": [{"type": "Feature", "properties": {"name": "Long-established Muslim communities under non-Muslim rule"},
                         "geometry": mapping(tidy(lived))}]},
          open(f"{out}/muslim-lived.geojson", "w"), separators=(",", ":"))
print("rule polygons:", len(tidy(rule).geoms), "| lived polygons:", len(tidy(lived).geoms))
