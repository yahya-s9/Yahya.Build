# Land colours for /map: RESOLVE Ecoregions 2017 (CC-BY 4.0, https://ecoregions.appspot.com) grouped into a few
# classes (desert, grassland, forest, wetland...), merged and simplified into public/map/biomes.geojson.
# Usage: python3 build_biomes.py <Ecoregions2017.shp> ../../public/map/biomes.geojson  (needs shapely, pyshp)
import json, sys
import shapefile
from shapely.geometry import shape, mapping, box, MultiPolygon
from shapely.ops import unary_union
from shapely import set_precision

AREA = box(-30, -50, 180, 80)          # Atlantic edge of Africa to the Pacific: everything the map is framed on
CLASS = {                              # RESOLVE biome -> map class
    "Deserts & Xeric Shrublands": "desert",
    "Tropical & Subtropical Grasslands, Savannas & Shrublands": "grass",
    "Temperate Grasslands, Savannas & Shrublands": "grass",
    "Montane Grasslands & Shrublands": "grass",
    "Mediterranean Forests, Woodlands & Scrub": "med",
    "Tropical & Subtropical Dry Broadleaf Forests": "dry",
    "Tropical & Subtropical Moist Broadleaf Forests": "forest",
    "Temperate Broadleaf & Mixed Forests": "forest",
    "Temperate Conifer Forests": "forest",
    "Tropical & Subtropical Coniferous Forests": "forest",
    "Boreal Forests/Taiga": "boreal",
    "Tundra": "tundra",
    "Flooded Grasslands & Savannas": "wet",   # river deltas and floodplains: Nile, Inner Niger, Sudd, Mesopotamian marshes...
    "Mangroves": "wet",
    "N/A": "ice",                             # rock and ice
}

def klass(biome, name):
    if "halophytic" in name or "Rann of Kutch" in name:   # salt flats are "flooded grassland" too, but not green
        return "salt"
    return CLASS[biome]

shp, out = sys.argv[1], sys.argv[2]
parts = {}
for sr in shapefile.Reader(shp, encoding="latin-1").iterShapeRecords(fields=["ECO_NAME", "BIOME_NAME"]):
    if not sr.shape.points: continue
    g = shape(sr.shape.__geo_interface__)
    if not g.intersects(AREA): continue
    g = g.buffer(0).intersection(AREA)
    parts.setdefault(klass(sr.record["BIOME_NAME"], sr.record["ECO_NAME"]), []).append(g)

features = []
for c, gs in parts.items():
    u = set_precision(unary_union(gs).simplify(0.04, preserve_topology=True), 0.01)
    polys = [p for p in getattr(u, "geoms", [u]) if p.geom_type == "Polygon" and p.area > 0.02]
    features.append({"type": "Feature", "properties": {"c": c}, "geometry": mapping(MultiPolygon(polys))})
    print(c, len(polys))
json.dump({"type": "FeatureCollection",
           "license": "CC-BY 4.0, RESOLVE Ecoregions 2017 (Dinerstein et al. 2017)", "features": features},
          open(out, "w"), separators=(",", ":"))
