"""The test sheet of the endings of the sign-up sheet: the key frames rendered by blender/finales.py --prueba, side by side.
  python3 tools/hoja_prueba.py [1 2 3 4 5] [--de renders/pod] → renders/hoja_prueba_finN.jpg (one row of frames per ending) and
  renders/hoja_prueba.jpg (all of them). Each cell is the whole picture, with the frame number in its corner.
"""
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
de = sys.argv[sys.argv.index("--de") + 1] if "--de" in sys.argv else "renders"
fines = [int(a) for a in sys.argv[1:] if a.isdigit()] or [1, 2, 3, 4, 5]
NOMBRE = {1: "1 · se dobla en tres y se la llevan", 2: "2 · avión de papel", 3: "3 · se la llevan por la esquina", 4: "4 · timbre", 5: "5 · le reparten una carta"}
try: fu = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 22); fg = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 30)
except Exception: fu = fg = ImageFont.load_default()
CW = 640; filas = []
for n in fines:
    fs = sorted(glob.glob(os.path.join(ROOT, de, f"fin{n}_prueba", "*.png")))
    if not fs: print("sin cuadros para", n); continue
    ims = [Image.open(f).convert("RGB") for f in fs]; ch = round(CW * ims[0].height / ims[0].width); cols = 4 if len(ims) <= 8 else 5; rows = -(-len(ims) // cols)
    sh = Image.new("RGB", (cols * CW + (cols - 1) * 6, 50 + rows * ch + (rows - 1) * 6), (16, 16, 16)); d = ImageDraw.Draw(sh); d.text((8, 9), NOMBRE[n], fill=(255, 236, 64), font=fg)
    for k, (f, im) in enumerate(zip(fs, ims)):
        x, y = (k % cols) * (CW + 6), 50 + (k // cols) * (ch + 6); sh.paste(im.resize((CW, ch), Image.LANCZOS), (x, y))
        t = str(int(os.path.basename(f)[:5]) // 10); d.rectangle([x, y, x + 16 + 13 * len(t), y + 32], fill=(0, 0, 0)); d.text((x + 8, y + 4), t, fill=(255, 255, 255), font=fu)
    p = os.path.join(ROOT, "renders", f"hoja_prueba_fin{n}.jpg"); sh.save(p, quality=90); filas.append(sh); print(p, sh.size)
if len(filas) > 1:
    w = max(s.width for s in filas); todo = Image.new("RGB", (w, sum(s.height for s in filas) + 24 * (len(filas) - 1)), (16, 16, 16)); y = 0
    for s in filas: todo.paste(s, (0, y)); y += s.height + 24
    todo.save(os.path.join(ROOT, "renders", "hoja_prueba.jpg"), quality=88); print("renders/hoja_prueba.jpg", todo.size)
