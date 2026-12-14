"""What the sign-up sheet does once it is signed. Five endings, rendered on the table where the sheet lies (blender/patio.py,
the "hoja" shot with the clipboard), so light, shadows and blur are the picture's own.

  Blender -b --factory-startup --python blender/finales.py -- --fin N [--base | --final | --prueba 0 12 24 | --cuadros 0 61 | --alambre]
      --fin N        1 folds in three and is taken · 2 folds into a paper plane and flies · 3 is peeled off the clipboard and taken
                     4 gets stamped · 5 a card is dealt onto it
      --base         the still the form is laid over (renders/hoja_v4.png): as hoja_v2, with the two chips beside the clipboard
      --final        the still the ending rests on (renders/finN_final.png)
      --prueba ...   quick small frames of the whole picture, to judge the motion (renders/finN_prueba/NNNN.png)
      --cuadros a b  the frames themselves: only the region that changes, cropped (renders/finN/NNNN.png, or renders/<--carpeta>/)
      --alambre      no render: every frame's surface to renders/_alambre/finN.npz, for tools/alambre.py to draw and check
  With --cuadros it also writes renders/finN/pista.json: the crop, and where the page's surface is in every frame, so the
  web page can keep the visitor's ink on the paper while it moves (tools/fin.py packs frames and track for the page).
"""
import sys, os
_mine = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
_here = os.path.dirname(os.path.abspath(__file__))
sys.argv = [*sys.argv[:sys.argv.index("--") + 1], "--shot", "hoja", "--hoja", "2", "--ev", "0.25", "--mode", "final", "--norender", "--name", "_fin", *_mine]   # exposed as the still the page shows (hoja_v2)
exec(compile(open(os.path.join(_here, "patio.py")).read(), os.path.join(_here, "patio.py"), "exec"))   # the table, the sheet, the camera

import numpy as np, time
FIN = arg("--fin", 1, 1, int); FPS = 24; F0 = 200              # scene frame of the ending's frame 0, after the dealing on the other table
W, H = HW, HH                                                  # the page: 0.21 x 0.297 m. Page coordinates: a to the right, b down from the top edge, n up
bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"   # every pose is sampled per frame; between frames it moves straight

# ------------------------------------------------------------------------------------------------ helpers
def suave(x): x = np.clip(x, 0.0, 1.0); return x * x * (3 - 2 * x)
def tramo(f, a, b): return float(np.clip((f - a) / (b - a), 0.0, 1.0))
N3 = np.array([0.0, 0.0, 1.0])
def doblar(Q, mask, q, m, ang, h=0.0):
    """rotate the masked points about the crease through q=(a, b) at height h, lifting the side m points into; ang scalar or per point"""
    m = np.array([m[0], m[1], 0.0]); m /= np.linalg.norm(m); d = np.array([-m[1], m[0], 0.0]); o = np.array([q[0], q[1], h])
    r = Q[mask] - o; al = r @ d; x = r @ m; z = r @ N3
    if not np.isscalar(ang): ang = ang[mask]
    c, s = np.cos(ang), np.sin(ang); Q = Q.copy()
    Q[mask] = o + np.outer(al, d) + np.outer(x * c - z * s, m) + np.outer(x * s + z * c, N3)
    return Q
def rigido(Q, centro, da=0.0, db=0.0, dn=0.0, cabeceo=0.0, guinada=0.0, alabeo=0.0):
    """move a whole piece: turn about its centre (cabeceo lifts the top edge, alabeo the left edge, guinada turns the top to the right), then shift"""
    c = np.array(centro, float); r = Q - c
    for ang, i, j in ((cabeceo, 1, 2), (alabeo, 0, 2), (guinada, 0, 1)):
        if ang:
            co, si = math.cos(ang), math.sin(ang); u, v = r[:, i].copy(), r[:, j].copy()
            if j == 2: r[:, i], r[:, j] = u * co + v * si, -u * si + v * co                # the edge at small a or b rises
            else: r[:, i], r[:, j] = u * co - v * si, u * si + v * co
    return r + c + np.array([da, db, dn])
def reposo(P):                                                 # how the sheet lies in the still: a corner a little up, never quite flat
    u, v = P[:, 0] / W, 1 - P[:, 1] / H
    return 0.011 * np.maximum(0.0, u + v - 1.5) ** 2 / 0.25 + 0.0005 * (1 + np.sin(v * 5.1) * np.sin(u * 3.3) ** 2)
SHEET = near.matrix_world @ Matrix.Translation((HX, HY, zp)) @ Matrix.Rotation(PA, 4, "Z")
def a_local(Q): return np.column_stack([H / 2 - Q[:, 1], W / 2 - Q[:, 0], Q[:, 2]])       # page coordinates → the sheet object's own
def en_mesa(a, b):                                             # a point of the page plane, in the table's coordinates
    X, Y = H / 2 - b, W / 2 - a; co, si = math.cos(PA), math.sin(PA)
    return HX + X * co - Y * si, HY + X * si + Y * co
def capas(P, pliegues):
    """for every crease (q, m, refleja), in the order they are made: which points it carries (the side m points into, as the page
    lies folded flat by then) and how far from the crease each is"""
    F = np.array(P[:, :2], float); out = []
    for q, m, refleja in pliegues:
        m = np.array(m, float); m /= np.linalg.norm(m); s = (F - np.array(q, float)) @ m; mk = s > 1e-6
        out.append((mk, np.where(mk, s, 0.0)))
        if refleja: F[mk] -= 2 * np.outer(s[mk], m)
    return out
def malla(nx, ny, pliegues=()):
    """the page as a grid, cut along every crease, each where the page lies when it is made (a crease that folds flat reflects
    its side before the next one cuts). Returns the bmesh (flat, in page coordinates) and its uv layer"""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    g = [[bm.verts.new((W * i / nx, H * j / ny, 0.0)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((g[j][i], g[j + 1][i], g[j + 1][i + 1], g[j][i + 1])); f.smooth = True
            for lp in f.loops: lp[uv].uv = (lp.vert.co.x / W, 1 - lp.vert.co.y / H)
    for q, m, refleja in pliegues:
        nrm = Vector((m[0], m[1], 0.0)).normalized(); lado = lambda v: (v.co.x - q[0]) * nrm.x + (v.co.y - q[1]) * nrm.y
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-7, plane_co=(q[0], q[1], 0.0), plane_no=nrm, clear_inner=False, clear_outer=False)
        for e in bm.edges:                                     # a crease is an edge of the shading too
            if abs(lado(e.verts[0])) < 1e-6 and abs(lado(e.verts[1])) < 1e-6: e.smooth = False
        if refleja:
            for v in bm.verts:
                s = lado(v)
                if s > 1e-7: v.co.x -= 2 * s * nrm.x; v.co.y -= 2 * s * nrm.y
    for f in bm.faces:                                         # back to the flat page
        for lp in f.loops: lp.vert.co = (lp[uv].uv.x * W, (1 - lp[uv].uv.y) * H, 0.0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return bm, uv

# ------------------------------------------------------------------------------------------------ the table, as every ending needs it
hoja.hide_render = True                                        # the still's sheet: replaced by one that can move
co_, si_ = math.cos(PA), math.sin(PA); _cx, _cy = HX + (-0.108) * co_ + 0.066 * si_, HY + (-0.108) * si_ - 0.066 * co_
fichas = [o for o in near.children if o.name.startswith("chip") and abs(o.location.x - _cx) < 0.004 and abs(o.location.y - _cy) < 0.004 and o.location.z > zp]
assert len(fichas) == 2, len(fichas)
_fx, _fy = en_mesa(0.250, 0.281)                               # the two chips that held the page down wait on the felt, by the board's corner
for i, o in enumerate(sorted(fichas, key=lambda o: o.location.z)): o.location = (_fx + 0.0006 * i, _fy - 0.0004 * i, 0.755 + 0.00165 + i * 0.0033)
bpy.context.view_layer.update()
CAMI = np.array(cam.matrix_world.inverted()); NEARN = np.array(near.matrix_world); SHEETN = np.array(SHEET)
def mundo(Q): return a_local(Q) @ SHEETN[:3, :3].T + SHEETN[:3, 3]                          # page coordinates → the world's
def pagina(X): L = (X - SHEETN[:3, 3]) @ SHEETN[:3, :3]; return np.column_stack([W / 2 - L[:, 1], H / 2 - L[:, 0], L[:, 2]])
def ver(X):
    """world points → x, y over the whole picture (0..1, y down) and the distance along the view"""
    C = X @ CAMI[:3, :3].T + CAMI[:3, 3]; k = cam_d.lens / cam_d.sensor_width
    return np.column_stack([0.5 + C[:, 0] / -C[:, 2] * k, 0.5 - C[:, 1] / -C[:, 2] * k * 16 / 9, -C[:, 2]])

def papel_mat(nombre, frente, dorso=None, sello=None):
    """paper printed on one side: the picture on the face, bare paper on the back (or another picture); sello: ink stamped on the face"""
    m, nt, pr = new_mat(nombre)
    im = img(nt, frente); im.extension = "EXTEND"
    fib = nt.nodes.new("ShaderNodeTexNoise"); fib.inputs["Scale"].default_value = 900.0; fib.inputs["Detail"].default_value = 3.0
    ramp = nt.nodes.new("ShaderNodeMapRange"); ramp.inputs["To Min"].default_value = 0.93; ramp.inputs["To Max"].default_value = 1.0
    tn = nt.nodes.new("ShaderNodeMix"); tn.data_type = "RGBA"; tn.blend_type = "MULTIPLY"; tn.inputs["Factor"].default_value = 1.0; tn.inputs["A"].default_value = (0.9, 0.89, 0.85, 1)
    nt.links.new(fib.outputs["Fac"], ramp.inputs["Value"]); nt.links.new(ramp.outputs["Result"], tn.inputs["B"])
    cara = im.outputs["Color"]
    if sello:                                                  # (image with alpha, a value node to key from 0 to 1)
        st = img(nt, sello); st.extension = "CLIP"; val = nt.nodes.new("ShaderNodeValue"); val.name = "sello"; val.outputs[0].default_value = 0.0
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 260.0; nz.inputs["Detail"].default_value = 4.0
        un = nt.nodes.new("ShaderNodeMapRange"); un.inputs["From Min"].default_value = 0.3; un.inputs["From Max"].default_value = 0.62; un.inputs["To Min"].default_value = 0.68; un.inputs["To Max"].default_value = 1.0
        nt.links.new(nz.outputs["Fac"], un.inputs["Value"])
        k1 = nt.nodes.new("ShaderNodeMath"); k1.operation = "MULTIPLY"; nt.links.new(st.outputs["Alpha"], k1.inputs[0]); nt.links.new(un.outputs["Result"], k1.inputs[1])
        k2 = nt.nodes.new("ShaderNodeMath"); k2.operation = "MULTIPLY"; nt.links.new(k1.outputs[0], k2.inputs[0]); nt.links.new(val.outputs[0], k2.inputs[1])
        mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; nt.links.new(k2.outputs[0], mx.inputs["Factor"]); nt.links.new(cara, mx.inputs["A"]); nt.links.new(st.outputs["Color"], mx.inputs["B"])
        cara = mx.outputs["Result"]
    geo = nt.nodes.new("ShaderNodeNewGeometry"); lado = nt.nodes.new("ShaderNodeMix"); lado.data_type = "RGBA"
    nt.links.new(geo.outputs["Backfacing"], lado.inputs["Factor"]); nt.links.new(cara, lado.inputs["A"])
    if dorso:
        bk = img(nt, dorso); bk.extension = "EXTEND"; nt.links.new(bk.outputs["Color"], lado.inputs["B"])
    else: lado.inputs["B"].default_value = (0.97, 0.97, 0.96, 1)
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1.0
    nt.links.new(lado.outputs["Result"], mul.inputs["A"]); nt.links.new(tn.outputs["Result"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], pr.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.08; bump.inputs["Distance"].default_value = 0.0002
    nt.links.new(fib.outputs["Fac"], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], pr.inputs["Normal"])
    pr.inputs["Roughness"].default_value = 0.68
    return m

class Hoja:
    """a sheet whose surface is a function of the frame: forma(f, P) → (a, b, n) for every point P = (a, b) of the page"""
    def __init__(self, nombre, mat, nx, ny, pliegues=(), z=0.0):
        bm, uv = malla(nx, ny, pliegues); me = bpy.data.meshes.new(nombre); bm.to_mesh(me); bm.free(); me.materials.append(mat)
        self.ob = link(bpy.data.objects.new(nombre, me), near); self.ob.location = (HX, HY, zp + z); self.ob.rotation_euler.z = PA
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); self.P = co.reshape(-1, 3)[:, :2].copy()
        self.tri = [(p.vertices[0], p.vertices[k], p.vertices[k + 1]) for p in me.polygons for k in range(1, len(p.vertices) - 1)]
    def poner(self, Q):
        self.ob.data.vertices.foreach_set("co", a_local(Q).ravel()); self.ob.data.update()
    def animar(self, forma, n):
        ob = self.ob; self.poner(forma(0, self.P)); ob.shape_key_add(name="Basis")
        for i in range(n):
            kb = ob.shape_key_add(name=f"c{i}"); kb.data.foreach_set("co", a_local(forma(i, self.P)).ravel())
            for f, v in ((i - 1, 0.0), (i, 1.0), (i + 1, 0.0)):
                if (i == 0 and f < 0) or (i == n - 1 and f > i): continue
                kb.value = v; kb.keyframe_insert("value", frame=F0 + f)
def clave(ob, f, loc=None, rot=None):
    if loc is not None: ob.location = loc; ob.keyframe_insert("location", frame=F0 + f)
    if rot is not None: ob.rotation_euler = rot; ob.keyframe_insert("rotation_euler", frame=F0 + f)
class Cosa:
    """a rigid thing that passes over the page: an object under the table with a pose(f) → (place, turn) per frame, and the boxes
    (x0, y0, z0, x1, y1, z1, in its own coordinates) the page's ink is hidden under"""
    def __init__(self, ob, pose, cajas):
        self.ob = ob; self.pose = pose; self.cajas = cajas; self.partes = [o for o in [ob, *ob.children_recursive] if o.type == "MESH"]
        self.tri = [(8 * k + a, 8 * k + b, 8 * k + c) for k in range(len(cajas)) for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)) for a, b, c in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))]
    def animar(self, n):
        for i in range(n): clave(self.ob, i, *self.pose(i))
        for o in self.partes:                                  # in the resting frame it is not there, and neither is its shadow
            o.hide_render = True; o.keyframe_insert("hide_render", frame=F0); o.hide_render = False; o.keyframe_insert("hide_render", frame=F0 + 1)
    def puntos(self, i):                                       # the corners of its boxes, in the world
        loc, rot = self.pose(i); M = NEARN @ np.array(Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4())
        L = np.array([(x, y, z) for x0, y0, z0, x1, y1, z1 in self.cajas for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)])
        return L @ M[:3, :3].T + M[:3, 3]

FORM = A("hoja_form.png"); SEGUNDA = A("hoja_registrado.png")
EXTRA = []                                                     # the rigid things of the ending (Cosa)
PISTA_N = (10, 15)                                             # the grid the ink follows (plus the creases)
DATOS = {}                                                     # what else the page needs to know about the ending
FINAL = "--final" in argv

# ------------------------------------------------------------------------------------------------ 1 · folds in three and is taken
if FIN == 1:
    N = 62; bA, bB = 2 * H / 3 + 0.003, H / 3; PLIEGUES = [((0, bA), (0, 1), True), ((0, bB), (0, -1), True)]
    def forma(f, P):
        a, b = P[:, 0], P[:, 1]; k0 = suave(tramo(f, 2, 9))
        Q = np.column_stack([a, b, reposo(P) * (1 - k0) + 0.00012 * k0])
        tA, tB = tramo(f, 8, 23), tramo(f, 20, 35)
        mA = b > bA + 1e-6; xA = np.where(mA, (b - bA) / (H - bA), 0.0)             # the bottom third comes up and over, its free edge a little late
        angA = math.radians(176.5) * suave(tA) + math.radians(3.0) * suave(tramo(f, 27, 34)) - math.radians(16) * math.sin(math.pi * tA) * xA ** 1.5
        Q[:, 2] += np.where(mA, 0.006 * math.sin(math.pi * tA) * 4 * xA * (1 - xA), 0.0)
        Q = doblar(Q, mA, (0, bA), (0, 1), np.maximum(0.0, angA), h=0.0004)
        mB = b < bB - 1e-6; xB = np.where(mB, (bB - b) / bB, 0.0)                    # then the top third, over it
        angB = math.radians(176.0) * suave(tB) - math.radians(16) * math.sin(math.pi * tB) * xB ** 1.5
        Q[:, 2] += np.where(mB, 0.006 * math.sin(math.pi * tB) * 4 * xB * (1 - xB), 0.0)
        Q = doblar(Q, mB, (0, bB), (0, -1), np.maximum(0.0, angB), h=0.0011)
        Q[:, 1] += 0.008 * k0                                                        # out from under the clip first
        tE = tramo(f, 40, 58); e2 = tE * tE                                          # and it is picked up and taken, over the clip
        return rigido(Q, (W / 2, H / 2 + 0.008, 0.002), da=0.03 * e2, db=-0.42 * e2, dn=0.07 * suave(tramo(f, 40, 49)) + 0.07 * tE,
                      cabeceo=math.radians(13) * suave(tramo(f, 40, 48)), guinada=math.radians(9) * e2, alabeo=math.radians(-5) * e2)

# ------------------------------------------------------------------------------------------------ 2 · folds into a paper plane and flies
if FIN == 2:
    N = 66; c = W / 2; KQ = 0.018; r2 = math.sqrt(0.5); c8, s8 = math.cos(math.radians(22.5)), math.sin(math.radians(22.5))
    PLIEGUES = [((c, 0), (-r2, -r2), True), ((c, 0), (r2, -r2), True),                # the top corners to the middle line
                ((c, 0), (-c8, -s8), True), ((c, 0), (c8, -s8), True),                # the slanted edges to the middle line again
                ((c, 0), (-1, 0), False), ((c, 0), (1, 0), False),                    # in half along the middle: the left side, the right side
                ((c - KQ, 0), (-1, 0), False), ((c + KQ, 0), (1, 0), False)]          # and each wing back down
    def forma(f, P):
        (m2i, s2i), (m2d, s2d), (m3i, s3i), (m3d, s3d), (mi, _), (md, _), (mai, _), (mad, _) = capas(P, PLIEGUES)
        k0 = suave(tramo(f, 1, 8)); Q = np.column_stack([P, reposo(P) * (1 - k0) + 0.0001 * k0])
        def cae(Q, mk, s, m, f0, f1, h, largo):                                      # a flap comes up and over, its far end a little late
            t = tramo(f, f0, f1)
            return Q if t <= 0 else doblar(Q, mk, (c, 0), m, np.maximum(0.0, math.pi * suave(t) - math.radians(15) * math.sin(math.pi * t) * np.clip(s / largo, 0, 1) ** 1.5), h)
        Q = cae(Q, m2i, s2i, (-r2, -r2), 7, 19, 0.00015, c * r2); Q = cae(Q, m2d, s2d, (r2, -r2), 9, 21, 0.00015, c * r2)
        Q = cae(Q, m3i, s3i, (-c8, -s8), 21, 33, 0.0005, 0.057); Q = cae(Q, m3d, s3d, (c8, -s8), 23, 35, 0.0005, 0.057)
        tk = suave(tramo(f, 35, 45))                                                 # the body pinches up from the table and the wings stay level
        if tk > 0:
            phi = math.radians(86) * tk; ala = -(phi - math.radians(9) * tk)
            Q = doblar(Q, mai, (c - KQ, 0), (-1, 0), ala); Q = doblar(Q, mad, (c + KQ, 0), (1, 0), ala)
            Q = doblar(Q, mi, (c, 0), (-1, 0), phi, 0.0011); Q = doblar(Q, md, (c, 0), (1, 0), phi, 0.0011)
        Q[:, 1] += 0.012 * k0                                                        # out from under the clip first
        ta = suave(tramo(f, 44, 49)); s = tramo(f, 49, 70)                           # it draws back a little, nose up on its tail, and goes: over the clip, up and out
        if ta > 0:
            Q = rigido(Q, (c, 0.27, 0.0), da=0.07 * s * s, db=0.016 * ta - 0.95 * s ** 1.55, dn=0.004 * ta + 0.30 * s ** 1.2,
                       cabeceo=math.radians(6) * ta + math.radians(11) * suave(s * 2.5), guinada=math.radians(6) * s, alabeo=math.radians(8) * math.sin(math.pi * min(1.0, s * 1.4)))
        return Q

# ------------------------------------------------------------------------------------------------ 3 · is taken by its lifted corner
if FIN == 3:
    N = 36; PLIEGUES = []; PISTA_N = (21, 30)
    def forma(f, P):
        k = suave(tramo(f, 0, 7)); psi = math.radians(40 + 20 * suave(tramo(f, 3, 22)))
        g = np.array([-math.cos(psi), math.sin(psi)])                                # the pull: to the left and toward you, below the glass
        w = (P - np.array([W, 0.0])) @ g                                             # how far each point is from the corner that is taken, along the pull
        wf = 0.9 * (((f + 6) / 46) ** 2 - (6 / 46) ** 2)                              # the line where the paper leaves the board: it crosses the page and goes on
        R = 0.085 - 0.007 * suave(tramo(f, 6, 20))                                   # the curl, wide enough to pass over the glass
        thm = math.radians(168) * suave(tramo(f, 1, 17)) + math.radians(4) * math.sin(f * 0.9) * tramo(f, 20, 27)
        t = wf - w; sube = t > 0; th = np.clip(t / R, 0.0, thm); recto = np.maximum(0.0, t - R * thm)
        G = np.where(sube, wf - R * np.sin(th) - recto * math.cos(thm), w)           # bent round a cylinder, then straight: no stretch anywhere
        n = np.where(sube, R * (1 - np.cos(th)) + recto * math.sin(thm), 0.0)
        ab = P + np.outer(G - w + 0.012 * suave(tramo(f, 1, 8)), g)                  # and the pull slides it out from under the clip first
        return np.column_stack([ab, n + reposo(P) * (1 - k) + 0.0001 * k])

# ------------------------------------------------------------------------------------------------ 4 · gets stamped
if FIN == 4:
    N = 34; PLIEGUES = []; GOLPE = 11; SA, SB = 0.118, 0.2285                         # where the mark is on the page (web/ficha/sello.html), turned 6 degrees
    def forma(f, P):                                                                 # the paper is pressed flat under the stamp and stays a little flatter
        k = suave(tramo(f, GOLPE - 1, GOLPE)) * (1 - 0.6 * suave(tramo(f, 15, 22)))
        return np.column_stack([P, reposo(P) * (1 - 0.85 * k * np.exp(-((P[:, 0] - SA) / 0.075) ** 2 - ((P[:, 1] - SB) / 0.04) ** 2))])
    timbre = link(bpy.data.objects.new("timbre", None), near)
    m_goma = flat("timbre_goma", (0.13, 0.014, 0.012), rough=0.55); m_haya = pbr("timbre_madera", "american_walnut_veneer", size=0.09, tint=(1.0, 0.82, 0.62), folder="poker", coat=0.35)
    box("goma", (0, 0, 0.0015), (0.118, 0.036, 0.003), m_goma, bevel=0.0006, parent=timbre)
    box("taco", (0, 0, 0.011), (0.124, 0.042, 0.016), m_haya, bevel=0.0015, parent=timbre)
    lathe("mango", [(0.0105, 0.019), (0.0088, 0.026), (0.0084, 0.04), (0.0115, 0.05), (0.0162, 0.06), (0.0172, 0.068), (0.0145, 0.076), (0.0075, 0.0805)], m_haya, timbre)
    A0, B0 = 0.46, 0.50                                                              # where it comes from and goes back to: beyond the lower right corner of the picture
    def pose_timbre(f):
        u = 1 - (1 - tramo(f, 0, 9)) ** 2; v = tramo(f, 17, 31) ** 2                  # in fast and slowing over the mark; out slowly, then fast
        if FINAL: u = v = 0.0
        a, b = SA + (A0 - SA) * (1 - u + v), SB + (B0 - SB) * (1 - u + v)
        n = 0.20 - 0.15 * u if f <= 9 else 0.05 * (1 - tramo(f, 9, GOLPE) ** 2) if f <= 15 else 0.075 * suave(tramo(f, 15, 20)) + 0.125 * v
        inc = math.radians(26) * (1 - u) + math.radians(2.2) * math.sin((f - GOLPE) * 1.9) * (GOLPE <= f <= 15) + math.radians(11) * suave(tramo(f, 15, 21)) + math.radians(14) * v
        x, y = en_mesa(a, b)
        return (x, y, zp + 0.0002 + n + 0.021 * abs(math.sin(inc)) * (n < 0.01)), (inc * 0.8, inc * 0.5, PA - math.pi / 2 + math.radians(6))
    EXTRA.append(Cosa(timbre, pose_timbre, [(-0.062, -0.021, 0.0, 0.062, 0.021, 0.019), (-0.0172, -0.0172, 0.019, 0.0172, 0.0172, 0.0805)]))
    DATOS = {"queda": True, "golpe": GOLPE}

# ------------------------------------------------------------------------------------------------ 5 · a card is dealt onto it
if FIN == 5:
    N = 26; PLIEGUES = []; CA, CB = 0.112, 0.196; RZ = PA - math.pi / 2 + math.radians(13)   # where the card stops on the page, and how it lies (its top up the picture)
    def forma(f, P): return np.column_stack([P, reposo(P)])
    carta = card(near, 0, 0, 0, 0, "registrado")
    R_ = np.array(en_mesa(CA, CB)); S_ = np.array(DECK); T_ = R_ + (S_ - R_) / np.linalg.norm(S_ - R_) * 0.06   # rest, the deck it is dealt from, where it touches the paper
    def pose_carta(f):                                                               # pitched face down, spinning low over the table; it lands and slides to a stop
        if FINAL: return (R_[0], R_[1], zp + 0.00125), (0.0, 0.0, RZ)                # the still it rests on shows it turned face up
        t = tramo(f, 0, 9); d = 1 - (1 - tramo(f, 9, 17)) ** 2
        p = S_ + (T_ - S_) * t + (R_ - T_) * d
        z = zp + 0.00125 + 0.0125 * (1 - t) + 0.11 * t * (1 - t)
        return (p[0], p[1], z), (0.13 * math.sin(f * 1.7) * (1 - t), math.pi + 0.1 * (1 - t), RZ - math.radians(35) * (1 - d) - 2 * math.pi * 1.3 * (1 - t))
    EXTRA.append(Cosa(carta, pose_carta, [(-0.0315, -0.044, -0.0002, 0.0315, 0.044, 0.0002)]))
    M_ = NEARN @ np.array(Matrix.Translation((R_[0], R_[1], zp + 0.00125)) @ Matrix.Rotation(RZ, 4, "Z"))
    _q = ver(np.array([(-0.0315, 0.044, 0.0), (0.0315, 0.044, 0.0), (0.0315, -0.044, 0.0), (-0.0315, -0.044, 0.0)]) @ M_[:3, :3].T + M_[:3, 3])
    DATOS = {"queda": True, "carta": [[round(float(x), 5), round(float(y), 5)] for x, y, _ in _q]}   # its four corners in the picture, as the face reads: top left, top right, bottom right, bottom left

# ------------------------------------------------------------------------------------------------ build
if FIN in (1, 2, 3):
    segunda = Hoja("hoja_segunda", papel_mat("papel_segunda", SEGUNDA), 8, 10, z=-0.0002)   # the sheet underneath says what happens next
    segunda.poner(np.column_stack([segunda.P, 0.00006 * (1 + np.sin((1 - segunda.P[:, 1] / H) * 5.1) * np.sin(segunda.P[:, 0] / W * 3.3) ** 2)]))
nx, ny = (28, 40) if FIN == 2 else (42, 60)
sup = Hoja("hoja_fin", papel_mat("papel_fin", FORM, sello=A("hoja_sello.png") if FIN == 4 else None), nx, ny, PLIEGUES)
sup.animar(forma, N)
if FIN in (1, 2, 3) and FINAL: sup.ob.hide_render = True        # the still the ending rests on: the sheet is gone, and so is its shadow
if FIN == 4:                                                   # the ink is on the paper from the frame the rubber touches it
    v_ = sup.ob.data.materials[0].node_tree.nodes["sello"].outputs[0]
    for f_, x_ in ((GOLPE, 0.0), (GOLPE + 1, 1.0)): v_.default_value = x_; v_.keyframe_insert("default_value", frame=F0 + f_)
MOVIDOS = {sup.ob.name}
for cosa in EXTRA:
    cosa.animar(N); MOVIDOS |= {cosa.ob.name, *(o.name for o in cosa.partes)}
    if FINAL and FIN == 4:
        for o in cosa.partes: o.hide_render = True
pista = Hoja("pista", sup.ob.data.materials[0], PISTA_N[0], PISTA_N[1], PLIEGUES); pista.ob.hide_render = True

# ------------------------------------------------------------------------------------------------ render
scene.frame_start = F0; scene.frame_end = F0 + N - 1
scene.render.use_motion_blur = "--sinmb" not in argv; scene.render.motion_blur_shutter = 0.5; scene.render.use_persistent_data = True
quietos = 0                                                    # only what moves is followed through the shutter: the rest of the patio (2,600 objects) stands still, and a frame syncs in 2 s, not 16
for o in scene.objects:
    if o.name not in MOVIDOS and hasattr(o, "cycles"): o.cycles.use_motion_blur = False; quietos += 1
print("QUIETOS", quietos, flush=True)
OUT = os.path.join(ROOT, "renders")
def png8(): scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "8"; scene.render.image_settings.color_mode = "RGB"
if "--alambre" in argv:                                        # no render: the surface in every frame, to draw and to check (tools/alambre.py)
    Q = np.array([forma(i, sup.P) for i in range(N)]); d = os.path.join(OUT, "_alambre"); os.makedirs(d, exist_ok=True)
    ex = np.array([np.concatenate([c.puntos(i) for c in EXTRA]) for i in range(N)]) if EXTRA else np.zeros((N, 0, 3))
    def de_mesa(x, y, z): X, Y = x - HX, y - HY; co, si = math.cos(PA), math.sin(PA); return [W / 2 - (-X * si + Y * co), H / 2 - (X * co + Y * si), z - zp]
    # what stands around the page, in page coordinates: boxes (a0, b0, n0, a1, b1, n1) and upright cylinders (a, b, radius, height)
    cajas = [[W / 2 - 0.0525, -0.027, 0.0001, W / 2 + 0.0525, 0.003, 0.0081], [W / 2 - 0.036, -0.032, 0.0001, W / 2 + 0.036, -0.022, 0.0181]]
    cil = [[*de_mesa(-0.615, 0.195, 0)[:2], 0.041, 0.845 - zp], [*de_mesa(-0.62, -0.26, 0)[:2], 0.031, 0.991 - zp], [*de_mesa(-0.5, -0.3, 0)[:2], 0.041, 0.845 - zp]]
    ctx = [np.array([(a_, b_, 0.0) for a_, b_ in ((0, 0), (W, 0), (W, H), (0, H), (0, 0))])]                    # the page at rest
    ctx += [np.array([(c_[0] if i in (0, 3, 4) else c_[3], c_[1] if i in (0, 1, 4) else c_[4], c_[5]) for i in range(5)]) for c_ in cajas]
    ctx += [np.array([(a_ + r_ * math.cos(t_ / 12 * math.pi), b_ + r_ * math.sin(t_ / 12 * math.pi), h_) for t_ in range(25)]) for a_, b_, r_, h_ in cil]
    np.savez_compressed(os.path.join(d, f"fin{FIN}.npz"), P=sup.P, tri=np.array(sup.tri), Q=Q, S=np.array([ver(mundo(q)) for q in Q]), WH=np.array([W, H]),
                        exq=np.array([pagina(e) for e in ex]) if EXTRA else ex, exs=np.array([ver(e) for e in ex]) if EXTRA else ex,
                        extri=np.array([[t_ + 8 * sum(len(c.cajas) for c in EXTRA[:j]) for t_ in t] for j, c in enumerate(EXTRA) for t in c.tri]).reshape(-1, 3),
                        cajas=np.array(cajas), cil=np.array(cil), ctxn=np.array([len(c_) for c_ in ctx]), ctxq=np.concatenate(ctx), ctxs=ver(mundo(np.concatenate(ctx))))
    print("ALAMBRE", FIN, Q.shape, flush=True)
elif "--base" in argv or FINAL:
    f = 0 if "--base" in argv else N - 1; scene.frame_set(F0 + f)
    scene.render.use_motion_blur = False
    scene.cycles.samples = arg("--muestras", 768, 1, int); png8()
    if "--res" in argv: scene.render.resolution_x, scene.render.resolution_y = arg("--res", [2560, 1440], 2, int)
    scene.render.filepath = os.path.join(OUT, arg("--nombre", "hoja_v4" if "--base" in argv else f"fin{FIN}_final") + ".png")
    t_ = time.time(); bpy.ops.render.render(write_still=True); print("WROTE", scene.render.filepath, round(time.time() - t_, 1), "s", flush=True)
elif "--prueba" in argv:
    i = argv.index("--prueba"); cuadros = []
    while i + 1 < len(argv) and not argv[i + 1].startswith("--"): i += 1; cuadros.append(float(argv[i]))
    scene.render.resolution_x, scene.render.resolution_y = arg("--res", [960, 540], 2, int); scene.cycles.samples = arg("--muestras", 48, 1, int); scene.cycles.adaptive_threshold = 0.03; png8()
    d = os.path.join(OUT, f"fin{FIN}_prueba"); os.makedirs(d, exist_ok=True)
    for f in cuadros:
        scene.frame_set(F0 + int(f), subframe=f - int(f)); scene.render.filepath = os.path.join(d, f"{int(round(f * 10)):05d}.png")
        t_ = time.time(); bpy.ops.render.render(write_still=True); print("WROTE", scene.render.filepath, round(time.time() - t_, 1), "s", flush=True)
elif "--cuadros" in argv:
    c0, c1 = arg("--cuadros", [0, N - 1], 2, int); c1 = min(c1, N - 1); ESC = arg("--escala", 0.75, 1, float)
    RW, RH = int(round(2560 * ESC)), int(round(1440 * ESC)); scene.render.resolution_x, scene.render.resolution_y = RW, RH
    # the region that changes: everything the moving things cover in any frame, and room for their shadows, which fall farther the higher a thing is (the light comes from the upper left)
    todo = [(forma(i, pista.P), None) for i in range(N)]; alto = max(float(q[:, 2].max()) for q, _ in todo)
    S = np.concatenate([ver(mundo(q)) for q, _ in todo] + [ver(c.puntos(i)) for c in EXTRA for i in range(1, N)])
    if EXTRA: alto = max(alto, max(float(pagina(c.puntos(i))[:, 2].max()) for c in EXTRA for i in range(1, N)))
    S = S[S[:, 2] > 0.05]; alto = min(alto, 0.3)
    caja = [max(0.0, S[:, 0].min() - 0.035 - 0.25 * alto), max(0.0, S[:, 1].min() - 0.04 - 0.3 * alto), min(1.0, S[:, 0].max() + 0.06 + 2.0 * alto), min(1.0, S[:, 1].max() + 0.06 + 1.2 * alto)]   # a sheet 20 cm up shades the chips 40 cm to its right
    caja = arg("--caja", caja, 4, float)
    x0, y0, x1, y1 = int(caja[0] * RW) // 2 * 2, int(caja[1] * RH) // 2 * 2, -(-int(math.ceil(caja[2] * RW)) // 2) * 2, -(-int(math.ceil(caja[3] * RH)) // 2) * 2
    x1, y1 = min(x1, RW), min(y1, RH)
    r = scene.render; r.use_border = True; r.use_crop_to_border = True
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0 / RW, x1 / RW, 1 - y1 / RH, 1 - y0 / RH
    scene.cycles.samples = arg("--muestras", 256, 1, int); scene.cycles.adaptive_threshold = 0.012; png8()
    d = os.path.join(OUT, arg("--carpeta", f"fin{FIN}")); os.makedirs(d, exist_ok=True)   # --carpeta borrador/finN: a draft, kept apart from the frames that count
    # where the page's surface is in every frame, for the ink: x, y over the whole picture (0..1, y down) and the distance to the camera;
    # after it, the corners of what passes over the page
    r5 = lambda M: [round(float(v), 5) for v in M.ravel()]
    json.dump({"fin": FIN, "fps": FPS, "n": N, "res": [RW, RH], "caja": [x0, y0, x1, y1], "foco": cam_d.dof.focus_distance, "lente": cam_d.lens, "fstop": cam_d.dof.aperture_fstop,
               "uv": [[round(a / W, 5), round(b / H, 5)] for a, b in pista.P], "tri": [list(t) for t in pista.tri], "pos": [r5(ver(mundo(q))) for q, _ in todo],
               "tapa": {"tri": [[t_ + 8 * sum(len(c.cajas) for c in EXTRA[:j]) for t_ in t] for j, c in enumerate(EXTRA) for t in c.tri],
                        "pos": [r5(ver(np.concatenate([c.puntos(max(i, 1)) for c in EXTRA]))) for i in range(N)]} if EXTRA else None, **DATOS}, open(os.path.join(d, "pista.json"), "w"))
    print("CAJA", x0, y0, x1, y1, "de", RW, RH, "=", (x1 - x0) * (y1 - y0) // 1000, "kpx", flush=True)
    for i in range(c0, c1 + 1):
        fp = os.path.join(d, f"{i:04d}.png")
        if os.path.exists(fp): continue
        t_ = time.time(); scene.frame_set(F0 + i); r.filepath = fp; bpy.ops.render.render(write_still=True); print("WROTE", fp, round(time.time() - t_, 1), "s", flush=True)
