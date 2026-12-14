"""The card that is dealt onto the signed sheet (ending 5 of blender/finales.py): drawn exactly like the five info cards on the
table, with the function that drew them (platanus-poker-table/blender/gen_textures.py, info_card). Only that function and what it
needs are taken from that file; nothing of that project is run or written.
  python3 tools/carta_registrado.py → assets/poker/card_registrado.png (for the render) + web/carta_registrado.jpg (in the hand)
"""
import ast, json, os
from PIL import Image
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.expanduser("~/projects/platanus-poker-table/blender/gen_textures.py")
tree = ast.parse(open(SRC).read()); quiero = {"PXMM", "CW", "CH", "SS", "RED", "BLACK"}; cuerpo = []
for n in tree.body:
    if isinstance(n, (ast.Import, ast.ImportFrom, ast.FunctionDef)): cuerpo.append(n)
    elif isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id in quiero for t in n.targets): cuerpo.append(n)
    elif isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Tuple) and any(getattr(e, "id", "") in quiero for e in n.targets[0].elts): cuerpo.append(n)
ns = {}; exec(compile(ast.Module(body=cuerpo, type_ignores=[]), SRC, "exec"), ns)
ns["polys"] = json.load(open(os.path.join(ROOT, "assets", "poker", "logo.json")))["polys"]
F = os.path.join(ROOT, "assets", "fonts"); ns["LATO_R"], ns["LATO_B"], ns["LATO_K"] = (os.path.join(F, f"Lato-{w}.ttf") for w in ("Regular", "Bold", "Black"))
carta = ns["info_card"]({"rank": "A", "suit": "D", "big": "REGISTRADO", "small": "REVISAREMOS LAS\nPOSTULACIONES\nON A ROLLING BASIS\nREVISA TU CORREO"}, 9)
carta.save(os.path.join(ROOT, "assets", "poker", "card_registrado.png"))
carta.resize((716, 1000), Image.LANCZOS).convert("RGB").save(os.path.join(ROOT, "web", "carta_registrado.jpg"), quality=90)
print(carta.size)
