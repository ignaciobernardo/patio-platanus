"""One studio picture per downloaded model, for approval: renders/assets/<id>.png
  Blender -b --factory-startup --python blender/asset_sheet.py"""
import bpy, os, math
from mathutils import Vector
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
out = os.path.join(ROOT, "renders", "assets"); os.makedirs(out, exist_ok=True)
for mid in sorted(os.listdir(os.path.join(ROOT, "assets", "models"))):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "models", mid, mid + ".gltf"))
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == "MESH" for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
    c = (lo + hi) / 2; r = (hi - lo).length / 2
    bpy.ops.mesh.primitive_plane_add(size=r * 40, location=(c.x, c.y, lo.z))
    m = bpy.data.materials.new("floor"); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.35, 0.35, 0.36, 1); bpy.context.object.data.materials.append(m)
    cd = bpy.data.cameras.new("c"); cam = bpy.data.objects.new("c", cd); sc.collection.objects.link(cam); sc.camera = cam
    cd.lens = 60; cam.location = c + Vector((0.75, -1.0, 0.45)).normalized() * r * 4.3
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    for loc, e, col in (((1.5, -1, 2.2), 900, (1, 0.95, 0.88)), ((-2, -0.5, 1), 250, (0.8, 0.9, 1))):
        l = bpy.data.lights.new("l", "AREA"); l.size = r * 2; l.energy = e * r * r; l.color = col
        o = bpy.data.objects.new("l", l); sc.collection.objects.link(o); o.location = c + Vector(loc) * r * 1.6
        o.rotation_euler = (c - o.location).to_track_quat("-Z", "Y").to_euler()
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.05, 0.055, 1)
    sc.render.engine = "CYCLES"; sc.cycles.samples = 48; sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
        for d in pr.devices: d.use = True
        sc.cycles.device = "GPU"
    except Exception: pass
    sc.render.resolution_x = sc.render.resolution_y = 480; sc.render.filepath = os.path.join(out, mid + ".png")
    bpy.ops.render.render(write_still=True); print("WROTE", mid)
