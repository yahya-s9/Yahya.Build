# Inside the deserts: ergs (sand seas) from OpenStreetMap natural=sand areas (ODbL), and hamadas / rocky massifs
# from Natural Earth geographic regions (public domain). Everything else in a desert is reg (gravel plain), the
# plain desert colour of biomes.geojson. Writes public/map/deserts.geojson with class "c" = erg | hamada.
# Usage: python3 build_deserts.py <overpass.json> <ne_10m_geography_regions_polys.geojson> ../../public/map/deserts.geojson
# overpass.json comes from this Overpass query (out geom), e.g. via https://maps.mail.ru/osm/tools/overpass/api/interpreter:
#   [out:json][timeout:380];(relation["natural"="sand"]["name"](8,-18,38,63);way["natural"="sand"]["name"](8,-18,38,63););out geom;
import json, sys
from shapely.geometry import shape, mapping, Polygon, LineString, MultiPolygon
from shapely.ops import unary_union, polygonize
from shapely import set_precision

HAMADA = {   # Natural Earth names: stony plateaus and the mountain massifs that rise out of them
    "Hamada de Tinrhert", "Hamada du Drâa", "Plat. du Tademaït", "Tassili oua-n-Ahaggar", "Tassili-n-Ajjer",
    "Al Harüj al Aswad", "Jabal as Sawdä’", "Jabal bin Ghunaymah", "Jilf al Kabir Plateau", "Ennedi Plat.",
    "Tagant", "AHAGGAR MTS.", "TIBESTI MTS.", "AÏR MTS.",
}

def osm_polys(el):
    if el["type"] == "way":
        pts = [(p["lon"], p["lat"]) for p in el.get("geometry", [])]
        return [Polygon(pts).buffer(0)] if len(pts) >= 4 and pts[0] == pts[-1] else []
    lines = lambda role: [LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
                          for m in el.get("members", []) if m.get("role") == role and len(m.get("geometry", [])) > 1]
    outer = unary_union(list(polygonize(unary_union(lines("outer")))))
    inner = unary_union(list(polygonize(unary_union(lines("inner")))))
    return [outer.difference(inner).buffer(0)] if not outer.is_empty else []

def tidy(g, tol, min_area):
    g = set_precision(g.simplify(tol, preserve_topology=True), 0.002)
    return MultiPolygon([p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > min_area])

osm, ne, out = sys.argv[1:4]
ergs = [p for el in json.load(open(osm, encoding="utf-8"))["elements"] for p in osm_polys(el)]
ergs = [p for p in ergs if p.area > 0.01]              # dune fields of at least ~100 km²
hamadas = [shape(f["geometry"]).buffer(0) for f in json.load(open(ne, encoding="utf-8"))["features"]
           if f["properties"]["NAME"] in HAMADA]
assert len(hamadas) == len(HAMADA), "a Natural Earth name is missing"
# Smooth the dune-field outlines: close small gaps between dune lines, then shave off thin fingers and spikes,
# so each erg reads as one rounded mass at atlas scale.
erg = unary_union(ergs).buffer(0.08).buffer(-0.08)
erg = erg.buffer(-0.06).buffer(0.06)
erg = tidy(erg, 0.01, 0.03)
hamada = tidy(unary_union(hamadas).difference(erg), 0.02, 0.02)
# Feathered edges: each class is written as the full shape (k=0) plus copies shrunk inward (k=1..5). Drawn stacked
# at low opacity, the colour builds up from the edge to the middle instead of starting with a hard line.
INSET = {1: 0.04, 2: 0.09, 3: 0.15, 4: 0.22, 5: 0.3}   # degrees
features = []
for c, g in (("hamada", hamada), ("erg", erg)):
    features.append({"type": "Feature", "properties": {"c": c, "k": 0}, "geometry": mapping(g)})
    for k, d in INSET.items():
        features.append({"type": "Feature", "properties": {"c": c, "k": k},
                         "geometry": mapping(tidy(g.buffer(-d).buffer(0.02), 0.01, 0.005))})
json.dump({"type": "FeatureCollection",
           "license": "Ergs: © OpenStreetMap contributors (ODbL). Hamadas: Natural Earth (public domain).",
           "features": features},
          open(out, "w"), separators=(",", ":"))
print("erg polygons:", len(erg.geoms), "| hamada polygons:", len(hamada.geoms))
