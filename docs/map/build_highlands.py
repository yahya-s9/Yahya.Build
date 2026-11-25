# Highland and mountain labels for /map, from Natural Earth 10m geographic regions (public domain): every polygon of class
# Range/mtn or Plateau whose label point falls inside the map's bounds. The label point is shapely's representative_point,
# which always lies inside the region. Names are Natural Earth's, written out in English (see RENAME). Regions already
# labelled as desert massifs in LANDFORMS, and a few outside the Muslim world's edge, are skipped (SKIP).
# Prints the JS array to paste into public/map/index.html as HIGHLANDS: [name, [lon, lat], zoom it appears from].
# Usage: python3 build_highlands.py <ne_10m_geography_regions_polys.geojson>   (needs shapely)
import json, sys
from shapely.geometry import shape

BOUNDS = (-18, -11, 142, 47)
SKIP = {"Jabal bin Ghunaymah", "Al Harüj al Aswad", "Ennedi Plat.", "Tagant", "Plat. du Tademaït", "Jilf al Kabir Plateau",
        "TIBESTI MTS.", "AHAGGAR MTS.", "AÏR MTS.", "PENÍNSULA IBÉRICA", "Calabria", "Jura"}
RENAME = {"Moyen Atlas": "Middle Atlas", "HAUT ATLAS": "High Atlas", "Er Rif": "Rif", "Atlas Tellien": "Tell Atlas",
          "ATLAS SAHARIEN": "Saharan Atlas", "APPENNINI": "Apennines", "ELBURZ MTS.": "Alborz", "Al Jabal al Akhdar": "Jebel Akhdar",
          "Al Hajar Mts.": "Hajar Mountains", "Marrah Mts.": "Jebel Marra", "CHAÎNE ANNAMITIQUE": "Annamite Range",
          "Cord. Cantábrica": "Cantabrian Mountains", "S. Nevada": "Sierra Nevada", "Kopet Dag Mts .": "Kopet Dag", "QUILIAN MOUNTAINS": "Qilian Mountains",
          "Chota Nägpur Plateau": "Chota Nagpur Plateau", "Stavropol’ Plateau": "Stavropol Plateau", "Chaîne des Mongos": "Bongo Massif",
          "Arvalli Ra.": "Aravalli Range", "PONTIC MOUNTAINS": "Pontic Mountains", "KUH RUD MOUNTAINS": "Kuhrud Mountains",
          "Dângrêk Ra.": "Dângrêk Range", "Khorat Plat.": "Khorat Plateau", "Central Bruhui Range": "Brahui Range"}
SMALL = {"Mts.": "Mountains", "Mts": "Mountains", "Ra.": "Range", "Plat.": "Plateau"}

def nice(n):
    if n in RENAME: return RENAME[n]
    if n.isupper(): n = n.title().replace(" Of ", " of ")
    return " ".join(SMALL.get(w, w) for w in n.split())

ZOOM = {1: 2.5, 2: 3, 3: 4, 4: 4.5, 5: 5, 6: 5.5}
out = []
for f in json.load(open(sys.argv[1], encoding="utf-8"))["features"]:
    p = f["properties"]
    if p["FEATURECLA"] not in ("Range/mtn", "Plateau") or p["NAME"] in SKIP: continue
    c = shape(f["geometry"]).representative_point()
    if not (BOUNDS[0] < c.x < BOUNDS[2] and BOUNDS[1] < c.y < BOUNDS[3]): continue
    out.append((p["SCALERANK"], nice(p["NAME"]), round(c.x, 2), round(c.y, 2)))
for r, n, x, y in sorted(out):
    print(f'    ["{n}", [{x}, {y}], {ZOOM[r]}],')
print(len(out), "regions", file=sys.stderr)
