"""The apartment under the terrace, at night, mess and all. Built from 39 phone photos: concrete bar buried in groceries and
books, galley kitchen, grey sofa on the brick wall, long desk under a zigzag of bulbs, the stair with boxes on its steps.
  Blender -b --factory-startup --python depto/depto.py -- --cam living|barra|escritorio|cocina [--res W H] [--samples N] [--name x]

x east (kitchen at 0, desk window at 11.5), y north (concrete/stair wall at 0, brick sofa wall at 6.6), z up, metres.
"""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector, Matrix, Euler, noise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default, n=1, cast=str):
    if name not in argv: return default
    i = argv.index(name)
    v = [cast(x) for x in argv[i + 1:i + 1 + n]]
    return v[0] if n == 1 else v
RES = arg("--res", [960, 540], 2, int)
SAMPLES = arg("--samples", 160, 1, int)
CAM = arg("--cam", "living")
NAME = arg("--name", CAM)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
A = lambda *p: os.path.join(ROOT, "assets", *p)
rnd = random.Random(8476)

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

def N(nt, kind, **kw):
    n = nt.nodes.new(kind)
    for k, v in kw.items():
        if k in n.inputs: n.inputs[k].default_value = v
        else: setattr(n, k, v)
    return n
def mth(nt, op, a, b=None, c=None):
    n = nt.nodes.new("ShaderNodeMath"); n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: nt.links.new(v, n.inputs[i])
    return n.outputs[0]
def wall_uv(nt):
    """(along the wall, height) whichever way the wall faces"""
    tc = N(nt, "ShaderNodeTexCoord"); geo = N(nt, "ShaderNodeNewGeometry")
    sp = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
    sn = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sn.inputs[0])
    ax = mth(nt, "ABSOLUTE", sn.outputs["X"])
    u = mth(nt, "ADD", mth(nt, "MULTIPLY", sp.outputs["Y"], ax), mth(nt, "MULTIPLY", sp.outputs["X"], mth(nt, "SUBTRACT", 1.0, ax)))
    cv = N(nt, "ShaderNodeCombineXYZ"); nt.links.new(u, cv.inputs[0]); nt.links.new(sp.outputs["Z"], cv.inputs[1])
    return cv.outputs[0], tc.outputs["Object"]

# --------------------------------------------------------------------------------------- materials
def brick_mat():
    """old handmade brick: uneven reds and blacks, sandy mortar set back"""
    m, nt, p = new_mat("brick"); uv, co = wall_uv(nt)
    wob = N(nt, "ShaderNodeTexNoise", Scale=9.0, Detail=2.0); nt.links.new(uv, wob.inputs["Vector"])        # courses that are not ruler-straight
    mixv = N(nt, "ShaderNodeMix", data_type="VECTOR"); mixv.inputs["Factor"].default_value = 0.004
    nt.links.new(uv, mixv.inputs["A"]); nt.links.new(wob.outputs["Color"], mixv.inputs["B"])
    br = N(nt, "ShaderNodeTexBrick", Scale=1.0); br.offset = 0.5
    br.inputs["Brick Width"].default_value = 0.235; br.inputs["Row Height"].default_value = 0.072; br.inputs["Mortar Size"].default_value = 0.011
    br.inputs["Mortar Smooth"].default_value = 0.25; br.inputs["Bias"].default_value = -0.15
    br.inputs["Color1"].default_value = (0.30, 0.085, 0.045, 1); br.inputs["Color2"].default_value = (0.085, 0.045, 0.035, 1); br.inputs["Mortar"].default_value = (0.20, 0.18, 0.155, 1)
    nt.links.new(mixv.outputs["Result"], br.inputs["Vector"])
    nz = N(nt, "ShaderNodeTexNoise", Scale=14.0, Detail=6.0, Roughness=0.7); nt.links.new(co, nz.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["To Min"].default_value = 0.55; mr.inputs["To Max"].default_value = 1.35; nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    mul = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); mul.inputs["Factor"].default_value = 1.0
    nt.links.new(br.outputs["Color"], mul.inputs["A"]); nt.links.new(mr.outputs["Result"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], p.inputs["Base Color"])
    fine = N(nt, "ShaderNodeTexNoise", Scale=90.0, Detail=4.0); nt.links.new(co, fine.inputs["Vector"])
    h = mth(nt, "ADD", mth(nt, "MULTIPLY", mth(nt, "SUBTRACT", 1.0, br.outputs["Fac"]), 1.0), mth(nt, "ADD", mth(nt, "MULTIPLY", fine.outputs["Fac"], 0.25), mth(nt, "MULTIPLY", nz.outputs["Fac"], 0.5)))
    b = N(nt, "ShaderNodeBump", Strength=1.0, Distance=0.012); nt.links.new(h, b.inputs["Height"]); nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
    p.inputs["Roughness"].default_value = 0.88
    return m
def plank_mat():
    """grey-brown wood-look planks, a little sheen"""
    m, nt, p = new_mat("planks"); tc = N(nt, "ShaderNodeTexCoord"); co = tc.outputs["Object"]
    br = N(nt, "ShaderNodeTexBrick", Scale=1.0); br.offset = 0.37
    br.inputs["Brick Width"].default_value = 1.2; br.inputs["Row Height"].default_value = 0.19; br.inputs["Mortar Size"].default_value = 0.0015; br.inputs["Bias"].default_value = 0.0
    br.inputs["Color1"].default_value = (0.21, 0.175, 0.145, 1); br.inputs["Color2"].default_value = (0.36, 0.33, 0.30, 1); br.inputs["Mortar"].default_value = (0.03, 0.025, 0.02, 1)
    nt.links.new(co, br.inputs["Vector"])
    mp = N(nt, "ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.2, 22.0, 1.0); nt.links.new(co, mp.inputs["Vector"])
    g = N(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=8.0, Roughness=0.68); g.inputs["Distortion"].default_value = 1.4; nt.links.new(mp.outputs["Vector"], g.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 0.3; mr.inputs["From Max"].default_value = 0.7; mr.inputs["To Min"].default_value = 0.5; mr.inputs["To Max"].default_value = 1.3
    nt.links.new(g.outputs["Fac"], mr.inputs["Value"])
    mul = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); mul.inputs["Factor"].default_value = 1.0
    nt.links.new(br.outputs["Color"], mul.inputs["A"]); nt.links.new(mr.outputs["Result"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], p.inputs["Base Color"])
    rr = N(nt, "ShaderNodeMapRange"); rr.inputs["To Min"].default_value = 0.28; rr.inputs["To Max"].default_value = 0.5; nt.links.new(g.outputs["Fac"], rr.inputs["Value"]); nt.links.new(rr.outputs["Result"], p.inputs["Roughness"])
    b = N(nt, "ShaderNodeBump", Strength=0.35, Distance=0.002); nt.links.new(mth(nt, "SUBTRACT", mth(nt, "MULTIPLY", g.outputs["Fac"], 0.3), br.outputs["Fac"]), b.inputs["Height"]); nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
    return m
def cloth_mat(name, color, scale=900.0, sheen=0.4):
    m, nt, p = new_mat(name); tc = N(nt, "ShaderNodeTexCoord")
    nz = N(nt, "ShaderNodeTexNoise", Scale=scale, Detail=2.0); nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    big = N(nt, "ShaderNodeTexNoise", Scale=6.0, Detail=3.0); nt.links.new(tc.outputs["Object"], big.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["To Min"].default_value = 0.8; mr.inputs["To Max"].default_value = 1.15; nt.links.new(big.outputs["Fac"], mr.inputs["Value"])
    mul = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); mul.inputs["Factor"].default_value = 1.0; mul.inputs["A"].default_value = (*color, 1)
    nt.links.new(mr.outputs["Result"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], p.inputs["Base Color"])
    b = N(nt, "ShaderNodeBump", Strength=0.3, Distance=0.0008); nt.links.new(nz.outputs["Fac"], b.inputs["Height"]); nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
    p.inputs["Roughness"].default_value = 0.92; p.inputs["Sheen Weight"].default_value = sheen
    return m
def tinted(name, color, rough=0.02):
    m, nt, p = new_mat(name); p.inputs["Base Color"].default_value = (*color, 1); p.inputs["Transmission Weight"].default_value = 1.0
    p.inputs["Roughness"].default_value = rough; p.inputs["IOR"].default_value = 1.5
    return m
def screen_mat(name, color, strength, card=True):
    """a lit display: a field of colour with a pale card in the middle"""
    m, nt, p = new_mat(name); tc = N(nt, "ShaderNodeTexCoord"); sp = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Generated"], sp.inputs[0])
    inx = mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", sp.outputs["X"], 0.5)), 0.16); inz = mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", sp.outputs["Z"], 0.5)), 0.2)
    mix = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(mth(nt, "MULTIPLY", mth(nt, "MULTIPLY", inx, inz), 1.0 if card else 0.0), mix.inputs["Factor"])
    mix.inputs["A"].default_value = (*color, 1); mix.inputs["B"].default_value = (0.75, 0.82, 1.0, 1)
    p.inputs["Base Color"].default_value = (0, 0, 0, 1); p.inputs["Roughness"].default_value = 0.15
    nt.links.new(mix.outputs["Result"], p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value = strength
    return m

M = {
    "brick": brick_mat(), "planks": plank_mat(),
    "concrete": pbr("concrete", "concrete_wall_008", 2.2, tint=(0.82, 0.82, 0.80), rough=(0.5, 0.95)),
    "bar": pbr("bar", "concrete_wall_008", 1.1, tint=(0.72, 0.68, 0.60), rough=(0.3, 0.75), bump=1.4),
    "plaster": pbr("plaster", "white_plaster_02", 2.0, tint=(0.86, 0.85, 0.82), rough=(0.6, 1.0), bump=0.25),
    "grey_wall": flat("grey_wall", (0.36, 0.38, 0.38), 0.8),
    "white_lac": flat("white_lac", (0.80, 0.79, 0.76), 0.22, coat=0.6), "white_frame": flat("white_frame", (0.78, 0.78, 0.76), 0.35),
    "oak": pbr("oak", "rough_wood", 1.2, tint=(1.0, 0.60, 0.30), rough=(0.3, 0.6), bump=0.3, coat=0.4),
    "desk": flat("desk", (0.60, 0.47, 0.32), 0.42, coat=0.25),
    "dark_wood": pbr("dark_wood", "rough_wood", 0.8, tint=(0.5, 0.26, 0.14), rough=(0.25, 0.5), bump=0.4, coat=0.5),
    "steel": flat("steel", (0.55, 0.55, 0.56), 0.28, metal=1.0), "brass": flat("brass", (0.72, 0.52, 0.22), 0.25, metal=1.0),
    "black_metal": flat("black_metal", (0.015, 0.015, 0.017), 0.4, metal=1.0), "black_plastic": flat("black_plastic", (0.012, 0.012, 0.014), 0.38),
    "black_gloss": flat("black_gloss", (0.006, 0.006, 0.008), 0.08, coat=1.0), "rubber": flat("rubber", (0.01, 0.01, 0.01), 0.7),
    "sofa": cloth_mat("sofa", (0.25, 0.23, 0.21), 700), "mesh": cloth_mat("mesh", (0.012, 0.012, 0.013), 1400, 0.1),
    "lilac": cloth_mat("lilac", (0.42, 0.33, 0.50), 500, 0.8), "cream": cloth_mat("cream", (0.55, 0.50, 0.42), 500, 0.8),
    "blind": cloth_mat("blind", (0.62, 0.60, 0.55), 1200, 0.0), "beanbag": cloth_mat("beanbag", (0.10, 0.13, 0.24), 600, 0.3),
    "backpack": cloth_mat("backpack", (0.16, 0.17, 0.18), 1000, 0.1), "shark": cloth_mat("shark", (0.16, 0.26, 0.36), 800, 1.0),
    "wicker": cloth_mat("wicker", (0.42, 0.26, 0.12), 180, 0.0),
    "glass": glass("glass", 1.5), "clear": tinted("clear", (0.95, 0.97, 0.96)), "green_glass": tinted("green_glass", (0.05, 0.22, 0.08)), "amber": tinted("amber", (0.55, 0.30, 0.08)),
    "cola": tinted("cola", (0.10, 0.02, 0.01), 0.03), "red_drink": tinted("red_drink", (0.75, 0.04, 0.05), 0.03), "oil": tinted("oil", (0.85, 0.65, 0.12), 0.03),
    "cardboard": pbr("cardboard", "rough_linen", 0.6, tint=(0.62, 0.44, 0.26), rough=(0.7, 0.95), bump=0.2),
    "paper": flat("paper", (0.80, 0.78, 0.72), 0.7), "white_plastic": flat("white_plastic", (0.82, 0.82, 0.80), 0.3, coat=0.4),
    "bag_white": flat("bag_white", (0.85, 0.85, 0.84), 0.22, coat=0.6), "orange": flat("orange", (0.85, 0.22, 0.02), 0.35, coat=0.5), "yellow": flat("yellow", (0.85, 0.62, 0.03), 0.4),
    "banana": flat("banana", (0.85, 0.62, 0.06), 0.45), "citrus": flat("citrus", (0.95, 0.42, 0.03), 0.5), "red": flat("red", (0.6, 0.03, 0.03), 0.3, coat=0.5),
    "blue_box": flat("blue_box", (0.02, 0.10, 0.48), 0.35, coat=0.3), "lime": flat("lime", (0.72, 0.86, 0.20), 0.45), "bread": flat("bread", (0.40, 0.23, 0.10), 0.55, coat=0.35),
    "alu": flat("alu", (0.30, 0.30, 0.32), 0.3, metal=1.0), "heater": flat("heater", (0.12, 0.06, 0.035), 0.35, metal=1.0), "soil": flat("soil", (0.03, 0.022, 0.015), 1.0),
    "tv": screen_mat("tv", (0.05, 0.16, 0.9), 2.6), "laptop_screen": screen_mat("laptop_screen", (0.08, 0.14, 0.5), 2.0),
}
def emit2(name, color, s): return emit(name, color, s)
m_fil = emit2("filament", (1.0, 0.62, 0.3), 120.0); m_led = emit2("led", (1.0, 0.86, 0.68), 40.0); m_cool = emit2("cool", (1.0, 0.93, 0.85), 160.0); m_blue = emit2("blue", (0.1, 0.3, 1.0), 30.0)
m_spot = emit2("spot", (1.0, 0.82, 0.6), 25.0); m_step = emit2("step", (0.6, 0.75, 1.0), 12.0)

# ------------------------------------------------------------------------------------------ shapes
def soft(name, c, s, mat, r=0.06, rz=0.0, parent=None, sub=2):
    """a cushion: a box with fat rounded edges and a slight belly"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(r, min(s) * 0.48), segments=6, profile=0.5, affect="EDGES")
    ob = mesh_obj(name, bm, [mat], smooth=True, parent=parent); ob.location = c; ob.rotation_euler.z = rz
    return ob
def blob(name, c, s, mat, seed=0, lump=0.25, freq=1.6, parent=None, flat_base=True):
    """a lumpy soft thing (bag, bean bag, heap of cloth): a sphere pushed about by noise and sat on the floor"""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        n = noise.noise(v.co * freq + Vector((seed * 7.3, seed * 1.7, seed * 3.1))); f = noise.noise(v.co * freq * 4 + Vector((seed, 0, 0))) * 0.25
        v.co *= 1.0 + lump * (n + f)
        if flat_base and v.co.z < -0.55: v.co.z = -0.55 - (v.co.z + 0.55) * 0.1
        v.co = Vector((v.co.x * s[0] / 2, v.co.y * s[1] / 2, (v.co.z + (0.55 if flat_base else 0)) * s[2] / (1.55 if flat_base else 2)))
    ob = mesh_obj(name, bm, [mat], smooth=True, parent=parent); ob.location = c
    return ob
def drape(name, c, size, mat, seed=0, rz=0.0, sag=0.05):
    """a thrown blanket: a rumpled sheet"""
    n = 26; bm = bmesh.new(); grid = []
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u, v = i / n - 0.5, j / n - 0.5; q = Vector((u * 5, v * 5, seed))
            z = sag * (noise.noise(q) + 0.5 * noise.noise(q * 2.7)) + 0.012
            row.append(bm.verts.new((u * size[0] * (1 + 0.1 * noise.noise(q * 1.3)), v * size[1], z)))
        grid.append(row)
    for j in range(n):
        for i in range(n): bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    ob = mesh_obj(name, bm, [mat], smooth=True); ob.location = c; ob.rotation_euler.z = rz
    so = ob.modifiers.new("solid", "SOLIDIFY"); so.thickness = 0.012; ob.modifiers.new("sub", "SUBSURF").levels = 1
    return ob
def text(name, body, c, size, mat, rot=(math.pi / 2, 0, 0), align="CENTER"):
    cu = bpy.data.curves.new(name, "FONT"); cu.body = body; cu.size = size; cu.align_x = align; cu.extrude = 0.0005; cu.materials.append(mat)
    ob = link(bpy.data.objects.new(name, cu)); ob.location = c; ob.rotation_euler = rot
    return ob
LABELS = [flat(f"label{i}", col, 0.6) for i, col in enumerate(((0.85, 0.82, 0.74), (0.62, 0.06, 0.05), (0.04, 0.07, 0.28), (0.82, 0.62, 0.08), (0.03, 0.03, 0.03), (0.08, 0.30, 0.13)))]
def bottle(c, h=0.3, r=0.035, mat="clear", cap="white_plastic", fill=None, parent=None):
    """body, sloped shoulder, neck, cap, and on most of them a paper label"""
    cyl("bottle", (c[0], c[1], c[2] + h * 0.31), r, h * 0.62, M[mat], segs=20, bevel=r * 0.3, parent=parent)
    cyl("shoulder", (c[0], c[1], c[2] + h * 0.67), r, h * 0.10, M[mat], segs=20, r2=r * 0.38, parent=parent)
    cyl("neck", (c[0], c[1], c[2] + h * 0.84), r * 0.38, h * 0.26, M[mat], segs=14, r2=r * 0.34, parent=parent)
    cyl("cap", (c[0], c[1], c[2] + h * 0.985), r * 0.4, h * 0.035, M[cap], segs=14, parent=parent)
    if fill: cyl("fill", (c[0], c[1], c[2] + h * 0.26), r * 0.93, h * 0.5, M[fill], segs=20, parent=parent)
    k = int(abs(c[0]) * 977 + abs(c[1]) * 613)
    if k % 4: cyl("label", (c[0], c[1], c[2] + h * 0.3), r * 1.012, h * (0.2 + 0.03 * (k % 3)), LABELS[k % 6], segs=20, parent=parent)
def tumbler(c, h=0.12, r=0.035):
    """a drinking glass: thin wall, thick foot, sometimes a finger of something left in it"""
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=24, radius1=r * 0.85, radius2=r, depth=h)
    ob = mesh_obj("tumbler", bm, [M["glass"]], smooth=True); ob.location = (c[0], c[1], c[2] + h / 2); ob.modifiers.new("solid", "SOLIDIFY").thickness = 0.002
    cyl("tumbler_foot", (c[0], c[1], c[2] + 0.005), r * 0.84, 0.01, M["clear"], segs=24)
    if (int(c[0] * 1000) + int(c[1] * 1000)) % 3 == 0: cyl("tumbler_drink", (c[0], c[1], c[2] + 0.02), r * 0.8, 0.022, M[("cola", "oil", "red_drink")[int(c[1] * 100) % 3]], segs=24)
def can(c, mat="red"): cyl("can", (c[0], c[1], c[2] + 0.061), 0.033, 0.122, M[mat], segs=20, bevel=0.004); cyl("can_top", (c[0], c[1], c[2] + 0.123), 0.028, 0.003, M["alu"], segs=20)
BOOKS = [(0.22, 0.03, 0.03), (0.03, 0.06, 0.18), (0.55, 0.52, 0.46), (0.14, 0.05, 0.20), (0.02, 0.02, 0.03), (0.40, 0.24, 0.03), (0.04, 0.14, 0.14), (0.35, 0.35, 0.36), (0.30, 0.10, 0.04), (0.05, 0.12, 0.05), (0.6, 0.58, 0.5), (0.02, 0.02, 0.03)]
book_m = [flat(f"book{i}", col, 0.55, coat=0.15) for i, col in enumerate(BOOKS)]
def books(c, n, rz=0.0, upright=False):
    z = c[2]; r = random.Random(int(c[0] * 100 + c[1] * 1000))
    for i in range(n):
        w, d, t = r.uniform(0.13, 0.17), r.uniform(0.2, 0.25), r.uniform(0.014, 0.045); a = rz + r.uniform(-0.12, 0.12)
        px, py = c[0] + r.uniform(-0.012, 0.012), c[1] + r.uniform(-0.012, 0.012)
        box("book", (px, py, z + t / 2), (w, d, t), r.choice(book_m), bevel=0.0015, rz=a)
        box("pages", (px + 0.004 * math.cos(a), py + 0.004 * math.sin(a), z + t / 2), (w - 0.004, d + 0.002, t - 0.005), M["paper"], bevel=0, rz=a)
        if t > 0.02: box("spine_band", (px - (w / 2) * math.cos(a), py - (w / 2) * math.sin(a), z + t / 2), (0.0012, d * r.uniform(0.3, 0.6), t * 0.45), M["paper"] if i % 3 else M["yellow"], bevel=0, rz=a)
        z += t
    return z
def carton(c, s, mat="cardboard", rz=0.0, label=None):
    box("carton", (c[0], c[1], c[2] + s[2] / 2), s, M[mat], bevel=0.004, rz=rz)
    if label: box("label", (c[0], c[1], c[2] + s[2] * 0.75), (s[0] + 0.002, s[1] + 0.002, s[2] * 0.16), M[label], bevel=0, rz=rz)
def spot(x, y, energy=28.0, size=1.9):
    cyl("downlight", (x, y, H - 0.004), 0.045, 0.008, m_spot, segs=20); cyl("downlight_ring", (x, y, H - 0.002), 0.06, 0.006, M["white_frame"], segs=24)
    li = bpy.data.lights.new("spot", "SPOT"); li.energy = energy * 2.2; li.color = (1.0, 0.80, 0.58); li.spot_size = size; li.spot_blend = 0.7; li.shadow_soft_size = 0.04
    lo = link(bpy.data.objects.new("spot", li)); lo.location = (x, y, H - 0.03)
def bulb(c, energy, color=(1.0, 0.9, 0.78), mat=None, soft_r=0.025):
    li = bpy.data.lights.new("bulb", "POINT"); li.energy = energy; li.color = color; li.shadow_soft_size = soft_r
    lo = link(bpy.data.objects.new("bulb", li)); lo.location = c
    if mat: 
        s = cyl("glow", c, 0.018, 0.03, mat, segs=10); s.visible_shadow = False

def snap(): return {o.name for o in bpy.data.objects}
def shift(before, f):
    """move every root object made since `before` so that its centre lands on f(x, y)"""
    bpy.context.view_layer.update()
    for o in bpy.data.objects:
        if o.name in before or o.parent is not None: continue
        if o.type == "MESH" and len(o.data.vertices):
            cs = [o.matrix_world @ v.co for v in o.data.vertices]; cx = (min(c.x for c in cs) + max(c.x for c in cs)) / 2; cy = (min(c.y for c in cs) + max(c.y for c in cs)) / 2
        elif o.type == "CURVE" and o.data.splines and len(o.data.splines[0].points):
            cs = [o.matrix_world @ Vector(q.co[:3]) for q in o.data.splines[0].points]; cx = sum(c.x for c in cs) / len(cs); cy = sum(c.y for c in cs) / len(cs)
        else: cx, cy = o.location.x, o.location.y
        nx, ny = f(cx, cy); o.location.x += nx - cx; o.location.y += ny - cy
def _sq(t, n=4.0):
    c, s_ = math.cos(t), math.sin(t)
    return (abs(c) ** (2 / n)) * (1 if c >= 0 else -1), (abs(s_) ** (2 / n)) * (1 if s_ >= 0 else -1)
KN = 3.5                                                    # the kitchen is a galley: its north wall sits here, the hall runs behind it

# -------------------------------------------------------------------------------------------- room
LX, LY, H = 11.5, 6.6, 2.45
box("floor", (LX / 2, 2.0, -0.05), (LX + 6, LY + 12, 0.1), M["planks"], bevel=0)
box("ceiling", (LX / 2, LY / 2, H + 0.05), (LX + 0.4, LY + 0.4, 0.1), M["plaster"], bevel=0)
box("west_wall_a", (-0.1, 0.375, H / 2), (0.2, 0.75, H), M["plaster"], bevel=0); box("west_wall_b", (-0.1, (2.75 + LY) / 2, H / 2), (0.2, LY - 2.75, H), M["plaster"], bevel=0); box("west_head", (-0.1, 1.75, H - 0.1), (0.2, 2.0, 0.2), M["plaster"], bevel=0)
# south wall: kitchen plaster, the brick stretch with the front door, then board-formed concrete behind stair and desk
box("s_kitchen", (1.8, -0.1, H / 2), (3.6, 0.2, H), M["plaster"], bevel=0)
box("s_brick", (4.95, -0.1, H / 2), (2.7, 0.2, H), M["brick"], bevel=0)
box("s_concrete", (9.975, -0.1, H / 2), (3.05, 0.2, H), M["concrete"], bevel=0)
box("s_grey", (9.05, -0.085, H / 2), (1.2, 0.2, H), M["grey_wall"], bevel=0)
# north wall: kitchen plaster, the long brick wall, then the slider out to the balcony
box("n_kitchen", (2.65, KN + 0.1, H / 2), (5.3, 0.2, H), M["plaster"], bevel=0)
# the return wall at the west end of the brick, facing the living room, with the tall open doorway into the hall
box("ret_a", (5.2, (KN + 4.35) / 2 + 0.1, H / 2), (0.2, 4.35 - KN - 0.2, H), M["grey_wall"], bevel=0); box("ret_b", (5.2, (5.2 + LY) / 2, H / 2), (0.2, LY - 5.2, H), M["grey_wall"], bevel=0)
box("ret_head", (5.2, 4.775, H - 0.04), (0.2, 0.85, 0.08), M["grey_wall"], bevel=0); box("hall_dark", (4.3, 4.8, H / 2), (1.6, 2.4, H), flat("hall", (0.02, 0.02, 0.024), 0.8), bevel=0)
box("n_brick", (6.85, LY + 0.1, H / 2), (4.3, 0.2, H), M["brick"], bevel=0)
box("n_head", (10.25, LY + 0.1, H - 0.12), (2.5, 0.2, 0.24), M["plaster"], bevel=0)
box("e_wall_s", (LX + 0.1, 1.0, H / 2), (0.2, 2.0, H), M["concrete"], bevel=0)
box("e_head", (LX + 0.1, 4.3, H - 0.12), (0.2, 4.6, 0.24), M["plaster"], bevel=0)
box("e_sill", (LX + 0.1, 4.3, 0.04), (0.2, 4.6, 0.08), M["plaster"], bevel=0)
def window(p0, p1, z0, z1, panes):
    a, b = Vector(p0), Vector(p1); d = b - a; ang = math.atan2(d.y, d.x); cz = (z0 + z1) / 2; hh = z1 - z0
    for i in range(panes + 1):
        c = a + d * (i / panes); box("mullion", (c.x, c.y, cz), (0.07, 0.07, hh), M["white_frame"], bevel=0.005, rz=ang)
    for z in (z0 + 0.03, z1 - 0.03): c = (a + b) / 2; box("win_rail", (c.x, c.y, z), (d.length, 0.07, 0.06), M["white_frame"], bevel=0.005, rz=ang)
    c = (a + b) / 2; box("win_glass", (c.x, c.y, cz), (d.length, 0.008, hh), M["glass"], bevel=0, rz=ang)
window((9.0, LY + 0.1), (LX, LY + 0.1), 0.0, H - 0.24, 2)
window((LX + 0.1, 2.0), (LX + 0.1, 6.6), 0.08, H - 0.24, 2)
box("blind_n", (9.65, LY - 0.02, H - 0.24 - 0.45), (1.2, 0.006, 0.9), M["blind"], bevel=0); box("blind_box_n", (10.25, LY - 0.04, H - 0.28), (2.5, 0.09, 0.09), M["white_frame"], bevel=0.01)
box("blind_e", (LX - 0.02, 5.4, H - 0.24 - 0.55), (0.006, 2.2, 1.1), M["blind"], bevel=0); box("blind_e2", (LX - 0.02, 3.1, H - 0.24 - 0.2), (0.006, 2.2, 0.4), M["blind"], bevel=0)
# front door in the brick, the breaker panel, the intercom
box("door", (4.6, 0.02, 1.03), (0.9, 0.05, 2.06), M["oak"], bevel=0.004)
for x in (4.11, 5.09): box("door_jamb", (x, 0.02, 1.05), (0.07, 0.09, 2.1), M["oak"], bevel=0.004)
box("door_head", (4.6, 0.02, 2.1), (1.05, 0.09, 0.07), M["oak"], bevel=0.004); cyl("door_knob", (4.93, 0.07, 1.0), 0.02, 0.05, M["steel"], segs=16).rotation_euler.x = math.pi / 2
box("panel", (5.65, 0.012, 1.6), (0.34, 0.024, 0.28), M["white_lac"], bevel=0.004); box("keypad", (4.0, 0.012, 1.45), (0.09, 0.02, 0.13), M["white_plastic"], bevel=0.004)
box("intercom", (3.75, 0.02, 1.45), (0.08, 0.04, 0.2), M["white_plastic"], bevel=0.01)
# the lanyard badge on the brick by the stair
box("lanyard", (6.306, -0.3, 1.52), (0.004, 0.022, 0.5), M["black_plastic"], bevel=0); box("badge", (6.308, -0.3, 1.2), (0.004, 0.1, 0.15), M["black_gloss"], bevel=0.002)
text("badge_txt", "Innova.\nEmprende.\nInvierte.", (6.312, -0.34, 1.235), 0.014, M["paper"], align="LEFT").rotation_euler = (math.pi / 2, 0, math.pi / 2)
for (cx, cy, sx, sy) in ((9.975, 0.012, 3.05, 0.02), (6.85, LY - 0.012, 4.3, 0.02), (LX - 0.012, 1.0, 0.02, 2.0)): box("skirting", (cx, cy, 0.04), (sx, sy, 0.08), M["white_frame"], bevel=0.003)
for (px, py) in ((9.9, 0.006), (10.9, 0.006), (7.5, LY - 0.006), (5.9, LY - 0.006)): box("socket", (px, py, 0.3), (0.12, 0.012, 0.08), M["white_plastic"], bevel=0.004)
fl = random.Random(99)
for i in range(10):
    q = (fl.uniform(5.6, 8.9), fl.uniform(3.6, 5.0), 0)
    if i % 3 == 0: blob("floor_cloth", q, (fl.uniform(0.25, 0.45), fl.uniform(0.2, 0.35), 0.08), M[fl.choice(["cream", "backpack", "lilac", "bag_white"])], i + 60, 0.4, 2.6)
    elif i % 3 == 1: box("floor_mag", (q[0], q[1], 0.006), (0.21, 0.28, 0.012), fl.choice(book_m), bevel=0.001, rz=fl.uniform(0, 3))
    else: can((q[0], q[1], 0), fl.choice(["red", "alu"]))
# column in the middle of the room
box("column", (6.55, 3.3, H / 2), (0.34, 0.55, H), M["concrete"], bevel=0.008)

# ----------------------------------------------------------------------------------------- kitchen
def cabinet(c, s, handles=True, rz=0.0): 
    box("cab", (c[0], c[1], c[2] + s[2] / 2), s, M["white_lac"], bevel=0.003, rz=rz)
# south run: counter, range, gas bottle niche, fridge
cabinet((0.9, 0.3, 0.0), (1.5, 0.6, 0.86)); box("counter_s", (0.9, 0.31, 0.88), (1.52, 0.64, 0.04), M["white_lac"], bevel=0.004)
for z in (0.25, 0.5, 0.74): box("drawer_gap", (0.9, 0.603, z), (1.46, 0.004, 0.012), M["oak"], bevel=0)
box("range", (2.05, 0.31, 0.45), (0.76, 0.62, 0.9), M["steel"], bevel=0.006); box("oven_glass", (2.05, 0.625, 0.4), (0.6, 0.006, 0.42), M["black_gloss"], bevel=0)
box("oven_handle", (2.05, 0.66, 0.68), (0.6, 0.02, 0.02), M["steel"], bevel=0.006); box("hob", (2.05, 0.31, 0.905), (0.74, 0.6, 0.012), M["black_metal"], bevel=0.003)
for i in range(5): cyl("knob", (1.78 + i * 0.135, 0.64, 0.8), 0.018, 0.03, M["steel"], segs=14).rotation_euler.x = math.pi / 2
for bx, by in ((1.85, 0.2), (2.25, 0.2), (1.85, 0.45), (2.25, 0.45)):
    cyl("burner", (bx, by, 0.918), 0.045, 0.012, M["black_metal"], segs=18)
    for a in (0, math.pi / 2): box("grate", (bx, by, 0.93), (0.19, 0.012, 0.01), M["black_metal"], bevel=0, rz=a)
cyl("pot", (2.25, 0.2, 0.985), 0.1, 0.1, M["steel"], segs=28, bevel=0.006); cyl("pan", (1.85, 0.45, 0.955), 0.13, 0.04, M["black_metal"], segs=28)
box("hood", (2.05, 0.25, 1.95), (0.76, 0.5, 0.08), M["steel"], bevel=0.006); box("hood_duct", (2.05, 0.2, 2.2), (0.28, 0.26, 0.5), M["steel"], bevel=0.006)
cyl("gas", (2.72, 0.33, 0.3), 0.15, 0.6, M["orange"], segs=28, bevel=0.05); cyl("gas_collar", (2.72, 0.33, 0.66), 0.09, 0.12, M["orange"], segs=20)
box("fridge", (3.25, 0.34, 0.9), (0.62, 0.66, 1.8), M["alu"], bevel=0.012); box("fridge_gap", (3.25, 0.672, 1.18), (0.6, 0.004, 0.012), M["black_plastic"], bevel=0)
fr = random.Random(3)
for i in range(11): box("magnet", (3.0 + fr.random() * 0.5, 0.676, 1.25 + fr.random() * 0.5), (fr.uniform(0.04, 0.09), 0.004, fr.uniform(0.04, 0.09)), fr.choice(book_m), bevel=0)
box("brick_pier", (3.74, 0.35, H / 2), (0.3, 0.7, H), M["brick"], bevel=0)
# backsplash brick and the white open shelving with the ↗26 sign
box("backsplash", (1.3, 0.012, 1.3), (2.6, 0.02, 0.84), M["brick"], bevel=0)
for z in (1.5, 1.85, 2.15): box("shelf", (1.1, 0.16, z), (1.9, 0.3, 0.02), M["white_lac"], bevel=0.003)
for x in (0.16, 0.8, 1.45, 2.04):
    box("shelf_post", (x, 0.3, 1.82), (0.025, 0.025, 0.68), M["white_frame"], bevel=0.003)
box("sign26", (1.75, 0.33, 1.68), (0.56, 0.01, 0.26), M["lime"], bevel=0.003).rotation_euler.y = -0.06
text("sign26_txt", "26", (1.68, 0.337, 1.60), 0.2, M["black_plastic"]).rotation_euler = (math.pi / 2, -0.06, math.pi)
box("arrow_shaft", (1.92, 0.337, 1.70), (0.17, 0.004, 0.026), M["black_plastic"], bevel=0).rotation_euler.y = 0.785   # the arrow points up and away from the 26
box("arrow_a", (1.91, 0.337, 1.748), (0.1, 0.004, 0.026), M["black_plastic"], bevel=0); box("arrow_b", (1.873, 0.337, 1.71), (0.026, 0.004, 0.1), M["black_plastic"], bevel=0)
kr = random.Random(12)
# the sink, west of the range: steel bowl, tall gooseneck tap, the drying rack
box("sink_rim", (0.95, 0.33, 0.902), (0.56, 0.44, 0.006), M["steel"], bevel=0.002); box("sink_bowl", (0.95, 0.33, 0.906), (0.5, 0.38, 0.002), M["black_metal"], bevel=0); cyl("sink_drain", (0.95, 0.33, 0.908), 0.03, 0.002, M["steel"], segs=16)
tube("tap", [(0.95, 0.075, 0.9), (0.95, 0.075, 1.12), (0.95, 0.08, 1.24), (0.95, 0.14, 1.31), (0.95, 0.22, 1.29), (0.95, 0.245, 1.2)], 0.011, M["steel"]); cyl("tap_base", (0.95, 0.075, 0.915), 0.024, 0.03, M["steel"], segs=16); tube("tap_lever", [(0.975, 0.075, 0.95), (1.04, 0.085, 0.97)], 0.006, M["steel"])
for sx in (1.33, 1.62):
    for sy in (0.12, 0.5): tube("rack", [(sx, sy, 0.9), (sx, sy, 1.0)], 0.004, M["steel"])
for sy in (0.12, 0.5): tube("rack", [(1.33, sy, 1.0), (1.62, sy, 1.0)], 0.004, M["steel"])
for sx in (1.33, 1.62): tube("rack", [(sx, 0.12, 1.0), (sx, 0.5, 1.0)], 0.004, M["steel"])
for i in range(5): cyl("rack_plate", (1.38 + i * 0.045, 0.31, 1.0), 0.105, 0.006, M["white_lac"], segs=28).rotation_euler.y = math.pi / 2 - 0.15
cyl("sponge_soap", (0.6, 0.12, 0.96), 0.03, 0.12, M["green_glass"], segs=16); box("sponge", (0.7, 0.12, 0.915), (0.1, 0.06, 0.03), M["yellow"], bevel=0.008)
for i in range(7): cyl("plate", (0.35 + i * 0.012, 0.16, 1.52 + i * 0.008), 0.11, 0.006, M["white_lac"], segs=28)
for i in range(6): tumbler((0.7 + i * 0.09, 0.14 + kr.uniform(-0.03, 0.03), 1.86), 0.11, 0.032)
blob("chips_shelf", (1.0, 0.16, 1.51), (0.26, 0.12, 0.3), M["yellow"], 4, 0.12); blob("chips_shelf2", (1.3, 0.16, 1.51), (0.22, 0.12, 0.26), M["red"], 5, 0.12)
for i in range(3): bottle((0.2 + i * 0.1, 0.12 + kr.uniform(-0.03, 0.05), 0.9), kr.uniform(0.2, 0.32), kr.uniform(0.028, 0.04), kr.choice(["green_glass", "amber", "clear", "clear"]), fill=kr.choice([None, "oil", "cola"]))
box("spots_strip", (1.1, 0.2, 1.488), (1.8, 0.02, 0.006), m_led, bevel=0)
li = bpy.data.lights.new("under", "AREA"); li.energy = 14; li.color = (1.0, 0.86, 0.68); li.shape = "RECTANGLE"; li.size = 1.8; li.size_y = 0.05
lo = link(bpy.data.objects.new("under", li)); lo.location = (1.1, 0.2, 1.48)
# north run: base cabinets with the microwave and small appliances, wall cupboards, running on into the tall units over the books
_k = snap()
cabinet((2.0, LY - 0.3, 0.0), (3.8, 0.6, 0.86)); box("counter_n", (2.45, LY - 0.31, 0.88), (2.9, 0.64, 0.04), M["bar"], bevel=0.004); box("counter_oak", (0.55, LY - 0.31, 0.88), (0.92, 0.64, 0.04), M["oak"], bevel=0.004)
for x in (0.7, 1.9, 3.1): box("cab_gap", (x, LY - 0.603, 0.43), (0.006, 0.004, 0.82), M["oak"], bevel=0)
for x, w in ((0.7, 1.1), (1.95, 1.1)): box("upper", (x, LY - 0.18, 1.85), (w, 0.36, 0.7), M["white_lac"], bevel=0.004); box("upper_trim", (x, LY - 0.365, 1.85), (w - 0.1, 0.01, 0.6), M["oak"], bevel=0.002); box("upper_glass", (x, LY - 0.372, 1.85), (w - 0.2, 0.006, 0.5), M["white_plastic"], bevel=0)
box("microwave", (1.95, LY - 0.25, 1.3), (0.52, 0.36, 0.3), M["steel"], bevel=0.006); box("mw_glass", (1.9, LY - 0.432, 1.3), (0.36, 0.004, 0.22), M["black_gloss"], bevel=0)
box("toaster", (0.6, LY - 0.3, 1.0), (0.3, 0.18, 0.2), M["black_gloss"], bevel=0.02); cyl("kettle", (1.05, LY - 0.3, 1.01), 0.075, 0.22, M["red"], segs=24, bevel=0.02, r2=0.06)
box("blender_base", (1.4, LY - 0.3, 0.97), (0.16, 0.16, 0.14), M["white_plastic"], bevel=0.02); cyl("blender_jar", (1.4, LY - 0.3, 1.14), 0.06, 0.2, M["clear"], segs=20, r2=0.075)
for i in range(12): bottle((2.3 + (i % 6) * 0.11, LY - 0.2 - (i // 6) * 0.13 + kr.uniform(-0.02, 0.02), 0.9), kr.uniform(0.22, 0.34), kr.uniform(0.03, 0.045), kr.choice(["clear", "green_glass", "amber", "clear"]), cap=kr.choice(["red", "white_plastic", "yellow"]), fill=kr.choice(["cola", "oil", "red_drink", None]))
cyl("bowl", (3.2, LY - 0.38, 0.93), 0.11, 0.06, flat("teal", (0.05, 0.45, 0.45), 0.3, coat=0.6), segs=28, r2=0.14)
shift(_k, lambda x, y: (x, y - (LY - KN)))
# far end: the glazed door to the laundry
window((0.0, 0.75), (0.0, 2.75), 0.0, H - 0.2, 2)
box("laundry_floor", (-1.0, 1.75, -0.04), (2.0, 4.0, 0.1), M["concrete"], bevel=0); box("laundry_wall", (-2.0, 1.75, 1.2), (0.1, 4.0, 2.6), M["plaster"], bevel=0)
box("washer", (-1.4, 2.3, 0.43), (0.6, 0.6, 0.86), M["white_plastic"], bevel=0.02); cyl("washer_door", (-1.09, 2.3, 0.45), 0.17, 0.03, M["black_gloss"], segs=28).rotation_euler.y = math.pi / 2
blob("laundry_bag", (-1.4, 2.3, 0.86), (0.5, 0.5, 0.6), M["orange"], 9, 0.2); carton((-1.3, 1.0, 0), (0.6, 0.5, 0.45)); blob("recycling", (-1.0, 1.6, 0), (0.6, 0.5, 0.4), M["bag_white"], 2, 0.3)
bulb((-1.0, 1.75, 2.2), 12, (0.9, 0.95, 1.0))
for x, y in ((0.9, 1.75), (2.2, 1.75), (3.5, 1.75)): spot(x, y, 34)

# ----------------------------------------------------------------- the bar: concrete island + mess
BX0, BX1, BY0, BY1, BZ = 4.25, 5.05, 1.1, 2.9, 1.0
box("bar_top", ((BX0 + BX1) / 2, (BY0 + BY1) / 2, BZ - 0.06), (BX1 - BX0, BY1 - BY0, 0.12), M["bar"], bevel=0.006)
box("bar_end", ((BX0 + BX1) / 2, BY0 + 0.07, (BZ - 0.12) / 2), (BX1 - BX0, 0.14, BZ - 0.12), M["bar"], bevel=0.006)
_b = snap()
# low unit behind the bar against the wall, with the tall cupboards above and the towers of books between
cabinet((4.2, LY - 0.3, 0.0), (1.1, 0.6, 0.9)); box("low_top", (4.2, LY - 0.31, 0.92), (1.12, 0.64, 0.04), M["bar"], bevel=0.004)
box("tall_units", (3.9, LY - 0.2, 1.95), (1.7, 0.4, 0.95), M["white_lac"], bevel=0.004); box("tall_trim", (3.9, LY - 0.402, 1.9), (1.7, 0.006, 0.03), M["oak"], bevel=0)
for i, (bx, n) in enumerate(((3.78, 11), (3.95, 16), (4.12, 13), (4.3, 18), (4.48, 12), (4.65, 9))): books((bx, LY - 0.28 + (i % 2) * 0.04, 0.94), n, rz=math.pi / 2 + (i % 3) * 0.1)
for i, (bx, n) in enumerate(((3.85, 7), (4.2, 5), (4.5, 8))): books((bx, LY - 0.5, 0.94), n, rz=0.2 * i)
br_ = random.Random(77); T = BZ
bottle((4.2, 5.55, T), 0.34, 0.05, "clear", "red", "red_drink"); bottle((4.42, 5.3, T), 0.3, 0.042, "clear", "white_plastic", None); bottle((4.3, 3.7, T), 0.3, 0.04, "green_glass", "black_plastic"); bottle((4.5, 3.55, T), 0.24, 0.045, "clear", "steel", "oil")
bottle((4.15, 4.9, T), 0.33, 0.045, "clear", "white_plastic", "cola"); bottle((4.55, 4.35, T), 0.22, 0.03, "clear", "white_plastic")
for gx, gy in ((4.6, 5.0), (4.25, 4.5), (4.62, 3.85), (4.1, 4.15)): tumbler((gx, gy, T), 0.13, 0.036)
for i in range(4):                                             # bananas
    a = 0.5 + i * 0.16; c0 = Vector((4.38, 4.72, T + 0.0165))
    tube("banana", [tuple(c0 + Vector((math.cos(a + t * 0.9) * 0.09, math.sin(a + t * 0.9) * 0.09, 0.0)) + Vector((i * 0.034, 0, 0))) for t in (0, 0.33, 0.66, 1.0)], 0.016, M["banana"], res=8)
for ox, oy in ((4.52, 5.72), (4.6, 5.66), (4.55, 5.62)): blob("orange_fruit", (ox, oy, T), (0.075, 0.075, 0.07), M["citrus"], 1, 0.02, flat_base=False).location.z = T + 0.036
blob("bag_a", (4.25, 5.85, T), (0.3, 0.26, 0.17), M["bag_white"], 3, 0.3, 2.2); blob("bag_b", (4.6, 5.35, T), (0.22, 0.2, 0.12), M["bag_white"], 6, 0.35, 2.4)
blob("chips_bar", (4.55, 5.9, T), (0.3, 0.2, 0.1), M["red"], 8, 0.15, 2.0); m_lime = flat("limes", (0.07, 0.13, 0.02), 0.5)
for i in range(7): blob("lime_fruit", (4.12 + 0.05 * math.cos(i * 2.4) * (i > 0), 3.62 + 0.05 * math.sin(i * 2.4) * (i > 0), T + (0.045 if i == 6 else 0)), (0.055, 0.05, 0.05), m_lime, i, 0.04, flat_base=False).location.z += 0.025
for i, (lx, ly, a) in enumerate(((4.3, 3.44, 0.2), (4.55, 3.40, -0.3), (4.42, 3.36, 0.9), (4.62, 3.66, 1.2))):
    lf = soft("bread", (lx, ly, T + 0.055 + (0.1 if i == 2 else 0)), (0.27, 0.115, 0.11), M["bread"], 0.045, rz=a)
    tw = blob("bread_twist", (lx + 0.15 * math.cos(a), ly + 0.15 * math.sin(a), T + 0.03 + (0.085 if i == 2 else 0)), (0.06, 0.05, 0.05), M["bag_white"], 80 + i, 0.4, 5.0)
cyl("mug", (4.2, 4.3, T + 0.05), 0.04, 0.1, flat("mug", (0.75, 0.2, 0.1), 0.3, coat=0.6), segs=20); cyl("plate_bar", (4.45, 4.1, T + 0.008), 0.11, 0.014, M["white_lac"], segs=28)
box("phone", (4.6, 4.6, T + 0.005), (0.075, 0.15, 0.009), M["black_gloss"], bevel=0.003, rz=0.4); box("papers", (4.22, 5.2, T + 0.006), (0.22, 0.3, 0.012), M["paper"], bevel=0, rz=0.15)
for i in range(4): box("black_tray", (4.18 + (i % 2) * 0.05, 5.25 - i * 0.02, T + 0.02 + i * 0.022), (0.3, 0.22, 0.02), M["black_plastic"], bevel=0.004, rz=0.1 * i)
bottle((4.05, 5.75, T), 0.3, 0.04, "green_glass", "yellow")
for i in range(14):
    q = (br_.uniform(4.02, 4.68), br_.uniform(3.35, 5.9), T)
    k = br_.randrange(5)
    if k == 0: tumbler(q, br_.uniform(0.09, 0.14), 0.034)
    elif k == 1: bottle(q, br_.uniform(0.18, 0.3), br_.uniform(0.026, 0.04), br_.choice(["clear", "amber", "green_glass"]), br_.choice(["red", "white_plastic", "steel"]), br_.choice([None, "cola", "oil", "red_drink"]))
    elif k == 2: can(q, br_.choice(["red", "alu"]))
    elif k == 3: blob("wrap", q, (br_.uniform(0.1, 0.2), br_.uniform(0.08, 0.16), 0.06), M[br_.choice(["bag_white", "paper", "yellow", "red"])], i, 0.4, 3.0)
    else: box("card", (q[0], q[1], T + 0.004), (0.1, 0.15, 0.008), br_.choice(book_m), bevel=0.001, rz=br_.uniform(0, 3))
shift(_b, lambda x, y: (x + 0.3, y - (LY - KN) if y >= 6.0 else 2.9 - (6.0 - y) * 1.8 / 2.8))
def stool(c, rz):
    e = bpy.data.objects.new("stool", None); link(e); e.location = c; e.rotation_euler.z = rz
    for sx in (-0.17, 0.17):
        for sy in (-0.17, 0.17): tube("st_leg", [(sx * 0.85, sy * 0.85, 0.74), (sx * 1.15, sy * 1.15, 0.0)], 0.011, M["black_metal"], parent=e)
    for sx in (-0.19, 0.19): tube("st_bar", [(sx, -0.19, 0.25), (sx, 0.19, 0.25)], 0.009, M["black_metal"], parent=e)
    soft("st_seat", (0, 0, 0.75), (0.38, 0.38, 0.04), M["black_plastic"], 0.015, parent=e, sub=1)
    soft("st_back", (0, -0.19, 0.98), (0.36, 0.025, 0.2), M["black_plastic"], 0.01, parent=e, sub=1)
    for sx in (-0.16, 0.16): tube("st_up", [(sx, -0.17, 0.74), (sx, -0.19, 1.0)], 0.01, M["black_metal"], parent=e)
# two stools a side, pushed in under the slab
for sy, d in ((1.7, 0.04), (2.4, -0.05)): stool((BX0 + 0.13, sy, 0), -math.pi / 2 + d); stool((BX1 - 0.13, sy + 0.05, 0), math.pi / 2 - d)
carton((3.95, 2.2, 0), (0.36, 0.3, 0.3), "black_plastic", 0.3)
# the two fluted-glass pendants over the bar
def pendant(x, y, z):
    cyl("p_rose", (x, y, H - 0.015), 0.06, 0.03, M["brass"], segs=24); tube("p_cable", [(x, y, H - 0.02), (x, y, z + 0.22)], 0.003, M["rubber"])
    cyl("p_cap", (x, y, z + 0.2), 0.035, 0.06, M["brass"], segs=20, bevel=0.01)
    bm = bmesh.new(); segs = 40                                # ribbed glass shade
    lo, hi = [], []
    for i in range(segs):
        a = i / segs * 6.2832; r = 0.058 + 0.006 * (i % 2)
        lo.append(bm.verts.new((r * math.cos(a) * 0.82, r * math.sin(a) * 0.82, -0.16))); hi.append(bm.verts.new((r * math.cos(a) * 0.9, r * math.sin(a) * 0.9, 0.17)))
    for i in range(segs): bm.faces.new((lo[i], lo[(i + 1) % segs], hi[(i + 1) % segs], hi[i]))
    sh = mesh_obj("p_shade", bm, [M["amber_shade"]]); sh.location = (x, y, z); sh.modifiers.new("solid", "SOLIDIFY").thickness = 0.003; sh.visible_shadow = False
    f = cyl("p_fil", (x, y, z + 0.03), 0.006, 0.06, m_fil, segs=8); f.visible_shadow = False
    bulb((x, y, z + 0.03), 55, (1.0, 0.62, 0.3), None, 0.03)
M["amber_shade"] = tinted("amber_shade", (0.95, 0.72, 0.42), 0.08)
pendant(4.65, 1.6, 1.78); pendant(4.65, 2.45, 1.62)
spot(4.6, 0.55, 24); spot(6.0, 2.2, 26); spot(5.9, 4.4, 20, 1.5)

# ------------------------------------------------------------------------- sofa on the brick wall
def sofa_module(c, s, back=None, rz=0.0):
    e = bpy.data.objects.new("sofa", None); link(e); e.location = c; e.rotation_euler.z = rz
    box("s_feet", (0, 0, 0.06), (s[0] - 0.1, s[1] - 0.1, 0.12), M["black_metal"], bevel=0, parent=e)
    soft("s_base", (0, 0, 0.26), (s[0], s[1], 0.3), M["sofa"], 0.07, parent=e)
    soft("s_seat", (0, 0.02, 0.46), (s[0] - 0.04, s[1] - 0.08, 0.16), M["sofa"], 0.07, parent=e)
    if back: soft("s_back", (0, s[1] / 2 - 0.14, 0.68), (s[0] - 0.02, 0.26, 0.42), M["sofa"], 0.1, parent=e).rotation_euler.x = 0.12
    return e
sofa_module((6.0, 6.0, 0), (1.15, 1.0), True); sofa_module((7.2, 6.0, 0), (1.15, 1.0), True); sofa_module((8.4, 6.0, 0), (1.15, 1.0), True)
sofa_module((8.45, 4.85, 0), (1.05, 1.2))
soft("pillow_a", (8.6, 6.05, 0.72), (0.5, 0.3, 0.42), M["sofa"], 0.12, rz=-0.3).rotation_euler.x = 0.4; soft("pillow_b", (5.75, 5.95, 0.7), (0.45, 0.25, 0.4), M["sofa"], 0.12, rz=0.2).rotation_euler.x = 0.3
drape("blanket_lilac", (6.35, 5.95, 0.55), (0.9, 0.7), M["lilac"], 3, 0.3, 0.09); blob("blanket_heap", (6.55, 5.85, 0.56), (0.55, 0.45, 0.2), M["cream"], 5, 0.3, 2.2)
drape("throw_green", (8.45, 5.3, 0.55), (0.9, 0.6), cloth_mat("green", (0.20, 0.24, 0.16), 500, 0.6), 7, 1.2, 0.08)
blob("backpack", (8.4, 4.7, 0.54), (0.42, 0.34, 0.3), M["backpack"], 13, 0.15, 1.8); tube("bp_strap", [(8.25, 4.6, 0.6), (8.05, 4.45, 0.5), (7.92, 4.4, 0.42)], 0.012, M["lime"])
blob("cap", (8.6, 5.3, 0.54), (0.2, 0.24, 0.1), M["black_plastic"], 2, 0.05)
sh = blob("shark", (8.1, 3.9, 0.0), (0.7, 0.24, 0.2), M["shark"], 21, 0.1, 1.2); sh.rotation_euler.z = 0.5
box("shark_fin", (8.1, 3.9, 0.2), (0.12, 0.02, 0.12), M["shark"], bevel=0.008, rz=0.5).rotation_euler.y = 0.5
for i, (sx, sy, a) in enumerate(((6.9, 4.0, 0.3), (7.05, 3.85, 1.0), (7.9, 3.55, -0.5), (8.0, 3.4, -0.2))): soft("shoe", (sx, sy, 0.045), (0.27, 0.1, 0.09), M["white_plastic"] if i > 1 else M["black_plastic"], 0.03, rz=a, sub=1)
# the round wicker basket table and the little black one
cyl("basket", (6.35, 4.75, 0.3), 0.26, 0.2, M["wicker"], segs=32, r2=0.3); cyl("basket_in", (6.35, 4.75, 0.37), 0.24, 0.08, M["soil"], segs=32, r2=0.28)
for a in (0.3, 2.4, 4.5): tube("basket_leg", [(6.35 + 0.22 * math.cos(a), 4.75 + 0.22 * math.sin(a), 0.22), (6.35 + 0.26 * math.cos(a), 4.75 + 0.26 * math.sin(a), 0)], 0.01, M["black_metal"])
blob("basket_stuff", (6.35, 4.75, 0.36), (0.4, 0.36, 0.16), M["bag_white"], 17, 0.35, 2.5); box("basket_book", (6.25, 4.85, 0.44), (0.3, 0.06, 0.2), M["blue_box"], bevel=0.003, rz=0.6).rotation_euler.x = 0.9
cyl("side_table", (5.55, 5.3, 0.44), 0.2, 0.015, M["black_metal"], segs=28)
for a in (0.5, 2.6, 4.7): tube("side_leg", [(5.55 + 0.15 * math.cos(a), 5.3 + 0.15 * math.sin(a), 0.44), (5.55 + 0.19 * math.cos(a), 5.3 + 0.19 * math.sin(a), 0)], 0.008, M["black_metal"])
tumbler((5.52, 5.33, 0.45), 0.12, 0.034)
for x in (5.2, 6.6, 8.0, 9.4): spot(x, 5.9, 20, 1.5)
# the TV by the column, the oval wooden table, the painting leaning on the column, a small palm
tvx, tvy = 7.05, 3.35
box("tv", (tvx, tvy, 0.78), (1.24, 0.03, 0.72), M["black_gloss"], bevel=0.004); box("tv_screen", (tvx, tvy + 0.017, 0.78), (1.2, 0.002, 0.68), M["tv"], bevel=0)
for sx in (-0.45, 0.45): tube("tv_foot", [(tvx + sx, tvy - 0.14, 0.0), (tvx + sx, tvy, 0.42), (tvx + sx, tvy + 0.14, 0.0)], 0.012, M["black_metal"])
li = bpy.data.lights.new("tv_glow", "AREA"); li.energy = 9; li.color = (0.25, 0.42, 1.0); li.shape = "RECTANGLE"; li.size = 1.1; li.size_y = 0.6
lo = link(bpy.data.objects.new("tv_glow", li)); lo.location = (tvx, tvy + 0.05, 0.78); lo.rotation_euler = (-math.pi / 2, 0, 0)
ov = cyl("oval_table", (6.2, 3.95, 0.4), 0.3, 0.03, M["dark_wood"], segs=36, bevel=0.01); ov.scale = (1.0, 1.9, 1.0)
for sy in (-0.35, 0.35): tube("oval_leg", [(6.2, 3.95 + sy, 0.39), (6.2, 3.95 + sy * 1.2, 0)], 0.016, M["dark_wood"])
place("potted_plant_01", (6.2, 4.2, 0.415), 0.4, height=0.45)
pa = box("painting", (6.8, 2.85, 0.5), (0.03, 0.7, 1.0), flat("painting", (0.42, 0.30, 0.07), 0.6), bevel=0.003); pa.rotation_euler.y = 0.14
box("painting_blue", (6.822, 2.85, 0.5), (0.005, 0.45, 0.5), M["blue_box"], bevel=0).rotation_euler.y = 0.14
tube("floor_cable", [(6.9, 3.2, 0.006), (6.6, 2.6, 0.006), (7.2, 2.0, 0.006), (8.2, 2.3, 0.006), (8.6, 1.9, 0.006)], 0.004, M["rubber"])

# ---------------------------------------------------------------------------- stair with the boxes
# The stair leaves the room southwards, into its own well beside the end of the brick wall; black bars stand on the open (east)
# edge of every tread; east of it the hallway starts.
SXA, SXB, NS, RUN, RISE = 6.36, 7.31, 14, 0.27, 2.75 / 14
def ty(i): return 0.5 - i * RUN
def tz(i): return (i + 1) * RISE
for i in range(NS):
    box("tread", ((SXA + SXB) / 2, ty(i), tz(i) - 0.035), (SXB - SXA, RUN + 0.04, 0.07), M["concrete"], bevel=0.004)
    box("bar", (SXB - 0.03, ty(i), (tz(i) + 5.0) / 2), (0.022, 0.022, 5.0 - tz(i)), M["black_metal"], bevel=0.003)
    if i % 2 == 1: box("step_light", (SXA - 0.05, ty(i), tz(i) + 0.12), (0.006, 0.05, 0.02), m_step, bevel=0); bulb((SXA + 0.02, ty(i), tz(i) + 0.12), 0.25, (0.6, 0.75, 1.0))
ang = math.atan2(RISE, RUN); ln = math.hypot(RISE, RUN) * NS
st = box("stringer", (SXB - 0.2, (ty(0) + ty(NS - 1)) / 2, (tz(0) + tz(NS - 1)) / 2 - 0.16), (0.06, ln, 0.22), M["white_lac"], bevel=0.004); st.rotation_euler.x = -ang
st2 = box("stringer_w", (SXA + 0.06, (ty(0) + ty(NS - 1)) / 2, (tz(0) + tz(NS - 1)) / 2 - 0.16), (0.06, ln, 0.22), M["white_lac"], bevel=0.004); st2.rotation_euler.x = -ang
# the well and the hallway: brick return with the badge, plaster beyond, the hall's own low ceiling
box("pier_return", (6.2, -0.55, H / 2), (0.2, 0.7, H), M["brick"], bevel=0); box("well_w", (6.25, -2.3, 2.6), (0.1, 2.8, 5.2), M["plaster"], bevel=0); box("well_w_up", (6.25, -0.45, (H + 5.2) / 2), (0.1, 0.9, 5.2 - H), M["plaster"], bevel=0)
box("well_s", (7.3, -3.75, 2.6), (2.4, 0.1, 5.2), M["plaster"], bevel=0); box("well_n_up", (6.85, -0.05, (H + 5.2) / 2), (1.1, 0.1, 5.2 - H), M["plaster"], bevel=0); box("well_cap", (6.85, -1.9, 5.25), (1.2, 3.8, 0.1), M["plaster"], bevel=0)
box("well_e_up", (7.4, -1.9, (H + 5.2) / 2), (0.06, 3.7, 5.2 - H), M["plaster"], bevel=0); box("hall_ceiling", (7.93, -1.9, H + 0.05), (1.06, 3.7, 0.1), M["plaster"], bevel=0)
box("hall_e", (8.45, -1.9, H / 2), (0.1, 3.7, H), M["grey_wall"], bevel=0); box("hall_jamb", (8.37, -0.08, H / 2), (0.06, 0.2, H), M["oak"], bevel=0.004)
box("upper_floor", (6.85, -3.3, 2.7), (1.1, 0.8, 0.1), M["concrete"], bevel=0); bulb((6.85, -2.6, 4.4), 18, (1.0, 0.72, 0.42)); bulb((7.9, -2.6, 2.1), 1.2, (1.0, 0.8, 0.6))
# boxes parked on the lower steps, on the side of the bars: blue power stations, the Starlink cartons behind them
carton((7.08, ty(0), tz(0)), (0.4, 0.2, 0.3), "blue_box", label="white_plastic"); carton((7.08, ty(1), tz(1)), (0.42, 0.2, 0.32), "blue_box", label="white_plastic"); carton((7.08, ty(2), tz(2)), (0.4, 0.2, 0.3), "blue_box", label="white_plastic")
carton((6.62, ty(1), tz(1)), (0.46, 0.22, 0.36)); carton((6.62, ty(2), tz(2)), (0.48, 0.22, 0.34)); carton((6.75, ty(3), tz(3)), (0.6, 0.22, 0.3)); carton((6.75, ty(4), tz(4)), (0.5, 0.22, 0.3))
text("starlink", "STARLINK", (6.62, ty(1) + 0.112, tz(1) + 0.15), 0.06, M["black_plastic"]).rotation_euler = (math.pi / 2, 0, math.pi)
# at the mouth of the hallway, half under the stair: the white gas bottle, the yellow bag, a black one
cyl("gas2", (7.6, -0.55, 0.28), 0.15, 0.56, M["white_plastic"], segs=28, bevel=0.05); cyl("gas2_collar", (7.6, -0.55, 0.62), 0.09, 0.1, M["white_plastic"], segs=20)
blob("yellow_bag", (7.95, -0.3, 0), (0.42, 0.34, 0.45), M["yellow"], 31, 0.2, 2.0); blob("black_bag", (7.65, -0.05, 0), (0.3, 0.22, 0.2), M["backpack"], 5, 0.2)

# ------------------------------------------------------- the desk end: zigzag of bulbs on concrete
ZZ = [(8.7, 1.55), (9.0, 1.2), (9.3, 2.05), (9.6, 1.35), (9.9, 1.15), (10.2, 1.85), (10.45, 2.1), (10.7, 1.4), (11.0, 1.2), (11.3, 1.75)]
pts = []
for i in range(len(ZZ) - 1):
    for t in (0.0, 0.5):
        a, b = ZZ[i], ZZ[i + 1]; pts.append((a[0] + (b[0] - a[0]) * t, 0.03 + 0.03 * (t > 0), a[1] + (b[1] - a[1]) * t - 0.04 * (t > 0)))
pts.append((ZZ[-1][0], 0.03, ZZ[-1][1])); tube("zz_cable", pts, 0.004, M["rubber"])
tube("zz_drop", [(8.7, 0.03, 1.55), (8.72, 0.03, 0.9), (8.6, 0.03, 0.3)], 0.004, M["rubber"])
for i, (x, z) in enumerate(ZZ):
    cyl("zz_socket", (x, 0.045, z - 0.03), 0.017, 0.05, M["black_plastic"], segs=12)
    b = place("lightbulb_01", (x, 0.045, z - 0.055), 0.0, scale=1.0, shadow=False); b.rotation_euler.x = math.pi
    f = cyl("zz_fil", (x, 0.045, z - 0.1), 0.006, 0.025, m_cool, segs=8); f.visible_shadow = False
    bulb((x, 0.075, z - 0.1), 7.0, (1.0, 0.86, 0.68), None, 0.02)
box("desk_top", (9.6, 2.35, 0.735), (2.9, 0.95, 0.04), M["desk"], bevel=0.004)
for sx in (-1.25, 1.25):
    for sy in (-0.38, 0.38): tube("desk_leg", [(9.6 + sx, 2.35 + sy, 0.72), (9.6 + sx * 1.03, 2.35 + sy * 1.05, 0)], 0.018, M["white_frame"])
    tube("desk_bar", [(9.6 + sx, 2.35 - 0.38, 0.35), (9.6 + sx, 2.35 + 0.38, 0.35)], 0.012, M["white_frame"])
def office_chair(c, rz, gaming=False):
    """five-star base on castors, gas lift, mechanism, then either the tall mesh-back task chair or the bucket gaming chair"""
    e = bpy.data.objects.new("ochair", None); link(e); e.location = c; e.rotation_euler.z = rz
    BP, MS = M["black_plastic"], M["mesh"]
    for i in range(5):
        an = i * 1.2566 + 0.3; cx, cy = math.cos(an), math.sin(an)
        tube("oc_spoke", [(0.03 * cx, 0.03 * cy, 0.115), (0.17 * cx, 0.17 * cy, 0.1), (0.31 * cx, 0.31 * cy, 0.07)], 0.017, BP, parent=e)
        cyl("oc_stem", (0.31 * cx, 0.31 * cy, 0.06), 0.007, 0.03, M["steel"], segs=8, parent=e)
        for o in (-0.014, 0.014): cyl("oc_wheel", (0.31 * cx - o * cy, 0.31 * cy + o * cx, 0.027), 0.027, 0.02, M["rubber"], segs=16, parent=e).rotation_euler = (math.pi / 2, 0, an)
    cyl("oc_hub", (0, 0, 0.115), 0.036, 0.05, BP, segs=16, parent=e); cyl("oc_col", (0, 0, 0.24), 0.026, 0.2, BP, segs=14, parent=e); cyl("oc_piston", (0, 0, 0.37), 0.014, 0.1, M["steel"], segs=12, parent=e)
    box("oc_mech", (0, -0.02, 0.425), (0.2, 0.27, 0.04), BP, bevel=0.01, parent=e); tube("oc_lever", [(0.09, 0.03, 0.42), (0.23, 0.05, 0.415), (0.27, 0.05, 0.4)], 0.006, BP, parent=e)
    soft("oc_seat", (0, 0.02, 0.49), (0.5, 0.48, 0.09), MS, 0.04, parent=e)
    tube("oc_spine", [(0, -0.12, 0.43), (0, -0.25, 0.44), (0, -0.3, 0.52), (0, -0.3, 0.66)], 0.022, BP, parent=e)
    for sx in (-1, 1):
        tube("oc_arm", [(sx * 0.2, -0.06, 0.44), (sx * 0.3, -0.06, 0.46), (sx * 0.3, -0.06, 0.64), (sx * 0.3, -0.04, 0.685)], 0.013, BP, parent=e)
        soft("oc_armpad", (sx * 0.3, 0.02, 0.7), (0.065, 0.27, 0.03), BP, 0.012, parent=e, sub=1)
    if gaming:
        soft("oc_bolster", (-0.235, 0.03, 0.525), (0.07, 0.44, 0.1), MS, 0.03, parent=e); soft("oc_bolster", (0.235, 0.03, 0.525), (0.07, 0.44, 0.1), MS, 0.03, parent=e)
        g = bpy.data.objects.new("g_back", None); link(g, e); g.location = (0, -0.27, 0.55); g.rotation_euler.x = -0.16
        soft("oc_back", (0, 0, 0.42), (0.48, 0.1, 0.84), MS, 0.05, parent=g)
        for sx in (-1, 1):
            soft("oc_wing_lo", (sx * 0.235, 0.045, 0.2), (0.08, 0.15, 0.34), MS, 0.035, parent=g); soft("oc_wing_hi", (sx * 0.25, 0.045, 0.6), (0.1, 0.15, 0.34), MS, 0.04, parent=g)
        soft("oc_headrest", (0, 0.065, 0.76), (0.26, 0.07, 0.15), BP, 0.03, parent=g); soft("oc_lumbar", (0, 0.07, 0.2), (0.3, 0.08, 0.16), BP, 0.035, parent=g)
        for sx in (-0.1, 0.1): box("oc_slot", (sx, 0.0, 0.8), (0.05, 0.104, 0.09), BP, bevel=0.01, parent=g)
    else:
        # tall mesh back: a tube frame, narrower at the top, bowed for the lumbar, with the mesh stretched inside it
        def bp(t, k=1.0):
            u, v = _sq(t, 5.0); z = 0.93 + v * k * 0.36; w = (0.21 - 0.045 * (v * 0.5 + 0.5)) * k
            return (u * w, -0.27 - 0.09 * (z - 0.6) + 0.035 * math.sin((z - 0.57) * 4.3) - 0.03 * (1 - (u * k) ** 2) * 0.6, z)
        n = 40; tube("oc_frame", [bp(i / n * 6.2832) for i in range(n)], 0.013, BP, cyclic=True, parent=e)
        bm = bmesh.new(); rings = [[bm.verts.new(bp(i / n * 6.2832, k)) for i in range(n)] for k in (0.25, 0.5, 0.75, 1.0)]; cc = bm.verts.new(bp(0, 0))
        for i in range(n): bm.faces.new((cc, rings[0][i], rings[0][(i + 1) % n]))
        for a_, b_ in zip(rings, rings[1:]):
            for i in range(n): bm.faces.new((a_[i], b_[i], b_[(i + 1) % n], a_[(i + 1) % n]))
        mesh_obj("oc_mesh", bm, [MS], smooth=True, parent=e)
        soft("oc_lumbar", (0, -0.315, 0.74), (0.3, 0.03, 0.1), BP, 0.012, parent=e, sub=1)
    return e
office_chair((10.0, 1.4, 0), 0.25, True); office_chair((9.0, 1.45, 0), -0.3); office_chair((8.9, 3.25, 0), 2.8); office_chair((10.6, 3.3, 0), 3.5)
def laptop(c, rz, open_=True, mat="alu"):
    e = bpy.data.objects.new("laptop", None); link(e); e.location = c; e.rotation_euler.z = rz
    box("l_base", (0, 0, 0.007), (0.32, 0.22, 0.014), M[mat], bevel=0.004, parent=e)
    if open_:
        lid = box("l_lid", (0, 0.135, 0.11), (0.32, 0.008, 0.21), M[mat], bevel=0.003, parent=e); lid.rotation_euler.x = -0.3
        sc = box("l_screen", (0, 0.129, 0.111), (0.3, 0.002, 0.19), M["laptop_screen"], bevel=0, parent=e); sc.rotation_euler.x = -0.3
        box("l_keys", (0, 0.02, 0.0145), (0.28, 0.11, 0.001), M["black_plastic"], bevel=0, parent=e)
    else: box("l_lid", (0, 0, 0.018), (0.32, 0.22, 0.008), M[mat], bevel=0.003, parent=e)
D = 0.755
laptop((9.2, 2.55, D), 2.7); laptop((10.3, 2.2, D), 0.4, False, "black_plastic"); laptop((10.75, 2.55, D), -0.5, False); laptop((9.75, 2.15, D), 0.2, False, "black_plastic")
li = bpy.data.lights.new("laptop_glow", "AREA"); li.energy = 1.5; li.color = (0.4, 0.5, 1.0); li.size = 0.25; lo = link(bpy.data.objects.new("laptop_glow", li)); lo.location = (9.25, 2.45, D + 0.15); lo.rotation_euler = (math.pi / 2 + 0.3, 0, 2.7)
dr = random.Random(5)
books((8.75, 2.2, D), 2, 0.4); box("notebook", (9.0, 2.05, D + 0.012), (0.16, 0.22, 0.024), M["black_plastic"], bevel=0.003, rz=-0.3); box("blue_pack", (9.45, 2.1, D + 0.02), (0.22, 0.12, 0.04), M["blue_box"], bevel=0.003, rz=0.2)
can((9.55, 2.6, D), "red"); can((9.62, 2.52, D), "alu"); bottle((9.9, 2.7, D), 0.24, 0.03, "clear", "steel"); tumbler((9.4, 2.7, D), 0.1, 0.035); cyl("mug_d", (8.6, 2.6, D + 0.045), 0.04, 0.09, M["black_plastic"], segs=20)
blob("tote", (10.0, 2.45, D), (0.4, 0.3, 0.08), M["cream"], 41, 0.3, 2.5); blob("tote_black", (9.75, 2.5, D), (0.3, 0.26, 0.1), M["backpack"], 43, 0.25, 2.5)
for i in range(4): tube("desk_cable", [(9.5 + dr.uniform(0, 1.2), 2.0 + dr.uniform(0, 0.7), D + 0.005) for _ in range(5)], 0.0035, M["rubber"] if i % 2 else M["white_plastic"])
tor = bpy.data.meshes.new("hp"); bm = bmesh.new(); bmesh.ops.create_circle(bm, segments=24, radius=0.085); bm.to_mesh(tor); bm.free()
tube("headphones", [(9.55 + 0.085 * math.cos(a), 2.3 + 0.03, D + 0.09 + 0.085 * math.sin(a)) for a in [i * math.pi / 8 for i in range(9)]], 0.012, M["black_plastic"])
for sx in (-0.085, 0.085): cyl("hp_cup", (9.55 + sx, 2.33, D + 0.05), 0.04, 0.035, M["black_plastic"], segs=18).rotation_euler.y = math.pi / 2
box("small_book", (10.9, 2.15, D + 0.01), (0.12, 0.17, 0.02), M["paper"], bevel=0.002, rz=0.2); box("router", (10.55, 2.65, D + 0.03), (0.2, 0.2, 0.06), M["alu"], bevel=0.01)
# tripod with the camera, the patio heater, air purifier, the black cube tower, speaker, the blue fan ring
tp = Vector((10.95, 3.0, 0))
for a in (0.4, 2.5, 4.6): tube("tripod_leg", [(tp.x, tp.y, 1.05), (tp.x + 0.42 * math.cos(a), tp.y + 0.42 * math.sin(a), 0)], 0.012, M["black_metal"])
tube("tripod_col", [(tp.x, tp.y, 0.9), (tp.x, tp.y, 1.42)], 0.012, M["black_metal"]); box("camera", (tp.x, tp.y, 1.48), (0.12, 0.1, 0.09), M["black_plastic"], bevel=0.01, rz=2.4); cyl("lens", (tp.x - 0.06, tp.y + 0.055, 1.48), 0.033, 0.07, M["black_gloss"], segs=18).rotation_euler = (math.pi / 2, 0, 2.4)
cyl("heater_base", (11.05, 2.05, 0.4), 0.2, 0.8, M["heater"], segs=28, bevel=0.02); cyl("heater_cage", (11.05, 2.05, 1.02), 0.15, 0.42, M["clear"], segs=28)
for i in range(12): an = i * 0.5236; tube("heater_wire", [(11.05 + 0.155 * math.cos(an), 2.05 + 0.155 * math.sin(an), 0.82), (11.05 + 0.155 * math.cos(an), 2.05 + 0.155 * math.sin(an), 1.23)], 0.003, M["steel"])
cyl("heater_cap", (11.05, 2.05, 1.25), 0.17, 0.04, M["steel"], segs=28, bevel=0.01)
soft("purifier", (10.55, 0.4, 0.39), (0.3, 0.3, 0.78), M["white_plastic"], 0.05, sub=1); cyl("purifier_top", (10.55, 0.4, 0.785), 0.11, 0.01, M["black_plastic"], segs=24)
for i in range(5):
    box("cube", (9.15, 0.33, 0.17 + i * 0.335), (0.45, 0.36, 0.32), tinted("smoke", (0.30, 0.30, 0.32), 0.12), bevel=0.004)
    for sx in (-0.225, 0.225): box("cube_frame", (9.15 + sx, 0.33, 0.17 + i * 0.335), (0.012, 0.37, 0.33), M["black_plastic"], bevel=0)
    blob("cube_stuff", (9.15, 0.33, 0.03 + i * 0.335), (0.34, 0.28, 0.2), r_ := M[["cream", "backpack", "lilac", "bag_white", "sofa"][i]], i, 0.25)
box("speaker", (8.68, 0.4, 0.3), (0.34, 0.3, 0.6), M["black_plastic"], bevel=0.03); cyl("fan", (9.4, 0.45, 0.11), 0.1, 0.05, M["white_plastic"], segs=24).rotation_euler.x = math.pi / 2
cyl("fan_ring", (9.4, 0.476, 0.11), 0.07, 0.004, m_blue, segs=24).rotation_euler.x = math.pi / 2; bulb((9.4, 0.6, 0.12), 0.6, (0.1, 0.3, 1.0))
carton((10.1, 0.3, 0), (0.22, 0.16, 0.28), "red"); box("power_strip", (9.8, 0.2, 0.02), (0.3, 0.06, 0.04), M["white_plastic"], bevel=0.008)
tube("strip_cable", [(9.8, 0.2, 0.01), (9.5, 0.6, 0.006), (9.9, 1.1, 0.006), (9.3, 1.6, 0.006)], 0.004, M["white_plastic"])
for x, y in ((9.0, 3.6), (10.6, 3.6), (7.6, 1.6)): spot(x, y, 16, 1.6)
box("radiator", (11.42, 2.9, 0.4), (0.08, 1.1, 0.55), M["white_lac"], bevel=0.01)

# ------------------------------------------------------------------ balcony and the city at night
box("balcony", (9.0, LY + 1.6, -0.06), (8.0, 3.0, 0.1), M["concrete"], bevel=0); box("balcony_e", (LX + 1.4, 3.5, -0.06), (2.6, 9.0, 0.1), M["concrete"], bevel=0)
box("balcony_rail", (9.0, LY + 3.05, 0.55), (8.0, 0.012, 1.1), M["glass"], bevel=0); box("balcony_rail_e", (LX + 2.65, 3.5, 0.55), (0.012, 9.0, 1.1), M["glass"], bevel=0)
box("balcony_brick", (6.9, LY + 1.6, H / 2), (0.2, 3.0, H), M["brick"], bevel=0); box("balcony_ceiling", (9.5, LY + 1.6, H + 0.05), (8.0, 3.2, 0.1), M["plaster"], bevel=0)
blob("beanbag_a", (9.4, LY + 1.5, 0), (1.0, 0.95, 0.6), M["beanbag"], 51, 0.16, 1.3); blob("beanbag_b", (10.4, LY + 2.1, 0), (0.8, 0.8, 0.55), M["beanbag"], 52, 0.16, 1.3)
bulb((9.5, LY + 1.4, 2.3), 4, (1.0, 0.8, 0.6))
def city_mat(name, wall, share):
    m, nt, p = new_mat(name); uv, co = wall_uv(nt); sp = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(uv, sp.inputs[0])
    cu = mth(nt, "DIVIDE", sp.outputs["X"], 1.5); cv = mth(nt, "DIVIDE", sp.outputs["Y"], 1.4); fu = mth(nt, "FRACT", cu); fv = mth(nt, "FRACT", cv)
    isw = mth(nt, "MULTIPLY", mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", fu, 0.5)), 0.27), mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", fv, 0.5)), 0.24))
    cell = N(nt, "ShaderNodeCombineXYZ"); nt.links.new(mth(nt, "FLOOR", cu), cell.inputs[0]); nt.links.new(mth(nt, "FLOOR", cv), cell.inputs[1])
    oi = N(nt, "ShaderNodeObjectInfo"); nt.links.new(oi.outputs["Random"], cell.inputs[2]); wn = N(nt, "ShaderNodeTexWhiteNoise"); nt.links.new(cell.outputs[0], wn.inputs["Vector"])
    lit = mth(nt, "MULTIPLY", isw, mth(nt, "LESS_THAN", wn.outputs["Value"], share))
    col = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(isw, col.inputs["Factor"]); col.inputs["A"].default_value = (*wall, 1); col.inputs["B"].default_value = (0.01, 0.012, 0.02, 1)
    nt.links.new(col.outputs["Result"], p.inputs["Base Color"]); p.inputs["Roughness"].default_value = 0.6
    warm = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(wn.outputs["Value"], warm.inputs["Factor"]); warm.inputs["A"].default_value = (1.0, 0.55, 0.22, 1); warm.inputs["B"].default_value = (0.8, 0.85, 1.0, 1)
    nt.links.new(warm.outputs["Result"], p.inputs["Emission Color"]); nt.links.new(mth(nt, "MULTIPLY", lit, 1.0), p.inputs["Emission Strength"])
    return m
cm = [city_mat("city_a", (0.10, 0.04, 0.03), 0.3), city_mat("city_b", (0.14, 0.12, 0.09), 0.25)]
for i, (cx, cy, w, d, top) in enumerate((q[0] + 34, q[1] + 26, q[2], q[3], q[4]) for q in ((30, 34, 20, 18, 30), (4, 44, 22, 16, 22), (52, 10, 18, 22, 34), (-20, 50, 20, 18, 26), (60, 50, 22, 20, 40), (28, 80, 26, 20, 30), (80, -10, 20, 24, 28), (-4, 90, 24, 20, 36), (70, 90, 24, 22, 44))):
    box("tower", (cx, cy, top / 2 - 12), (w, d, top + 24), cm[i % 2], bevel=0)
m, nt, p = new_mat("street"); tc = N(nt, "ShaderNodeTexCoord"); vor = N(nt, "ShaderNodeTexVoronoi", Scale=0.22); nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
p.inputs["Base Color"].default_value = (0.01, 0.012, 0.012, 1); nt.links.new(mth(nt, "MULTIPLY", mth(nt, "LESS_THAN", vor.outputs["Distance"], 0.045), 14.0), p.inputs["Emission Strength"]); p.inputs["Emission Color"].default_value = (1.0, 0.6, 0.28, 1)
box("street", (30, 40, -22), (500, 500, 0.2), m, bevel=0)

# haze in the room so the lamps have air to glow in
vm = bpy.data.materials.new("haze"); vm.use_nodes = True; nt = vm.node_tree; nt.nodes.clear()
out = N(nt, "ShaderNodeOutputMaterial"); vs = N(nt, "ShaderNodeVolumeScatter", Density=0.003, Anisotropy=0.4); nt.links.new(vs.outputs[0], out.inputs["Volume"])
box("haze", (LX / 2, LY / 2, H / 2), (LX - 0.02, LY - 0.02, H - 0.02), vm, bevel=0)

# ------------------------------------------------------------------------------- world, camera, render
world = bpy.data.worlds.new("night"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.012, 0.02, 0.07, 1); bg.inputs["Strength"].default_value = 0.6
pos, look, lens, fstop, focus = {
    "living":     ((11.0, 4.75, 1.5), (4.4, 3.3, 1.0), 20.0, 2.8, (7.3, 4.6, 0.6)),        # from the desk window down the whole room
    "barra":      ((3.75, 0.75, 1.5), (6.6, 5.6, 0.9), 20.0, 2.4, (4.65, 2.0, 1.05)),          # over the mess on the bar to the lamps and the sofa
    "escritorio": ((7.75, 3.7, 1.4), (10.1, 0.7, 1.05), 22.0, 2.4, (9.8, 2.3, 0.8)),        # the desk under the zigzag of bulbs
    "cocina":     ((4.35, 0.8, 1.5), (0.4, 1.5, 1.1), 18.0, 2.8, (2.0, 1.0, 1.1)),            # into the galley from the front door
    "detalle":    ((5.3, 1.3, 1.22), (4.6, 2.7, 1.02), 50.0, 1.8, (4.68, 2.08, 1.03)),       # close on the bananas and bottles
    "escalera":   ((8.3, 3.1, 1.45), (6.95, -0.8, 1.15), 22.0, 2.8, (6.9, 0.3, 0.6)),         # the stair going up into its well, the hallway beside it
    "planta":     ((5.75, 2.2, 30.0), (5.75, 2.21, 0.0), 50.0, 16.0, (5.75, 2.2, 0.0)),        # straight down, ceiling hidden: the floor plan
}[CAM]
cam_d = bpy.data.cameras.new("cam"); cam = link(bpy.data.objects.new("cam", cam_d)); scene.camera = cam
cam_d.sensor_width = 36.0; cam_d.lens = arg("--lens", lens, 1, float); cam.location = pos
cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
cam_d.dof.use_dof = True; cam_d.dof.aperture_fstop = fstop; cam_d.dof.focus_distance = (Vector(focus) - Vector(pos)).length
cam_d.clip_start = 0.02; cam_d.clip_end = 600
hide_sources()
if CAM == "planta":
    for o in bpy.data.objects:
        if o.name.split(".")[0] in ("ceiling", "hall_ceiling", "well_cap", "balcony_ceiling", "haze", "upper_floor"): o.hide_render = True

scene.render.engine = "CYCLES"; cy = scene.cycles
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA"):
        try: prefs.compute_device_type = kind
        except TypeError: continue
        prefs.get_devices(); gpus = [d for d in prefs.devices if d.type == kind]
        if gpus: break
    for d in prefs.devices: d.use = d.type == kind
    cy.device = "GPU"; print("DEVICE", kind, flush=True)
except Exception as ex: print("WARN gpu", ex)
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.012
cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"; cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
cy.max_bounces = 8; cy.diffuse_bounces = 4; cy.glossy_bounces = 5; cy.transmission_bounces = 8; cy.transparent_max_bounces = 16
cy.sample_clamp_indirect = 6.0; cy.blur_glossy = 0.6; cy.volume_bounces = 1; cy.caustics_reflective = False; cy.caustics_refractive = False
scene.render.resolution_x, scene.render.resolution_y = RES; scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = 0.6 + arg("--ev", 0.0, 1, float)
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "16"
scene.render.filepath = os.path.join(HERE, "renders", NAME + ".png")
if "--norender" not in argv:
    bpy.ops.render.render(write_still=True); print("WROTE", scene.render.filepath, flush=True)
