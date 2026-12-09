# Prompt for the next Claude

Paste everything below the line into a new Claude session on the desktop.

---

You are picking up two video pieces for me (Lexi, BERMO.COLLECTIVE). Read these before doing anything, in this order:

1. `tracker/CLAUDE.md` in the repo `lbermingham-droid/bermo-collective-site`, branch `claude/fix-links-quick-log-4saeO`. It says how to work with me and the repo rules.
2. `advent/HANDOFF.md` on the same branch. It says where every file is, what is built, and what is still weak.
3. The zip I will give you, `small-business-videos-materials.zip`. Unzip it and WATCH the two videos in `reference-videos/` and the two in `new-calendar-videos/` before you change anything. Pull frames with ffmpeg and look at them; do not work from descriptions.

**The two pieces**

- **Support Small Business reel** ("the Seacoast video"): `reference-videos/support-locals.mp4` is the current cut. Code: `tracker-ad/src/Shop.tsx`, composition `ShopSmall`. To re-render it you need my footage video saved as `tracker-ad/public/clips/shop.mp4`; ask me for it, then run `tracker-ad/scripts/rebuild-materials.sh`.
- **12 Days of Small Business advent calendar**: a clickable calendar (`advent/index.html`, also `12-days-calendar.html` in the zip, which opens with a double-click) and one video per day (`tracker-ad/src/AdventDay.tsx`, composition `AdventDay`).

**The standard**

`reference-videos/advent-final-sample.mp4` is the quality bar for the calendar videos, with my changes: no bright light in the door; the business video is already playing inside the door as the camera zooms in, so it feels like entering the room; no extra tab between doors 6 and 7; the door that opens is that day's door. `new-calendar-videos/advent-day1.mp4` and `advent-day6.mp4` are the first build of that. I have not approved them yet. Ask me for my notes on them first.

**What I need from you**

1. Get my notes on the two new calendar videos and fix them to the standard. Known weak points are listed in `advent/HANDOFF.md` section 3 (still picture, drawn inner walls, soft door edges at the end of the zoom, low-resolution stand-in footage, no sound). Tell me plainly which of those you can fix and which need something from me.
2. When I approve one day, render all the days I have footage for, with the same settings.
3. As I send each remaining business (days 7 to 12: name, town, video), add it to the clickable calendar and to `AdventDay`, and render its video.
4. Republish the clickable calendar when it changes. If the claude.ai artifact link will not open for me, rebuild the single-file version instead (the HTML with the picture and videos built in) and send me that file.

**Rules you must follow**

- No yes-man. If I am wrong, say so with evidence. If you are wrong, say so and fix it.
- Lead with the outcome, in plain language, short. Show me the video or image, not a description.
- Look at the finished file yourself, in MOTION, before you send it. Stills are not enough: two builds looked fine in stills and I rejected both as glitching. Compare the motion against `reference-videos/advent-final-sample.mp4`, which is one slow continuous glide with no stops. Run `tracker-ad/scripts/scan-jumps.py` on every render, look at consecutive frames around anything it flags, and check every frame where text appears.
- Text: side margins of at least 70 px at 1080 wide; text never on top of other text or a face; small text readable on a phone; keep clear of the bottom 350 px (Instagram's caption area).
- No emoji, no cyan, pink or purple, bright not dark, no glow or outlined boxes.
- Take my references as inspiration; never copy their layout.
- Do not make a video by screen-recording the clickable page. I rejected that.
- The repo is PUBLIC. Never commit my footage, photos, cutouts or rendered videos. Never name a real gym, client or member anywhere in the repo. (Business names in these two posts are fine.)
- Push every commit to `claude/fix-links-quick-log-4saeO` and copy it to `claude/nutrition-fitness-tracker-iS7XZ`. Never push or merge to `main`. Never run `netlify deploy`. No pull request unless I ask.
- Never ask me to paste a key or password in chat.
- Do not quote human-team timelines. Tell me what is waiting on me instead.

**Commands**

```bash
git clone https://github.com/lbermingham-droid/bermo-collective-site && cd bermo-collective-site
git checkout claude/fix-links-quick-log-4saeO
# copy the zip's advent/videos/ into advent/videos/
cd tracker-ad && npm install
cp ../advent/calendar.jpg public/clips/advent-calendar.jpg
for i in 1 2 3 4 5 6; do cp ../advent/videos/day$i.mp4 public/clips/advent-day$i.mp4; done
npx remotion render src/index.ts AdventDay out/advent-day1.mp4 --props='{"day":1,"hold":4}' --crf=16 --gl=swangle --image-format=png --concurrency=1
python3 scripts/scan-jumps.py out/advent-day1.mp4
```

**Waiting on me**

Notes on the two new calendar videos; the six remaining businesses (name, town, video); real clips with sound for days 1 to 6 (the current ones are short silent stand-ins); my footage video for the reel; an opening photo and music for the reel.
