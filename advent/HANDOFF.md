# Handoff: the two small-business videos

For a Claude working on Lexi's desktop. Written Dec 9, 2026. Read
`tracker/CLAUDE.md` first for how to work with her and the repo rules
(public repo, two branches, never push to `main`, never commit her footage).

Two pieces:

1. **Support Small Business reel** ("the Seacoast video") — a finished-style
   1080 x 1920 reel cut from her footage.
2. **12 Days of Small Business advent calendar** — a clickable page (tap a
   door, it opens, the camera goes in, the business video plays), plus the
   steps to turn each day into a video.

---

## 1. Where everything is

| Thing | Where | Notes |
|---|---|---|
| Repo | `lbermingham-droid/bermo-collective-site`, branch `claude/fix-links-quick-log-4saeO` | Push every commit to that branch and copy it to `claude/nutrition-fitness-tracker-iS7XZ`. |
| Clickable calendar, live | https://claude.ai/artifact/XvmK54gWytMnARg45uGKWV | Private to her account. Holds `calendar.jpg` and `videos/day1–6.mp4`. A Claude signed in as her can read and republish it with the Artifact tool. |
| Clickable calendar, code | `advent/index.html` (standalone page), `advent/artifact.html` (same page without the html/body wrapper, the file that is published), `advent/calendar.jpg` | Committed. |
| Calendar day videos | `advent/videos/day1.mp4` … `day6.mp4` | **Not in git.** In the artifact and in the materials zip she was sent. |
| Reel code | `tracker-ad/src/Shop.tsx`, composition `ShopSmall` | Committed. |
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
and cutouts, the downloaded AI clips, and the rendered `support-locals.mp4`
and `insta-reel.mp4`. All of it can be rebuilt from her footage with the
steps below.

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

## 3. Turn a calendar day into a video

**Quick way (tested Dec 9):**

```bash
npm i playwright            # on a Mac also: npx playwright install chromium
node advent/record.js 3     # day 3 → advent/out/day3.webm, prints the ffmpeg line for the .mp4
node advent/record.js 3 8   # hold on the business video for 8 seconds
```

It loads the page at 1080 x 1920, shows all 12 doors, taps the day, and
records the door opening, the move in, and the business video.

**Best-looking way:** open the artifact link on her iPhone, start iOS
screen recording, tap the door, stop, trim the ends, post. It is sharper
than the script because the phone draws at 3x.

**Not recommended:** the `AdventAI` composition in `tracker-ad/` (AI clip
with a video keyed onto the back wall). She rejected that look, and the AI
clip cannot be regenerated identically per day.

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
| Calendar recording (`record.js`) | 1080 x 1920 browser capture. | Preview / story quality. | Record on a real iPhone. |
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
