# Trans-Saharan caravan routes for /map, each taken from a named historical source. Only stops the source names AND
# that can be located today are used; each line simply joins those stops in order. The line is not the actual track,
# which the sources do not give. Unlocated stops (e.g. Ibn Battuta's Tisarahla, al-Bakri's wells after Tamdult) are left out.
# Writes public/map/caravans.geojson: route lines plus stop points.
# Usage: python3 build_caravans.py ../../public/map/caravans.geojson
#
# Coordinates: English Wikipedia articles for each place (checked 2026-11-25); Darb al-Arba'in stations from the
# Wikipedia article "Darb El Arba'in", which follows W.B.K. Shaw, "Darb el Arba'in", Sudan Notes and Records 12 (1929).
# Texts: Ibn Battuta, Rihla, tr. H.A.R. Gibb (1929), Fordham Internet History Sourcebook "Ibn Battuta: Travels in Mali";
# Ibn Hawqal, Surat al-ard, and al-Bakri, al-Masalik wa-l-mamalik, as translated in J. Kenny, "Muslims in NW Africa",
# ch. 7 (dhspriory.org/kenny/NWAfr/a07.htm), following Levtzion & Hopkins, Corpus of Early Arabic Sources.
import json, sys

P = {  # place: (lon, lat, note)
    "Sijilmasa": (-4.28, 31.28, "ruins by Rissani"),
    "Taghaza": (-5.0, 23.6, "salt mines"),
    "Walata": (-7.025, 17.3, "Iwalatan"),
    "Awdaghust": (-10.417, 17.417, "ruins at Tegdaoust"),
    "Ghana": (-7.969, 15.766, "Koumbi Saleh, the usual but disputed identification"),
    "Tadmakka": (1.175, 18.75, "ruins by Essouk"),
    "Wargalan": (5.317, 31.95, "Ouargla"),
    "Kawkaw": (-0.05, 16.267, "Gao"),
    "Takadda": (6.783, 17.518, "ruins at Azelik"),
    "Asyut": (31.186, 27.178, ""),
    "Kharga Pass": (30.704, 25.948, ""),
    "Kharga": (30.559, 25.439, "oasis"),
    "Bir al-Shab": (29.738, 22.312, "well"),
    "Selima": (29.317, 21.367, "oasis"),
    "Laqiya Arba'in": (28.032, 20.062, "wells"),
    "Bir Natrun": (26.633, 18.217, "wells"),
    "Kobbei": (23.967, 14.067, "Darfur"),
}

ROUTES = [  # name, source, stops in order
    ("Ibn Battuta's crossing", "Ibn Battuta, Rihla, 1352: Sijilmasa to Taghaza in 25 days, on to Walata, two months in all",
     ["Sijilmasa", "Taghaza", "Walata"]),
    ("Ibn Battuta's road to Takadda", "Ibn Battuta, Rihla, 1353: from Gao by land to Takadda with a caravan from Ghadames",
     ["Kawkaw", "Takadda"]),
    ("Sijilmasa to Awdaghust", "Ibn Hawqal, 10th c.: a two months' journey; al-Bakri, 1068: 51 stages by way of Tamdult",
     ["Sijilmasa", "Awdaghust"]),
    ("Awdaghust to Ghana", "Ibn Hawqal, 10th c.: about ten days",
     ["Awdaghust", "Ghana"]),
    ("Tadmakka to Wargalan", "al-Bakri, 1068: 50 days in the Sahara, on the way to Qayrawan",
     ["Tadmakka", "Wargalan"]),
    ("Tadmakka to Kawkaw", "al-Bakri, 1068: 9 stages",
     ["Tadmakka", "Kawkaw"]),
    ("Darb al-Arba'in", "The Forty Days' Road, Asyut to Darfur: travelled by Poncet (1698) and Browne (1793); stations after Shaw (1929)",
     ["Asyut", "Kharga Pass", "Kharga", "Bir al-Shab", "Selima", "Laqiya Arba'in", "Bir Natrun", "Kobbei"]),
]

features = [{"type": "Feature", "properties": {"name": n, "source": s, "stops": " → ".join(st)},
             "geometry": {"type": "LineString", "coordinates": [list(P[x][:2]) for x in st]}} for n, s, st in ROUTES]
used = {x for _, _, st in ROUTES for x in st}
features += [{"type": "Feature", "properties": {"stop": x, "note": P[x][2]},
              "geometry": {"type": "Point", "coordinates": list(P[x][:2])}} for x in P if x in used]
json.dump({"type": "FeatureCollection", "features": features}, open(sys.argv[1], "w", encoding="utf-8"),
          ensure_ascii=False, indent=0)
print(len(ROUTES), "routes,", len(used), "stops")
