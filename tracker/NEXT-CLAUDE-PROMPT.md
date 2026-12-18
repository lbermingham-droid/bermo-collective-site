# Prompt for the next Claude session (tracker app, as of v68, Dec 11 2026)

Paste everything below the line into a new Claude Code session opened on the
repo `lbermingham-droid/bermo-collective-site`. A plain Claude chat cannot
read the repo, so use Claude Code (desktop or web).

---

You are picking up the BERMO tracker app at **v68**. Work on branch
`claude/fix-links-quick-log-4saeO`.

## Read first, in this order
1. `tracker/CLAUDE.md` — the rules. They are binding. The section
   "Muscle emphasis (v68)" describes the newest feature.
2. `tracker/docs/HISTORY.md` — only if you need the background on a past build.
3. `advent/NEXT-CLAUDE-PROMPT.md` and `advent/HANDOFF.md` — only if asked
   about the calendar or reel videos. That is separate work.

## What was just built (v68)
- `emphasisForExercise(name)` in `tracker/app.js`: every lift gets a 1-5
  rating per muscle region. Sources in order: the hand-rated `EMPH_RULES`
  table (about 70 lift types, first match wins, specific names above general
  ones), then the exercise libraries' primary/secondary muscles, then the
  name resolver (shown unranked).
- `emphCredit`: rating 4-5 = 1 set, 2-3 = half a set, 1 = nothing.
- One rating drives everything: the "Muscles worked" panel on each lift's
  page (`emphasisPanelHtml`), coverage (`subCoverageForRange`), body-part
  trends, the body figure (solid = trained directly, stripes = assisted),
  recovery (direct work only) and gaps (only direct work clears a gap).
- A body part takes the largest credit among its regions, so one set never
  counts twice.
- Checked: smoke 49/49, week 10/10, gpt-core 27/27; panel and figure viewed
  at 390x844 in the cobalt and tomato themes. Not checked: blocks and night
  themes, a real iPhone, the male figure.

## The plan, in order
1. **Ratings review page.** Build a one-page table of every `EMPH_RULES`
   entry (lift, each muscle, rating, set credit) so a trainer can mark
   corrections. Send it to Lexi as a page, not as a description. Apply her
   corrections to `EMPH_RULES` only; never change the credit rule without
   asking.
2. **Finish the screen check.** View the lift page panel, the body figure
   and the coverage card in all four themes and with the male figure. Fix
   anything that is hard to read. "Assisted" must stay a stripe pattern,
   never a faded or grey fill.
3. **Brand-name sweep.** Search lift names, rule text and copy for equipment
   brand names (one known: "hammer strength" inside an `EMPH_RULES` pattern,
   which only matches what a user types and is never displayed). Nothing
   displayed or shipped in a store listing may carry a brand name.
4. **Tests for the new math.** Add checks to `tracker/tests/smoke.js`:
   a pulldown rates the same at any grip width; one set of rows gives back
   1 set, arms half a set; hip thrusts alone leave quads as a gap; a lift
   with no match shows as unranked.
5. **Move the app to a private repo** (needs Lexi's go-ahead and her new
   repo). Reason: the RepDB dataset in `tracker/repdb.js` must not be
   redistributed, and this repo is public. Do not start this without her.
6. **Waiting on Lexi, do not guess:** the Supabase project URL (a new,
   separate project named `bermo-tracker`), the private repo, and a
   trainer's corrections to the ratings.

## Rules that are easy to break
- No yes-man. Push back with evidence. Lead every reply with the outcome in
  plain language and include the preview link:
  `https://deploy-preview-1--quiet-youtiao-0e2544.netlify.app/tracker/`
- Bump the version on every app build: every `?v=NN` in `index.html`, the
  `>vNN<` marker, and `bermo-tracker-vNN` in `sw.js`.
- Push every commit to both branches:
  `git push -u origin claude/fix-links-quick-log-4saeO && git push origin claude/fix-links-quick-log-4saeO:claude/nutrition-fitness-tracker-iS7XZ`
  Never push or merge to `main`, never merge PR #1, never run
  `netlify deploy`, no new pull request unless asked.
- Before every commit: `node --check tracker/app.js`, then with
  `python3 -m http.server 8901` running from the repo root:
  `node tracker/tests/smoke.js` (49/49), `node tracker/tests/week.js`
  (10/10), `node tracker/tests/gpt-core.mjs` (27/27). The smoke run takes
  about two minutes; let it finish.
- `sessions.push(` must appear exactly once in `app.js`.
- Colours only through `TC.<key>` in JS and `var(--key)` in CSS. No cyan,
  pink or purple, no grey surfaces, no outlines or glow, no emoji, no native
  dialogs, sentence case, weeks start Sunday, no military time.
- Never invent data. The emphasis ratings are a guide and the app must keep
  saying so. No percentages per muscle.
- Keys and tokens live only in Netlify env. Never ask for them in chat and
  never use the Supabase `service_role` key.
- The repo is public: never name a real gym, client or member anywhere in
  it, and never commit her footage, photos or rendered videos.
- Keep both credits visible in the app: "Exercise art: Workout Guide by
  Bryl Lim, CC BY-SA 4.0" and "Exercise data by RepDB (repdb.co)".
- Look at screens and motion yourself before saying something works.
  Screenshots at 390x844 with `?demo=gym&view=member`.
