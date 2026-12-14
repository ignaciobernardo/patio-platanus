"""Lays a re-rendered rectangle (blender/recorte.py) over its still: only the pixels that changed are taken, softened at the edge.
  python3 tools/recorte.py <still.png> <rectangle name> <out.png>   (and prints how much changed, and where)"""
import sys, os, json
import numpy as np
from PIL import Image, ImageFilter
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
foto, nombre, salida = sys.argv[1:4]; d = os.path.join(ROOT, "renders", "recorte")
c = json.load(open(os.path.join(d, nombre + ".json"))); x0, y0, x1, y1 = c["caja"]
base = Image.open(foto).convert("RGB"); assert list(base.size) == c["res"], (base.size, c["res"])
a = np.asarray(base, np.float32); b = np.asarray(Image.open(os.path.join(d, nombre + ".png")).convert("RGB"), np.float32); assert b.shape[:2] == (y1 - y0, x1 - x0), b.shape
viejo = a[y0:y1, x0:x1]; dif = np.abs(b - viejo).max(axis=2)
m = Image.fromarray((dif > 10).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(3))
m = np.clip(np.asarray(m, np.float32) / 255 * 1.5, 0, 1)[..., None]
out = a.copy(); out[y0:y1, x0:x1] = viejo * (1 - m) + b * m
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(salida)
ys, xs = np.nonzero(m[..., 0] > 0.02)
lado = max(float(m[0].max()), float(m[-1].max()), float(m[:, 0].max()), float(m[:, -1].max()))
print(f"{os.path.basename(foto)}: recorte {x1 - x0}x{y1 - y0}, fuera del cambio diferencia media {float(np.abs(b - viejo)[m[..., 0] < 0.02].mean()):.2f}, cambia {len(xs)} px en x {xs.min() + x0 if len(xs) else '-'}..{xs.max() + x0 if len(xs) else '-'} y {ys.min() + y0 if len(ys) else '-'}..{ys.max() + y0 if len(ys) else '-'}, máscara en el borde {lado:.2f}")
