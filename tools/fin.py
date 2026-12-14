"""Packs a rendered ending of the sign-up sheet (blender/finales.py --cuadros) for the page.
  python3 tools/fin.py N [--calidad 82] [--de borrador]      (--de: frames from renders/<de>/finN, a draft)
Reads renders/finN/NNNN.png + pista.json, the still the form lies on (renders/hoja_v4.png) and the still the ending rests on
(renders/finN_final.png; endings 1 to 3 rest on the same one, so 2 and 3 fall back to ending 1's). Writes, in web/fin/:
  finN_cuadros.bin  the frames as JPEG, one after another    finN_pista.bin  where the page's surface is in every frame (Int16)
  finN.json   crop, frame offsets and rectangles, the mesh   finN.jpg   the still the ending rests on
and renders/finN_vista.mp4, the whole picture, to look at the motion without the page.
Every frame is laid over the still: only what differs from the resting frame is taken from the animation render, so nothing
around the moving paper shimmers and the edge of the rendered region cannot be seen. And only the rectangle that differs is
kept, so a sheet flying out of the picture costs what it covers, not the whole region it crosses.
"""
import sys, os, json, glob, subprocess, io
import numpy as np
from PIL import Image, ImageFilter
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
N = int(sys.argv[1]); Q = int(sys.argv[sys.argv.index("--calidad") + 1]) if "--calidad" in sys.argv else 82
DE = sys.argv[sys.argv.index("--de") + 1] if "--de" in sys.argv else ""
d = os.path.join(ROOT, "renders", DE, f"fin{N}"); out = os.path.join(ROOT, "web", "fin"); os.makedirs(out, exist_ok=True)
pista = json.load(open(os.path.join(d, "pista.json"))); RW, RH = pista["res"]; x0, y0, x1, y1 = pista["caja"]; n = pista["n"]; w, h = x1 - x0, y1 - y0
fs = sorted(glob.glob(os.path.join(d, "[0-9]" * 4 + ".png"))); assert len(fs) == n, (len(fs), n)
base = Image.open(os.path.join(ROOT, "renders", "hoja_v4.png")).convert("RGB"); lleno = base.resize((RW, RH), Image.LANCZOS)
quieta = np.asarray(lleno.crop((x0, y0, x1, y1)), np.float32)                                # the still, at the frames' size
r0 = np.asarray(Image.open(fs[0]).convert("RGB"), np.float32)
print("caja", x0, y0, x1, y1, "cuadros", n, "· cuadro 0 contra la foto fija:", round(float(np.abs(r0 - quieta).mean()), 2))
pack = bytearray(); cortes = [0]; rects = []; vista = os.path.join(d, "vista"); os.makedirs(vista, exist_ok=True); borde = 0.0; ultimo = None
for i, f in enumerate(fs):
    fr = np.asarray(Image.open(f).convert("RGB"), np.float32)
    dif = np.abs(fr - r0).max(axis=2)
    k = max(1, round(RW / 1920 * 7)) * 2 + 1                                                 # the mask's feather, in proportion to the frames' size
    m = Image.fromarray((dif > 3).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.GaussianBlur(k / 2.5))
    m = np.clip(np.asarray(m, np.float32) / 255 * 1.6, 0, 1)
    lados = [m[0] if y0 > 0 else None, m[-1] if y1 < RH else None, m[:, 0] if x0 > 0 else None, m[:, -1] if x1 < RW else None]   # (an edge of the picture itself does not count)
    borde = max([borde] + [float(l.max()) for l in lados if l is not None])                # a mask that touches the region's edge means the region was too small
    im = Image.fromarray(np.clip(quieta * (1 - m[..., None]) + fr * m[..., None], 0, 255).astype(np.uint8)); ultimo = im
    ys, xs = np.nonzero(m > 0.004)
    if len(xs):
        r = [int(xs.min()) // 8 * 8, int(ys.min()) // 8 * 8, min(w, -(-(int(xs.max()) + 1) // 8) * 8), min(h, -(-(int(ys.max()) + 1) // 8) * 8)]
        b = io.BytesIO(); im.crop(r).save(b, "JPEG", quality=Q, subsampling=0 if Q >= 90 else 2, optimize=True); pack += b.getvalue(); rects.append([r[0], r[1], r[2] - r[0], r[3] - r[1]])
    else: rects.append([0, 0, 0, 0])                                                        # nothing differs: the still itself
    cortes.append(len(pack))
    v = lleno.copy(); v.paste(im, (x0, y0)); v.save(os.path.join(vista, f"{i:04d}.jpg"), quality=90)
open(os.path.join(out, f"fin{N}_cuadros.bin"), "wb").write(pack)
# the track: x, y over the whole picture x 8192, distance to the camera x 20000, as Int16; the page first, then whatever passes over it
nv = len(pista["uv"]); tapa = pista.get("tapa"); nt = len(tapa["pos"][0]) // 3 if tapa else 0
arr = np.zeros((n, nv + nt, 3), np.float64)
arr[:, :nv] = np.array(pista["pos"]).reshape(n, nv, 3)
if tapa: arr[:, nv:] = np.array(tapa["pos"]).reshape(n, nt, 3)
arr[..., :2] = np.clip(arr[..., :2] * 8192, -32767, 32767); arr[..., 2] = np.clip(arr[..., 2] * 20000, -32767, 32767)
open(os.path.join(out, f"fin{N}_pista.bin"), "wb").write(np.round(arr).astype("<i2").tobytes())
meta = {"n": n, "fps": pista["fps"], "caja": [x0 / RW, y0 / RH, x1 / RW, y1 / RH], "w": w, "h": h, "cortes": cortes, "rects": rects, "nv": nv, "nt": nt,
        "uv": [c for p in pista["uv"] for c in p], "tri": [i for t in pista["tri"] for i in t], "tapa": [nv + i for t in tapa["tri"] for i in t] if tapa else [],
        "foco": pista["foco"], **{k: pista[k] for k in ("queda", "golpe", "carta") if k in pista}}
json.dump(meta, open(os.path.join(out, f"fin{N}.json"), "w"), separators=(",", ":"))
fin = next((p for p in (os.path.join(ROOT, "renders", f"fin{k}_final.png") for k in ((N, 1) if N in (2, 3) else (N,))) if os.path.exists(p)), None)
if fin:
    F = Image.open(fin).convert("RGB"); F.save(os.path.join(out, f"fin{N}.jpg"), quality=88, optimize=True)
    a = np.asarray(F.resize((RW, RH), Image.LANCZOS).crop((x0, y0, x1, y1)), np.float32); b = np.asarray(ultimo, np.float32)
    print(f"  último cuadro contra la foto final ({os.path.basename(fin)}): diferencia media {np.abs(a - b).mean():.2f}, máxima local {Image.fromarray(np.abs(a - b).max(axis=2).astype(np.uint8)).filter(ImageFilter.BoxBlur(12)).getextrema()[1]}")
else: print("  FALTA la foto final", f"renders/fin{N}_final.png")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(pista["fps"]), "-i", os.path.join(vista, "%04d.jpg"), "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
                os.path.join(ROOT, "renders", f"fin{N}_vista{'_' + DE if DE else ''}.mp4")], check=True)
print(f"fin{N}: pack {len(pack) / 1e6:.2f} MB ({len(pack) / n / 1e3:.0f} KB por cuadro), pista {arr.size * 2 / 1e3:.0f} KB, máscara en el borde {borde:.2f}")
