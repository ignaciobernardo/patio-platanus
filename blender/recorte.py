"""Renders again only the rectangle around one card of a table still, with the same scene and settings, after a card's texture changed.
  Blender -b --factory-startup --python blender/recorte.py -- <the still's own patio.py arguments> --carta info3 --name <name>
  → renders/recorte/<name>.png (the rectangle, as patio.py writes its PNGs) and renders/recorte/<name>.json (where it goes in the still)
tools/recorte.py lays it over the still: only the pixels that changed are taken."""
import sys, os, json
_mine = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
_here = os.path.dirname(os.path.abspath(__file__))
sys.argv = [*sys.argv[:sys.argv.index("--") + 1], *_mine, "--norender"]
exec(compile(open(os.path.join(_here, "patio.py")).read(), os.path.join(_here, "patio.py"), "exec"))
from bpy_extras.object_utils import world_to_camera_view
CARTA = arg("--carta", "info3"); ob = next(o for f, o in board_cards if f == CARTA)
bpy.context.view_layer.update()
pts = [world_to_camera_view(scene, cam, ob.matrix_world @ Vector((x, y, 0.0))) for x in (-0.0315, 0.0315) for y in (-0.044, 0.044)]
W, H = scene.render.resolution_x, scene.render.resolution_y; m = 0.03 * max(W, H)            # room for the blur and the edge of the denoiser
x0, x1 = max(0, int(min(p.x for p in pts) * W - m)) // 2 * 2, min(W, int(max(p.x for p in pts) * W + m + 2) // 2 * 2)
y0, y1 = max(0, int((1 - max(p.y for p in pts)) * H - m)) // 2 * 2, min(H, int((1 - min(p.y for p in pts)) * H + m + 2) // 2 * 2)
r = scene.render; r.use_border = True; r.use_crop_to_border = True
r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0 / W, x1 / W, 1 - y1 / H, 1 - y0 / H
d = os.path.join(ROOT, "renders", "recorte"); os.makedirs(d, exist_ok=True)
r.filepath = os.path.join(d, NAME + ".exr"); bpy.ops.render.render(write_still=True)
r.image_settings.file_format = "PNG"; r.image_settings.color_depth = "8"
bpy.data.images["Render Result"].save_render(os.path.join(d, NAME + ".png"))
json.dump({"caja": [x0, y0, x1, y1], "res": [W, H]}, open(os.path.join(d, NAME + ".json"), "w"))
print("RECORTE", NAME, x0, y0, x1, y1, flush=True)
