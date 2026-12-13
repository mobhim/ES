# -*- coding: utf-8 -*-
"""
صاهود: جلب البيانات الجغرافية الحقيقية المساندة (يُشغَّل مرة واحدة، والنتائج تُخزَّن في data/)
1) أسماء الأحياء والبلدات: OpenStreetMap عبر Overpass  -> data/neighbourhoods_raw.json
2) ارتفاع منتصف كل مقطع: Copernicus DEM GLO-90 مقروءًا مباشرة (ES-rased scripts/seasonal/fetch_dem.py)، ويكتبه
   ES-rased scripts/real940/build_real.py في data/elevation.csv. لا يُستدعى Open-Meteo (واجهته المجانية غير تجارية).
يُشغَّل بعد generate_data.py (يحتاج assets.csv)، ثم يُعاد تشغيل generate_data.py ليستخدم النتائج.
"""
import json, os, time, urllib.parse, urllib.request
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DATA = os.path.join(ROOT, "data")
UA = {"User-Agent": "sahood-hackathon-prototype/1.0"}

def neighbourhoods():
    path = os.path.join(DATA, "neighbourhoods_raw.json")
    if os.path.exists(path): return
    q = '[out:json][timeout:60];(node["place"~"^(suburb|neighbourhood|quarter|village|town|city)$"](25.28,49.48,25.66,49.80););out tags center;'
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
    with urllib.request.urlopen(req, timeout=90) as r: open(path, "wb").write(r.read())

def elevation():
    # Copernicus DEM GLO-90 replaced Open-Meteo Elevation (owner, 2026-12-12): ES-rased scripts/real940/build_real.py
    # writes data/elevation.csv and the elev/rel_elev columns of data/assets.csv from docs/seasonal/elevation/dem_glo90_assets.csv.
    path = os.path.join(DATA, "elevation.csv")
    if not os.path.exists(path): raise SystemExit("data/elevation.csv missing: run ES-rased scripts/real940/build_real.py")
    print("elevation rows", len(pd.read_csv(path)))

if __name__ == "__main__":
    neighbourhoods(); elevation()
