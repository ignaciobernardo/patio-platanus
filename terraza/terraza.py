"""The rooftop terrace in the rain, for Cycles. Built from ten phone photos (wet grey tiles, raised deck, big stucco portal,
beige sails, string lights, glass railing, wooden planters, apartment towers around).
  Blender -b --factory-startup --python terraza/terraza.py -- --look llovizna --cam portal [--res W H] [--samples N] [--name x]

x east, y north (away from the door), z up, metres. Floor at z=0; the street is 26 m below.
"""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default, n=1, cast=str):
    if name not in argv: return default
    i = argv.index(name)
    v = [cast(x) for x in argv[i + 1:i + 1 + n]]
    return v[0] if n == 1 else v
RES = arg("--res", [960, 540], 2, int)
SAMPLES = arg("--samples", 128, 1, int)
LOOK = arg("--look", "llovizna")
CAM = arg("--cam", "portal")
NAME = arg("--name", f"{LOOK}_{CAM}")
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
A = lambda *p: os.path.join(ROOT, "assets", *p)
rnd = random.Random(11)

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

# ------------------------------------------------------------------------------------------- looks
# sky: zenith, horizon, strength | sun: energy, colour, elevation°, azimuth° | bulbs W | lit-window share and strength | mist | rain drops | ev
LOOKS = {
    "llovizna":  dict(zen=(0.42, 0.45, 0.50), hor=(0.78, 0.79, 0.80), sky=3.2, cloud=0.55, sun=(0.0, (1, 1, 1), 40, 200), bulbs=0.0, lit=(0.05, 0.5), mist=0.0012, rain=2600, ev=0.0),
    "despues":   dict(zen=(0.10, 0.12, 0.17), hor=(1.00, 0.52, 0.22), sky=1.5, cloud=0.85, sun=(7.0, (1.0, 0.50, 0.22), 7, 262), bulbs=3.0, lit=(0.16, 0.9), mist=0.0035, rain=1200, ev=0.2),
    "hora_azul": dict(zen=(0.035, 0.06, 0.16), hor=(0.20, 0.25, 0.42), sky=0.85, cloud=0.6, sun=(0.0, (1, 1, 1), 40, 200), bulbs=7.0, lit=(0.36, 1.1), mist=0.003, rain=2600, ev=0.7),
    "noche":     dict(zen=(0.010, 0.016, 0.045), hor=(0.16, 0.10, 0.07), sky=0.16, cloud=0.5, sun=(0.0, (1, 1, 1), 40, 200), bulbs=9.0, lit=(0.3, 1.0), mist=0.004, rain=3200, ev=0.9),
    "neblina":   dict(zen=(0.60, 0.62, 0.64), hor=(0.80, 0.80, 0.79), sky=2.6, cloud=0.25, sun=(0.0, (1, 1, 1), 40, 200), bulbs=5.0, lit=(0.1, 0.7), mist=0.02, rain=900, ev=-0.1),
    "tormenta":  dict(zen=(0.030, 0.040, 0.050), hor=(0.30, 0.33, 0.30), sky=0.9, cloud=0.95, sun=(0.0, (1, 1, 1), 40, 200), bulbs=8.0, lit=(0.26, 1.0), mist=0.005, rain=5200, ev=0.6),
}
L = LOOKS[LOOK]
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

# --------------------------------------------------------------------------------------- materials
def wet_bump(nt, coords, base_normal=None, amount=1.0):
    """rain on a flat surface: rings where drops land, on top of whatever relief the surface already has"""
    vor = N(nt, "ShaderNodeTexVoronoi", Scale=7.0); vor.feature = "F1"; nt.links.new(coords, vor.inputs["Vector"])
    d = vor.outputs["Distance"]
    ring = mth(nt, "SINE", mth(nt, "MULTIPLY", d, 170.0))
    fall = mth(nt, "SUBTRACT", 1.0, mth(nt, "MINIMUM", mth(nt, "MULTIPLY", d, 14.0), 1.0))
    # only some cells have a drop landing this instant
    wn = N(nt, "ShaderNodeTexWhiteNoise"); nt.links.new(vor.outputs["Position"], wn.inputs["Vector"])
    on = mth(nt, "GREATER_THAN", wn.outputs["Value"], 0.45)
    h = mth(nt, "MULTIPLY", mth(nt, "MULTIPLY", ring, mth(nt, "MULTIPLY", fall, fall)), on)
    b = N(nt, "ShaderNodeBump", Strength=0.5 * amount, Distance=0.004)
    nt.links.new(h, b.inputs["Height"])
    if base_normal: nt.links.new(base_normal, b.inputs["Normal"])
    return b.outputs["Normal"]
def puddles(nt, coords, scale=0.55, lo=0.46, hi=0.6):
    nz = N(nt, "ShaderNodeTexNoise", Scale=scale, Detail=5.0, Roughness=0.62); nt.links.new(coords, nz.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["From Min"].default_value = lo; mr.inputs["From Max"].default_value = hi
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    return mr.outputs["Result"]                                 # 1 = standing water

def tile_mat():
    """60 cm grey porcelain, soaked: a film of water everywhere, mirror puddles where the floor dips"""
    m, nt, p = new_mat("tiles")
    tc = N(nt, "ShaderNodeTexCoord"); co = tc.outputs["Object"]
    br = N(nt, "ShaderNodeTexBrick", Scale=1.0); br.offset = 0.0
    br.inputs["Brick Width"].default_value = 0.6; br.inputs["Row Height"].default_value = 0.6
    br.inputs["Mortar Size"].default_value = 0.004; br.inputs["Mortar Smooth"].default_value = 0.4
    br.inputs["Color1"].default_value = (0.30, 0.30, 0.31, 1); br.inputs["Color2"].default_value = (0.36, 0.36, 0.36, 1); br.inputs["Mortar"].default_value = (0.05, 0.05, 0.05, 1)
    nt.links.new(co, br.inputs["Vector"])
    cl = N(nt, "ShaderNodeTexNoise", Scale=3.0, Detail=6.0, Roughness=0.7); nt.links.new(co, cl.inputs["Vector"])    # the stone's own clouding
    mix = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); mix.inputs["Factor"].default_value = 1.0
    ramp = N(nt, "ShaderNodeMapRange"); ramp.inputs["To Min"].default_value = 0.72; ramp.inputs["To Max"].default_value = 1.15
    nt.links.new(cl.outputs["Fac"], ramp.inputs["Value"])
    nt.links.new(br.outputs["Color"], mix.inputs["A"]); nt.links.new(ramp.outputs["Result"], mix.inputs["B"])
    pd = puddles(nt, co)
    dark = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); nt.links.new(pd, dark.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], dark.inputs["A"]); dark.inputs["B"].default_value = (0.55, 0.56, 0.58, 1)
    nt.links.new(dark.outputs["Result"], p.inputs["Base Color"])
    fine = N(nt, "ShaderNodeTexNoise", Scale=38.0, Detail=3.0); nt.links.new(co, fine.inputs["Vector"])
    r0 = N(nt, "ShaderNodeMapRange"); r0.inputs["To Min"].default_value = 0.10; r0.inputs["To Max"].default_value = 0.30
    nt.links.new(fine.outputs["Fac"], r0.inputs["Value"])
    rr = N(nt, "ShaderNodeMix", data_type="FLOAT"); nt.links.new(pd, rr.inputs["Factor"]); nt.links.new(r0.outputs["Result"], rr.inputs["A"]); rr.inputs["B"].default_value = 0.015
    nt.links.new(rr.outputs["Result"], p.inputs["Roughness"])
    # grout sits a hair lower, but standing water levels it out
    gb = N(nt, "ShaderNodeBump", Strength=0.35, Distance=0.002); gb.invert = True
    gh = mth(nt, "MULTIPLY", br.outputs["Fac"], mth(nt, "SUBTRACT", 1.0, pd)); nt.links.new(gh, gb.inputs["Height"])
    nt.links.new(wet_bump(nt, co, gb.outputs["Normal"]), p.inputs["Normal"])
    p.inputs["Coat Weight"].default_value = 1.0; p.inputs["Coat Roughness"].default_value = 0.03; p.inputs["IOR"].default_value = 1.5
    return m
def deck_mat():
    """wet composite decking: grooved boards, darker where soaked, a water film on top"""
    m = pbr("deck", "rough_wood", 1.3, tint=(1.0, 0.56, 0.28), rough=(0.25, 0.6), bump=0.5)
    nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    tc = N(nt, "ShaderNodeTexCoord"); co = tc.outputs["Object"]
    br = N(nt, "ShaderNodeTexBrick", Scale=1.0); br.offset = 0.37
    br.inputs["Brick Width"].default_value = 2.4; br.inputs["Row Height"].default_value = 0.145; br.inputs["Mortar Size"].default_value = 0.003
    nt.links.new(co, br.inputs["Vector"])
    gro = N(nt, "ShaderNodeTexWave", Scale=1.0); gro.wave_type = "BANDS"; gro.bands_direction = "Y"; gro.inputs["Scale"].default_value = 34.0   # the ribs along each board
    nt.links.new(co, gro.inputs["Vector"])
    h = mth(nt, "SUBTRACT", mth(nt, "MULTIPLY", gro.outputs["Fac"], 0.25), mth(nt, "MULTIPLY", br.outputs["Fac"], 2.0))
    nm = p.inputs["Normal"].links[0].from_socket
    b = N(nt, "ShaderNodeBump", Strength=0.6, Distance=0.003); nt.links.new(h, b.inputs["Height"]); nt.links.new(nm, b.inputs["Normal"])
    nt.links.new(wet_bump(nt, co, b.outputs["Normal"], 0.7), p.inputs["Normal"])
    p.inputs["Coat Weight"].default_value = 1.0; p.inputs["Coat Roughness"].default_value = 0.06
    return m
def stucco_mat(name, tint):
    """sprayed stucco with rain streaks running down it"""
    m = pbr(name, "white_plaster_02", 1.4, tint=tint, rough=(0.45, 0.95), bump=1.6)
    nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    tc = N(nt, "ShaderNodeTexCoord"); mp = N(nt, "ShaderNodeMapping"); mp.inputs["Scale"].default_value = (2.2, 2.2, 0.12)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    st = N(nt, "ShaderNodeTexNoise", Scale=1.0, Detail=5.0, Roughness=0.6); nt.links.new(mp.outputs["Vector"], st.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 0.4; mr.inputs["From Max"].default_value = 0.72; mr.inputs["To Min"].default_value = 1.0; mr.inputs["To Max"].default_value = 0.6
    nt.links.new(st.outputs["Fac"], mr.inputs["Value"])
    base = p.inputs["Base Color"].links[0].from_socket
    mix = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); mix.inputs["Factor"].default_value = 1.0
    nt.links.new(base, mix.inputs["A"]); nt.links.new(mr.outputs["Result"], mix.inputs["B"]); nt.links.new(mix.outputs["Result"], p.inputs["Base Color"])
    p.inputs["Coat Weight"].default_value = 0.35; p.inputs["Coat Roughness"].default_value = 0.2
    return m
def rattan_mat():
    """pale woven plastic cane: fine strands crossing, lighter where they ride over"""
    m, nt, p = new_mat("rattan")
    tc = N(nt, "ShaderNodeTexCoord")
    w = N(nt, "ShaderNodeTexWave", Scale=42.0); w.wave_type = "BANDS"; w.bands_direction = "X"; nt.links.new(tc.outputs["Object"], w.inputs["Vector"])
    w2 = N(nt, "ShaderNodeTexWave", Scale=42.0); w2.wave_type = "BANDS"; w2.bands_direction = "Z"; nt.links.new(tc.outputs["Object"], w2.inputs["Vector"])
    w3 = N(nt, "ShaderNodeTexWave", Scale=42.0); w3.wave_type = "BANDS"; w3.bands_direction = "Y"; nt.links.new(tc.outputs["Object"], w3.inputs["Vector"])
    h = mth(nt, "MULTIPLY", w.outputs["Fac"], mth(nt, "MAXIMUM", w2.outputs["Fac"], w3.outputs["Fac"]))
    cr = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(h, cr.inputs["Factor"])
    cr.inputs["A"].default_value = (0.22, 0.13, 0.05, 1); cr.inputs["B"].default_value = (0.84, 0.66, 0.40, 1)
    nt.links.new(cr.outputs["Result"], p.inputs["Base Color"])
    b = N(nt, "ShaderNodeBump", Strength=1.0, Distance=0.003); nt.links.new(h, b.inputs["Height"]); nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
    p.inputs["Roughness"].default_value = 0.4; p.inputs["Coat Weight"].default_value = 0.5; p.inputs["Coat Roughness"].default_value = 0.12
    return m
def rail_glass():
    """railing glass with drops on it"""
    m = bpy.data.materials.new("rail_glass"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = N(nt, "ShaderNodeOutputMaterial"); g = N(nt, "ShaderNodeBsdfGlass", IOR=1.5, Roughness=0.0); g.inputs["Color"].default_value = (0.93, 0.97, 0.95, 1)
    t = N(nt, "ShaderNodeBsdfTransparent"); t.inputs["Color"].default_value = (0.82, 0.9, 0.87, 1)
    tc = N(nt, "ShaderNodeTexCoord")
    vor = N(nt, "ShaderNodeTexVoronoi", Scale=42.0); nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    drop = mth(nt, "SUBTRACT", 1.0, mth(nt, "MINIMUM", mth(nt, "MULTIPLY", vor.outputs["Distance"], 3.2), 1.0))
    wn = N(nt, "ShaderNodeTexWhiteNoise"); nt.links.new(vor.outputs["Position"], wn.inputs["Vector"])
    h = mth(nt, "MULTIPLY", drop, mth(nt, "GREATER_THAN", wn.outputs["Value"], 0.5))
    b = N(nt, "ShaderNodeBump", Strength=1.0, Distance=0.0015); nt.links.new(h, b.inputs["Height"]); nt.links.new(b.outputs["Normal"], g.inputs["Normal"])
    lp = N(nt, "ShaderNodeLightPath"); mx = N(nt, "ShaderNodeMixShader"); mxo = mth(nt, "MAXIMUM", lp.outputs["Is Shadow Ray"], lp.outputs["Is Diffuse Ray"])
    nt.links.new(mxo, mx.inputs["Fac"]); nt.links.new(g.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs["Surface"])
    return m
def facade_mat(name, wall, bay=3.1, floor_h=2.75, win=(0.5, 0.46)):
    """an apartment tower's face: a wall colour with a grid of windows, some of them lit"""
    m, nt, p = new_mat(name)
    tc = N(nt, "ShaderNodeTexCoord"); geo = N(nt, "ShaderNodeNewGeometry")
    sp = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
    sn = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sn.inputs[0])
    ax = mth(nt, "ABSOLUTE", sn.outputs["X"])
    u = mth(nt, "ADD", mth(nt, "MULTIPLY", sp.outputs["Y"], ax), mth(nt, "MULTIPLY", sp.outputs["X"], mth(nt, "SUBTRACT", 1.0, ax)))
    cu = mth(nt, "DIVIDE", u, bay); cv = mth(nt, "DIVIDE", sp.outputs["Z"], floor_h)
    fu = mth(nt, "FRACT", cu); fv = mth(nt, "FRACT", cv)
    inu = mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", fu, 0.5)), win[0] / 2)
    inv = mth(nt, "LESS_THAN", mth(nt, "ABSOLUTE", mth(nt, "SUBTRACT", fv, 0.52)), win[1] / 2)
    isw = mth(nt, "MULTIPLY", inu, inv)
    cell = N(nt, "ShaderNodeCombineXYZ"); nt.links.new(mth(nt, "FLOOR", cu), cell.inputs[0]); nt.links.new(mth(nt, "FLOOR", cv), cell.inputs[1])
    oi = N(nt, "ShaderNodeObjectInfo"); nt.links.new(oi.outputs["Random"], cell.inputs[2])
    wn = N(nt, "ShaderNodeTexWhiteNoise"); nt.links.new(cell.outputs[0], wn.inputs["Vector"])
    lit = mth(nt, "MULTIPLY", isw, mth(nt, "LESS_THAN", wn.outputs["Value"], L["lit"][0]))
    # wall: colour with weathering, darker when wet
    nz = N(nt, "ShaderNodeTexNoise", Scale=0.35, Detail=6.0, Roughness=0.7); nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    mr = N(nt, "ShaderNodeMapRange"); mr.inputs["To Min"].default_value = 0.6; mr.inputs["To Max"].default_value = 1.05; nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    wc = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); wc.inputs["Factor"].default_value = 1.0; wc.inputs["A"].default_value = (*wall, 1)
    nt.links.new(mr.outputs["Result"], wc.inputs["B"])
    # slab edges read as a thin pale band at each floor
    band = mth(nt, "LESS_THAN", fv, 0.07)
    wb = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(band, wb.inputs["Factor"]); nt.links.new(wc.outputs["Result"], wb.inputs["A"]); wb.inputs["B"].default_value = (0.55, 0.53, 0.48, 1)
    col = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(isw, col.inputs["Factor"]); nt.links.new(wb.outputs["Result"], col.inputs["A"]); col.inputs["B"].default_value = (0.02, 0.025, 0.03, 1)
    nt.links.new(col.outputs["Result"], p.inputs["Base Color"])
    ro = N(nt, "ShaderNodeMix", data_type="FLOAT"); nt.links.new(isw, ro.inputs["Factor"]); ro.inputs["A"].default_value = 0.8; ro.inputs["B"].default_value = 0.06
    nt.links.new(ro.outputs["Result"], p.inputs["Roughness"])
    # each lit window its own warmth and brightness
    wn2 = N(nt, "ShaderNodeTexWhiteNoise"); nt.links.new(cell.outputs[0], wn2.inputs["Vector"]); wn2.noise_dimensions = "3D"
    warm = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(wn2.outputs["Value"], warm.inputs["Factor"])
    warm.inputs["A"].default_value = (1.0, 0.62, 0.30, 1); warm.inputs["B"].default_value = (0.85, 0.88, 1.0, 1)
    nt.links.new(warm.outputs["Result"], p.inputs["Emission Color"])
    nt.links.new(mth(nt, "MULTIPLY", lit, mth(nt, "MULTIPLY", mth(nt, "ADD", wn2.outputs["Value"], 0.35), L["lit"][1])), p.inputs["Emission Strength"])
    return m

M = {
    "tiles": tile_mat(), "deck": deck_mat(),
    "stucco": stucco_mat("stucco", (0.80, 0.79, 0.76)), "stucco_warm": stucco_mat("stucco_warm", (0.70, 0.66, 0.60)),
    "concrete": pbr("concrete", "concrete_wall_008", 1.8, tint=(0.75, 0.75, 0.75), rough=(0.25, 0.7)),
    "planter": pbr("planter", "rough_wood", 0.9, tint=(0.42, 0.20, 0.12), rough=(0.3, 0.7), bump=1.2, coat=0.6),
    "rattan": rattan_mat(), "rail_glass": rail_glass(), "window": glass("window", 1.5),
    "black_metal": flat("black_metal", (0.02, 0.02, 0.022), 0.3, metal=1.0, coat=0.5),
    "steel": flat("steel", (0.55, 0.56, 0.57), 0.22, metal=1.0),
    "white_frame": flat("white_frame", (0.82, 0.82, 0.80), 0.3, coat=0.5),
    "white_plastic": flat("white_plastic", (0.80, 0.80, 0.79), 0.28, coat=0.8),
    "grey_metal": flat("grey_metal", (0.32, 0.33, 0.34), 0.35, metal=1.0),
    "rubber": flat("rubber", (0.01, 0.01, 0.01), 0.7), "soil": flat("soil", (0.03, 0.022, 0.015), 1.0),
}
m = pbr("sail", "rough_linen", 0.5, tint=(0.72, 0.56, 0.36), rough=(0.7, 1.0), bump=1.0); M["sail"] = m
p = m.node_tree.nodes["Principled BSDF"]; tr = m.node_tree.nodes.new("ShaderNodeBsdfTranslucent"); tr.inputs["Color"].default_value = (0.62, 0.45, 0.26, 1)
mx = m.node_tree.nodes.new("ShaderNodeMixShader"); mx.inputs["Fac"].default_value = 0.35; out = m.node_tree.nodes["Material Output"]
m.node_tree.links.new(p.outputs[0], mx.inputs[1]); m.node_tree.links.new(tr.outputs[0], mx.inputs[2]); m.node_tree.links.new(mx.outputs[0], out.inputs["Surface"])

# ------------------------------------------------------------------------------------- the terrace
X0, X1, Y0, Y1 = -7.0, 7.0, -6.0, 8.0          # the whole roof slab
DK = 0.34                                       # deck height
box("slab", (0, 1, -0.15), (14, 14, 0.3), M["tiles"], bevel=0)
box("parapet_base", (0, 1, -1.6), (14.3, 14.3, 2.6), M["stucco"], bevel=0)
# raised deck: a band along the north edge and a wing down the west side, with a step in front of each
box("deck_n", (-1.5, 6.0, DK / 2), (11.0, 4.0, DK), M["deck"], bevel=0.006)
box("deck_w", (-5.4, 1.5, DK / 2), (3.2, 5.0, DK), M["deck"], bevel=0.006)
box("step_n", (-0.4, 3.82, DK / 4), (5.0, 0.36, DK / 2), M["deck"], bevel=0.006)
box("step_w", (-3.62, 1.2, DK / 4), (0.36, 3.0, DK / 2), M["deck"], bevel=0.006)

# the big portal: two stucco piers and the deep beam between them, and a lighter frame behind it that carries the sails
PY = -1.4
for x in (-6.55, 6.55): box("pier", (x, PY, 1.75), (0.9, 0.5, 3.5), M["stucco"], bevel=0.02)
box("portal_beam", (0, PY, 3.05), (14.0, 0.5, 0.95), M["stucco"], bevel=0.02)
for x in (-6.75, 1.2): box("frame_post", (x, 3.9, 1.6), (0.3, 0.3, 3.2), M["stucco"], bevel=0.012)
box("frame_beam_n", (-2.8, 3.9, 3.06), (8.3, 0.3, 0.34), M["stucco"], bevel=0.012)
for x in (-6.75, 1.2): box("frame_beam_side", (x, 1.25, 3.06), (0.3, 5.3, 0.34), M["stucco"], bevel=0.012)

# east side: service wall with the built-in grill counters, the chimney, and the glazed stair door
box("east_wall", (6.85, -3.9, 1.5), (0.3, 4.4, 3.0), M["stucco"], bevel=0.015)
box("south_wall", (0, -6.1, 1.6), (14.0, 0.3, 3.2), M["stucco"], bevel=0.015)
box("chimney", (5.9, -5.2, 2.6), (1.0, 1.0, 5.2), M["stucco"], bevel=0.02)
box("chimney_cap", (5.9, -5.2, 5.45), (0.8, 0.8, 0.5), M["grey_metal"], bevel=0.01)
for y, w in ((-2.6, 1.5), (-4.2, 1.2)):
    box("grill_slab", (6.2, y, 0.86), (1.0, w, 0.12), M["concrete"], bevel=0.01)
    box("grill_leg", (6.2, y - w / 2 + 0.08, 0.4), (1.0, 0.16, 0.8), M["stucco"], bevel=0.01)
box("grill_back", (6.2, -3.4, 0.7), (1.0, 0.18, 1.4), M["stucco"], bevel=0.012)
# glazed door box
DX, DYc = 6.0, 1.4
for sx in (-0.6, 0.6):
    for sy in (-0.75, 0.75): box("door_post", (DX + sx, DYc + sy, 1.2), (0.09, 0.09, 2.4), M["white_frame"], bevel=0.006)
for z in (0.06, 2.36):
    for sy in (-0.75, 0.75): box("door_rail", (DX, DYc + sy, z), (1.29, 0.09, 0.12), M["white_frame"], bevel=0.006)
    box("door_rail", (DX - 0.6, DYc, z), (0.09, 1.5, 0.12), M["white_frame"], bevel=0.006)
box("door_glass_w", (DX - 0.6, DYc, 1.2), (0.01, 1.42, 2.2), M["window"], bevel=0)
for sy in (-0.75, 0.75): box("door_glass", (DX, DYc + sy, 1.2), (1.12, 0.01, 2.2), M["window"], bevel=0)
box("door_roof", (DX + 0.2, DYc, 2.5), (1.9, 1.8, 0.16), M["stucco"], bevel=0.012)
box("door_back", (DX + 0.75, DYc, 1.2), (0.3, 1.7, 2.4), M["stucco"], bevel=0.012)
box("east_low", (6.9, 4.8, 0.55), (0.2, 5.2, 1.1), M["stucco"], bevel=0.012)

# glass railing on the open edges
def railing(p0, p1, z0=0.0, h=1.15):
    a, b = Vector(p0), Vector(p1); d = b - a; n = max(1, round(d.length / 1.5)); ang = math.atan2(d.y, d.x)
    for i in range(n):
        c = a + d * ((i + 0.5) / n)
        box("rail_glass", (c.x, c.y, z0 + h / 2 + 0.04), (d.length / n - 0.03, 0.014, h), M["rail_glass"], bevel=0, rz=ang)
    for i in range(n + 1):
        c = a + d * (i / n); box("rail_post", (c.x, c.y, z0 + 0.09), (0.05, 0.05, 0.18), M["steel"], bevel=0.004, rz=ang)
    c = (a + b) / 2; box("rail_cap", (c.x, c.y, z0 + h + 0.055), (d.length, 0.045, 0.03), M["steel"], bevel=0.006, rz=ang)
railing((X0 + 0.1, Y1 - 0.1), (X1 - 0.1, Y1 - 0.1), 0.0, 1.2)
railing((X0 + 0.1, -1.0), (X0 + 0.1, Y1 - 0.1), 0.0, 1.2)

# wooden planter boxes along the railing, planted
def planter(c, size, rz=0.0, plants=()):
    e = bpy.data.objects.new("planter", None); link(e); e.location = c; e.rotation_euler.z = rz
    w, d, h = size; nb = 3
    for i in range(nb):                                      # stacked boards with a shadow gap
        z = (i + 0.5) * h / nb
        for sy in (-1, 1): box("pl_board", (0, sy * (d / 2 - 0.012), z), (w, 0.024, h / nb - 0.008), M["planter"], bevel=0.003, parent=e)
        for sx in (-1, 1): box("pl_board", (sx * (w / 2 - 0.012), 0, z), (0.024, d - 0.05, h / nb - 0.008), M["planter"], bevel=0.003, parent=e)
    box("pl_soil", (0, 0, h - 0.07), (w - 0.05, d - 0.05, 0.04), M["soil"], bevel=0, parent=e)
    for mid, t, hh in plants:
        o = place(mid, (0, 0, 0), rnd.uniform(0, 6.28), height=hh, parent=e); o.location = ((t - 0.5) * (w - 0.3), rnd.uniform(-0.04, 0.04), h - 0.06)
    return e
PL = [("shrub_03", 0.45), ("shrub_04", 0.5), ("fern_02", 0.4), ("shrub_02", 0.55), ("potted_plant_02", 0.5)]
def planted(n):
    return [(PL[rnd.randrange(len(PL))][0], (i + rnd.uniform(0.25, 0.75)) / n, rnd.uniform(0.3, 0.6)) for i in range(n)]
planter((4.4, 7.55, 0), (4.6, 0.5, 0.5), 0, planted(5))
planter((6.5, 5.2, 0), (4.4, 0.5, 0.5), math.pi / 2, planted(4))
planter((-6.5, 5.2, DK), (2.6, 0.45, 0.42), math.pi / 2, planted(3))
planter((-2.2, 4.25, DK), (1.5, 0.7, 0.5), 0, planted(2))
planter((-6.45, 0.4, DK), (2.2, 0.45, 0.42), math.pi / 2, planted(3))

# furniture: café chairs (black tube, woven seat and back) and the white folding table
def _sq(t, n=4.0):
    """a point on a rounded square (superellipse), t in radians"""
    c, s_ = math.cos(t), math.sin(t)
    return (abs(c) ** (2 / n)) * (1 if c >= 0 else -1), (abs(s_) ** (2 / n)) * (1 if s_ >= 0 else -1)
def chair(loc, rz):
    """the terrace chair from the photos: black steel tube whose front leg turns into the arm and sweeps down into the splayed
    back leg, a rounded woven seat and a separate rounded woven back that wraps round the sitter"""
    e = bpy.data.objects.new("chair", None); link(e); e.location = loc; e.rotation_euler.z = rz
    SH, R, BM = 0.43, 0.0095, M["black_metal"]
    for sx in (-1, 1):
        tube("ch_side", [(sx * 0.235, 0.215, 0), (sx * 0.24, 0.21, 0.25), (sx * 0.25, 0.205, 0.5), (sx * 0.262, 0.195, 0.62), (sx * 0.27, 0.15, 0.665), (sx * 0.272, 0.05, 0.672),
                         (sx * 0.27, -0.07, 0.66), (sx * 0.262, -0.16, 0.61), (sx * 0.252, -0.22, 0.48), (sx * 0.245, -0.265, 0.26), (sx * 0.24, -0.31, 0)], R, BM, parent=e, res=10)
        tube("ch_upright", [(sx * 0.15, -0.17, SH - 0.01), (sx * 0.155, -0.215, 0.56), (sx * 0.16, -0.235, 0.70)], R * 0.9, BM, parent=e)
        cyl("ch_foot", (sx * 0.235, 0.215, 0.006), 0.013, 0.012, M["rubber"] if "rubber" in M else BM, segs=10, parent=e); cyl("ch_foot", (sx * 0.24, -0.31, 0.006), 0.013, 0.012, M["rubber"] if "rubber" in M else BM, segs=10, parent=e)
    tube("ch_cross_f", [(-0.245, 0.205, SH - 0.02), (0.245, 0.205, SH - 0.02)], R * 0.9, BM, parent=e); tube("ch_cross_b", [(-0.25, -0.2, SH - 0.02), (0.25, -0.2, SH - 0.02)], R * 0.9, BM, parent=e)
    # seat: a rounded square, a little wider at the front, slightly dished
    def seat_pt(t, k):
        u, v = _sq(t); w = 0.215 * (1.0 + 0.07 * v)
        return (u * w * k, v * 0.205 * k + 0.005, SH - 0.012 * (1 - k * k))
    bm = bmesh.new(); n = 48; rings = []
    for k in (0.25, 0.5, 0.75, 1.0): rings.append([bm.verts.new(seat_pt(i / n * 6.2832, k)) for i in range(n)])
    c = bm.verts.new((0, 0.005, SH - 0.012))
    for i in range(n): bm.faces.new((c, rings[0][i], rings[0][(i + 1) % n]))
    for a_, b_ in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a_[i], b_[i], b_[(i + 1) % n], a_[(i + 1) % n]))
    st = mesh_obj("ch_seat", bm, [M["rattan"]], smooth=True, parent=e); st.modifiers.new("solid", "SOLIDIFY").thickness = 0.014
    tube("ch_seat_rim", [seat_pt(i / n * 6.2832, 1.0) for i in range(n)], 0.008, BM, cyclic=True, parent=e)
    # back: a rounded panel bent round a vertical axis and leaning back
    def back_pt(t, k):
        u, v = _sq(t, 3.2); ang = u * k * 0.74 * (1.0 + 0.10 * v); z = v * k * 0.135; RR = 0.27
        return (RR * math.sin(ang), -0.245 - 0.1 * z + RR * (1 - math.cos(ang)), 0.685 + z)
    bm = bmesh.new(); rings = []
    for k in (0.25, 0.5, 0.75, 1.0): rings.append([bm.verts.new(back_pt(i / n * 6.2832, k)) for i in range(n)])
    c = bm.verts.new(back_pt(0, 0))
    for i in range(n): bm.faces.new((c, rings[0][i], rings[0][(i + 1) % n]))
    for a_, b_ in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a_[i], b_[i], b_[(i + 1) % n], a_[(i + 1) % n]))
    bk = mesh_obj("ch_back", bm, [M["rattan"]], smooth=True, parent=e); bk.modifiers.new("solid", "SOLIDIFY").thickness = 0.012
    tube("ch_back_rim", [back_pt(i / n * 6.2832, 1.0) for i in range(n)], 0.008, BM, cyclic=True, parent=e)
    return e
for x, y, rz in ((-5.9, 6.4, -1.9), (-5.2, 7.0, -2.6), (-4.2, 7.15, 3.2), (-3.2, 7.2, 3.05), (-0.9, 7.0, 2.9), (0.2, 6.8, 3.5), (2.2, 6.9, 2.7)):
    chair((x, y, DK), rz + rnd.uniform(-0.15, 0.15))
for x, y, rz in ((-5.6, 2.6, -1.4), (-5.5, 1.5, -1.75), (-4.6, -0.2, -1.1)): chair((x, y, DK), rz)
for x, y, rz in ((2.9, 3.1, 2.5), (3.9, 3.7, 3.6), (-2.6, 1.9, -2.3)): chair((x, y, 0), rz)
def folding_table(loc, rz):
    e = bpy.data.objects.new("table", None); link(e); e.location = loc; e.rotation_euler.z = rz
    box("t_top", (0, 0, 0.72), (1.83, 0.76, 0.045), M["white_plastic"], bevel=0.012, parent=e)
    for sx in (-0.7, 0.7):
        tube("t_leg", [(sx, -0.3, 0.7), (sx, -0.31, 0.0), (sx, 0.31, 0.0), (sx, 0.3, 0.7)], 0.012, M["grey_metal"], parent=e)
    return e
folding_table((4.4, -3.0, 0), 1.45)

# sails under the frame, and string lights over the tiles
def sail(name, corners, sag, seed):
    n = 28; bm = bmesh.new(); grid = []
    a, b, c, d = [Vector(q) for q in corners]
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u, v = i / n, j / n
            pt = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
            belly = 16 * u * (1 - u) * v * (1 - v)
            pt.z -= sag * (0.5 + 0.5 * math.cos(u * math.pi * 6)) * 4 * v * (1 - v) + 0.03 * math.sin(u * 9 + seed) * math.sin(v * 7 + seed * 2) * belly   # swags between the wires
            row.append(bm.verts.new(pt))
        grid.append(row)
    for j in range(n):
        for i in range(n): bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    ob = mesh_obj(name, bm, [M["sail"]], smooth=True); ob.modifiers.new("sub", "SUBSURF").levels = 1
    return ob
sail("sail_a", [(-6.5, -1.1, 2.86), (-2.9, -1.1, 2.86), (-2.9, 3.7, 2.86), (-6.5, 3.7, 2.86)], 0.32, 1)
sail("sail_b", [(-2.5, -1.1, 2.86), (1.0, -1.1, 2.86), (1.0, 3.7, 2.86), (-2.5, 3.7, 2.86)], 0.26, 2)
m_filament = emit("filament", (1.0, 0.62, 0.3), 90.0 if L["bulbs"] > 0 else 0.0)
def string_lights(p0, p1, sag, n):
    pts = [(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t - sag * 4 * t * (1 - t)) for t in [i / 24 for i in range(25)]]
    tube("cable", pts, 0.004, M["rubber"])
    for i in range(n):
        t = (i + 0.5) / n; x = p0[0] + (p1[0] - p0[0]) * t; y = p0[1] + (p1[1] - p0[1]) * t; z = p0[2] + (p1[2] - p0[2]) * t - sag * 4 * t * (1 - t)
        b = place("lightbulb_01", (x, y, z - 0.005), rnd.uniform(0, 6.28), scale=1.25, shadow=False); b.rotation_euler.x = math.pi + rnd.uniform(-0.12, 0.12)
        fil = cyl("filament", (x, y, z - 0.06), 0.004, 0.03, m_filament, segs=8); fil.visible_shadow = False
        if L["bulbs"] > 0:
            li = bpy.data.lights.new("bulb", "POINT"); li.energy = L["bulbs"]; li.color = (1.0, 0.66, 0.36); li.shadow_soft_size = 0.03
            lo = link(bpy.data.objects.new("bulb", li)); lo.location = (x, y, z - 0.07)
string_lights((1.2, 3.8, 3.0), (6.4, -1.2, 2.75), 0.5, 11)
string_lights((1.2, 3.9, 3.0), (6.9, 7.6, 1.7), 0.35, 9)
string_lights((-6.6, 3.9, 3.05), (1.1, 3.9, 3.05), 0.3, 12)
string_lights((-6.3, -1.15, 2.7), (0.9, 3.6, 2.9), 0.45, 12)
# wall lights (the up/down steel sconces)
for x, y in ((6.69, -1.8), (5.38, 0.5)):
    cyl("sconce", (x, y, 2.0), 0.035, 0.16, M["steel"], segs=16)
    if L["bulbs"] > 0:
        for dz, rx in ((-0.1, 0.0), (0.1, math.pi)):
            li = bpy.data.lights.new("sconce", "SPOT"); li.energy = 40; li.color = (1.0, 0.72, 0.45); li.spot_size = 1.5; li.spot_blend = 0.6; li.shadow_soft_size = 0.02
            lo = link(bpy.data.objects.new("sconce", li)); lo.location = (x - 0.05, y, 2.0 + dz); lo.rotation_euler.x = rx

# --------------------------------------------------------------------------------- the city around
STREET = -26.0
brick = (0.34, 0.12, 0.07); beige = (0.50, 0.44, 0.33); pale = (0.58, 0.56, 0.50); tan = (0.46, 0.33, 0.20)
TOWERS = [  # centre x, y, footprint, top z, wall
    ((-44, 78), (24, 18), 30, brick), ((30, 70), (20, 18), 38, beige), ((-58, 40), (18, 22), 22, pale), ((52, 24), (18, 24), 26, brick),
    ((-4, 135), (24, 18), 22, pale), ((14, 150), (26, 20), 44, tan), ((62, 86), (22, 22), 48, brick), ((-70, 96), (24, 20), 36, beige),
    ((-40, 6), (16, 22), 18, beige), ((34, -16), (18, 20), 30, pale), ((-10, -34), (30, 18), 24, brick), ((84, 44), (20, 20), 30, pale),
    ((-84, 24), (20, 22), 28, tan), ((40, 190), (26, 20), 36, pale), ((-36, 180), (28, 20), 50, beige), ((100, 130), (22, 22), 36, brick),
    ((-110, 120), (24, 24), 30, pale), ((0, 240), (30, 22), 26, brick), ((70, 230), (22, 22), 40, tan), ((-80, 240), (26, 22), 34, brick),
]
fm = {}
for i, (c, fp, top, wall) in enumerate(TOWERS):
    if wall not in fm: fm[wall] = facade_mat(f"facade{len(fm)}", wall, bay=rnd.choice((2.9, 3.2, 3.6)))
    h = top - STREET
    box("tower", (c[0], c[1], STREET + h / 2), (fp[0], fp[1], h), fm[wall], bevel=0)
    box("tower_cap", (c[0], c[1], top + 0.6), (fp[0] * 0.5, fp[1] * 0.5, 1.2), M["concrete"], bevel=0)
m, nt, p = new_mat("street"); tc = N(nt, "ShaderNodeTexCoord")
nz = N(nt, "ShaderNodeTexNoise", Scale=0.05, Detail=4.0); nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
cr = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(nz.outputs["Fac"], cr.inputs["Factor"]); cr.inputs["A"].default_value = (0.03, 0.06, 0.03, 1); cr.inputs["B"].default_value = (0.10, 0.10, 0.10, 1)
nt.links.new(cr.outputs["Result"], p.inputs["Base Color"]); p.inputs["Roughness"].default_value = 0.4
vor = N(nt, "ShaderNodeTexVoronoi", Scale=0.16); nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
nt.links.new(mth(nt, "MULTIPLY", mth(nt, "LESS_THAN", vor.outputs["Distance"], 0.05), L["lit"][1] * 6), p.inputs["Emission Strength"]); p.inputs["Emission Color"].default_value = (1.0, 0.6, 0.28, 1)
box("street", (0, 40, STREET), (600, 600, 0.2), m, bevel=0)

# --------------------------------------------------------------------------------------- the rain
pos, look, lens, fstop, focus = {
    "silla":  ((4.15, 1.75, 0.95), (2.95, 3.15, 0.42), 50.0, 5.6, (2.9, 3.1, 0.5)),            # close on one chair
    "portal": ((4.3, -0.6, 1.55), (-2.6, 6.6, 1.05), 22.0, 4.0, (-1.0, 3.8, 0.5)),       # through the portal to the deck and the towers
    "deck":   ((-5.2, -0.6, 1.75), (1.5, 7.4, 0.9), 22.0, 4.0, (-2.0, 5.0, 0.6)),        # along the west wing toward the corner
    "bajo":   ((3.4, -0.2, 0.32), (-1.6, 6.6, 0.75), 50.0, 2.0, (-0.9, 6.9, 0.8)),       # low over the wet tiles, chairs in focus
    "puerta": ((-3.8, 5.6, 1.6), (5.6, -1.2, 1.3), 24.0, 4.0, (2.0, 1.5, 1.0)),          # from the deck back toward the door and grill
}[CAM]
rr = random.Random(5); bm = bmesh.new()
fwd = (Vector(look) - Vector(pos)).normalized(); side = fwd.cross(Vector((0, 0, 1))).normalized()
fall = Vector((0.07, -0.03, -1.0)).normalized()
for i in range(L["rain"]):
    dist = 0.6 + 16.0 * rr.random() ** 1.6
    c = Vector(pos) + fwd * dist + side * rr.uniform(-1, 1) * (0.5 + dist * 0.75); c.z = rr.uniform(0.05, 6.0)
    ln = rr.uniform(0.18, 0.5); r = 0.0009
    a = c; b = c + fall * ln; ring = []
    for k in range(3):
        an = k * 2.094; o = side * math.cos(an) * r + fwd * math.sin(an) * r
        ring.append((bm.verts.new(a + o), bm.verts.new(b + o)))
    for k in range(3): bm.faces.new((ring[k][0], ring[(k + 1) % 3][0], ring[(k + 1) % 3][1], ring[k][1]))
m = bpy.data.materials.new("rain"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
out = N(nt, "ShaderNodeOutputMaterial"); g = N(nt, "ShaderNodeBsdfGlass", IOR=1.33, Roughness=0.0); t = N(nt, "ShaderNodeBsdfTransparent")
lp = N(nt, "ShaderNodeLightPath"); mx = N(nt, "ShaderNodeMixShader")
nt.links.new(mth(nt, "SUBTRACT", 1.0, lp.outputs["Is Camera Ray"]), mx.inputs["Fac"]); nt.links.new(g.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs["Surface"])
ob = mesh_obj("rain", bm, [m]); ob.visible_shadow = False

# mist: the air itself, thicker in the fog look
vm = bpy.data.materials.new("mist"); vm.use_nodes = True; nt = vm.node_tree; nt.nodes.clear()
out = N(nt, "ShaderNodeOutputMaterial"); vs = N(nt, "ShaderNodeVolumeScatter", Density=L["mist"], Anisotropy=0.6); vs.inputs["Color"].default_value = (0.97, 0.98, 1.0, 1)
nt.links.new(vs.outputs[0], out.inputs["Volume"])
box("mist", (0, 50, 12), (400, 400, 80), vm, bevel=0)

# ------------------------------------------------------------------------------- sky, camera, render
world = bpy.data.worlds.new("sky"); scene.world = world; world.use_nodes = True; nt = world.node_tree
bg = nt.nodes["Background"]; bg.inputs["Strength"].default_value = L["sky"]
wtc = N(nt, "ShaderNodeTexCoord"); sp = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(wtc.outputs["Generated"], sp.inputs[0])
up = mth(nt, "POWER", mth(nt, "MAXIMUM", sp.outputs["Z"], 0.0), 0.45)
grad = N(nt, "ShaderNodeMix", data_type="RGBA"); nt.links.new(up, grad.inputs["Factor"]); grad.inputs["A"].default_value = (*L["hor"], 1); grad.inputs["B"].default_value = (*L["zen"], 1)
mp = N(nt, "ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.6, 1.6, 5.0); nt.links.new(wtc.outputs["Generated"], mp.inputs["Vector"])
cl = N(nt, "ShaderNodeTexNoise", Scale=1.8, Detail=7.0, Roughness=0.62); cl.inputs["Distortion"].default_value = 0.6; nt.links.new(mp.outputs["Vector"], cl.inputs["Vector"])
cm = N(nt, "ShaderNodeMapRange"); cm.inputs["From Min"].default_value = 0.32; cm.inputs["From Max"].default_value = 0.72
cm.inputs["To Min"].default_value = 1.0 - L["cloud"] * 0.75; cm.inputs["To Max"].default_value = 1.0 + L["cloud"] * 0.5
nt.links.new(cl.outputs["Fac"], cm.inputs["Value"])
# clouds thin out toward the horizon so the glow there stays clean
cf = N(nt, "ShaderNodeMix", data_type="FLOAT"); nt.links.new(up, cf.inputs["Factor"]); cf.inputs["A"].default_value = 1.0; nt.links.new(cm.outputs["Result"], cf.inputs["B"])
sk = N(nt, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); sk.inputs["Factor"].default_value = 1.0
nt.links.new(grad.outputs["Result"], sk.inputs["A"]); nt.links.new(cf.outputs["Result"], sk.inputs["B"]); nt.links.new(sk.outputs["Result"], bg.inputs["Color"])
if L["sun"][0] > 0:
    e, colr, el, az = L["sun"]; sd = bpy.data.lights.new("sun", "SUN"); sd.energy = e; sd.color = colr; sd.angle = math.radians(3.0)
    sdir = Vector((-0.70, 0.66, 0.13)).normalized()            # low in the north-west, into the lens
    so = link(bpy.data.objects.new("sun", sd)); so.rotation_euler = (-sdir).to_track_quat("-Z", "Y").to_euler()

cam_d = bpy.data.cameras.new("cam"); cam = link(bpy.data.objects.new("cam", cam_d)); scene.camera = cam
cam_d.sensor_width = 36.0; cam_d.lens = arg("--lens", lens, 1, float); cam.location = pos
cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
cam_d.dof.use_dof = True; cam_d.dof.aperture_fstop = fstop; cam_d.dof.focus_distance = (Vector(focus) - Vector(pos)).length
cam_d.clip_start = 0.02; cam_d.clip_end = 800
hide_sources()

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
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.015
cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"; cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
cy.max_bounces = 8; cy.diffuse_bounces = 3; cy.glossy_bounces = 5; cy.transmission_bounces = 8; cy.transparent_max_bounces = 24
cy.sample_clamp_indirect = 6.0; cy.blur_glossy = 0.4; cy.volume_bounces = 3; cy.caustics_reflective = False; cy.caustics_refractive = False
scene.render.resolution_x, scene.render.resolution_y = RES; scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = L["ev"] + arg("--ev", 0.0, 1, float)
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "16"
scene.render.filepath = os.path.join(HERE, "renders", NAME + ".png")
if "--norender" not in argv:
    bpy.ops.render.render(write_still=True); print("WROTE", scene.render.filepath, flush=True)
