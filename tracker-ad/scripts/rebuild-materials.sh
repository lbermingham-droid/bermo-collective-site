#!/usr/bin/env bash
# Rebuild every derived file for the Support Small Business reel and the advent calendar
# from ONE source: her edited footage video saved as tracker-ad/public/clips/shop.mp4.
# Nothing this writes is committed (the repo is public; her footage stays out of git).
#
#   cd tracker-ad && bash scripts/rebuild-materials.sh
#
# Needs: ffmpeg, python 3 with  pip install rembg onnxruntime pillow
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=public/clips/shop.mp4
[ -f "$SRC" ] || { echo "Missing $SRC - copy her footage video there first"; exit 1; }
PY=${PY:-python3}

# 1. stills the reel holds on (source frame numbers at 30 fps)
for n in 20 230 330 420 456 492; do
  ffmpeg -loglevel error -y -i "$SRC" -vf "select=eq(n\,$n)" -frames:v 1 -update 1 -q:v 2 public/clips/shop-$n.jpg
done

# 2. subject cutouts (cup, baby, kids, Wear House clothes) so names sit behind people
$PY scripts/matte-shop.py

# 3. shop-page frames with the white page background removed, so a name sits under the page content
D=public/mattes/shop
ffmpeg -loglevel error -y -i "$SRC" -vf "select='between(n,84,167)',colorkey=0xFFFFFF:0.035:0.0,format=rgba" -vsync 0 -start_number 84 -c:v libwebp -quality 82 $D/%04d.webp
ffmpeg -loglevel error -y -i "$SRC" -vf "select='between(n,246,308)',colorkey=0xFFFFFF:0.09:0.04,format=rgba" -vsync 0 -start_number 246 -c:v libwebp -quality 82 $D/%04d.webp

# 4. the six day videos for the clickable calendar (placeholders cut from the reel footage)
#    Q=high keeps the source size; the published page used 540x960, crf 27.
mkdir -p ../advent/videos; i=1
for r in "57 216" "309 402" "216 309" "474 510" "402 438" "438 474"; do set -- $r
  ffmpeg -loglevel error -y -i "$SRC" -vf "select='between(n,$1,$(($2-1)))',setpts=N/30/TB,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920" \
    -r 30 -an -c:v libx264 -crf 20 -pix_fmt yuv420p -movflags +faststart ../advent/videos/day$i.mp4
  i=$((i+1))
done
echo "done: stills, $(ls $D | wc -l) cutouts, 6 day videos"
