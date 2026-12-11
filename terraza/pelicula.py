"""The film look for a finished still: halation, bloom, soft roll-off, grain and a little vignette.
  python3 pelicula.py in.png out.jpg [grain]"""
import sys, numpy as np
from PIL import Image, ImageFilter
src, dst = sys.argv[1], sys.argv[2]; G = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
im = Image.open(src).convert("RGB"); w, h = im.size
a = np.asarray(im).astype(np.float32) / 255.0
def blur(x, r): return np.asarray(Image.fromarray((np.clip(x, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255.0
lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
hi = np.clip((lum - 0.72) / 0.28, 0, 1)[..., None] * a
hal = blur(hi, w * 0.006) * np.array([1.0, 0.32, 0.12], np.float32) * 0.55          # red-orange fringe round the lights, as on film
blo = blur(hi, w * 0.02) * 0.30 + blur(a, w * 0.05) * 0.05
a = 1 - (1 - a) * (1 - hal) * (1 - blo)
a = a * 0.96 + 0.018                                                                    # lifted blacks
rng = np.random.default_rng(7)
g = rng.normal(0, 1, (h, w, 1)).astype(np.float32); gc = rng.normal(0, 1, (h, w, 3)).astype(np.float32)
g = np.asarray(Image.fromarray(((g[..., 0] * 40 + 128).clip(0, 255)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.55))).astype(np.float32)[..., None] / 40 - 3.2
amt = (0.045 + 0.05 * (1 - lum[..., None])) * G                                        # more grain in the shadows
a = a + g * amt * 0.5 + gc * amt * 0.18
yy, xx = np.mgrid[0:h, 0:w]; r = np.hypot((xx - w / 2) / (w / 2), (yy - h / 2) / (h / 2))
a = a * (1 - 0.22 * np.clip(r - 0.35, 0, 1) ** 2)[..., None]
Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(dst, quality=93)
