#!/usr/bin/env bash
# Render the "12 Days of Small Business" calendar video for one or more days, then scan each for glitches.
#   cd tracker-ad && bash scripts/render-advent.sh            # every day that has a video in ../advent/videos/
#   cd tracker-ad && bash scripts/render-advent.sh 3 5        # just days 3 and 5
#   HOLD=6 bash scripts/render-advent.sh 2                    # seconds of business video once the camera is inside (default 4)
# Inputs: ../advent/calendar.jpg and ../advent/videos/dayN.mp4 (her footage, never committed).
# Output: out/advent-dayN.mp4 (never committed). Each day must also have a row in AD_DAYS in src/AdventDay.tsx.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules ] || npm install --no-audit --no-fund
mkdir -p out public/clips
cp ../advent/calendar.jpg public/clips/advent-calendar.jpg
DAYS=("$@")
if [ ${#DAYS[@]} -eq 0 ]; then for f in ../advent/videos/day*.mp4; do n=${f##*/day}; DAYS+=("${n%.mp4}"); done; fi
BROWSER=(); [ -x /opt/pw-browsers/chromium ] && BROWSER=(--browser-executable=/opt/pw-browsers/chromium)
PY=$(command -v python3.13 || command -v python3)
for d in "${DAYS[@]}"; do
  [ -f ../advent/videos/day$d.mp4 ] || { echo "day $d: no ../advent/videos/day$d.mp4, skipped"; continue; }
  cp ../advent/videos/day$d.mp4 public/clips/advent-day$d.mp4
  echo "day $d: rendering"
  # these three flags are required: without them the renderer scrambles random frames
  npx remotion render src/index.ts AdventDay out/advent-day$d.mp4 --props="{\"day\":$d,\"hold\":${HOLD:-4}}" \
    --gl=swangle --image-format=png --concurrency=1 --crf=16 --log=error "${BROWSER[@]}"
  "$PY" scripts/scan-jumps.py out/advent-day$d.mp4
done
echo "Done. A flagged frame is fine ONLY if it is a cut inside the business footage. Look at every flagged frame."
