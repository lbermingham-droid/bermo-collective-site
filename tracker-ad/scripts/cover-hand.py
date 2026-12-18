# Puts the app screen on the blank phone in her gym photo (man with headphones, phone in two hands).
# usage: python3 -I scripts/cover-hand.py <photo.png> <screen.png 1080x2208> <out-colour.jpg> <out-bw.jpg> [out-dark.jpg]
# The blank navy screen is found by colour, its four straight edges are fitted, and the app
# screen is warped to that shape, cut by the same mask so fingers and the island stay in front.
import sys, numpy as np
from PIL import Image, ImageFilter
src, scr, out_c, out_bw = sys.argv[1:5]
W, H = 2160, 3840
im = Image.open(src).convert("RGB").resize((W, H), Image.LANCZOS)
a = np.asarray(im).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
m = (b > 60) & (b > r * 2.2) & (b > g * 1.6)
ys, xs = np.nonzero(m)
y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
def fit(pts):  # line through points as (point, direction)
    p = np.array(pts, float); c = p.mean(0); d = np.linalg.svd(p - c)[2][0]; return c, d
def cross(l1, l2):
    (p, d), (q, e) = l1, l2
    t = np.linalg.solve(np.array([d, -e]).T, q - p); return p + t[0] * d
rows = range(int(y0 + (y1 - y0) * .25), int(y0 + (y1 - y0) * .75), 4)
left = fit([(np.nonzero(m[y])[0].min(), y) for y in rows]); right = fit([(np.nonzero(m[y])[0].max(), y) for y in rows])
# top and bottom: walk along the screen's own axis, not image columns
ax = left[1] if left[1][1] > 0 else -left[1]; nx = np.array([ax[1], -ax[0]])
c0 = np.array([xs.mean(), ys.mean()]); proj = (xs - c0[0]) * ax[0] + (ys - c0[1]) * ax[1]; side = (xs - c0[0]) * nx[0] + (ys - c0[1]) * nx[1]
tops, bots = [], []
for s in np.linspace(side.min() * .5, side.max() * .5, 40):
    k = np.abs(side - s) < 2
    if k.sum() < 10: continue
    i = proj[k].argmin(); j = proj[k].argmax()
    tops.append((xs[k][i], ys[k][i])); bots.append((xs[k][j], ys[k][j]))
top, bot = fit(tops), fit(bots)
quad = [cross(top, left), cross(top, right), cross(bot, right), cross(bot, left)]
if quad[0][0] > quad[1][0]: quad = [quad[1], quad[0], quad[3], quad[2]]
print("screen corners", [tuple(np.round(q / 2, 1)) for q in quad])
s = Image.open(scr).convert("RGB"); sw, sh = s.size
A, B = [], []
for (x, y), (u, v) in zip(quad, [(0, 0), (sw, 0), (sw, sh), (0, sh)]):
    A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
co = np.linalg.solve(np.array(A, float), np.array(B, float))
warp = np.asarray(s.transform((W, H), Image.PERSPECTIVE, tuple(co), Image.BICUBIC)).astype(np.float32)
# light match: shaded daylight, a touch dimmer toward the bottom, faint sky sheen at the top
yy = np.linspace(0, 1, H)[:, None, None]
warp = warp * (0.93 - 0.10 * np.clip((yy * H - y0) / (y1 - y0), 0, 1)) + 6
alpha = Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1.6))
al = np.asarray(alpha).astype(np.float32)[..., None] / 255
scr_l = np.asarray(Image.fromarray(np.clip(warp, 0, 255).astype("uint8")).filter(ImageFilter.UnsharpMask(1.2, 60, 2))).astype(np.float32)
scr_l += np.random.default_rng(3).normal(0, 1.2, scr_l.shape)
def finish(base, name):
    o = np.clip(base * (1 - al) + scr_l * al, 0, 255).astype("uint8")
    Image.fromarray(o).save(name, quality=95)
finish(a, out_c)
# black and white, high contrast; the screen stays in colour
l = (0.299 * r + 0.587 * g + 0.114 * b) / 255
l = np.clip((l - 0.02) * 1.18, 0, 1) ** 0.86
finish(np.repeat((l * 255)[..., None], 3, 2), out_bw)
# dark grade: contrast up, colour pulled back, a cool ink cast; the screen keeps its full colour
if len(sys.argv) > 5:
    lum = (0.299 * r + 0.587 * g + 0.114 * b)[..., None]
    d = (lum + (a - lum) * 0.62) / 255
    d = np.clip((d - 0.5) * 1.25 + 0.5, 0, 1) * 0.8
    d = d * np.array([0.93, 1.0, 1.02])
    finish(d * 255, sys.argv[5])
