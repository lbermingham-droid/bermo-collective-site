# Prompt for the next Claude

Paste everything below the line into a new Claude session on the desktop, and give it the file `small-business-videos-materials.zip`.

---

You are picking up two video pieces for me (Lexi, BERMO.COLLECTIVE). Do these three things before anything else, in this order:

1. Read `tracker/CLAUDE.md` in the repo `lbermingham-droid/bermo-collective-site`, branch `claude/fix-links-quick-log-4saeO`. It says how to work with me and the repo rules.
2. Read `advent/HANDOFF.md` on the same branch. It says where every file is, what is built, what is weak, and what I already rejected.
3. Unzip `small-business-videos-materials.zip` and WATCH every video in it (list below). Pull frames with ffmpeg and look at consecutive frames. Do not work from descriptions.

## The videos in the zip

| File | What it is | Status |
|---|---|---|
| `reference-videos/advent-final-sample.mp4` | "Video 1". The calendar on the windowsill, camera glides in, a door opens, the business appears. | **The standard for the calendar videos.** Its look and its motion (one slow continuous glide, never stops) are what to match. |
| `reference-videos/support-locals.mp4` | "Video 2". The Support Small Business reel (the Seacoast video). | Current cut of the reel. Reference for type, margins and pacing. Not signed off. |
| `new-calendar-videos/advent-day6.mp4` | New build of the calendar video, day 6 (Thirsty Moose). | Latest build. **Not approved yet.** |
| `new-calendar-videos/advent-day1.mp4` | Same build, day 1 (Little Rad Kid). | Latest build. **Not approved yet.** |
| `advent/videos/day1.mp4` … `day6.mp4` | The six business clips that play inside the doors. | Short silent stand-ins, 540 x 960, cut from the reel footage. Days 4 to 6 are only 1.2 seconds. |
| `12-days-calendar.html` | The clickable calendar as one file. Double-click to open, tap a door. | Working. Days 1 to 6 filled, 7 to 12 show "Coming soon". |
| `advent/calendar.jpg` | The calendar picture everything is built from. | Final for now. The stray tab between doors 6 and 7 is painted out and must not come back. |

## My changes to video 1 (these define the calendar video)

1. No bright light burst in the opened door.
2. The business video is already playing inside the door while the camera zooms in, so it feels like entering the room.
3. No extra tab between doors 6 and 7.
4. One video per day, and the door that opens is that day's door.
5. It ends by pulling back out of the door to the whole calendar.
6. The zoom must be smooth and magical, like video 1. One continuous move. No stops, no lurches, no flicker.

## What I already rejected (do not repeat)

- A screen recording of the clickable page: tiny title, no margins, text on top of text.
- Build 1 of the new video: frames scrambled by the renderer, the door blinking, a pop when the camera arrived, clips jumping on every loop.
- Build 2: the camera moved, stopped dead while the door opened, lurched through, stopped again. It read as a glitch.
- In every case the stills looked fine and the motion was bad. **Stills are not a check.**

## How to render the calendar video for every day we have

Setup, once:

```bash
git clone https://github.com/lbermingham-droid/bermo-collective-site && cd bermo-collective-site
git checkout claude/fix-links-quick-log-4saeO
mkdir -p advent/videos && cp /path/to/unzipped/advent/videos/day*.mp4 advent/videos/
cd tracker-ad && npm install
```

Render (one command does the copy, the render and the glitch scan):

```bash
bash scripts/render-advent.sh            # every day that has a clip: days 1 to 6 today
bash scripts/render-advent.sh 3 5        # only days 3 and 5
HOLD=6 bash scripts/render-advent.sh 2   # 6 seconds of business video once inside (default 4)
```

Each day takes about two minutes and lands in `tracker-ad/out/advent-dayN.mp4`. The script already uses the three render settings that stop scrambled frames (`--gl=swangle --image-format=png --concurrency=1`); never render without them.

After every render, before you send me anything:

1. Read the scan output. A flagged frame is acceptable only if it is a cut inside the business footage. Pull the frames either side of every flag and look.
2. Look at consecutive frames through the door opening, the pass through the doorway, and the pull back.
3. Compare the motion to `reference-videos/advent-final-sample.mp4`. If yours stops or changes speed suddenly where video 1 glides, it is not ready.
4. Check every frame that has text.

To add a new day (7 to 12) when I send it:

1. Save the clip as `advent/videos/dayN.mp4` (vertical 9:16, 1080 x 1920 if possible, at least 8 seconds).
2. Add its row to `AD_DAYS` in `tracker-ad/src/AdventDay.tsx`: `{ name, tag, frames }`, where `frames` is the clip's length at 30 fps.
3. Add it to the `DAYS` list in both `advent/index.html` and `advent/artifact.html`.
4. Run `bash scripts/render-advent.sh N`, do the checks above, send me the video.
5. Rebuild the one-file clickable calendar and send me that too.

## What the new build still gets wrong compared with video 1

Tell me plainly which of these you can fix and which need something from me.

- The scene is a flat picture being zoomed. Video 1 has real depth (the window, lantern and calendar shift against each other). The only way to get that for every day is a generated clip per day in Canva once my AI limit resets, and each would come out slightly different.
- The inside walls of the door are drawn, flat gold.
- The door edges go soft at the end of the zoom.
- The business clips are small stand-ins, so the footage is soft full screen, and short ones freeze on their last frame.
- No sound.

## The Support Small Business reel

`reference-videos/support-locals.mp4` is the current cut. Code: `tracker-ad/src/Shop.tsx`, composition `ShopSmall`. To re-render it you need my footage video saved as `tracker-ad/public/clips/shop.mp4`; it is not in the zip, so ask me for it, then:

```bash
cd tracker-ad && bash scripts/rebuild-materials.sh
npx remotion render src/index.ts ShopSmall out/support-locals.mp4 --gl=swangle --image-format=png --concurrency=1
python3 scripts/scan-jumps.py out/support-locals.mp4
```

`rebuild-materials.sh` has never been run end to end; check its output. The rules I set for the reel are in the comment at the top of `Shop.tsx`.

## What I need from you, in order

1. Ask me for my notes on `advent-day6.mp4` and `advent-day1.mp4`, then fix the build to the standard.
2. When I approve one day, render all six with the same settings and send them.
3. Add days 7 to 12 as I send them.
4. Keep the clickable calendar up to date. If the claude.ai artifact link will not open for me, send me the one-file HTML instead.

## Rules

- No yes-man. If I am wrong, say so with evidence. If you are wrong, say so and fix it.
- Lead with the outcome, in plain language, short. Show me the video, not a description.
- Check motion, not stills, before sending (steps above).
- Text: side margins of at least 70 px at 1080 wide; text never on top of other text or a face; small text readable on a phone; keep clear of the bottom 350 px (Instagram's caption area).
- No emoji, no cyan, pink or purple, bright not dark, no outlined boxes.
- Take my references as inspiration; never copy their layout.
- The repo is PUBLIC. Never commit my footage, photos, cutouts or rendered videos. Never name a real gym, client or member anywhere in the repo. (Business names in these two posts are fine.)
- Push every commit to `claude/fix-links-quick-log-4saeO` and copy it to `claude/nutrition-fitness-tracker-iS7XZ`. Never push or merge to `main`. Never run `netlify deploy`. No pull request unless I ask.
- Never ask me to paste a key or password in chat.
- Do not quote human-team timelines. Tell me what is waiting on me instead.

## Waiting on me

My notes on the two new calendar videos; the six remaining businesses (name, town, video); real clips with sound for days 1 to 6; my footage video for the reel; an opening photo and music for the reel.
