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
NAME = arg("--name", "preview" if MODE == "preview" else "plate")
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
        nt.links.new(geo.outputs["Normal"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], gt.inputs[0])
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
box("garden_wall", (-W - 7.5, YC, 2.4), (0.3, LEN, 4.8), M["concrete"], bevel=0)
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
m_screen_on = emit("screen_on", (0.45, 0.6, 1.0), 14.0)
def monitor(loc, rz, on=False):
    e = link(bpy.data.objects.new("monitor", None)); e.location = loc; e.rotation_euler.z = rz
    box("m_body", (0, 0, 0.3), (0.62, 0.03, 0.37), M["black_plastic"], bevel=0.004, parent=e)
    box("m_screen", (0, -0.016, 0.3), (0.59, 0.002, 0.34), m_screen_on if on else m_screen_off, bevel=0, parent=e)
    box("m_neck", (0, 0.03, 0.12), (0.05, 0.03, 0.24), M["alu"], bevel=0.004, parent=e)
    box("m_foot", (0, 0.03, 0.006), (0.24, 0.18, 0.012), M["alu"], bevel=0.004, parent=e)
desk_h = asset("metal_office_desk")["height"]
for row, dx in enumerate((W + 1.35, W + 3.9)):
    k = 0
    y = Y1 - 1.5
    while y > Y0 + 1.5:
        rz = math.pi / 2 if row == 0 else -math.pi / 2
        place("metal_office_desk", (dx, y, 0), rz + rnd.uniform(-0.02, 0.02))
        side = 1 if row == 0 else -1
        place("modern_arm_chair_01", (dx - side * rnd.uniform(0.75, 1.0), y + rnd.uniform(-0.25, 0.25), 0), -rz * 1.0 + math.pi + rnd.uniform(-0.9, 0.9))
        monitor((dx + side * 0.18, y + rnd.uniform(-0.2, 0.2), desk_h), -side * math.pi / 2 + rnd.uniform(-0.12, 0.12), on=(row == 0 and k == 4))
        if rnd.random() < 0.5: place("classic_laptop", (dx - side * 0.1, y + rnd.choice((-0.5, 0.5)), desk_h), rnd.uniform(0, 6.28))
        y -= 1.9; k += 1
for dx in (W + 1.6, W + 4.2):
    for y in (-7.0, -2.2, 2.6, 6.6):
        place("mounted_fluorescent_lights", (dx, y, H + 0.1 - asset("mounted_fluorescent_lights")["height"]), math.pi / 2)
box("office_glow", (W + 4.2, 6.6, H + 0.0), (0.1, 1.1, 0.02), emit("tube_on", (1.0, 0.95, 0.85), 9.0), bevel=0)      # one tube left on at the back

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
    place("fern_02", (-W + rnd.uniform(-0.5, -0.1), y + rnd.uniform(-0.8, 0.8), 0), rnd.uniform(0, 6.28), height=rnd.uniform(0.5, 0.8), variant=rnd.randrange(12))
# back wall: tall growth climbing the concrete, a planter bed along its foot
box("bed", (-0.4, Y1 - 0.32, 0.16), (4.9, 0.55, 0.32), M["concrete"], bevel=0.01)
for x, mid, hgt in ((-2.6, "shrub_03", 2.5), (-1.7, "shrub_04", 1.5), (-0.7, "shrub_02", 1.7), (0.2, "shrub_03", 1.4), (1.2, "shrub_04", 2.3), (2.0, "shrub_02", 2.6)):
    place(mid, (x, Y1 - 0.42, 0.3), rnd.uniform(0, 6.28), height=hgt, squash=(1.0, 0.5, 1.0), maxw=1.7, variant=rnd.randrange(12))
# right: big potted plants against the glazing, the largest in the near foreground
for (x, y), v, hgt in (((2.45, -4.6), "a", 2.7), ((2.45, 0.6), "c", 2.5), ((2.4, 3.2), "b", 2.3)):
    z = pot((x, y), 0.3 if hgt > 2.2 else 0.25, 0.55 if hgt > 2.2 else 0.45)
    place("pachira_aquatica_01", (x, y, z), rnd.uniform(0, 6.28), height=hgt, variant=v)
place("potted_plant_02", (2.35, -2.2, 0), rnd.uniform(0, 6.28), height=1.25)

# ------------------------------------------------------------------------------------ poker tables
CHIPS = {k: image_mat(f"chip_{k}", A("poker", f"chip_p{k}.png"), 0.039, 0.039, 0.4) for k in (5, 25, 100, 500)}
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
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co = Vector((v.co.x * 0.063, v.co.y * 0.088, v.co.z * 0.0003))
        me = bpy.data.meshes.new(f"card_{key}"); bm.to_mesh(me); bm.free()
        me.materials.append(image_mat(f"card_{key}", A("poker", f"card_{face}.png") if face else A("poker", "card_back.png"), 0.063, 0.088, 0.35, back=A("poker", "card_back.png") if face else None))
        card_me[key] = me
    ob = link(bpy.data.objects.new("card", card_me[key]), parent); ob.location = (x, y, z); ob.rotation_euler.z = rz
m_dealer = image_mat("dealer", A("poker", "dealer.png"), 0.056, 0.056, 0.3)
chair_h = asset("dining_chair_02")["height"]

def poker_table(x, y, rz, seats_skip=(), messy=0.25):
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
            place("dining_chair_02", (sx + d.x * pull, sy + d.y * pull, 0), face + rnd.uniform(-messy, messy) * 1.6, parent=e)
        for c in range(2): card(e, inx + c * 0.03 - 0.015, iny + c * 0.006, T + 0.0003 + c * 0.0004, face + rnd.uniform(-0.5, 0.5) + c * 0.3)
        tx, ty = (-iny, inx) if abs(sy) > 0.1 else (0, 1); nrm = math.hypot(tx, ty) or 1; tx, ty = (1, 0) if abs(sy) > 0.1 else (0, 1)
        for s in range(rnd.randint(1, 4)):
            chip_stack(e, inx + tx * (0.085 + s * 0.043) * (1 if abs(sy) > 0.1 else 0) + (0.0 if abs(sy) > 0.1 else -math.copysign(0.02, sx)),
                       iny + (0 if abs(sy) > 0.1 else 0.085 + s * 0.043) - (math.copysign(0.07, sy) if abs(sy) > 0.1 else 0), T, rnd.randint(3, 16), rnd.choice((5, 25, 25, 100, 500)))
    for i, face in enumerate(("10H", "1S", "6H", "9D", "7S")): card(e, (i - 2) * 0.072, 0.03, T + 0.0003, rnd.uniform(-0.05, 0.05), face)
    for i in range(9):
        chip_stack(e, rnd.gauss(0, 0.09), -0.11 + rnd.gauss(0, 0.035), T, rnd.randint(1, 7), rnd.choice((5, 25, 100, 500)))
    d = cyl("dealer", (0.42, 0.1, T + 0.003), 0.028, 0.006, m_dealer, parent=e, segs=40, bevel=0.001)
    return e

# one table right in front of the camera, two thrown to the far end under the sign
poker_table(-0.55, -5.0, 0.2, seats_skip=(0, 1), messy=0.3)
poker_table(-1.35, 4.9, -0.1)
poker_table(1.45, 5.5, 0.22)

# -------------------------------------------------------------------------------------- neon sign
# LED-neon lettering on a clear acrylic panel held off the beam by four standoffs; one fixing has
# slipped, so it hangs a few degrees off level. Mark + lowercase wordmark.
sign = link(bpy.data.objects.new("sign", None))
SW, SH = 2.5, 0.72
m_neon = emit("neon", (1.0, 0.8, 0.4), 12.0)
box("panel", (0, 0, 0), (SW, 0.006, SH), M["acrylic"], bevel=0.002, parent=sign)
for sx in (-1, 1):
    for sz in (-1, 1):
        o = cyl("standoff", (sx * (SW / 2 - 0.07), 0.02, sz * (SH / 2 - 0.07)), 0.011, 0.06, M["chrome"], parent=sign, segs=24, bevel=0.002); o.rotation_euler.x = math.pi / 2
def run_ops_on(ob, fn):
    with bpy.context.temp_override(active_object=ob, object=ob, selected_objects=[ob], selected_editable_objects=[ob]): fn()
def neon_from_curve(cu, name):
    """flat curve outlines -> the strip that follows them: thin the glyph, give it depth and a round face"""
    cu.dimensions = "2D"; cu.fill_mode = "BOTH"; cu.extrude = 0.006; cu.bevel_depth = 0.004; cu.bevel_resolution = 3
    cu.materials.append(m_neon)
    ob = link(bpy.data.objects.new(name, cu), sign)
    ob.rotation_euler.x = math.pi / 2                       # stand it up, facing -y (the camera)
    return ob
font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf")
txt = bpy.data.curves.new("wordmark", "FONT"); txt.body = "platanus"; txt.font = font; txt.size = 0.5; txt.space_character = 1.06
txt.offset = -0.0105                                         # thins the bold strokes into a tube-width line
word = neon_from_curve(txt, "wordmark")
logo = json.load(open(A("poker", "logo.json")))
mk = bpy.data.curves.new("mark", "CURVE"); mh = 0.46; vb = logo["viewbox"]; ks = mh / 32.0
for poly in logo["polys"]:
    sp = mk.splines.new("POLY"); pts = poly[::3]; sp.points.add(len(pts) - 1); sp.use_cyclic_u = True
    for q, (px, py) in zip(sp.points, pts): q.co = (px * ks, (32.0 - py) * ks, 0, 1)
mk.offset = -0.012
mark = neon_from_curve(mk, "mark")
bpy.context.view_layer.update()
ww = word.dimensions.x
total = mh * 0.95 + 0.13 + ww
mark.location = (-total / 2, -0.012, -mh / 2); word.location = (-total / 2 + mh * 0.95 + 0.13, -0.012, -0.17)
tube("lead", [(SW / 2 - 0.2, 0.01, -SH / 2 + 0.06), (SW / 2 - 0.1, 0.03, -SH / 2 - 0.25), (SW / 2 + 0.25, 0.05, -SH / 2 - 0.5), (SW / 2 + 0.9, 0.05, -SH / 2 - 0.42)], 0.004, M["rubber"], parent=sign)
# the light the tubes throw, as an area light the camera does not see (keeps the tubes themselves readable)
kl = bpy.data.lights.new("neon_throw", "AREA"); kl.shape = "RECTANGLE"; kl.size = 2.1; kl.size_y = 0.4; kl.energy = 1500.0; kl.color = (1.0, 0.8, 0.42); kl.spread = math.radians(170)
ko = link(bpy.data.objects.new("neon_throw", kl), sign); ko.location = (0, -0.05, 0); ko.rotation_euler = (math.radians(-68), 0, 0)
ko.visible_camera = False; ko.visible_glossy = False
sign.location = (-0.45, Y1 - 0.47, 2.97); sign.rotation_euler = Euler((math.radians(4), math.radians(-6.5), 0), "XYZ")

# ------------------------------------------------------------------------------- world, camera, render
world = bpy.data.worlds.new("night"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.012, 0.022, 0.085, 1); bg.inputs["Strength"].default_value = 1.0

cam_d = bpy.data.cameras.new("cam"); cam = link(bpy.data.objects.new("cam", cam_d)); scene.camera = cam
OVERSCAN = 1.14                                             # room for the mouse look in the viewer
view_h = math.radians(56.0)                                 # what the viewer shows
cam_d.sensor_width = 36.0; cam_d.lens = 18.0 / (OVERSCAN * math.tan(view_h / 2))
cam.location = (0.3, -7.6, 1.5)
tgt = Vector((0.0, 8.0, 1.25)); cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cam_d.clip_start = 0.05; cam_d.clip_end = 100

hide_sources()

scene.render.engine = "CYCLES"
cy = scene.cycles
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "METAL"; prefs.get_devices()
    for d in prefs.devices: d.use = True
    cy.device = "GPU"
except Exception as ex: print("WARN gpu", ex)
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02 if MODE == "preview" else 0.006
cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"
cy.max_bounces = 8; cy.diffuse_bounces = 4; cy.glossy_bounces = 5; cy.transmission_bounces = 8; cy.transparent_max_bounces = 16
cy.sample_clamp_indirect = 12.0; cy.caustics_reflective = False; cy.caustics_refractive = False
scene.render.resolution_x, scene.render.resolution_y = RES; scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "None"; scene.view_settings.exposure = arg("--ev", 0.0, 1, float)
scene.render.image_settings.file_format = "OPEN_EXR"; scene.render.image_settings.color_depth = "16"; scene.render.image_settings.exr_codec = "ZIP"
scene.render.filepath = os.path.join(ROOT, "renders", NAME + ".exr")
json.dump({"overscan": OVERSCAN, "view_hfov_deg": 56.0, "res": RES}, open(os.path.join(ROOT, "renders", NAME + ".json"), "w"))
if "--save" in argv: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", "patio.blend"))
if "--norender" not in argv:
    bpy.ops.render.render(write_still=True)
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "8"
    bpy.data.images["Render Result"].save_render(os.path.join(ROOT, "renders", NAME + ".png"))
    import numpy as np
    im = bpy.data.images.load(scene.render.filepath); w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(px)
    px.reshape(h, w, 4).astype(np.float16).tofile(os.path.join(ROOT, "renders", NAME + ".f16"))
    print("WROTE", scene.render.filepath)
