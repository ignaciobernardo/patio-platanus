"""One of the event's info cards on the table, drawn exactly like the others with the function that drew them
(platanus-poker-table/blender/gen_textures.py, info_card), from the spec in that project's blender/event.json with any field replaced.
Only that function and what it needs are taken from that file; nothing of that project is run or written.
  python3 tools/carta_info.py 3 --small "RECOMPRA DE $25.000" [--salida otra.png]   → assets/poker/card_info3.png and web/carta3.jpg
  python3 tools/carta_info.py 3 --prueba                                           → draws it as the spec says, and compares with the current file
  python3 tools/carta_info.py 6 --rank 3 --suit D --big "TODO EL\nPOZO" --small "…"   → a card that event.json does not have: every field given
"""
import ast, json, os, sys
import numpy as np
from PIL import Image
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.expanduser("~/projects/platanus-poker-table/blender/gen_textures.py"); EV = os.path.expanduser("~/projects/platanus-poker-table/blender/event.json")
tree = ast.parse(open(SRC).read()); quiero = {"PXMM", "CW", "CH", "SS", "RED", "BLACK"}; cuerpo = []
for n in tree.body:
    if isinstance(n, (ast.Import, ast.ImportFrom, ast.FunctionDef)): cuerpo.append(n)
    elif isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id in quiero for t in n.targets): cuerpo.append(n)
    elif isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Tuple) and any(getattr(e, "id", "") in quiero for e in n.targets[0].elts): cuerpo.append(n)
ns = {}; exec(compile(ast.Module(body=cuerpo, type_ignores=[]), SRC, "exec"), ns)
ns["polys"] = json.load(open(os.path.join(ROOT, "assets", "poker", "logo.json")))["polys"]
F = os.path.join(ROOT, "assets", "fonts"); ns["LATO_R"], ns["LATO_B"], ns["LATO_K"] = (os.path.join(F, f"Lato-{w}.ttf") for w in ("Regular", "Bold", "Black"))
arg = sys.argv[1:]; i = int(arg[0]); CARTAS = json.load(open(EV))["cards"]; spec = dict(CARTAS[i]) if i < len(CARTAS) else {}
for k in ("rank", "suit", "big", "small"):
    if "--" + k in arg: spec[k] = arg[arg.index("--" + k) + 1].replace("\\n", "\n")
assert all(k in spec for k in ("rank", "suit", "big", "small")), "a new card needs --rank, --suit, --big and --small"
carta = ns["info_card"](spec, i).convert("RGB"); actual = os.path.join(ROOT, "assets", "poker", f"card_info{i}.png")
if "--prueba" in arg:
    a, b = np.asarray(carta, np.int16), np.asarray(Image.open(actual).convert("RGB"), np.int16)
    print("tamaños", carta.size, Image.open(actual).size, "· diferencia media", round(float(np.abs(a - b).mean()), 3), "· máxima", int(np.abs(a - b).max())); sys.exit(0)
salida = os.path.join(ROOT, arg[arg.index("--salida") + 1]) if "--salida" in arg else actual
carta.save(salida); print(salida, carta.size, spec)
web = os.path.join(ROOT, "web", f"carta{i}.jpg")
molde = web if os.path.exists(web) else os.path.join(ROOT, "web", "carta1.jpg")   # a new card takes the size of the others
if salida == actual: carta.resize(Image.open(molde).size, Image.LANCZOS).save(web, quality=90); print(web, Image.open(web).size)
