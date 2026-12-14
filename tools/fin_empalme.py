"""Measures the hand-over photographed by tools/fin_empalme.mjs: how far the film's ink is from the form's ink, piece by piece.
  python3 tools/fin_empalme.py N   (after node tools/fin_empalme.mjs N)"""
import sys, json, os
import numpy as np
from PIL import Image
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")); D = os.path.join(ROOT, "renders", "_pod", "shots"); n = sys.argv[1]
a = np.asarray(Image.open(os.path.join(D, f"empalme{n}_dom.png")).convert("RGB"), np.float32); b = np.asarray(Image.open(os.path.join(D, f"empalme{n}_film.png")).convert("RGB"), np.float32)
tinta = lambda im: np.clip((im[..., 2] - im[..., 0]) / 40.0, 0, 1)          # the ink is blue; paper and print are not
A, B = tinta(a), tinta(b); print("tinta: píxeles DOM", int((A > .5).sum()), "film", int((B > .5).sum()), "· oscuridad media DOM", round(float(a[A > .5].mean()), 1), "film", round(float(b[B > .5].mean()), 1))
ys, xs = np.nonzero(A > .5); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max(); H = y1 - y0
def desfase(Am, Bm, R=8):
    mejor = (-1, 0, 0)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            s = float((Am[R:-R, R:-R] * Bm[R + dy:Bm.shape[0] - R + dy, R + dx:Bm.shape[1] - R + dx]).sum())
            if s > mejor[0]: mejor = (s, dx, dy)
    return mejor[1], mejor[2]
print("página entera: la tinta del film está a (dx, dy) =", desfase(A[y0 - 20:y1 + 20, x0 - 20:x1 + 20], B[y0 - 20:y1 + 20, x0 - 20:x1 + 20]), "px de captura (2 por px de pantalla)")
for nombre, (f0, f1) in {"textos de arriba": (0.0, 0.33), "opciones": (0.36, 0.62), "restricción": (0.62, 0.78), "firma": (0.85, 1.02)}.items():
    r0, r1 = int(y0 + f0 * H) - 20, int(y0 + f1 * H) + 20
    if (A[r0:r1] > .5).sum() < 50: continue
    print(f"  {nombre}: (dx, dy) =", desfase(A[r0:r1, x0 - 20:x1 + 20], B[r0:r1, x0 - 20:x1 + 20]))
im = Image.fromarray(np.dstack([np.clip(255 - A * 255, 0, 255), np.clip(255 - (A + B) * 127, 0, 255), np.clip(255 - B * 255, 0, 255)]).astype(np.uint8)[y0 - 20:y1 + 20, x0 - 20:x1 + 20]); im.save(os.path.join(D, f"../empalme{n}.png"))
