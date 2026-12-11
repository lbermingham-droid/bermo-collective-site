"""Cutouts for the shop-small reel: only the frames where big text sits behind a subject.
    /usr/local/bin/python3.13 scripts/matte-shop.py
Reads public/clips/shop.mp4, writes public/mattes/shop/<source frame>.webp (gitignored)."""
import os, subprocess, glob
from rembg import remove, new_session
from PIL import Image
ROOT = os.path.join(os.path.dirname(__file__), "..", "public")
import sys
RANGES = [tuple(map(int, r.split("-"))) for r in sys.argv[1:]] or [(0, 57), (57, 84), (168, 216), (216, 246)]   # cup, baby, kids, Wear House clothes (source frames)
session = new_session("u2net"); out = os.path.join(ROOT, "mattes", "shop"); tmp = os.path.join(out, "_src"); os.makedirs(tmp, exist_ok=True)
src = os.path.join(ROOT, "clips", "shop.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", "scale=1080:-2", "-start_number", "0", os.path.join(tmp, "%04d.png")], check=True)
for a, b in RANGES:
    for n in range(a, b):
        f = os.path.join(tmp, "%04d.png" % n)
        if os.path.exists(f): remove(Image.open(f).convert("RGB"), session=session, post_process_mask=True).save(os.path.join(out, "%04d.webp" % n), "WEBP", quality=84, method=4)
for f in glob.glob(os.path.join(tmp, "*.png")): os.remove(f)
os.rmdir(tmp); print(len(glob.glob(os.path.join(out, "*.webp"))), "cutouts")
