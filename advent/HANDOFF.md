# Handoff: the two small-business videos

For a Claude working on Lexi's desktop. Written Dec 9, 2026. Read
`tracker/CLAUDE.md` first for how to work with her and the repo rules
(public repo, two branches, never push to `main`, never commit her footage).

Two pieces:

1. **Support Small Business reel** ("the Seacoast video") — a finished-style
   1080 x 1920 reel cut from her footage.
2. **12 Days of Small Business advent calendar** — a clickable page (tap a
   door, it opens, the camera goes in, the business video plays), and a
   per-day video that still has to be built to her standard.

---

## 1. Where everything is

| Thing | Where | Notes |
|---|---|---|
| Repo | `lbermingham-droid/bermo-collective-site`, branch `claude/fix-links-quick-log-4saeO` | Push every commit to that branch and copy it to `claude/nutrition-fitness-tracker-iS7XZ`. |
| Clickable calendar, live | https://claude.ai/artifact/XvmK54gWytMnARg45uGKWV | Private to her account. Holds `calendar.jpg` and `videos/day1–6.mp4`. A Claude signed in as her can read and republish it with the Artifact tool. |
| Clickable calendar, code | `advent/index.html` (standalone page), `advent/artifact.html` (same page without the html/body wrapper, the file that is published), `advent/calendar.jpg` | Committed. |
| Calendar day videos | `advent/videos/day1.mp4` … `day6.mp4` | **Not in git.** In the artifact and in the materials zip she was sent. |
| Reel code | `tracker-ad/src/Shop.tsx`, composition `ShopSmall` | Committed. |
| Reference videos | `advent-final-sample.mp4`, `support-locals.mp4` | **Not in git.** In the materials zip. The standard to match (section 3). |
| Reel footage | `tracker-ad/public/clips/shop.mp4` | **Not in git and not in the zip.** It is her edited footage video (she called it "v19"), used unchanged. She has it on her phone / computer. |
| Reel stills and cutouts | `tracker-ad/public/clips/shop-*.jpg`, `tracker-ad/public/mattes/shop/*.webp` | Not in git. Rebuilt from `shop.mp4` by `tracker-ad/scripts/rebuild-materials.sh`. |
| AI calendar videos | Her Canva account (below) | Download from Canva if needed. |
| Fonts | `tracker-ad/public/fonts/` | Committed. |

### Canva (her account, Projects → https://www.canva.com/projects)

| Canva name | Link | What it is |
|---|---|---|
| 12 Days of Small Business - advent calendar intro | https://www.canva.com/V/VAHcyy4IBos | The one she called "Perfect": all 12 doors, zoom in, door 6 opens with light. **Frame 88 of this is `calendar.jpg`.** |
| … (screen version) | https://www.canva.com/V/VAHczPo4mzA | Magenta back wall for keying a video in. Two doors open. Rejected. |
| … (one door) | https://www.canva.com/V/VAHczBBpXl8 | One door (7). Has two notches on one door and the door hinges the wrong way. Rejected. |

**What was lost:** the cloud session's machine was replaced on Dec 9, so
everything that was never in git is gone from there: `shop.mp4`, the stills
and cutouts, the downloaded AI clips and `insta-reel.mp4`. She re-sent the
two finished videos (now in the zip). The rest can be rebuilt from her
footage with the steps below.

---

## 2. The clickable calendar

Run it locally (it needs a server, video will not load from `file://`):

```bash
cd advent && python3 -m http.server 8902
# open http://127.0.0.1:8902/            highlight a day:  ?day=3
```

**Edit a day** — the `DAYS` list near the top of the script in
`advent/index.html` **and** `advent/artifact.html` (keep the two the same):

```js
{ name: "Stroll Café", town: "Portsmouth, NH", video: "videos/day2.mp4" },
```

Days 1–6 are filled. Days 7–12 are empty and show "Coming soon"; they wait
on her for each business's name, town and video.

**Add a day's video** — save it as `advent/videos/dayN.mp4`, vertical
9:16, H.264, `-movflags +faststart`. Sound is supported (the full-screen
player unmutes on tap).

**Door positions** — `COLS` and `ROWS` are the door rectangles in the
768 x 1344 picture. They only change if `calendar.jpg` is replaced by a
different picture.

**Publish** — Artifact tool, `file_path` = `advent/artifact.html`,
`url` = the artifact link above, `root` = `advent`, and `files` listing
whatever changed (`calendar.jpg`, `videos/dayN.mp4`). Files left out are
kept.

Checked in a phone-sized Chromium window (open, zoom, video, back, coming
soon). **Not yet checked on a real iPhone.**

---

## 3. The calendar video — the standard and the build

**The quality bar is her two reference videos** (in the materials zip,
never in git):

- `advent-final-sample.mp4` — "video 1". The calendar on the windowsill,
  all 12 doors, camera moves in, a door opens, the business appears. This
  is the look and finish every day's video must match.
- `support-locals.mp4` — "video 2", the Support Small Business reel, for
  reference on type, margins and pacing.

**Her changes to video 1 (Dec 9):**

1. **No bright light** in the opened door.
2. **The business video is already playing in the compartment while the
   camera zooms in**, so it feels like entering the room. No cut from
   light to video.
3. **No extra tab** between doors 6 and 7 (painted out in `calendar.jpg`;
   it must not come back).
4. **One video per day, and the door that opens is that day's door.**

**Built Dec 9: composition `AdventDay`** (`tracker-ad/src/AdventDay.tsx`).
It renders from `calendar.jpg`, so every day matches: title over the whole
calendar → camera moves to that day's door → the door swings open on its
left hinge (its own pixels on the front, card on the back) → the business
video is playing on the back wall → the camera goes through the opening
until the video fills the frame → the day's name on a solid card for about
3 s → one continuous pull back out of the door to the whole calendar and
the title returns. Days 1 and 6 were rendered and sent to her. **She has not signed it
off yet.** Wait for her notes before rendering the rest.

```bash
cd tracker-ad && npm install
cp ../advent/calendar.jpg public/clips/advent-calendar.jpg
for i in 1 2 3 4 5 6; do cp ../advent/videos/day$i.mp4 public/clips/advent-day$i.mp4; done
npx remotion render src/index.ts AdventDay out/advent-day3.mp4 --props='{"day":3,"hold":4}' --crf=16 --gl=swangle --image-format=png --concurrency=1
python3 scripts/scan-jumps.py out/advent-day3.mp4     # must flag nothing except cuts inside the footage
#   in the cloud container add  --browser-executable=/opt/pw-browsers/chromium
```

- `day` = which door opens. `hold` = seconds of business video after the
  camera is inside.
- Add a day: put `public/clips/advent-dayN.mp4` in place and add its
  `{ name, tag, frames }` row to `AD_DAYS` (`frames` = the clip's length at
  30 fps). Also add it to `DAYS` in the clickable page (section 2).
- Timing constants (`DONE`, `OPEN`, `SWING`, `OUT`, `TAIL`, `WALL`) are at
  the top of the file.

**Always render with `--gl=swangle --image-format=png --concurrency=1`
and run `scan-jumps.py` after.** With the default settings the renderer
scrambles random frames (a strip of the picture repeated down the frame),
different ones each run; `--gl=swangle` alone is not enough.

**Motion history, so it is not repeated.** She rejected two builds as
glitching, and both times stills had been checked but not motion:

1. Scrambled frames (above); the door blinking because its picture was a
   CSS background (not waited for) instead of an `<Img>`; a pop where an
   in-door copy of the video handed over to a full-screen copy (now one
   element the whole way); short clips jumping on every loop (now they play
   once and hold the last frame).
2. The camera moved, stopped dead while the door opened, lurched through
   the door, stopped, then reversed a little. Video 1 never stops: it is
   one slow continuous glide and the glow carries you through. The camera
   is now one continuous move (`travel()`), the door opens during it, and
   warm light, gold dust and a soft gold veil cover the pass through the
   doorway. No light burst.

Before sending her anything: scan every frame, print the frame-to-frame
change curve next to video 1's, and look at consecutive frames, not
samples.

**Known weak points, be honest with her about them:**

- The picture is a still. Video 1 was a generated clip with real movement
  (flicker, depth); this has a candle glow and a few gold glints only.
- The inside walls of the compartment are drawn, flat gold. They read as
  drawn in the close frames.
- The door edges go soft in the last moments of the zoom (the picture is
  enlarged about 6x there).
- The day videos are 540 x 960 stand-ins, so the footage is soft full
  screen. Real clips at 1080 x 1920 fix that.
- A clip shorter than about 6 s runs out and freezes on its last frame
  (days 4 to 6 are 1.2 s). Real clips fix that.
- No sound.

**Do not use a browser screen recording of the clickable page as the
video.** One was made on Dec 9 and she rejected it: tiny title, no
margins, the name label sitting on top of the shop page's own text.
Do not use the older `AdventAI` composition either: it is tied to the AI
clip, which only ever opens door 6, and it has the light burst.

**Text rules for any version** (from her reel feedback and `Shop.tsx`):
side margins of 70 px or more at 1080 wide; text never sits on top of
other text or a face; small text large enough to read on a phone; the day
label and business name get a clear area of their own; keep clear of the
bottom ~350 px, where Instagram puts its own caption.

---

## 4. The Support Small Business reel

Order: Little Rad Kid → Stroll Café (Portsmouth) → Wear House (Portsmouth)
→ Garrison City Beerworks (Dover) → Earth Eagle (Somersworth, trivia
Wednesdays) → Thirsty Moose (Dover, trivia Tuesdays).

```bash
cd tracker-ad && npm install
cp /path/to/her/footage.mp4 public/clips/shop.mp4
bash scripts/rebuild-materials.sh          # stills, cutouts, the six calendar day videos
npx remotion render src/index.ts ShopSmall out/support-locals.mp4
```

`rebuild-materials.sh` was assembled from the commands used in the
original session but **has not been run end to end** (the footage was
already gone). If a cutout looks wrong, the frame ranges are at the top of
`scripts/matte-shop.py` and in the script.

The rules she set through the feedback rounds are in the comment at the top
of `src/Shop.tsx`. In short: a name never changes layer while it overlaps a
person; no punch-ins or blur transitions; rounded white opening font; names
in yellow; "this month", not "this week"; small text large enough to read.

Still open on the reel: an opening photo from her; music (add in
Instagram); she has not signed off the final cut.

---

## 5. Quality tiers (honest state)

| Material | Now | Tier | To raise it |
|---|---|---|---|
| Calendar picture | One frame of a 768 x 1344 AI video, enlarged 2x to 1536 x 2688. One stray tab painted out. | Medium: fine on a phone, soft if zoomed or shown large. | Generate a still at full size once her Canva AI limit resets, then re-measure `COLS`/`ROWS`. |
| AI calendar video | Canva video model "h3max", 10 s, 768 x 1344. The higher model was refused (quota). | Medium. | Regenerate on the higher model when quota allows; only needed if a video (not the clickable page) is the final piece. |
| Day videos 1–6 | 540 x 960, 1.2–5.3 s, no sound, heavily compressed. Cut from the reel footage as stand-ins. | Low: placeholders. | Replace with each business's real clip at 1080 x 1920 with sound. `rebuild-materials.sh` re-cuts the stand-ins at 1080 x 1920. |
| Support reel | Remotion render, 1080 x 1920, 30 fps, silent. | Post quality, limited by the sharpness of her source footage. | Sharper source footage; music. |

---

## 6. Rules that apply here

- Her footage, photos and cutouts never go into git (the repo is public).
- Never name a real gym, client or member in the repo. Business names in
  these two pieces are fine: they are the public subject of the posts.
- No emoji, no cyan/pink/purple, bright not dark, no native dialogs.
- Take references as inspiration, never copy a layout.
- Look at the finished file in motion before sending it to her, and send
  her the picture or video, not a description.
