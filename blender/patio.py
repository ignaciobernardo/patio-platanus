import shutil
"""The Platanus patio at night, for Cycles.
  Blender -b --factory-startup --python blender/patio.py -- [--mode preview|final] [--res W H] [--samples N] [--save] [--name plate]

Blender axes: x right, y away from the camera, z up (metres). The camera stands at the near end and
looks down the patio; the crooked neon sign on the back beam is the key light.
Writes renders/<name>.exr (scene linear) + renders/<name>.png (quick look); --save also writes the .blend.
"""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default, n=1, cast=str):
    if name not in argv: return default
    i = argv.index(name)
    v = [cast(x) for x in argv[i + 1:i + 1 + n]]
    return v[0] if n == 1 else v
MODE = arg("--mode", "preview")
RES = arg("--res", [1280, 720] if MODE == "preview" else [2560, 1440], 2, int)
SAMPLES = arg("--samples", 96 if MODE == "preview" else 768, 1, int)
FILM_KEY = arg("--film", "")
SHOT = {"1_cartel": "cartel", "2_patio": "wide", "3_cowork": "cowork", "4_mesa": "mesa", "5_detalle": "mesa", "6_hoja": "hoja"}.get(FILM_KEY) or arg("--shot", "wide")
NAME = arg("--name", ("preview_" if MODE == "preview" else "") + SHOT)
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
A = lambda *p: os.path.join(ROOT, "assets", *p)
rnd = random.Random(26)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection
def link(ob, parent=None):
    col.objects.link(ob)
    if parent: ob.parent = parent
    return ob

# ---------------------------------------------------------------------------------------- materials
def new_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    return m, m.node_tree, m.node_tree.nodes["Principled BSDF"]
def img(nt, path, cs="sRGB"):
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(path, check_existing=True)
    n.image.colorspace_settings.name = cs
    return n
def pbr(name, tex, size=1.0, tint=(1, 1, 1), rough=(0.0, 1.0), bump=1.0, folder="tex", coat=0.0):
    """tiling PBR set, box-projected in object space: `size` metres per repeat"""
    m, nt, p = new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / size,) * 3
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    maps = {}
    for key, cs in (("diff", "sRGB"), ("rough", "Non-Color"), ("nor", "Non-Color")):
        n = img(nt, A(folder, f"{tex}_{key}_2k.jpg"), cs); n.projection = "BOX"; n.projection_blend = 0.2
        nt.links.new(mp.outputs["Vector"], n.inputs["Vector"]); maps[key] = n
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1.0
    nt.links.new(maps["diff"].outputs["Color"], mix.inputs["A"]); mix.inputs["B"].default_value = (*tint, 1)
    nt.links.new(mix.outputs["Result"], p.inputs["Base Color"])
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = rough[0]; mr.inputs["To Max"].default_value = rough[1]
    nt.links.new(maps["rough"].outputs["Color"], mr.inputs["Value"]); nt.links.new(mr.outputs["Result"], p.inputs["Roughness"])
    nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = bump
    nt.links.new(maps["nor"].outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    p.inputs["Coat Weight"].default_value = coat
    return m
def flat(name, color, rough=0.5, metal=0.0, coat=0.0):
    m, nt, p = new_mat(name)
    p.inputs["Base Color"].default_value = (*color, 1); p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal; p.inputs["Coat Weight"].default_value = coat
    return m
def emit(name, color, strength):
    m, nt, p = new_mat(name)
    p.inputs["Base Color"].default_value = (0, 0, 0, 1)
    p.inputs["Emission Color"].default_value = (*color, 1); p.inputs["Emission Strength"].default_value = strength
    return m
def glass(name, ior=1.5, rough=0.0, tint=(1, 1, 1)):
    """window glass: reflects and refracts for the camera, lets light and shadows straight through"""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); g = nt.nodes.new("ShaderNodeBsdfGlass"); t = nt.nodes.new("ShaderNodeBsdfTransparent")
    g.inputs["IOR"].default_value = ior; g.inputs["Roughness"].default_value = rough; g.inputs["Color"].default_value = (*tint, 1)
    lp = nt.nodes.new("ShaderNodeLightPath"); mx = nt.nodes.new("ShaderNodeMixShader"); add = nt.nodes.new("ShaderNodeMath"); add.operation = "MAXIMUM"
    nt.links.new(lp.outputs["Is Shadow Ray"], add.inputs[0]); nt.links.new(lp.outputs["Is Diffuse Ray"], add.inputs[1])
    nt.links.new(add.outputs[0], mx.inputs["Fac"]); nt.links.new(g.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    return m
def image_mat(name, path, w, h, rough=0.45, back=None):
    """an image laid flat on the object's local xy (w x h metres, centred); optional second image on the underside"""
    m, nt, p = new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / w, 1 / h, 1); mp.inputs["Location"].default_value = (0.5, 0.5, 0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    a = img(nt, path); a.extension = "EXTEND"; nt.links.new(mp.outputs["Vector"], a.inputs["Vector"])
    if back:
        b = img(nt, back); b.extension = "EXTEND"; nt.links.new(mp.outputs["Vector"], b.inputs["Vector"])
        geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); gt = nt.nodes.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = 0.0
        nt.links.new(tc.outputs["Normal"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], gt.inputs[0])
        mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
        nt.links.new(gt.outputs[0], mix.inputs["Factor"]); nt.links.new(b.outputs["Color"], mix.inputs["A"]); nt.links.new(a.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], p.inputs["Base Color"])
    else:
        nt.links.new(a.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = rough
    return m

M = {
    "concrete": pbr("concrete", "concrete_wall_008", 2.4, rough=(0.55, 1.0)),
    "floor": pbr("floor", "concrete_tiles_02", 1.6, tint=(0.72, 0.72, 0.72), rough=(0.18, 0.62), bump=1.2),
    "wood": pbr("wood", "rough_wood", 1.1, tint=(0.5, 0.4, 0.32), rough=(0.5, 0.95), bump=1.4),
    "plaster": pbr("plaster", "white_plaster_02", 2.0, rough=(0.6, 1.0), bump=0.6),
    "office_floor": pbr("office_floor", "concrete_floor_worn_001", 3.0, tint=(0.9, 0.9, 0.9), rough=(0.25, 0.6)),
    "walnut": pbr("walnut", "american_walnut_veneer", 0.9, tint=(0.75, 0.62, 0.5), rough=(0.18, 0.4), folder="poker", coat=0.6),
    "leather": pbr("leather", "fabric_leather_02", 0.35, tint=(0.07, 0.065, 0.06), rough=(0.3, 0.6), bump=1.5, folder="poker"),
    "white_paint": flat("white_paint", (0.78, 0.77, 0.74), 0.55),
    "alu": flat("alu", (0.16, 0.16, 0.17), 0.35, metal=1.0),
    "black_metal": flat("black_metal", (0.02, 0.02, 0.022), 0.4, metal=1.0),
    "chrome": flat("chrome", (0.8, 0.8, 0.8), 0.12, metal=1.0),
    "black_plastic": flat("black_plastic", (0.012, 0.012, 0.014), 0.35),
    "soil": flat("soil", (0.03, 0.022, 0.015), 1.0),
    "rubber": flat("rubber", (0.01, 0.01, 0.01), 0.7),
    "window": glass("window", 1.5),
    "acrylic": glass("acrylic", 1.49, 0.02),
}
# felt: woven cloth, fine fibre bump
m, nt, p = new_mat("felt"); M["felt"] = m
p.inputs["Base Color"].default_value = (0.012, 0.16, 0.06, 1); p.inputs["Roughness"].default_value = 0.95; p.inputs["Sheen Weight"].default_value = 0.5
nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 2200; nz.inputs["Detail"].default_value = 2
bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.25; bp.inputs["Distance"].default_value = 0.0005
nt.links.new(nz.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], p.inputs["Normal"])
# sail: linen that lets some light through
m = pbr("sail", "rough_linen", 0.5, tint=(0.62, 0.55, 0.44), rough=(0.8, 1.0), bump=1.0); M["sail"] = m
p = m.node_tree.nodes["Principled BSDF"]; p.inputs["Transmission Weight"].default_value = 0.0; p.inputs["Subsurface Weight"].default_value = 0.0
tr = m.node_tree.nodes.new("ShaderNodeBsdfTranslucent"); tr.inputs["Color"].default_value = (0.55, 0.46, 0.33, 1)
mx = m.node_tree.nodes.new("ShaderNodeMixShader"); mx.inputs["Fac"].default_value = 0.3
out = m.node_tree.nodes["Material Output"]
m.node_tree.links.new(p.outputs[0], mx.inputs[1]); m.node_tree.links.new(tr.outputs[0], mx.inputs[2]); m.node_tree.links.new(mx.outputs[0], out.inputs["Surface"])

# ----------------------------------------------------------------------------------------- geometry
def mesh_obj(name, bm, mats, smooth=False, parent=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for mt in mats: me.materials.append(mt)
    if smooth:
        for poly in me.polygons: poly.use_smooth = True
    return link(bpy.data.objects.new(name, me), parent)
def box(name, c, s, mat, bevel=0.004, parent=None, rz=0.0):
    """box centred at c with full size s; small bevel so every edge catches a highlight"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
    if bevel > 0 and min(s) > bevel * 3: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect="EDGES")
    ob = mesh_obj(name, bm, [mat], parent=parent); ob.location = c; ob.rotation_euler.z = rz
    return ob
def cyl(name, c, r, h, mat, segs=32, parent=None, bevel=0.0, r2=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if bevel > 0: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6], offset=bevel, segments=2, affect="EDGES")
    ob = mesh_obj(name, bm, [mat], smooth=True, parent=parent); ob.location = c
    for mod in (ob.modifiers.new("n", "WEIGHTED_NORMAL"),): mod.keep_sharp = True
    return ob
def stadium(L, R, n=48):
    pts = []
    for i in range(n + 1): a = -math.pi / 2 + math.pi * i / n; pts.append((L + R * math.cos(a), R * math.sin(a)))
    for i in range(n + 1): a = math.pi / 2 + math.pi * i / n; pts.append((-L + R * math.cos(a), R * math.sin(a)))
    return pts
def stadium_slab(name, L, R, z0, z1, mat, parent=None, inner=None, bevel=0.003):
    """solid stadium between z0 and z1; with `inner` (L, R) it becomes a ring"""
    bm = bmesh.new(); outer = stadium(L, R)
    lo = [bm.verts.new((x, y, z0)) for x, y in outer]; hi = [bm.verts.new((x, y, z1)) for x, y in outer]; n = len(outer)
    for i in range(n): bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    if inner:
        ip = stadium(*inner); ilo = [bm.verts.new((x, y, z0)) for x, y in ip]; ihi = [bm.verts.new((x, y, z1)) for x, y in ip]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((ilo[j], ilo[i], ihi[i], ihi[j])); bm.faces.new((hi[i], hi[j], ihi[j], ihi[i])); bm.faces.new((lo[j], lo[i], ilo[i], ilo[j]))
    else:
        bm.faces.new(hi); bm.faces.new(reversed(lo))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = mesh_obj(name, bm, [mat], smooth=True, parent=parent)
    if bevel:
        b = ob.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 3; b.limit_method = "ANGLE"; b.angle_limit = math.radians(50)
    ob.modifiers.new("n", "WEIGHTED_NORMAL")
    return ob
def tube(name, pts, radius, mat, cyclic=False, parent=None, res=6):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = radius; cu.bevel_resolution = res
    sp = cu.splines.new("NURBS" if len(pts) > 3 and not cyclic else "POLY"); sp.points.add(len(pts) - 1)
    for q, pt in zip(sp.points, pts): q.co = (*pt, 1)
    sp.use_cyclic_u = cyclic
    if sp.type == "NURBS": sp.use_endpoint_u = True; sp.order_u = 4
    cu.materials.append(mat)
    return link(bpy.data.objects.new(name, cu), parent)

# ------------------------------------------------------------------------------------------- assets
lib = {}
def asset(mid, variant=None):
    """import a Poly Haven model once, joined into one mesh with its base on the ground at the origin"""
    key = (mid, variant)
    if key in lib: return lib[key]
    if (mid, "_all") not in lib:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=A("models", mid, f"{mid}.gltf"))
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == "MESH"]
        for o in meshes:
            mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix()
        for o in new:
            if o.type != "MESH": bpy.data.objects.remove(o)
        lib[(mid, "_all")] = meshes
    meshes = lib[(mid, "_all")]
    if isinstance(variant, int): pick = [sorted(meshes, key=lambda o: o.name)[variant % len(meshes)]]
    else: pick = [o for o in meshes if variant is None or o.name.split(".")[0].endswith("_" + variant)]
    bm = bmesh.new(); mats = []
    for o in pick:
        off = len(mats)
        for mt in o.data.materials: mats.append(mt)
        tmp = bmesh.new(); tmp.from_mesh(o.data)
        for f in tmp.faces: f.material_index += off
        me = bpy.data.meshes.new("tmp"); tmp.to_mesh(me); tmp.free(); bm.from_mesh(me); bpy.data.meshes.remove(me)
    # bm.from_mesh appends geometry but keeps material indices as written
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    cx, cy, z0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
    if any(w in mid for w in ("pachira", "plant", "shrub", "fern", "tree")):      # stand a plant on its stem, not on the middle of its crown
        zcut = z0 + 0.03 * (max(zs) - z0); base = [v.co for v in bm.verts if v.co.z < zcut]
        cx, cy = sum(c.x for c in base) / len(base), sum(c.y for c in base) / len(base)
    for v in bm.verts: v.co -= Vector((cx, cy, z0))
    me = bpy.data.meshes.new(f"{mid}_{variant or 'all'}"); bm.to_mesh(me); bm.free()
    for mt in mats: me.materials.append(mt)
    for poly in me.polygons: poly.use_smooth = True
    me["height"] = max(zs) - z0; me["width"] = max(max(xs) - min(xs), max(ys) - min(ys))
    lib[key] = me
    return me
def hide_sources():
    for k, v in lib.items():
        if k[1] == "_all":
            for o in v: bpy.data.objects.remove(o)
def place(mid, loc, rz=0.0, height=None, scale=1.0, variant=None, parent=None, squash=None, shadow=True, maxw=None):
    me = asset(mid, variant)
    ob = link(bpy.data.objects.new(me.name, me), parent)
    s = (height / me["height"]) if height else scale
    if maxw: s = min(s, maxw / me["width"])
    ob.scale = (s, s, s) if not squash else (s * squash[0], s * squash[1], s * squash[2])
    ob.location = loc; ob.rotation_euler.z = rz
    ob.visible_shadow = shadow
    return ob

# ------------------------------------------------------------------------------------------- patio
W, Y0, Y1, H = 3.0, -10.0, 8.0, 2.75          # half width, behind the camera, back wall, glazing height
LEN = Y1 - Y0; YC = (Y0 + Y1) / 2

box("floor", (0, YC, -0.1), (2 * W + 0.6, LEN, 0.2), M["floor"], bevel=0)
box("soil", (-W - 4, YC, -0.12), (8, LEN, 0.2), M["soil"], bevel=0)
box("back_wall", (1.5, Y1 + 0.15, 2.4), (22, 0.3, 4.8), M["concrete"], bevel=0)
box("beam_back", (0, Y1 - 0.2, 2.95), (2 * W + 0.7, 0.4, 0.9), M["concrete"], bevel=0.012)       # carries the sign
box("garden_wall", (-W - 4.2, YC, 5.0), (0.3, LEN, 10.0), M["concrete"], bevel=0)
box("near_wall", (0, Y0 - 0.15, 2.4), (30, 0.3, 4.8), M["concrete"], bevel=0)

# left: painted columns with a beam on top
for y in (-9.6, -6.1, -2.6, 0.9, 4.4, 7.85):
    box("column", (-W - 0.05, y, 1.5), (0.24, 0.24, 3.0), M["white_paint"], bevel=0.008)
box("beam_left", (-W - 0.05, YC, 3.14), (0.3, LEN, 0.28), M["white_paint"], bevel=0.01)

# right: aluminium glazing of the cowork, concrete fascia above it
for i in range(9):
    y = Y1 - 0.04 - i * 2.25
    box("mullion", (W, y, H / 2), (0.05, 0.09, H), M["alu"], bevel=0.003)
    if i < 8: box("glass", (W, y - 1.125, H / 2 + 0.03), (0.012, 2.16, H - 0.1), M["window"], bevel=0)
for z in (0.035, H + 0.03): box("rail", (W, YC, z), (0.07, LEN, 0.07), M["alu"], bevel=0.003)
box("fascia", (W + 0.22, YC, H + 0.55), (0.5, LEN, 0.95), M["concrete"], bevel=0.012)

# cowork: plastered room, rows of desks, most lights off
box("office_floor", (W + 3.2, YC, -0.1), (6.3, LEN, 0.2), M["office_floor"], bevel=0)
box("office_wall", (W + 6.3, YC, 1.5), (0.1, LEN, 3.2), M["plaster"], bevel=0)
box("office_ceiling", (W + 3.2, YC, H + 0.15), (6.3, LEN, 0.1), M["plaster"], bevel=0)
m_screen_off = flat("screen_off", (0.005, 0.005, 0.006), 0.08)
m_screen_on = emit("screen_on", (0.4, 0.62, 1.0), 9.0)
def monitor(loc, rz, on=False):
    e = link(bpy.data.objects.new("monitor", None)); e.location = loc; e.rotation_euler.z = rz
    box("m_body", (0, 0, 0.3), (0.62, 0.03, 0.37), M["black_plastic"], bevel=0.004, parent=e)
    box("m_screen", (0, -0.016, 0.3), (0.59, 0.002, 0.34), m_screen_on if on else m_screen_off, bevel=0, parent=e)
    box("m_neck", (0, 0.03, 0.12), (0.05, 0.03, 0.24), M["alu"], bevel=0.004, parent=e)
    box("m_foot", (0, 0.03, 0.006), (0.24, 0.18, 0.012), M["alu"], bevel=0.004, parent=e)
# The cowork as in the user's photos: long white benches with people facing each other, black monitors back to back down
# the middle, black mesh task chairs on castors, warm LED lines along the ceiling. At night most of it is dark.
y = Y1 - 1.5
for row in range(2):                                           # (keeps the scene's random sequence where it was before this room was rebuilt)
    y = Y1 - 1.5
    while y > Y0 + 1.5:
        for _ in range(6): rnd.uniform(0, 1)
        if rnd.random() < 0.5: rnd.choice((-0.5, 0.5)); rnd.uniform(0, 6.28)
        y -= 1.9
crnd = random.Random(7)
m_white = flat("bench_white", (0.82, 0.81, 0.78), 0.42); m_leg = flat("bench_leg", (0.7, 0.7, 0.69), 0.4, metal=0.6)
m_mesh = flat("chair_mesh", (0.02, 0.02, 0.022), 0.75); m_seat = flat("chair_seat", (0.03, 0.03, 0.033), 0.9)
DESK_H = 0.74
def task_chair(x, y, rz):
    e = link(bpy.data.objects.new("task_chair", None)); e.location = (x, y, 0); e.rotation_euler.z = rz   # faces +y before turning
    for k in range(5):
        an = 2 * math.pi * k / 5 + 0.3
        box("c_spoke", (0.15 * math.cos(an), 0.15 * math.sin(an), 0.075), (0.3, 0.035, 0.03), M["black_plastic"], bevel=0.004, parent=e, rz=an)
        cyl("c_wheel", (0.29 * math.cos(an), 0.29 * math.sin(an), 0.03), 0.028, 0.04, M["black_plastic"], segs=12, parent=e).rotation_euler = (math.pi / 2, 0, an)
    cyl("c_column", (0, 0, 0.26), 0.022, 0.36, M["alu"], segs=12, parent=e)
    box("c_seat", (0, 0.0, 0.47), (0.47, 0.46, 0.06), m_seat, bevel=0.02, parent=e)
    back = box("c_back", (0, -0.24, 0.8), (0.44, 0.03, 0.5), m_mesh, bevel=0.012, parent=e); back.rotation_euler.x = -0.14
    box("c_spine", (0, -0.25, 0.56), (0.06, 0.03, 0.22), M["black_plastic"], bevel=0.004, parent=e)
    for sx in (-0.27, 0.27):
        box("c_arm_post", (sx, -0.04, 0.58), (0.03, 0.04, 0.2), M["black_plastic"], bevel=0.004, parent=e)
        box("c_arm", (sx, 0.0, 0.69), (0.05, 0.24, 0.025), M["black_plastic"], bevel=0.008, parent=e)
def slab_laptop(x, y, rz, open_=True):
    e = link(bpy.data.objects.new("laptop", None)); e.location = (x, y, DESK_H); e.rotation_euler.z = rz
    box("l_base", (0, 0, 0.007), (0.31, 0.215, 0.014), M["alu"], bevel=0.004, parent=e)
    if open_:
        lid = box("l_lid", (0, 0.125, 0.105), (0.31, 0.008, 0.2), M["alu"], bevel=0.003, parent=e); lid.rotation_euler.x = -0.28
        scr = box("l_screen", (0, 0.119, 0.105), (0.29, 0.002, 0.18), m_screen_off, bevel=0, parent=e); scr.rotation_euler.x = -0.28
    else: box("l_lid", (0, 0, 0.018), (0.31, 0.215, 0.008), M["alu"], bevel=0.003, parent=e)
BENCH = 3.4                                                    # one bench: 3.4 m long, 1.5 m deep, three seats a side
for row, dx in enumerate((W + 1.75, W + 4.6)):
    y = Y1 - 2.4; k = 0
    while y - BENCH / 2 > Y0 + 0.6:
        box("bench_top", (dx, y, DESK_H - 0.015), (1.5, BENCH, 0.03), m_white, bevel=0.004)
        for sx in (-0.68, 0.68):
            for sy in (-BENCH / 2 + 0.08, BENCH / 2 - 0.08): box("bench_leg", (dx + sx, y + sy, (DESK_H - 0.03) / 2), (0.05, 0.05, DESK_H - 0.03), m_leg, bevel=0.004)
        box("bench_rail", (dx, y, DESK_H - 0.07), (0.04, BENCH - 0.2, 0.06), m_leg, bevel=0.004)
        for j in range(3):
            sy = y + (j - 1) * 1.1
            for side in (-1, 1):                               # side -1 sits towards the patio's glazing
                if crnd.random() < 0.82: monitor((dx + side * 0.2, sy + crnd.uniform(-0.12, 0.12), DESK_H), -side * math.pi / 2 + crnd.uniform(-0.1, 0.1), on=(row == 0 and side == 1 and (k, j) in ((0, 1), (2, 0), (3, 2))) or (row == 1 and (k, j, side) == (1, 1, -1)))
                pushed = crnd.random() < 0.55
                task_chair(dx + side * (0.92 if pushed else crnd.uniform(1.05, 1.35)), sy + crnd.uniform(-0.18, 0.18), (-math.pi / 2 if side == 1 else math.pi / 2) + crnd.uniform(-0.2, 0.2) * (1 if pushed else 4))
                if crnd.random() < 0.3: slab_laptop(dx + side * 0.5, sy + crnd.uniform(-0.3, 0.3), (math.pi / 2 if side == 1 else -math.pi / 2) + crnd.uniform(-0.3, 0.3), open_=crnd.random() < 0.6)
        y -= BENCH + 0.9; k += 1
# warm LED lines: a recessed channel along each wall-ceiling corner and one down the middle. The camera sees them glowing softly,
# and only the far one is left on enough to light the room, so the patio stays lit by the sign.
m_led_dim = emit("led_dim", (1.0, 0.72, 0.42), 0.6); m_led_on = emit("led_on", (1.0, 0.72, 0.42), 14.0)
for dx in (W + 0.5, W + 3.2, W + 6.1):
    box("led_channel", (dx, YC, H + 0.085), (0.06, LEN - 0.6, 0.03), M["alu"], bevel=0)
    box("led_line", (dx, YC, H + 0.068), (0.035, LEN - 0.7, 0.006), m_led_dim, bevel=0)
box("led_on", (W + 6.1, Y1 - 4.0, H + 0.062), (0.035, 6.0, 0.006), m_led_on, bevel=0)

# pergola: timber joists across the patio, purlins over them, dry branches tangled on top
JZ = 3.36
for i, y in enumerate([Y1 - 0.9 - 1.15 * k for k in range(11)]):
    box("joist", (0.05, y, JZ), (2 * W + 0.9, 0.075, 0.16), M["wood"], bevel=0.004, rz=rnd.uniform(-0.006, 0.006))
for x in (-2.1, -0.7, 0.75, 2.2):
    box("purlin", (x, Y1 - 6.7, JZ + 0.115), (0.055, 12.2, 0.07), M["wood"], bevel=0.003, rz=rnd.uniform(-0.004, 0.004))
for i in range(46):
    v = rnd.choice("abc")
    ob = place("dry_branches_medium_01", (rnd.uniform(-W, W), rnd.uniform(Y1 - 12.5, Y1 - 0.6), JZ + 0.16 + rnd.uniform(0, 0.12)), rnd.uniform(0, 6.28), scale=rnd.uniform(2.2, 4.2), variant=v)
    ob.rotation_euler.x = rnd.uniform(-0.25, 0.25); ob.rotation_euler.y = rnd.uniform(-0.25, 0.25)

# two linen sails slung under the joists
def sail(name, corners, sag, seed):
    r = random.Random(seed); n = 28; bm = bmesh.new(); grid = []
    a, b, c, d = [Vector(q) for q in corners]
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u, v = i / n, j / n
            pt = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
            belly = 16 * u * (1 - u) * v * (1 - v)
            pt.z -= sag * belly + 0.035 * math.sin(u * 9 + seed) * math.sin(v * 7 + seed * 2) * belly + 0.02 * math.sin(u * 23 + v * 17) * belly
            row.append(bm.verts.new(pt))
        grid.append(row)
    for j in range(n):
        for i in range(n): bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    ob = mesh_obj(name, bm, [M["sail"]], smooth=True)
    ob.modifiers.new("sub", "SUBSURF").levels = 1
    return ob
sail("sail_a", [(-2.9, 0.4, 3.28), (2.2, 1.0, 3.3), (2.9, 5.9, 3.3), (-2.4, 5.3, 3.3)], 0.26, 1)
sail("sail_b", [(-2.6, -6.2, 3.24), (2.9, -5.4, 3.2), (2.4, -0.6, 3.25), (-2.9, -1.2, 3.2)], 0.4, 2)

# string lights: sagging cable runs with warm filament bulbs
m_filament = emit("filament", (1.0, 0.62, 0.3), 90.0)
bulb_h = asset("lightbulb_01")["height"]
def string_lights(p0, p1, sag, n):
    pts = [(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t - sag * 4 * t * (1 - t)) for t in [i / 24 for i in range(25)]]
    tube("cable", pts, 0.004, M["rubber"])
    for i in range(n):
        t = (i + 0.5) / n; x = p0[0] + (p1[0] - p0[0]) * t; y = p0[1] + (p1[1] - p0[1]) * t; z = p0[2] + (p1[2] - p0[2]) * t - sag * 4 * t * (1 - t)
        b = place("lightbulb_01", (x, y, z - 0.005), rnd.uniform(0, 6.28), scale=1.25, shadow=False)
        b.rotation_euler.x = math.pi + rnd.uniform(-0.12, 0.12)                    # hanging from its base
        fil = cyl("filament", (x, y, z - 0.06), 0.004, 0.03, m_filament, segs=8); fil.visible_shadow = False
        li = bpy.data.lights.new("bulb", "POINT"); li.energy = 0.9; li.color = (1.0, 0.68, 0.4); li.shadow_soft_size = 0.03
        lo = link(bpy.data.objects.new("bulb", li)); lo.location = (x, y, z - 0.07)
for y0, y1, n in ((7.2, 6.2, 9), (4.6, 5.6, 9), (3.0, 1.8, 10), (-0.4, 0.9, 9), (-2.6, -3.9, 10), (-6.0, -5.0, 9)):
    string_lights((-W, y0, 3.02), (W + 0.02, y1, 3.0), rnd.uniform(0.3, 0.5), n)

# ------------------------------------------------------------------------------------------ plants
def pot(loc, r=0.26, h=0.5):
    cyl("pot", (loc[0], loc[1], h / 2), r * 0.8, h, flat("pot", (0.035, 0.035, 0.038), 0.55), segs=40, bevel=0.01, r2=r)
    cyl("pot_soil", (loc[0], loc[1], h - 0.03), r * 0.93, 0.02, M["soil"], segs=40)
    return h - 0.04
# left garden: two real trees behind the columns, big shrubs pushing in between them
place("jacaranda_tree", (-W - 2.6, 2.6, 0), 0.6, height=7.5)
place("jacaranda_tree", (-W - 2.2, -5.2, 0), 3.4, height=6.6)
for y, mid, hgt in ((7.0, "shrub_04", 2.6), (5.3, "shrub_02", 2.2), (3.2, "shrub_03", 2.8), (1.6, "shrub_04", 2.1), (-0.6, "shrub_02", 2.9), (-1.9, "shrub_03", 2.0),
                    (-4.2, "shrub_04", 3.0), (-6.4, "shrub_02", 2.4), (-8.2, "shrub_03", 2.9)):
    place(mid, (-W - rnd.uniform(1.0, 1.6), y, 0), rnd.uniform(0, 6.28), height=hgt, maxw=3.2, variant=rnd.randrange(12))
    place(rnd.choice(("shrub_02", "shrub_03", "shrub_04")), (-W - rnd.uniform(2.2, 3.6), y + rnd.uniform(-1, 1), 0), rnd.uniform(0, 6.28), height=rnd.uniform(2.6, 3.8), maxw=3.2, variant=rnd.randrange(12))
    place("fern_02", (-W + rnd.uniform(-0.5, -0.1), y + rnd.uniform(-0.8, 0.8), 0), rnd.uniform(0, 6.28), height=rnd.uniform(0.5, 0.8), variant=rnd.randrange(12))
# back wall: tall growth climbing the concrete, a planter bed along its foot
box("bed", (-0.4, Y1 - 0.32, 0.16), (4.9, 0.55, 0.32), M["concrete"], bevel=0.01)
for x, mid, hgt in ((-2.6, "shrub_03", 2.5), (-1.7, "shrub_04", 1.5), (-0.7, "shrub_02", 1.7), (0.2, "shrub_03", 1.4), (1.2, "shrub_04", 2.3), (2.0, "shrub_02", 2.6)):
    place(mid, (x, Y1 - 0.42, 0.3), rnd.uniform(0, 6.28), height=hgt, squash=(1.0, 0.5, 1.0), maxw=1.7, variant=rnd.randrange(12))
# right: big potted plants against the glazing, the largest in the near foreground
for (x, y), v, hgt in (((2.45, -4.6), "a", 2.7), ((2.45, 0.6), "c", 2.5), ((2.6, 7.35), "b", 2.3)):
    z = pot((x, y), 0.3 if hgt > 2.2 else 0.25, 0.55 if hgt > 2.2 else 0.45)
    place("pachira_aquatica_01", (x, y, z), rnd.uniform(0, 6.28), height=hgt, variant=v)
place("potted_plant_02", (2.35, -2.2, 0), rnd.uniform(0, 6.28), height=1.25)

# ------------------------------------------------------------------------------------ poker tables
CHIPS = {k: image_mat(f"chip_{k}", A("poker", f"chip_p{k}.png"), 0.039, 0.039, 0.4) for k in (5, 25, 100, 500)}
def chip_edge(m, color):
    """the rim of a chip: its own colour with white inlays, instead of the face picture smeared down the side"""
    nt = m.node_tree; pr = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"); face = pr.inputs["Base Color"].links[0].from_socket
    tc = nt.nodes.new("ShaderNodeTexCoord"); sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
    at = nt.nodes.new("ShaderNodeMath"); at.operation = "ARCTAN2"; nt.links.new(sp.outputs["Y"], at.inputs[0]); nt.links.new(sp.outputs["X"], at.inputs[1])
    mu = nt.nodes.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; mu.inputs[1].default_value = 6.0; nt.links.new(at.outputs[0], mu.inputs[0])
    si = nt.nodes.new("ShaderNodeMath"); si.operation = "SINE"; nt.links.new(mu.outputs[0], si.inputs[0])
    gt = nt.nodes.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = 0.45; nt.links.new(si.outputs[0], gt.inputs[0])
    edge = nt.nodes.new("ShaderNodeMix"); edge.data_type = "RGBA"; edge.inputs[6].default_value = (*color, 1); edge.inputs[7].default_value = (0.82, 0.8, 0.74, 1); nt.links.new(gt.outputs[0], edge.inputs[0])
    nz = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Normal"], nz.inputs[0])
    ab = nt.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; nt.links.new(nz.outputs["Z"], ab.inputs[0])
    flat_ = nt.nodes.new("ShaderNodeMath"); flat_.operation = "GREATER_THAN"; flat_.inputs[1].default_value = 0.5; nt.links.new(ab.outputs[0], flat_.inputs[0])
    out = nt.nodes.new("ShaderNodeMix"); out.data_type = "RGBA"; nt.links.new(flat_.outputs[0], out.inputs[0]); nt.links.new(edge.outputs[2], out.inputs[6]); nt.links.new(face, out.inputs[7])
    nt.links.new(out.outputs[2], pr.inputs["Base Color"])
for k_, c_ in ((5, (0.5, 0.03, 0.03)), (25, (0.03, 0.22, 0.09)), (100, (0.015, 0.015, 0.015)), (500, (0.75, 0.42, 0.03))): chip_edge(CHIPS[k_], c_)
chip_me = {}
def chip_mesh(k):
    if k not in chip_me:
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=0.0195, radius2=0.0195, depth=0.0033)
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6], offset=0.0005, segments=2, affect="EDGES")
        me = bpy.data.meshes.new(f"chip{k}"); bm.to_mesh(me); bm.free(); me.materials.append(CHIPS[k])
        for poly in me.polygons: poly.use_smooth = True
        chip_me[k] = me
    return chip_me[k]
def chip_stack(parent, x, y, z, n, k):
    for i in range(n):
        ob = link(bpy.data.objects.new("chip", chip_mesh(k)), parent)
        ob.location = (x + rnd.gauss(0, 0.0007), y + rnd.gauss(0, 0.0007), z + 0.00165 + i * 0.0033); ob.rotation_euler.z = rnd.uniform(0, 6.28)
card_me = {}
def card(parent, x, y, z, rz, face=None):
    key = face or "back"
    if key not in card_me:
        bm = bmesh.new(); cr = 0.0032; ring = []
        for cx, cy, a0 in ((0.0315 - cr, 0.044 - cr, 0), (-0.0315 + cr, 0.044 - cr, 90), (-0.0315 + cr, -0.044 + cr, 180), (0.0315 - cr, -0.044 + cr, 270)):
            ring += [(cx + cr * math.cos(math.radians(a0 + 15 * k)), cy + cr * math.sin(math.radians(a0 + 15 * k))) for k in range(7)]
        top = [bm.verts.new((px, py, 0.00015)) for px, py in ring]; bot = [bm.verts.new((px, py, -0.00015)) for px, py in ring]
        bm.faces.new(top); bm.faces.new(bot[::-1])
        for k in range(len(ring)): bm.faces.new((top[k], bot[k], bot[(k + 1) % len(ring)], top[(k + 1) % len(ring)]))
        me = bpy.data.meshes.new(f"card_{key}"); bm.to_mesh(me); bm.free()
        me.materials.append(image_mat(f"card_{key}", A("poker", f"card_{face}.png") if face else A("poker", "card_back.png"), 0.063, 0.088, 0.35, back=A("poker", "card_back.png") if face else None))
        card_me[key] = me
    ob = link(bpy.data.objects.new("card", card_me[key]), parent); ob.location = (x, y, z); ob.rotation_euler.z = rz
    return ob
m_dealer = image_mat("dealer", A("poker", "dealer.png"), 0.056, 0.056, 0.3)
chair_h = asset("dining_chair_02")["height"]

def poker_table(x, y, rz, seats_skip=(), messy=0.25, board=("10H", "1S", "6H", "9D", "7S"), pot_shift=0.0):
    """casino-style oval: felt, wood racetrack, padded rail, apron, two pedestal legs, 8 seats"""
    e = link(bpy.data.objects.new("poker_table", None)); e.location = (x, y, 0); e.rotation_euler.z = rz
    L, R, T = 0.62, 0.56, 0.755
    stadium_slab("felt", L, R - 0.2, T - 0.02, T, M["felt"], parent=e, bevel=0)
    stadium_slab("racetrack", L, R - 0.085, T - 0.02, T + 0.004, M["walnut"], parent=e, inner=(L, R - 0.205), bevel=0.0015)
    stadium_slab("apron", L, R - 0.03, T - 0.1, T - 0.02, M["walnut"], parent=e, bevel=0.004)
    rail = tube("rail", [(px, py, 0) for px, py in stadium(L, R - 0.045, 40)], 0.05, M["leather"], cyclic=True, parent=e, res=8)
    rail.location.z = T + 0.012; rail.scale.z = 0.62
    for sx in (-0.55, 0.55):
        cyl("leg", (sx, 0, (T - 0.1) / 2 + 0.02), 0.06, T - 0.14, M["black_metal"], parent=e, segs=40)
        box("foot", (sx, 0, 0.025), (0.1, 0.72, 0.05), M["black_metal"], bevel=0.008, parent=e)
        cyl("collar", (sx, 0, T - 0.12), 0.11, 0.03, M["black_metal"], parent=e, segs=40, bevel=0.004)
    # seats: three per long side, one per end
    seats = [(-0.62, -1), (0.0, -1), (0.62, -1), (0.62, 1), (0.0, 1), (-0.62, 1)]
    spots = [(sx, side * (R + 0.34), 0.0 if side < 0 else math.pi) for sx, side in seats] + [(L + R + 0.34, 0, math.pi / 2), (-L - R - 0.34, 0, -math.pi / 2)]
    for i, (sx, sy, face) in enumerate(spots):
        inx, iny = sx * 0.78, sy * 0.36 if abs(sy) > 0.1 else 0.0
        if abs(sy) < 0.1: inx = sx * 0.66
        if i not in seats_skip:
            pull = rnd.uniform(0.02, messy); d = Vector((sx, sy, 0)).normalized() if abs(sy) < 0.1 else Vector((0, 1 if sy > 0 else -1, 0))
            place("dining_chair_02", (sx + d.x * pull, sy + d.y * pull, 0), face + math.pi + rnd.uniform(-messy, messy) * 1.6, parent=e)
        for c in range(2): card(e, inx + c * 0.03 - 0.015, iny + c * 0.006, T + 0.0003 + c * 0.0004, face + rnd.uniform(-0.5, 0.5) + c * 0.3)
        tx, ty = (-iny, inx) if abs(sy) > 0.1 else (0, 1); nrm = math.hypot(tx, ty) or 1; tx, ty = (1, 0) if abs(sy) > 0.1 else (0, 1)
        for s in range(rnd.randint(1, 4)):
            chip_stack(e, inx + tx * (0.085 + s * 0.043) * (1 if abs(sy) > 0.1 else 0) + (0.0 if abs(sy) > 0.1 else -math.copysign(0.02, sx)),
                       iny + (0 if abs(sy) > 0.1 else 0.085 + s * 0.043) - (math.copysign(0.07, sy) if abs(sy) > 0.1 else 0), T, rnd.randint(3, 16), rnd.choice((5, 25, 25, 100, 500)))
    for i, face in enumerate(board):
        r = rnd.uniform(-0.05, 0.05)
        if face: card(e, (i - (len(board) - 1) / 2) * 0.072, 0.03, T + 0.0003, r, face)
    for i in range(9):
        chip_stack(e, rnd.gauss(0, 0.09) + pot_shift, -0.11 + rnd.gauss(0, 0.035), T, rnd.randint(1, 7), rnd.choice((5, 25, 100, 500)))
    d = cyl("dealer", (0.42, 0.1, T + 0.003), 0.028, 0.006, m_dealer, parent=e, segs=40, bevel=0.001)
    return e

# one table right in front of the camera, two thrown to the far end under the sign
near = poker_table(-0.55, -5.0, 0.2, seats_skip=(0, 1, 4), messy=0.3, board=(None,) * 6, pot_shift=0.42)
# The event is dealt on this table like a board: burn, flop (3), burn, turn, burn, river. Every card is keyframed from the
# deck, so --deal renders the dealing and any other render (at the last frame) finds the five cards face up.
DEAL_END = 126; TT = 0.755; DECK = (-0.34, 0.2); BURN = (-0.24, 0.215)
box("deck", (DECK[0], DECK[1], TT + 0.006), (0.063, 0.088, 0.012), image_mat("deck", A("poker", "card_back.png"), 0.063, 0.088, 0.35), bevel=0, parent=near).rotation_euler.z = 0.15
drnd = random.Random(7); board_cards = []; MOVES = []
def deal(face, f0, f1, target, k):
    ob = card(near, 0, 0, 0, 0, face)
    MOVES.append((f0, f1))
    start = (DECK[0], DECK[1], TT + 0.0122 + (8 - k) * 0.0003); end = (target[0], target[1], TT + 0.0003 + (0.0004 * k if face is None else 0))
    r1 = drnd.uniform(-0.05, 0.05) if face else drnd.uniform(-0.35, 0.35)
    poses = [(1, start, (0, math.pi, 0.15)), (f0, start, (0, math.pi, 0.15)),
             ((f0 + f1) // 2, ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2 - 0.02, TT + 0.055), (0, math.pi / 2 if face else math.pi, (0.15 + r1) / 2)),
             (f1, end, (0, 0 if face else math.pi, r1)), (DEAL_END, end, (0, 0 if face else math.pi, r1))]
    for f, loc, rot in poses:
        ob.location = loc; ob.rotation_euler = rot
        ob.keyframe_insert("location", frame=f); ob.keyframe_insert("rotation_euler", frame=f)
    if face: board_cards.append((face, ob))
SEP = arg("--sep", 0.07, 1, float)                           # six cards in the row since 2026-12-16 (the pot card); five were 0.072 apart
slot = lambda i: ((i - 2.5) * SEP, 0.03)
deal(None, 10, 18, BURN, 0)
for i in range(3): deal(f"info{i + 1}", 22 + 5 * i, 31 + 5 * i, slot(i), 1 + i)
deal(None, 56, 64, (BURN[0] + 0.006, BURN[1] - 0.004), 4); deal("info4", 68, 78, slot(3), 5)
deal(None, 92, 100, (BURN[0] - 0.004, BURN[1] + 0.005), 6); deal("info5", 104, 114, slot(4), 7)
deal("info6", 116, 124, slot(5), 8)                           # the pot card: all of it goes to 1st, 2nd and 3rd
scene.frame_start = 1; scene.frame_end = DEAL_END; scene.frame_set(DEAL_END)
HIDE = arg("--hide", "", 1, str)                              # a still without one card: the page shows it while that card is "in your hand"
for face, ob in board_cards:
    if face == HIDE: ob.hide_render = True
def lathe(name, prof, mat, parent, segs=48):
    bm = bmesh.new(); rings = []
    for r, z in prof: rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segs): bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i]))
    bm.faces.new(reversed(rings[0])); bm.faces.new(rings[-1])
    return mesh_obj(name, bm, [mat], smooth=True, parent=parent)
m_clear = glass("clear_glass", 1.5); m_whisky = glass("whisky", 1.34, tint=(0.9, 0.45, 0.08)); m_beer = glass("beer_glass", 1.5, tint=(0.25, 0.12, 0.02))
m_label = flat("label", (1.0, 0.84, 0.05), 0.55); m_cap = flat("cap", (0.7, 0.6, 0.2), 0.3, metal=1.0)
def tumbler(x, y, fill=0.03):
    T = 0.755; e = link(bpy.data.objects.new("tumbler", None), near); e.location = (x, y, T)
    lathe("glass", [(0.036, 0), (0.04, 0.003), (0.041, 0.09)], m_clear, e)
    lathe("drink", [(0.036, 0.012), (0.0375, 0.012 + fill)], m_whisky, e)
def bottle(x, y, rz=0.0):
    T = 0.755; e = link(bpy.data.objects.new("bottle", None), near); e.location = (x, y, T); e.rotation_euler.z = rz
    lathe("bottle", [(0.028, 0), (0.031, 0.004), (0.031, 0.13), (0.026, 0.155), (0.014, 0.185), (0.0125, 0.225), (0.0135, 0.23)], m_beer, e)
    lathe("label", [(0.0314, 0.05), (0.0314, 0.11)], m_label, e); lathe("cap", [(0.0142, 0.228), (0.0142, 0.236)], m_cap, e)
for x, y, f in ((-0.5, -0.3, 0.03), (0.48, -0.27, 0.018), (0.2, 0.3, 0.04), (-0.75, 0.12, 0.01)): tumbler(x, y, f)
for x, y in ((-0.62, -0.26), (0.72, 0.1), (0.3, 0.33), (0.36, 0.27)): bottle(x, y, rnd.uniform(0, 6.28))
far1 = poker_table(-1.5, 4.2, math.pi / 2 + 0.1)          # long axis down the patio, staggered, so no two chairs share a spot
poker_table(1.2, 5.4, math.pi / 2 - 0.12)

# -------------------------------------------------------------------------------------- neon sign
# LED-neon lettering on a clear acrylic panel held off the beam by four standoffs; one fixing has
# slipped, so it hangs a few degrees off level. Mark + lowercase wordmark.
sign = link(bpy.data.objects.new("sign", None))
SW, SH = 2.5, 0.72
# The real one: LED neon flex that runs along the outline of every shape of the logo (yellow around the
# three bananas, white around the letters), on a clear acrylic panel held off the beam by standoffs.
import re
def emit_dual(name, color, seen, near, far):
    """a tube photographed at `seen`, lighting what is next to it at its honest strength `near` (so the wall
    behind takes its colour without burning out) and the rest of the patio at `far`"""
    m = emit(name, color, far); nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    lp = nt.nodes.new("ShaderNodeLightPath")
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 0.3; mr.inputs["From Max"].default_value = 2.0
    mr.inputs["To Min"].default_value = near; mr.inputs["To Max"].default_value = far
    nt.links.new(lp.outputs["Ray Length"], mr.inputs["Value"])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "FLOAT"; mx.inputs["B"].default_value = seen
    nt.links.new(mr.outputs["Result"], mx.inputs["A"]); nt.links.new(lp.outputs["Is Camera Ray"], mx.inputs["Factor"])
    nt.links.new(mx.outputs["Result"], p.inputs["Emission Strength"])
    return m
m_neon = emit_dual("neon", (1.0, 0.94, 0.84), 8.0, 9.0, 40.0)
m_neon_y = emit_dual("neon_yellow", (1.0, 0.6, 0.0), 4.5, 16.0, 50.0)
TR = 0.006                                                    # 12 mm flex
def svg_paths(path):
    out = []
    for tag in re.findall(r"<path[^>]*>", open(path).read()):
        d = re.search(r' d="([^"]*)"', tag).group(1); fill = re.search(r'fill="([^"]*)"', tag).group(1)
        tok = re.findall(r"[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?", d); i = 0; cur = (0.0, 0.0); start = cur; cmd = None; sub = []; subs = []; last_c = None
        def num():
            nonlocal i
            v = float(tok[i]); i += 1; return v
        while i < len(tok):
            if tok[i].isalpha(): cmd = tok[i]; i += 1
            rel = cmd.islower(); c = cmd.upper(); ox, oy = cur if rel else (0.0, 0.0)
            if c == "Z":
                if sub: subs.append(sub)
                sub = []; cur = start; continue
            if c == "M":
                if sub: subs.append(sub)
                cur = (ox + num(), oy + num()); start = cur; sub = [cur]; cmd = "l" if rel else "L"; last_c = None
            elif c == "L": cur = (ox + num(), oy + num()); sub.append(cur); last_c = None
            elif c == "H": cur = (ox + num(), cur[1]); sub.append(cur); last_c = None
            elif c == "V": cur = (cur[0], oy + num()); sub.append(cur); last_c = None
            elif c in "CS":
                if c == "C": p1 = (ox + num(), oy + num())
                else: p1 = (2 * cur[0] - last_c[0], 2 * cur[1] - last_c[1]) if last_c else cur
                p2 = (ox + num(), oy + num()); p3 = (ox + num(), oy + num())
                for t in [k / 8 for k in range(1, 9)]:
                    u = 1 - t; sub.append(tuple(u ** 3 * cur[j] + 3 * u * u * t * p1[j] + 3 * u * t * t * p2[j] + t ** 3 * p3[j] for j in (0, 1)))
                cur = p3; last_c = p2
            else: raise ValueError(cmd)
        if sub: subs.append(sub)
        out.append((fill, subs))
    return out
def resample(pts, step):
    """closed polyline -> evenly spaced points, so the flex bends smoothly"""
    pts = pts + [pts[0]]; seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]; L = sum(seg); n = max(8, int(L / step)); out = []; i = 0; acc = 0.0
    for k in range(n):
        d = L * k / n
        while acc + seg[i] < d: acc += seg[i]; i += 1
        t = (d - acc) / seg[i] if seg[i] else 0
        out.append((pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t))
    return out
SW = 2.3; SK = (SW - 0.2) / 576.0; SH = 112 * SK + 0.2
for fill, subs in svg_paths(A("platanus-logo.svg")):
    for sub in subs:
        pts = [((px - 288) * SK, -0.016, (56 - pz) * SK) for px, pz in resample(sub, 0.004 / SK)]
        tube("flex", pts, TR, m_neon if fill == "white" else m_neon_y, cyclic=True, parent=sign, res=5)
        for cx, cy, cz in pts[::max(6, len(pts) // 5)]:               # small clear clips that hold the flex off the concrete
            o = cyl("clip", (cx, 0.004, cz), 0.0035, 0.04, M["acrylic"], parent=sign, segs=10); o.rotation_euler.x = math.pi / 2
tube("lead", [(SW / 2 - 0.12, 0.006, -SH / 2 + 0.03), (SW / 2 - 0.05, 0.03, -SH / 2 - 0.2), (SW / 2 + 0.3, 0.08, -SH / 2 - 0.3), (SW / 2 + 0.9, 0.1, -SH / 2 - 0.2)], 0.003, M["rubber"], parent=sign)

# the light the tubes throw, as an area light the camera does not see (keeps the tubes themselves readable)
kl = bpy.data.lights.new("neon_throw", "AREA"); kl.shape = "RECTANGLE"; kl.size = 2.0; kl.size_y = 0.3; kl.energy = 1050.0; kl.color = (1.0, 0.8, 0.42); kl.spread = math.radians(170)
ko = link(bpy.data.objects.new("neon_throw", kl), sign); ko.location = (0, -0.55, -0.3); ko.rotation_euler = (math.radians(-68), 0, 0)
ko.visible_camera = False; ko.visible_glossy = False; ko.visible_transmission = False; ko.visible_volume_scatter = False
# the part of that light the haze catches, hung out in the room so the glow sits in the air of the patio and not over the lettering
hl = bpy.data.lights.new("neon_haze", "AREA"); hl.shape = "RECTANGLE"; hl.size = 2.0; hl.size_y = 0.5; hl.energy = 450.0; hl.color = (1.0, 0.8, 0.42); hl.spread = math.radians(150)
ho = link(bpy.data.objects.new("neon_haze", hl), sign); ho.location = (0, -2.2, -0.2); ho.rotation_euler = (math.radians(-62), 0, 0)
ho.visible_camera = False; ho.visible_glossy = False; ho.visible_transmission = False
sign.location = (-0.45, Y1 - 0.44, 2.97); sign.rotation_euler = Euler((0, math.radians(-6.5), 0), "XYZ")

# ------------------------------------------------------------------------------- world, camera, render
world = bpy.data.worlds.new("night"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.012, 0.022, 0.085, 1); bg.inputs["Strength"].default_value = 1.0

moon = bpy.data.lights.new("moon", "SUN"); moon.energy = 0.05; moon.color = (0.45, 0.6, 1.0); moon.angle = math.radians(2)
mo = link(bpy.data.objects.new("moon", moon)); mo.rotation_euler = (math.radians(52), 0, math.radians(-70))      # over the garden wall, through the trees
fogm = bpy.data.materials.new("haze"); fogm.use_nodes = True; fnt = fogm.node_tree; fnt.nodes.clear()
fo = fnt.nodes.new("ShaderNodeOutputMaterial"); fv = fnt.nodes.new("ShaderNodeVolumePrincipled")
fv.inputs["Density"].default_value = arg("--fog", 0.002, 1, float); fv.inputs["Anisotropy"].default_value = 0.55; fv.inputs["Color"].default_value = (0.9, 0.93, 1.0, 1)
fnt.links.new(fv.outputs[0], fo.inputs["Volume"])
if fv.inputs["Density"].default_value > 0: box("haze", (-1.5, YC, 2.3), (2 * W + 9, LEN - 0.2, 4.5), fogm, bevel=0)

# shots: (position, look-at, lens mm, f-stop, focus point)
SHOTS = {
    "wide":   ((0.55, -8.6, 1.28), (-0.2, 8.0, 1.55), 30.0, 2.0, (-0.6, 5.0, 0.9)),
    "mesa":   ((-0.38, -5.52, 0.9), (-0.5, 2.0, 0.95), 35.0, 2.8, (-0.52, -4.95, 0.76)),
    "cartel": ((0.6, 2.6, 1.3), (-0.45, 7.5, 2.95), 70.0, 2.8, (-0.45, 7.5, 2.97)),
    "info":   ((-0.4785, -5.3528, 1.025), (-0.5818, -4.8432, 0.755), 28.0, 2.0, (-0.556, -4.9706, 0.755)),
    "hoja":   ((-1.3978, -5.1718, 1.8050000000000002), (-1.2164, -5.1351, 0.755), 45.0, 2.8, (-1.2164, -5.1351, 0.755)),
    "cowork": ((-1.9, -1.5, 1.35), (3.2, 4.5, 1.2), 40.0, 2.8, (2.45, 0.6, 1.4)),
}
# The film: six moves, each on the set-up of one of the shots above.  name: (set-up, frames, lens, f-stop)
FILM = {"1_cartel": ("cartel", 60, 70.0, 2.8), "2_patio": ("wide", 84, 30.0, 2.8), "3_cowork": ("cowork", 60, 40.0, 2.8),
        "4_mesa": ("mesa", 72, 28.0, 2.0), "5_detalle": ("mesa", 60, 85.0, 1.8), "6_hoja": ("hoja", 72, 45.0, 2.8)}
pos, look, lens, fstop, focus = SHOTS[SHOT]
if FILM_KEY: lens, fstop = FILM[FILM_KEY][2], FILM[FILM_KEY][3]
cam_d = bpy.data.cameras.new("cam"); cam = link(bpy.data.objects.new("cam", cam_d)); scene.camera = cam
cam_d.sensor_width = 36.0; cam_d.lens = arg("--lens", lens, 1, float); cam.location = pos
cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
cam_d.dof.use_dof = True; cam_d.dof.aperture_fstop = fstop; cam_d.dof.aperture_blades = 0; cam_d.dof.focus_distance = (Vector(focus) - Vector(pos)).length
cam_d.clip_start = 0.02; cam_d.clip_end = 200
OVERSCAN = 1.0

hide_sources()

scene.render.engine = "CYCLES"
cy = scene.cycles
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA"):                    # the Mac, then an NVIDIA card with or without OptiX
        try: prefs.compute_device_type = kind
        except TypeError: continue
        prefs.get_devices(); gpus = [d for d in prefs.devices if d.type == kind]
        if gpus: break
    for d in prefs.devices: d.use = d.type == kind              # the graphics card alone: adding the CPU slows an NVIDIA render down
    cy.device = "GPU"; print("DEVICE", kind, [d.name for d in prefs.devices if d.use], flush=True)
except Exception as ex: print("WARN gpu", ex)
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02 if MODE == "preview" else 0.006
cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"; cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"; cy.denoising_prefilter = "ACCURATE"
cy.max_bounces = 8; cy.diffuse_bounces = 4; cy.glossy_bounces = 5; cy.transmission_bounces = 8; cy.transparent_max_bounces = 16
cy.sample_clamp_indirect = 6.0; cy.blur_glossy = 0.6; cy.volume_bounces = 1; cy.caustics_reflective = False; cy.caustics_refractive = False
scene.render.resolution_x, scene.render.resolution_y = RES; scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = arg("--ev", 0.0, 1, float)
scene.render.image_settings.file_format = "OPEN_EXR"; scene.render.image_settings.color_depth = "16"; scene.render.image_settings.exr_codec = "ZIP"
scene.render.filepath = os.path.join(ROOT, "renders", NAME + ".exr")
json.dump({"overscan": OVERSCAN, "view_hfov_deg": math.degrees(2 * math.atan(18.0 / lens)), "res": RES}, open(os.path.join(ROOT, "renders", NAME + ".json"), "w"))
if "--save" in argv: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", "patio.blend"))
if SHOT == "hoja":
    # The sign-up sheet, seen from above at the head of the near table. The form is printed on the paper (assets/hoja_form.png,
    # made by tools/imprimir.mjs), so ink, light and grain belong to the picture; the page only adds what the visitor writes.
    VAR = arg("--hoja", 1, 1, int)                             # 1 loose sheet with a lifted corner, 2 on a clipboard, 3 folded in three
    HX, HY, HW, HH, PA = -0.68, 0.0, 0.21, 0.297, -0.045        # page centre on the table, size, and how crooked it lies
    for ob in near.children:                                   # clear the felt where the page goes
        l = ob.location
        if l.z > 0.74 and abs(l.x - HX) < HH / 2 + 0.03 and abs(l.y - HY) < HW / 2 + 0.03 and max(ob.dimensions) < 0.3:
            ob.hide_render = True
            for ch in ob.children_recursive: ch.hide_render = True
    def paper_mat(name, path, tint, rough=0.68):
        m, nt, pr = new_mat(name)
        im = img(nt, path); im.extension = "EXTEND"
        mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1.0
        fib = nt.nodes.new("ShaderNodeTexNoise"); fib.inputs["Scale"].default_value = 900.0; fib.inputs["Detail"].default_value = 3.0
        ramp = nt.nodes.new("ShaderNodeMapRange"); ramp.inputs["To Min"].default_value = 0.93; ramp.inputs["To Max"].default_value = 1.0
        tn = nt.nodes.new("ShaderNodeMix"); tn.data_type = "RGBA"; tn.blend_type = "MULTIPLY"; tn.inputs["Factor"].default_value = 1.0; tn.inputs["A"].default_value = (*tint, 1)
        nt.links.new(fib.outputs["Fac"], ramp.inputs["Value"]); nt.links.new(ramp.outputs["Result"], tn.inputs["B"])
        nt.links.new(im.outputs["Color"], mul.inputs["A"]); nt.links.new(tn.outputs["Result"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], pr.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.08; bump.inputs["Distance"].default_value = 0.0002
        nt.links.new(fib.outputs["Fac"], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], pr.inputs["Normal"])
        pr.inputs["Roughness"].default_value = rough
        return m
    def sheet(name, mat, cx, cy, z, rot, pw, ph, shape=0):
        """a sheet of paper: page x to the right, page y up the page; lies with its top toward the table's +x"""
        bm = bmesh.new(); uv = bm.loops.layers.uv.new(); NX, NY = 24, 34; grid = {}
        for j in range(NY + 1):
            for i in range(NX + 1):
                u, v = i / NX, j / NY; zz = 0.0
                if shape == 1: zz = 0.011 * max(0.0, u + v - 1.5) ** 2 / 0.25 + 0.0005 * (1 + math.sin(v * 5.1) * math.sin(u * 3.3) ** 2)   # top right corner lifts, and it never lies quite flat
                if shape == 3: zz = 0.0022 * (1 - abs(2 * ((v * 3) % 1.0) - 1)) * (0.6 + 0.4 * u) + 0.0004     # folded in three, opened again
                grid[i, j] = bm.verts.new(((v - 0.5) * ph, -(u - 0.5) * pw, zz))
        for j in range(NY):
            for i in range(NX):
                f = bm.faces.new((grid[i, j], grid[i + 1, j], grid[i + 1, j + 1], grid[i, j + 1])); f.smooth = True
                for lp, (du, dv) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): lp[uv].uv = ((i + du) / NX, (j + dv) / NY)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat)
        ob = link(bpy.data.objects.new(name, me), near); ob.location = (cx, cy, z); ob.rotation_euler.z = rot
        return ob
    zp = 0.7553
    if VAR == 2:
        cb = box("tabla", (HX + 0.012, HY, 0.7566), (HH + 0.05, HW + 0.024, 0.003), flat("masonite", (0.2, 0.115, 0.055), rough=0.55), bevel=0.001, parent=near); cb.rotation_euler.z = PA
        co, si = math.cos(PA), math.sin(PA)
        for nm, off, sz, mt in (("pinza", HH / 2 + 0.012, (0.03, 0.105, 0.008), flat("pinza", (0.55, 0.55, 0.56), rough=0.28, metal=1.0)), ("pinza_lomo", HH / 2 + 0.027, (0.01, 0.072, 0.018), flat("pinza2", (0.5, 0.5, 0.51), rough=0.3, metal=1.0))):
            c = box(nm, (HX + off * co, HY + off * si, 0.7585 + sz[2] / 2), sz, mt, bevel=0.002, parent=near); c.rotation_euler.z = PA
        zp = 0.7584
    tint = {1: (0.9, 0.89, 0.85), 2: (0.9, 0.89, 0.85), 3: (0.88, 0.84, 0.72)}[VAR]
    hoja = sheet("hoja", paper_mat("papel", A("hoja_form.png"), tint), HX, HY, zp, PA, HW, HH, shape={1: 1, 2: 1, 3: 3}[VAR])
    # around it: what a table looks like at one in the morning
    sheet("spv", paper_mat("papel_spv", A("hoja_spv.png"), (0.9, 0.89, 0.85)), -0.455, 0.24, 0.7552, 0.42, 0.148, 0.21)
    tumbler(-0.615, 0.195, 0.028)
    def splay(cx, cy, ang, n, k, step=0.0125):                  # a stack pushed over: chips lying on each other like roof tiles
        tilt = math.asin(0.0033 / step); dx, dy = math.cos(ang), math.sin(ang)
        for i in range(n):
            ob = link(bpy.data.objects.new("chip", chip_mesh(k)), near); ob.rotation_mode = "ZYX"
            ob.location = (cx + dx * step * i, cy + dy * step * i, 0.755 + 0.00165 + (0.0195 * math.sin(tilt) + 0.0004 if i else 0))
            ob.rotation_euler = (0, -tilt if i else 0, ang)
    splay(-0.83, -0.25, 0.5, 6, 100); splay(-0.775, -0.165, -0.9, 4, 25)
    for cx, cy, n, k in ((-0.72, -0.235, 2, 5), (-0.865, -0.17, 1, 500), (-0.70, -0.185, 1, 5), (-0.80, -0.215, 1, 25)): chip_stack(near, cx, cy, 0.755, n, k)
    co, si = math.cos(PA), math.sin(PA); px, py = 0.066, -0.108                      # a small stack holds the page down, bottom right
    chip_stack(near, HX + py * co + px * si, HY + py * si - px * co, zp + 0.0006, 2, 500)
    card(near, -0.69, 0.165, 0.7554, 1.2, "1S"); card(near, -0.675, 0.205, 0.7559, 1.65, "10H")
    # ballpoint pen
    pen = link(bpy.data.objects.new("lapiz", None), near); pen.location = (-0.665, -0.158, 0.7592); pen.rotation_euler = (0, math.pi / 2, 0.22)
    m_barrel = flat("lapiz_cuerpo", (0.03, 0.05, 0.2), rough=0.25, coat=0.5); m_tip = flat("lapiz_punta", (0.7, 0.68, 0.6), rough=0.25, metal=1.0)
    cyl("cuerpo", (0, 0, 0), 0.0042, 0.118, m_barrel, parent=pen, segs=6); cyl("tapa", (0, 0, 0.064), 0.0046, 0.012, m_barrel, parent=pen, segs=24)
    cyl("cono", (0, 0, -0.066), 0.0042, 0.014, m_tip, parent=pen, segs=24, r2=0.001); cyl("clip", (0.0052, 0, 0.045), 0.0011, 0.04, m_barrel, parent=pen, segs=8)
    # a slice of pizza on a paper plate
    prnd = random.Random(11)
    pz = link(bpy.data.objects.new("pizza", None), near); pz.location = (-0.80, 0.205, 0.755); pz.rotation_euler.z = 0.9; pz.scale = (0.9, 0.9, 0.9)
    def food(name, cols, scale, rough, coat=0.0, bump=0.5, spots=None, attr=None):
        """mottled colour from noise (cols = dark, light); spots = (scale, size, colour) scattered marks; attr = (name, colour) painted per vertex"""
        m, nt, pr = new_mat(name); tc = nt.nodes.new("ShaderNodeTexCoord")
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = scale; nz.inputs["Detail"].default_value = 6.0; nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        rg = nt.nodes.new("ShaderNodeMapRange"); rg.inputs["From Min"].default_value = 0.32; rg.inputs["From Max"].default_value = 0.68; nt.links.new(nz.outputs["Fac"], rg.inputs["Value"])
        mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.inputs[6].default_value = (*cols[0], 1); mx.inputs[7].default_value = (*cols[1], 1); nt.links.new(rg.outputs["Result"], mx.inputs[0])
        col = mx.outputs[2]; height = nz.outputs["Fac"]
        if spots:
            vo = nt.nodes.new("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = spots[0]; nt.links.new(tc.outputs["Object"], vo.inputs["Vector"])
            sr = nt.nodes.new("ShaderNodeMapRange"); sr.inputs["From Min"].default_value = spots[1] * 0.45; sr.inputs["From Max"].default_value = spots[1]; sr.inputs["To Min"].default_value = 1.0; sr.inputs["To Max"].default_value = 0.0
            nt.links.new(vo.outputs["Distance"], sr.inputs["Value"])
            sm = nt.nodes.new("ShaderNodeMix"); sm.data_type = "RGBA"; sm.inputs[7].default_value = (*spots[2], 1); nt.links.new(sr.outputs["Result"], sm.inputs[0]); nt.links.new(col, sm.inputs[6]); col = sm.outputs[2]
            ad = nt.nodes.new("ShaderNodeMath"); ad.operation = "ADD"; nt.links.new(height, ad.inputs[0]); nt.links.new(sr.outputs["Result"], ad.inputs[1]); height = ad.outputs[0]
        if attr:
            at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = attr[0]
            am = nt.nodes.new("ShaderNodeMix"); am.data_type = "RGBA"; am.inputs[7].default_value = (*attr[1], 1); nt.links.new(at.outputs["Fac"], am.inputs[0]); nt.links.new(col, am.inputs[6]); col = am.outputs[2]
        nt.links.new(col, pr.inputs["Base Color"])
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.0015
        nt.links.new(height, bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], pr.inputs["Normal"])
        pr.inputs["Roughness"].default_value = rough; pr.inputs["Coat Weight"].default_value = coat; pr.inputs["Coat Roughness"].default_value = 0.25
        return m
    def solid(name, bm, mat, parent, loc=(0, 0, 0), rot=(0, 0, 0)):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces: f.smooth = True
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat)
        ob = link(bpy.data.objects.new(name, me), parent); ob.location = loc; ob.rotation_euler = rot
        return ob
    def spin(prof, segs, wave=None):                            # a turned shape, open at the top, from (radius, height) pairs
        bm = bmesh.new(); rings = []
        for r, z in prof:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z + (wave(r, 2 * math.pi * i / segs) if wave else 0))) for i in range(segs)])
        for a_, b_ in zip(rings, rings[1:]):
            for i in range(segs): bm.faces.new((a_[i], a_[(i + 1) % segs], b_[(i + 1) % segs], b_[i]))
        bm.faces.new(rings[0]); bm.faces.new(rings[-1])
        return bm
    # the plate: pressed paper with a fluted rim
    flute = lambda r, th: 0.0011 * math.sin(30 * th) * min(1.0, max(0.0, (r - 0.06) / 0.02))
    solid("plato", spin([(0.001, 0.0012), (0.056, 0.0012), (0.064, 0.0028), (0.082, 0.0085), (0.0915, 0.0098), (0.092, 0.009), (0.082, 0.0075), (0.062, 0.0012), (0.056, 0.0), (0.001, 0.0)], 120, flute),
          food("plato_papel", ((0.5, 0.49, 0.46), (0.58, 0.57, 0.54)), 500.0, 0.88, bump=0.15), pz)
    # the slice: thin, a little uneven, sauce showing next to the crust
    TIP, RAD, HALF = (-0.058, 0.0), 0.13, math.radians(20); NR, NA = 26, 22
    zt = lambda t: 0.0034 + 0.0022 * t
    bm = bmesh.new(); sauce = bm.verts.layers.float.new("salsa"); top = {}; bot = {}
    for i in range(NR + 1):
        t = 0.03 + 0.97 * i / NR
        for j in range(NA + 1):
            an = -HALF + 2 * HALF * j / NA; rr = RAD * t * (1 + 0.012 * math.sin(j * 1.3 + i * 0.7))
            x, y = TIP[0] + rr * math.cos(an), TIP[1] + rr * math.sin(an)
            lump = 0.0007 * math.sin(x * 310 + 1.0) * math.sin(y * 270 + 2.0) + 0.0005 * math.sin(x * 730 + y * 510)
            top[i, j] = bm.verts.new((x, y, 0.0014 + zt(t) + lump)); bot[i, j] = bm.verts.new((x, y, 0.0014))
            edge = min(j, NA - j) / NA
            top[i, j][sauce] = max(0.0, min(1.0, (t - 0.88) / 0.07)) * 0.9 + (0.5 if edge < 0.03 else 0.0)
    for i in range(NR):
        for j in range(NA):
            bm.faces.new((top[i, j], top[i + 1, j], top[i + 1, j + 1], top[i, j + 1])); bm.faces.new((bot[i, j], bot[i, j + 1], bot[i + 1, j + 1], bot[i + 1, j]))
    for i in range(NR): bm.faces.new((top[i, 0], bot[i, 0], bot[i + 1, 0], top[i + 1, 0])); bm.faces.new((top[i, NA], top[i + 1, NA], bot[i + 1, NA], bot[i, NA]))
    for j in range(NA): bm.faces.new((top[0, j], top[0, j + 1], bot[0, j + 1], bot[0, j])); bm.faces.new((top[NR, j], bot[NR, j], bot[NR, j + 1], top[NR, j + 1]))
    sl = solid("porcion", bm, food("queso", ((0.66, 0.33, 0.07), (0.84, 0.72, 0.42)), 38.0, 0.3, coat=0.35, bump=0.8, spots=(42.0, 0.3, (0.33, 0.13, 0.03)), attr=("salsa", (0.42, 0.05, 0.015))), pz)
    sl.data.attributes.new("salsa", "FLOAT", "POINT")
    # the crust: a puffy, uneven roll with a few charred blisters
    bm = bmesh.new(); NK, NS = 30, 12; rings = []
    for k in range(NK + 1):
        f = k / NK; an = -HALF * 1.02 + 2 * HALF * 1.02 * f
        rad = 0.0098 * (0.55 + 0.45 * math.sin(math.pi * f) ** 0.35) * (1 + 0.05 * math.sin(k * 0.9) + 0.04 * prnd.uniform(-1, 1))
        cx, cy = TIP[0] + (RAD + 0.004) * math.cos(an), TIP[1] + (RAD + 0.004) * math.sin(an)
        rings.append([bm.verts.new((cx + rad * 1.15 * math.cos(q) * math.cos(an), cy + rad * 1.15 * math.cos(q) * math.sin(an), 0.0014 + rad * 0.85 * (1 + math.sin(q)))) for q in (2 * math.pi * n / NS for n in range(NS))])
    for a_, b_ in zip(rings, rings[1:]):
        for n in range(NS): bm.faces.new((a_[n], a_[(n + 1) % NS], b_[(n + 1) % NS], b_[n]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1])
    solid("borde", bm, food("masa", ((0.27, 0.13, 0.04), (0.5, 0.3, 0.11)), 90.0, 0.85, bump=1.0, spots=(40.0, 0.2, (0.07, 0.035, 0.015))), pz)
    # pepperoni: cupped from the oven, greasy
    m_pep = food("pepperoni", ((0.36, 0.045, 0.025), (0.56, 0.12, 0.05)), 260.0, 0.28, coat=0.5, bump=0.6, spots=(520.0, 0.25, (0.7, 0.32, 0.2)))
    for t, fr in ((0.3, 0.5), (0.52, 0.22), (0.58, 0.74), (0.78, 0.45), (0.8, 0.88), (0.82, 0.1)):
        an = -HALF + 2 * HALF * fr; rr = RAD * t
        solid("pepperoni", spin([(0.0008, 0.0009), (0.0085, 0.0009), (0.0118, 0.0024), (0.0126, 0.0026), (0.0127, 0.0018), (0.0095, 0.0), (0.0008, 0.0)], 28), m_pep, pz,
              loc=(TIP[0] + rr * math.cos(an), TIP[1] + rr * math.sin(an), 0.0014 + zt(t) + 0.0003), rot=(prnd.uniform(-0.06, 0.06), prnd.uniform(-0.06, 0.06), prnd.uniform(0, 6.28)))
    # oregano
    bm = bmesh.new()
    for _ in range(46):
        t, fr, ang, ln = prnd.uniform(0.15, 0.86), prnd.uniform(0.08, 0.92), prnd.uniform(0, 6.28), prnd.uniform(0.0009, 0.0019)
        an = -HALF + 2 * HALF * fr; cx, cy, cz = TIP[0] + RAD * t * math.cos(an), TIP[1] + RAD * t * math.sin(an), 0.0014 + zt(t) + 0.0011
        dx, dy = math.cos(ang) * ln, math.sin(ang) * ln; ox, oy = -math.sin(ang) * ln * 0.4, math.cos(ang) * ln * 0.4
        bm.faces.new([bm.verts.new((cx + sx * dx + sy * ox, cy + sx * dy + sy * oy, cz)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    solid("oregano", bm, flat("oregano", (0.05, 0.09, 0.02), rough=0.8), pz)
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    pts = [world_to_camera_view(scene, cam, hoja.matrix_world @ Vector((v * HH, -u * HW, 0.0))) for u, v in ((-0.5, 0.5), (0.5, 0.5), (0.5, -0.5), (-0.5, -0.5))]
    json.dump({"poly": [[round(q.x, 4), round(1 - q.y, 4)] for q in pts]}, open(os.path.join(ROOT, "web", f"hoja{VAR}.json"), "w"))
if SHOT == "info":                                             # where each card lands on screen, for the page's click targets
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update(); zones = []
    for face, ob in board_cards:
        pts = [world_to_camera_view(scene, cam, ob.matrix_world @ Vector((sx * 0.0315, sy * 0.044, 0))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        zones.append({"card": face, "poly": [[round(q.x, 4), round(1 - q.y, 4)] for q in pts]})
    json.dump(zones, open(os.path.join(ROOT, "web", "info_cards_v.json" if RES[1] > RES[0] else "info_cards.json"), "w"))
ANIM = arg("--anim", 0, 1, int); SWAY = arg("--sway", 1.0, 1, float)
if FILM_KEY:
    # One move per shot, slow and in one direction, eased at both ends, with a few millimetres of hand-held life on top.
    # Each entry gives where the camera is, what it looks at and what is sharp, at the start and at the end.
    V = Vector; P, L, F = V(pos), V(look), V(focus)
    fwd = (L - P).normalized(); right = fwd.cross(V((0, 0, 1))).normalized()
    nw = near.matrix_world
    if FILM_KEY == "1_cartel": mv = (P - V((0, 0, 0.05)), P, L, L, P + fwd * 1.3, F)                 # out of focus, then the tubes snap sharp while the camera rises
    elif FILM_KEY == "2_patio": mv = (P, P + V((-0.1, 0.4, 0)), L, L, F, F)                          # a slow push towards the near table
    elif FILM_KEY == "3_cowork": mv = (P - right * 0.125, P + right * 0.125, L, L, F, F)             # sideways along the glass
    elif FILM_KEY == "4_mesa":                                                                      # sliding just above the felt, the row of cards sharp
        cs = [ob.matrix_world.translation for _, ob in board_cards]; cc = sum(cs, V()) / len(cs)
        aim = cc + (L - cc).normalized() * 0.9; aim.z = 0.86
        mv = (P - right * 0.075 + V((0, 0, -0.02)), P + right * 0.075 + V((0, 0, -0.02)), aim, aim, cc, cc)
    elif FILM_KEY == "5_detalle":
        glass_p = nw @ V((-0.5, -0.3, 0.80)); chips = [o.matrix_world.translation for o in near.children_recursive if o.name.startswith("chip")]
        chip_p = min(chips, key=lambda c: (c - glass_p).length + (10 if (c - glass_p).length < 0.12 else 0))   # the nearest stack that is not right against the glass
        mid = (glass_p + chip_p) / 2; side = (chip_p - glass_p); side.z = 0; side.normalize(); back = V((0, 0, 1)).cross(side)
        if (back.dot(V((0, 8, 0)) - mid)) > 0: back = -back                                          # camera on the side away from the sign, so the sign is the blur behind
        cp = mid + back * 1.0 + V((0, 0, 0.13))
        mv = (cp, cp + side * 0.02, mid + V((0, 0, 0.03)), mid + V((0, 0, 0.03)), glass_p, chip_p)   # rack focus from the glass to the chips
    elif FILM_KEY == "6_hoja": mv = (P + V((0, 0, 0.2)), P, L, L, F, F)                              # down towards the sheet
    N = FILM[FILM_KEY][1]; out = os.path.join(ROOT, "renders", NAME); os.makedirs(out, exist_ok=True)
    scene.render.use_persistent_data = True; scene.render.use_motion_blur = True; scene.render.motion_blur_shutter = 0.5
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "16"
    ease = lambda t: t * t * (3 - 2 * t)
    def pose(f):
        t = f / (N - 1); e = ease(t); ef = ease(min(1.0, t / 0.6)) if FILM_KEY in ("1_cartel", "5_detalle") else e   # focus pulls finish early and hold
        sh = V((0.0022 * math.sin(t * 9.1 + 1.0) + 0.0012 * math.sin(t * 23.0), 0.0015 * math.sin(t * 7.3 + 2.0), 0.0020 * math.sin(t * 11.7 + 0.5) + 0.0010 * math.sin(t * 29.0)))
        p = mv[0].lerp(mv[1], e) + sh; l = mv[2].lerp(mv[3], e); fo = mv[4].lerp(mv[5], ef)
        return p, (l - p).to_track_quat("-Z", "Y").to_euler(), max(0.05, (fo - p).dot((l - p).normalized()))
    B0 = 200                                                   # after the card-dealing keys, so the board is already down
    scene.frame_start = B0; scene.frame_end = B0 + N - 1
    for f in range(N):                                         # keyframed, so the motion blur knows where the camera is going
        p, r, d = pose(f); cam.location = p; cam.rotation_euler = r; cam_d.dof.focus_distance = d
        cam.keyframe_insert("location", frame=B0 + f); cam.keyframe_insert("rotation_euler", frame=B0 + f); cam_d.dof.keyframe_insert("focus_distance", frame=B0 + f)
    ONLY = arg("--frame", -1, 1, int)
    for f in (range(N) if ONLY < 0 else [ONLY]):
        fp = os.path.join(out, f"{f:04d}.png")
        if os.path.exists(fp): continue
        scene.frame_set(B0 + f); scene.render.filepath = fp; bpy.ops.render.render(write_still=True); print("WROTE", fp, flush=True)
    argv.append("--norender"); ANIM = 0
if "--deal" in argv:
    out = os.path.join(ROOT, "renders", NAME); os.makedirs(out, exist_ok=True)
    scene.render.use_persistent_data = True; scene.render.use_motion_blur = True; scene.render.motion_blur_shutter = 0.5
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "16"
    for f in range(1, DEAL_END + 1):
        fp = os.path.join(out, f"{f:04d}.png")
        if os.path.exists(fp): continue
        prev = os.path.join(out, f"{f - 1:04d}.png")
        if f > 1 and not any(a - 1 <= f <= b + 1 for a, b in MOVES) and os.path.exists(prev):   # nothing moves: same picture as the frame before
            shutil.copyfile(prev, fp); print("COPIED", fp, flush=True); continue
        scene.frame_set(f); scene.render.filepath = fp; bpy.ops.render.render(write_still=True); print("WROTE", fp, flush=True)
    argv.append("--norender"); ANIM = 0
if ANIM:
    # a seamless loop: the camera drifts on a small closed figure (a slow hand-held sway) and keeps looking at the same point
    out = os.path.join(ROOT, "renders", NAME); os.makedirs(out, exist_ok=True)
    scene.render.use_persistent_data = True
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "16"
    right = cam.matrix_world.to_3x3() @ Vector((1, 0, 0)); p0 = Vector(pos)
    for f in range(ANIM):
        fp = os.path.join(out, f"{f:04d}.png")
        if os.path.exists(fp): continue
        th = 2 * math.pi * f / ANIM
        cam.location = p0 + SWAY * (right * (0.045 * math.sin(th)) + Vector((0, 0.03 * (1 - math.cos(th)) / 2, 0.012 * math.sin(2 * th))))
        cam.rotation_euler = (Vector(look) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = fp; bpy.ops.render.render(write_still=True); print("WROTE", fp, flush=True)
elif "--todas" in argv:                                        # every still of the card table in one go (the scene is built once): all cards, then each one missing
    scene.render.use_persistent_data = True
    for c in ["none"] + [face for face, ob in board_cards]:
        png = os.path.join(ROOT, "renders", f"{NAME}_{c}.png")
        if os.path.exists(png): continue
        for face, ob in board_cards: ob.hide_render = face == c
        scene.render.image_settings.file_format = "OPEN_EXR"; scene.render.image_settings.color_depth = "16"
        scene.render.filepath = os.path.join(ROOT, "renders", f"{NAME}_{c}.exr"); bpy.ops.render.render(write_still=True)
        scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "8"
        bpy.data.images["Render Result"].save_render(png); print("WROTE", png, flush=True)
elif "--norender" not in argv:
    bpy.ops.render.render(write_still=True)
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "8"
    bpy.data.images["Render Result"].save_render(os.path.join(ROOT, "renders", NAME + ".png"))
    import numpy as np
    im = bpy.data.images.load(scene.render.filepath); w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(px)
    px.reshape(h, w, 4).astype(np.float16).tofile(os.path.join(ROOT, "renders", NAME + ".f16"))
    print("WROTE", scene.render.filepath)
