"""Draws an ending of the sign-up sheet without rendering it, and checks it. Reads what blender/finales.py --alambre wrote
(renders/_alambre/finN.npz: the paper's surface in every frame) and writes, next to it:
  finN_camara.jpg   every few frames as the picture's camera sees them: the printed side cream, the back of the paper blue
  finN_lado.jpg     the same frames from the left side of the page (the page's top to the left, up is up)
It prints what would be wrong in a render: paper that stretches, or that goes through the table, the clip or a glass.
  python3 tools/alambre.py N [--cada 3] [--solo 12 20 33]
"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
N = int(sys.argv[1]); d = os.path.join(ROOT, "renders", "_alambre"); z = np.load(os.path.join(d, f"fin{N}.npz"))
P, tri, Q, S, exq, exs, extri = z["P"], z["tri"], z["Q"], z["S"], z["exq"], z["exs"], z["extri"]; W, H = z["WH"]; n = len(Q)
cada = int(sys.argv[sys.argv.index("--cada") + 1]) if "--cada" in sys.argv else 3
cuadros = [int(x) for x in sys.argv[sys.argv.index("--solo") + 1:] if x.isdigit()] if "--solo" in sys.argv else list(range(0, n, cada))
if cuadros[-1] != n - 1 and "--solo" not in sys.argv: cuadros.append(n - 1)
LUZ = np.array([-0.35, -0.45, 0.82]); LUZ /= np.linalg.norm(LUZ)
def normales(q): a, b, c = q[tri[:, 0]], q[tri[:, 1]], q[tri[:, 2]]; nn = np.cross(b - a, c - a); return nn / np.maximum(1e-12, np.linalg.norm(nn, axis=1))[:, None]
ctx = np.split(np.arange(len(z["ctxq"])), np.cumsum(z["ctxn"])[:-1])
def hoja(dib, xy, prof, q, frente, ex_xy=None, ex_prof=None):
    """the paper's triangles, far ones first; frente: per triangle, whether the printed side faces the eye"""
    nn = normales(q); luz = 0.45 + 0.55 * np.abs(nn @ LUZ); cosas = [(prof[t].mean(), 0, i) for i, t in enumerate(tri)]
    if ex_xy is not None: cosas += [(ex_prof[t].mean(), 1, i) for i, t in enumerate(extri)]
    for _, que, i in sorted(cosas, reverse=True):
        if que: dib.polygon([tuple(ex_xy[v]) for v in extri[i]], fill=(120, 96, 72), outline=(70, 55, 40)); continue
        l = luz[i]; col = (int(236 * l), int(228 * l), int(205 * l)) if frente[i] else (int(150 * l), int(178 * l), int(225 * l))
        dib.polygon([tuple(xy[v]) for v in tri[i]], fill=col)
CW, CH = 480, 270; cols = min(6, len(cuadros)); filas = -(-len(cuadros) // cols)
def area(xy): a, b, c = xy[tri[:, 0]], xy[tri[:, 1]], xy[tri[:, 2]]; return (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
signo = np.sign(np.median(area(S[0][:, :2])))
cam = Image.new("RGB", (cols * CW, filas * CH), (38, 52, 30)); lado = Image.new("RGB", (cols * CW, filas * 200), (30, 30, 34))
for k, f in enumerate(cuadros):
    ox, oy = (k % cols) * CW, (k // cols) * CH; cel = Image.new("RGB", (CW, CH), (38, 52, 30)); dib = ImageDraw.Draw(cel)
    for ix in ctx: dib.line([tuple(p) for p in z["ctxs"][ix][:, :2] * (CW, CH)], fill=(95, 115, 80), width=1)
    xy = S[f][:, :2] * (CW, CH)
    hoja(dib, xy, S[f][:, 2], Q[f], np.sign(area(xy)) == signo, exs[f][:, :2] * (CW, CH) if len(extri) else None, exs[f][:, 2] if len(extri) else None)
    dib.text((6, 4), str(f), fill=(255, 236, 64)); cam.paste(cel, (ox, oy))
    # from the left side: the page's b across (top of the page at the left), height up; 520 px per metre
    cel = Image.new("RGB", (CW, 200), (30, 30, 34)); dib = ImageDraw.Draw(cel); E = 520; X = lambda q: np.column_stack([150 + q[:, 1] * E, 170 - q[:, 2] * E])
    dib.line([(0, 170), (CW, 170)], fill=(80, 80, 86))
    for c in z["cajas"]: dib.rectangle([150 + c[1] * E, 170 - c[5] * E, 150 + c[4] * E, 170 - c[2] * E], outline=(150, 150, 160))
    for a_, b_, r_, h_ in z["cil"]: dib.rectangle([150 + (b_ - r_) * E, 170 - h_ * E, 150 + (b_ + r_) * E, 170], outline=(90, 120, 150))
    q = Q[f]; nn = normales(q)
    hoja(dib, X(q), q[:, 0], q, nn[:, 0] * 0 + (nn[:, 2] > 0), X(exq[f]) if len(extri) else None, exq[f][:, 0] if len(extri) else None)
    dib.text((6, 4), str(f), fill=(255, 236, 64)); lado.paste(cel, ((k % cols) * CW, (k // cols) * 200))
cam.save(os.path.join(d, f"fin{N}_camara.jpg"), quality=88); lado.save(os.path.join(d, f"fin{N}_lado.jpg"), quality=88)
# ---- checks
ar = np.unique(np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1), axis=0)
l0 = np.linalg.norm(P[ar[:, 0]] - P[ar[:, 1]], axis=1); peor = (0, 0.0)
for f in range(n):
    e = np.abs(np.linalg.norm(Q[f][ar[:, 0]] - Q[f][ar[:, 1]], axis=1) - l0).max()
    if e > peor[1]: peor = (f, e)
print(f"fin{N}: {n} cuadros, {len(P)} vértices, {len(tri)} triángulos")
print(f"  el papel se estira como máximo {peor[1] * 1000:.2f} mm (cuadro {peor[0]})")
bajo = [(f, Q[f][:, 2].min()) for f in range(n)]; f, v = min(bajo, key=lambda t: t[1]); print(f"  punto más bajo: {v * 1000:.2f} mm (cuadro {f})")
alto = [(f, Q[f][:, 2].max()) for f in range(n)]; f, v = max(alto, key=lambda t: t[1]); print(f"  punto más alto: {v * 100:.1f} cm (cuadro {f})")
cen = lambda q: np.concatenate([q, q[tri].mean(axis=1)])
for nombre, dentro in [("el clip", lambda q: np.any([(q[:, 0] > c[0]) & (q[:, 0] < c[3]) & (q[:, 1] > c[1]) & (q[:, 1] < c[4]) & (q[:, 2] > max(c[2], 0.0016)) & (q[:, 2] < c[5]) for c in z["cajas"]], axis=0)),
                       ("un vaso o una botella", lambda q: np.any([((q[:, 0] - a_) ** 2 + (q[:, 1] - b_) ** 2 < r_ * r_) & (q[:, 2] < h_) for a_, b_, r_, h_ in z["cil"]], axis=0))]:
    malos = [(f, int(dentro(cen(Q[f])).sum())) for f in range(n)]; malos = [m for m in malos if m[1]]
    print(f"  atraviesa {nombre}: " + (", ".join(f"cuadro {f} ({k} puntos)" for f, k in malos[:12]) if malos else "no"))
fuera = [f for f in range(n) if not (((S[f][:, 0] > 0) & (S[f][:, 0] < 1) & (S[f][:, 1] > 0) & (S[f][:, 1] < 1)).any())]
print("  la hoja está fuera del cuadro desde:", fuera[0] if fuera else "nunca")
