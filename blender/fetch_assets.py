"""Download the CC0 Poly Haven assets the patio uses into assets/ (skips what is already there).
usage: python3 blender/fetch_assets.py"""
import json, os, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets")
MODELS = {  # id: resolution
    "jacaranda_tree": "2k", "shrub_02": "1k", "shrub_03": "1k", "shrub_04": "1k", "potted_plant_01": "2k", "potted_plant_02": "2k",
    "pachira_aquatica_01": "2k", "fern_02": "1k", "dry_branches_medium_01": "1k", "lightbulb_01": "1k", "metal_office_desk": "1k",
    "modern_arm_chair_01": "1k", "classic_laptop": "1k", "mounted_fluorescent_lights": "1k", "planter_box_01": "1k",
}
TEXTURES = ["concrete_wall_008", "concrete_tiles_02", "rough_linen", "rough_wood", "white_plaster_02", "concrete_floor_worn_001"]
MAPS = {"Diffuse": "diff", "nor_gl": "nor", "Rough": "rough"}

def get(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 0: return 0
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "asset-fetch"})
    with urllib.request.urlopen(req, timeout=120) as r, open(dst + ".part", "wb") as f:
        data = r.read(); f.write(data)
    os.replace(dst + ".part", dst)
    return len(data)

def files(asset):
    req = urllib.request.Request(f"https://api.polyhaven.com/files/{asset}", headers={"User-Agent": "asset-fetch"})
    return json.load(urllib.request.urlopen(req, timeout=60))

total = 0
for mid, res in MODELS.items():
    try:
        g = files(mid)["gltf"]; g = g.get(res) or g[sorted(g)[0]]; g = g["gltf"]
        n = get(g["url"], os.path.join(ROOT, "models", mid, f"{mid}.gltf"))
        for rel, inc in g.get("include", {}).items(): n += get(inc["url"], os.path.join(ROOT, "models", mid, rel))
        total += n; print("model", mid, res, f"{n/1e6:.1f} MB")
    except Exception as e: print("FAIL", mid, e)
for tid in TEXTURES:
    try:
        f = files(tid); n = 0
        for key, short in MAPS.items():
            k = key if key in f else {"Diffuse": "diff", "Rough": "rough"}.get(key, key)
            n += get(f[k]["2k"]["jpg"]["url"], os.path.join(ROOT, "tex", f"{tid}_{short}_2k.jpg"))
        total += n; print("tex", tid, f"{n/1e6:.1f} MB")
    except Exception as e: print("FAIL", tid, e)
print(f"TOTAL {total/1e6:.0f} MB")
