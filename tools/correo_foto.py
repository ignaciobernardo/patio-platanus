"""The picture at the top of an email: a crop of one of the page's stills, 1200 x 630 (shown at 600 x 315), with its bottom quarter
faded into the email's black so the text below grows out of it.
  python3 tools/correo_foto.py aprobado   → deploy-poker/site/correo/aprobado/cartas.jpg (the five cards on the table, from web/mesa.jpg)"""
import sys, os, json
import numpy as np
from PIL import Image
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")); FONDO = (5, 5, 4)
FOTOS = {"aprobado": ("web/mesa.jpg", "deploy-poker/site/correo/aprobado/cartas.jpg", "web/info_cards.json")}
origen, destino, cartas = FOTOS[sys.argv[1]]
im = Image.open(os.path.join(ROOT, origen)).convert("RGB"); W, H = im.size
pts = np.array([p for c in json.load(open(os.path.join(ROOT, cartas))) for p in c["poly"]]) * (W, H)   # where the cards lie in the still
x0, y0, x1, y1 = pts[:, 0].min(), pts[:, 1].min(), pts[:, 0].max(), pts[:, 1].max(); cx = (x0 + x1) / 2
ancho = min(W, (x1 - x0) * 1.2); alto = ancho * 630 / 1200                       # the row of cards with a little air at the sides…
arriba = min(H - alto, y1 + (y1 - y0) * 0.62 - alto)                              # …low in the frame: bottles and chips above, felt to fade below
caja = [round(max(0, min(W - ancho, cx - ancho / 2))), round(max(0, arriba))]; caja += [round(caja[0] + ancho), round(caja[1] + alto)]
a = np.asarray(im.crop(caja).resize((1200, 630), Image.LANCZOS), np.float32)
t = np.clip((np.linspace(0, 1, 630) - 0.74) / 0.26, 0, 1); t = (t * t * (3 - 2 * t))[:, None, None] ** 1.5
out = Image.fromarray(np.clip(a * (1 - t) + np.array(FONDO, np.float32) * t, 0, 255).astype(np.uint8))
os.makedirs(os.path.dirname(os.path.join(ROOT, destino)), exist_ok=True); out.save(os.path.join(ROOT, destino), quality=84, optimize=True, progressive=True)
print(destino, out.size, os.path.getsize(os.path.join(ROOT, destino)) // 1024, "KB · recorte", caja)
