# Union of every Muslim-ruled polity across the historical-basemaps snapshots, simplified for the web.
# Then run build_muslim_lived.py, which adds the states this data lacks.
# Usage: python3 build_muslim_rule.py <folder of historical-basemaps world_*.geojson for 700-1914> muslim_polities.txt ../../public/map/muslim-rule.geojson  (needs shapely)
import json, os, sys
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
from shapely import set_precision
data, names_file, out = sys.argv[1:4]
names = {l.strip() for l in open(names_file, encoding="utf-8") if l.strip()}
from shapely.geometry import box
# Some source polygons run far past the real state (into Siberia or New Guinea); clip them to its real extent.
CLIP = {  # name: (west, south, east, north) in degrees
    "central Asian khanates": (50, 35, 80, 48),    # Bukhara, Khiva and Kokand, not Siberia
    "Khiva Khanate": (50, 36, 66, 46),
    "Chagatai Khanate": (60, 34, 96, 50),          # Transoxiana to Turpan
    "Khanate of the Golden Horde": (20, 38, 85, 57),
    "Golden Horde": (20, 38, 85, 57),
    "White Horde": (45, 38, 85, 57),
    "Blue Horde": (25, 38, 55, 57),
    "Khanate of Sibir": (60, 53, 80, 60),          # around Isker / Tobolsk
    "Kazan Khanate": (44, 50, 60, 58),
    "Malaysian Islamic states": (95, -11, 131, 8), # sultanates up to Maluku, not New Guinea
}
geoms, used = [], set()
for f in sorted(os.listdir(data)):
    for ft in json.load(open(os.path.join(data, f), encoding="utf-8"))["features"]:
        n = ft["properties"].get("NAME")
        if n in names and ft["geometry"]:
            g = shape(ft["geometry"])
            if not g.is_valid: g = g.buffer(0)
            if n in CLIP: g = g.intersection(box(*CLIP[n]))
            geoms.append(g); used.add(n)
u = unary_union(geoms)
u = u.simplify(0.03, preserve_topology=True)
u = set_precision(u, 0.001)
# drop slivers and specks under ~0.05 sq deg
if u.geom_type == "MultiPolygon":
    from shapely.geometry import MultiPolygon
    u = MultiPolygon([p for p in u.geoms if p.area > 0.05])
print("polygons:", len(getattr(u, "geoms", [u])), "| names used:", len(used), "| bounds:", [round(b, 1) for b in u.bounds])
fc = {"type": "FeatureCollection",
      "license": "GPL-3.0, derived from https://github.com/aourednik/historical-basemaps (snapshots 700-1914)",
      "features": [{"type": "Feature", "properties": {"name": "Lands under Muslim rule at some point, 700-1914"}, "geometry": mapping(u)}]}
json.dump(fc, open(out, "w"), separators=(",", ":"))
