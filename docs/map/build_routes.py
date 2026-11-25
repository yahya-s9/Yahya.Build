# Historic roads for /map: the route network of the classical Arabic geographers (9th-10th c.), as georeferenced by the
# al-Ṯurayyā Gazetteer project from Georgette Cornu, Atlas du monde arabo-islamique à l'époque classique (Brill, 1983).
# Data: https://github.com/althurayya/althurayya.github.io, master/routes.json, CC BY 4.0. Changes: simplified for the map.
# Usage: python3 build_routes.py <routes.json> ../../public/map/routes.geojson  (needs shapely)
import json, sys
from shapely.geometry import shape, mapping
from shapely import set_precision

src, out = sys.argv[1], sys.argv[2]
features = []
for f in json.load(open(src, encoding="utf-8"))["features"]:
    g = set_precision(shape(f["geometry"]).simplify(0.01), 0.005)
    if g.is_empty or g.length == 0: continue
    p = f["properties"]
    features.append({"type": "Feature", "geometry": mapping(g),
                     "properties": {"from": p["sToponym"], "to": p["eToponym"]}})
json.dump({"type": "FeatureCollection",
           "license": "al-Ṯurayyā Gazetteer Project (CC BY 4.0), after G. Cornu, Atlas du monde arabo-islamique (1983); simplified",
           "features": features}, open(out, "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
print(len(features), "route sections")
