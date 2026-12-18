# BERMO Tracker — handoff for the next Claude

Read this whole file before touching anything. It is the current truth as of
**v68** (Dec 11, 2026). The long chronological record of every build, bug and
lesson is in `tracker/docs/HISTORY.md`; read it when you need the *why*
behind a rule. Where the two disagree, **this file wins**.

---

## 0. Quick start (do these first, every session)

```bash
# 1. branch
git checkout claude/fix-links-quick-log-4saeO && git pull

# 2. serve the repo root (the app lives at /tracker/)
python3 -m http.server 8901 &
#    open http://127.0.0.1:8901/tracker/
#    demo data, never touches real data:  /tracker/?demo=gym
#    preview a colour option:             /tracker/?demo=gym&theme=tomato

# 3. tests (all must pass before any push)
node --check tracker/app.js && node --check tracker/theme.js
node tracker/tests/smoke.js        # expect 49/49, 0 page errors
node tracker/tests/week.js         # expect 10/10
node tracker/tests/gpt-core.mjs    # expect 27/27

# 4. push the work branch, then copy it to the deploy branch (see §0b)
git push -u origin claude/fix-links-quick-log-4saeO
git push origin claude/fix-links-quick-log-4saeO:claude/nutrition-fitness-tracker-iS7XZ
```

- Preview (send this link in **every** reply):
  `https://deploy-preview-1--quiet-youtiao-0e2544.netlify.app/tracker/`
- Netlify rebuilds about 60 s after a push.
- Playwright + Chromium are preinstalled in the cloud container
  (`executablePath: "/opt/pw-browsers/chromium"`). Do not run
  `npx playwright install`. On a Mac, install Playwright normally.

---

## 0b. Where this lives — read before you push or deploy

| Thing | Value |
|---|---|
| Repo | `lbermingham-droid/bermo-collective-site` — **PUBLIC**. It is her marketing-site repo; the app is the `tracker/` folder inside it. |
| Default branch | `main` = the OLD live site (bermoco.com). **Never push or merge tracker work to `main`.** |
| Source of truth | `claude/fix-links-quick-log-4saeO` — work here. |
| Deploy branch | `claude/nutrition-fitness-tracker-iS7XZ` — the head of **draft PR #1** (base `main`). Netlify builds the preview from it. It only ever receives a fast-forward copy of the source-of-truth branch. Never commit to it directly. **Never merge PR #1.** |
| Netlify project | `quiet-youtiao-0e2544`. **This is the same Netlify project as her website**, because the app lives in the website's repo. The app is only reachable at the PR preview: `deploy-preview-1--quiet-youtiao-0e2544.netlify.app/tracker/`. |
| Her site redesign | Lives in a DIFFERENT folder/repo and is published to this same Netlify project as the alias `bermo-site--quiet-youtiao-0e2544.netlify.app` (a manual deploy; there is no `bermo-site` branch here). Her rule: nothing goes live until the whole redesign is done. |
| Supabase | Project to be named `bermo-tracker` (not created yet). Her CRM is a different project in the same account. |
| Local path | Not known from the cloud session. Record it here and in `Desktop/CLAUDE.md` once cloned. |

**Deploy safety**
- Deploys happen by `git push` only. **Never run `netlify deploy` (with or
  without `--prod`) from this repo.** A manual deploy from the wrong folder
  could overwrite the live site or the redesign draft.
- A tracker push cannot change production or the `bermo-site` alias: it
  only rebuilds the PR preview. Production changes only if something is
  merged to `main`.
- The preview deploy serves the whole old site plus `/tracker/`. That is
  expected.
- **Recommended, not done (her decision):** move the app to its own repo
  and its own Netlify project, so app work and website work cannot touch
  each other. Needs: new repo, new Netlify project, `GPT_API_TOKEN` and
  the Anthropic key re-added there, the ChatGPT action URL updated, and
  her phone's home-screen app re-added (new address = empty storage, so
  export first).

**Supabase safety — check before ANY migration or SQL**
1. The project name shown is `bermo-tracker`.
2. The project URL/ref matches the one recorded in this file (add it when
   she sends it). If it does not match, stop.
3. The database has no CRM tables. If you see tables you did not create,
   stop and ask.
4. Never use the `service_role` key; never run SQL against any other
   project in her account.

**Public repo — what must never be committed**
Keys or tokens; her footage and photos (`tracker-ad/public/clips/`,
mattes); real gym members' names or the gym's paper sheets; client data.
History was scanned on Dec 4, 2026 (314 commits): no keys, tokens, env
files or footage found. The rendered website clips in `tracker-ad/site/`
are committed on purpose (made-up data). **Never name a real gym, client or member anywhere in this repo** — not
in notes, comments, commit messages or demo data. Say "the gym". (A gym's
name sat in the notes from v50 until Dec 4, 2026; it is removed from the
files but still readable in older commits unless the history is rewritten.)

---

## 1. Who this is for

**Lexi** (BERMO.COLLECTIVE, bermoco.com). Founder, brand and growth
consultant. Learning to code, not an engineer. Very visual, very specific,
and she checks everything on her phone.

What the product is now, in her words over time: a personal fitness and
nutrition tracker that became a **custom app she sells to gyms**. The coach
plans the month, checks the class in each morning, and every member's
lifts, PRs and attendance keep themselves. The paper sign-in sheet and
spreadsheet are what it replaces.

### How to work with her — read twice

- **No yes-man.** She asks for pushback by name. If she is wrong, say so
  with evidence. If you are wrong, say so plainly and fix it.
- **Lead with the outcome**, then the detail. Plain language. Short.
- **Send the preview link in every reply.** She has asked repeatedly.
- **Bump the version** on every app build (§6). It is how she knows her
  phone has the new build; stale caches caused false bug reports before.
- **Do not quote human-team timelines** ("3–4 weeks"). She called this
  out: building takes a session. Say what is waiting on *her* (accounts,
  footage, decisions) or on *Apple* (review) instead.
- **Show, don't describe.** For anything visual, render it and send the
  image. She decides from pictures, not paragraphs.
- **Look at the final output yourself** before sending: frames from the
  finished video file, screenshots of the real page. Twice she caught
  broken work (grey-padded video, wrong layout) that a check would have
  caught.
- **Take references as inspiration, never their layout.** She said of a
  Ladder-copy layout: "don't make it exact — use ours".
- She compares against: **Ladder, Hevy, Fitbod, Strong, MyFitnessPal,
  MacroFactor, Monday.com** (for marketing visuals).

---

## 2. Non-negotiable rules

| Rule | Detail |
|---|---|
| **Colour comes from the theme** | Never write an accent, surface or grey-text hex in `app.js` or `styles.css`. Use `TC.<key>` in JS and `var(--key)` in CSS. Add new colours to **every** theme in `theme.js`. (§4) |
| **No cyan, no pink, no purple** | She said "I hate the cyan", and asked for violet to go. Do not reintroduce teal/cyan, pink or violet anywhere. |
| **Bright, not faded; not dark** | "Too dark! Yuck" and "dark vibe coding man colors". No deep muted tints, no washed-out pale boxes. Inner boxes are a *richer* shade of the block, never a paler one. |
| **No grey surfaces in coloured themes** | "There is no gray." Grey cells exist only in the Night theme. |
| **No outlined boxes, no glow, no blur on surfaces** | Filled cells, hairline separators. Status = filled badge, not a coloured border. No left-edge accent rails. |
| **No emoji in the UI** | Inline stroke SVGs only. |
| **Weeks start Sunday** | `weekStart()` is the single source. |
| **No military time** | `fmtTime12()` for display. |
| **No native dialogs** | No `prompt` / `confirm` / `alert` (smoke test enforces). Use `openNameModal()` / `confirmDestructive()`. |
| **Sentence case** | Buttons and labels are sentence case. Labels people use, not template words. |
| **Everything connects** | One selected day (`currentDate`), one write path (`logSession`), one fitness entry (the day sheet). See §5. |
| **Secrets never in chat or code** | Keys go in Netlify env vars or through the secure credential form. Never the Supabase `service_role` key in the app. |
| **Her footage stays out of git** | The repo is public. `tracker-ad/public/clips/*` and mattes are gitignored. |
| **Credit the art** | Exercise line art requires: *Exercise art: Workout Guide by Bryl Lim, CC BY-SA 4.0* wherever it is published (More screen, site footer, post captions, reel end card). |

---

## 3. The product today (v68)

Single-page web app at `/tracker/` inside her marketing-site repo, deployed
on Netlify, installable on iPhone as a PWA. Deliberately not linked from
the site nav.

**Member side**
- **Home** — week strip, two rings (fitness / nutrition), notepad plan for
  the week, vs last week/month/year deltas, brain dump bar.
- **Workouts** — week list → the **day sheet** (the one place to add
  fitness) → a ten-screen Hevy-style workout flow (select, logger, sets,
  rest timer, finish, search, edit, notes, more). PRs flagged per set,
  "last time" shown under every set.
- **Body figure** — male/female, front/back, swipe to turn; "This workout"
  mode lights only the muscles used, lists worked / not worked, and
  suggests **one lift to add** for the most-missed group.
- **Nutrition** — MyFitnessPal-style diary, food search (local DB +
  OpenFoodFacts), barcode scan, quick add, macros, micros (honest coverage),
  water, saved meals.
- **Lifts** — read-only page per lift: heaviest, estimated 1RM, best
  volume, every session by date.
- **Progress / Body / Goals / Health** — weigh-ins, body comp, InBody scans,
  Goal Designer (Katch-McArdle, protein per lean mass), health notes parsed
  on device, correlations that refuse to over-claim.
- **Setup wizard** — four goals, 2–7 days + doubles, eating styles,
  editable macros, optional scans.

**Coach side** (Settings → Coach hub; on by default in demo mode)
- **Class** — today's workout, tick who came, type the top weight per lift.
- **Calendar** — weekday pattern → "Fill the month", month grid.
- **Members** — CRM table: visits, last visit, volume, PRs by period.
- **Workouts** — saved workouts.

**Platform**
- **Colour options** (v66–67): Settings → Colours. Four themes (§4).
- **Demo mode**: `?demo=gym` — separate storage key, fresh made-up gym on
  every load, real data untouched. `&view=member` starts on Home.
- **ChatGPT API**: a custom GPT can read the log and queue entries
  (`/api/gpt/*`). See `tracker/GPT-SETUP.md`.
- **Brain dump**: natural language / photo → structured log via a Netlify
  function calling Claude (`ai-parse.js`). Blocked: the Anthropic account
  is out of credits.
- **Offline**: service worker, network-first for HTML/CSS/JS.

---

## 4. Colour system (v66+) — how it works

`tracker/theme.js` loads **before** the app and:
1. picks the theme: `?theme=<id>` (preview, not saved) → saved choice in
   `localStorage["bermo.theme"]` → default `cobalt`;
2. writes every palette key as a CSS variable on `<html>`
   (`acc` → `--acc`, `accRgb` → `--acc-rgb`, `cell2` → `--cell-2`, …);
3. exposes the palette as `window.BERMO_TC`; app.js reads it as `TC`;
4. renders the swatch buttons into `#themeOptions` (Settings → Colours);
   choosing one saves and **reloads** (app.js builds colour strings once).

| id | Name | Ground | Blocks | Accent |
|---|---|---|---|---|
| `cobalt` (default) | Cobalt | bright blue `#4257F2` | lighter blue | yellow `#F6CE45` |
| `blocks` | Blue blocks | black | blue `#3347F0` | yellow |
| `tomato` | Tomato | black | red `#E2332A` | sky `#C5EEF2` |
| `night` | Night blue | black | grey `#1c1c1e` | cobalt `#4A5DFF` |

Key roles: `bg`, `cell`/`cell2`/`cell3` (blocks), `sep`, `nav`, `txt2`/
`txt3`/`txtHi` (secondary text), `acc`/`acc2`/`acc3`/`accDeep`/`accPale`,
`accRgb` etc. (for `rgba(var(--acc-rgb),.2)`), `onAcc` (ink on the accent),
`accInk`, `fig*` (body figure), `tile`/`tileEdge`/`art` (exercise tiles).

**Adding a gym's colours** = one more entry in `THEMES` with every key.

**Known gaps**
- **All themes use white body text.** Light-ground themes (yellow, sky,
  cream) are not offered because hundreds of places still write literal
  `#fff` text. Doing this means routing text through `--txt` first.
- Food-log date control keeps a black box in Cobalt.
- Red delete text is weak on Tomato blocks.
- No automatic shade derivation or contrast check from a gym's two colours
  ("brand kit" idea, not built).

---

## 5. Architecture — the parts that bite

- **`app.js` is one IIFE, ~15.3k lines.** It has a CODE MAP comment at the
  top. Splice new code with a python heredoc, never one giant Write.
  Always `node --check` before committing.
- **State** is one object in `localStorage["bermo.tracker.v1"]`
  (`bermo.tracker.demo` in demo mode). `SCHEMA = 3`, `migrate()` runs in
  `load()`. Shape (abridged):
  ```js
  { profile, goals, days: { "YYYY-MM-DD": { meals:{breakfast,lunch,dinner,snacks},
      water, sessions[], checkin, symptoms[], exposures[], notes[] } },
    weights[], measurements[], prs, plan: { "YYYY-W##": { mon:{lines[], exercises[]} } },
    inbodyScans[], coach:{ enabled, members[], logs{memberId:{date:[rows]}},
      workouts[], plan{date:workoutId}, att{date:{memberId:true}} },
    gpt:{ token, lastPush, lastPull, applied[] }, ui, schema }
  ```
- **One selected day:** `currentDate`. Never add a second date variable.
- **One write path:** `logSession(dateKey, row, opts)`. A smoke test counts
  `sessions.push(` and fails unless it is exactly 1.
- **Never replace rows you did not load.** Code that rewrites
  `day.sessions` must read what is there first (a v39 bug deleted a logged
  workout this way).
- **`_wkGet` creates a plan; read-only surfaces use `_dayPlan`.**
- **Explicit pipelines, no monkey-patching.** Extend renders in the
  `PIPELINES` block. One `DOMContentLoaded`; register with `onReady(fn)`.
- **`save()` never throws**, sheds photos first on quota, then offers an
  export. Do not simplify it.
- **Navigation is never trusted:** `goBase()` refuses to unmount on a
  missing view (a button once pointed at a deleted view → black screen).
- **Z-order:** page < workout overlay (350) < modal (400) < sheet (9999).
  Never route a secondary panel through `openModal()` while one is open.
- **Test seam:** `window.__bermo` exposes pure functions only.
- **CSS is layered; bottom wins.** The finishing layers are "v65 — NATIVE"
  and "v66 — colour options" at the end of `styles.css`. Hide things with
  a class, not inline `style.display`.
- **Orphan sweep rule:** removing UI means removing its functions,
  bindings and CSS in the same change. Method: whole-word reference count
  across app.js + index.html + data.js; refs == 1 → orphan.

---

## 6. Files

| Path | What |
|---|---|
| `tracker/index.html` | SPA shell, 13 views, version marker. |
| `tracker/app.js` | Everything. `const TC = window.BERMO_TC` at the top of the IIFE. |
| `tracker/theme.js` | Colour options (§4). Loads before app.js. |
| `tracker/styles.css` | Layered; tokens in the "v65 — NATIVE" `:root`, themes override them. |
| `tracker/data.js` | Food DB (~355), WODs, movements, programs. |
| `tracker/exdb.js` | free-exercise-db, 873 exercises, public domain. |
| `tracker/repdb.js` | RepDB free tier, 701 exercises; credit required on More. |
| `tracker/bryl.js` | Bryl Lim line art index (images from jsDelivr); CC BY-SA 4.0, credit required. |
| `tracker/body.js` | Body figures, react-native-body-highlighter, MIT. |
| `tracker/fonts/archivo-wide-900.woff2` | Wide display face for hero numbers. |
| `tracker/sw.js`, `manifest.json` | PWA. |
| `tracker/tests/` | `smoke.js` (49), `week.js` (10), `gpt-core.mjs` (27). |
| `tracker/GPT-SETUP.md` | How to connect a custom GPT. |
| `tracker/docs/HISTORY.md` | Full build history and lessons (archive). |
| `netlify/gpt-core.mjs`, `gpt-fn.src.mjs` → `netlify/functions/gpt.mjs` | ChatGPT API. `gpt.mjs` is a generated bundle: run `bash netlify/build-gpt.sh`, never edit it. |
| `netlify/functions/ai-parse.js` | Brain dump → Claude. Key in Netlify env. |
| `.github/workflows/tracker-tests.yml` | CI on every push touching `tracker/`. |
| `tracker-ad/` | Marketing video project (§9). |

**Version bump** (every app build): `index.html` `?v=NN` on every
css/js/theme link and the `>vNN<` marker; `sw.js` cache name
`bermo-tracker-vNN`.

---

## 7. Standards (developer level expected)

Work like a senior engineer on a product someone pays for.

- **Test before every push**: the three suites, plus a screenshot pass of
  the pages you touched. Several bugs were only visible in screenshots.
  The current screenshot script pattern: load `?demo=gym&view=member`,
  click each `[data-tab=…]`, screenshot at 390×844, collect
  `pageerror` and `window.__errs`.
- **Presence is not visibility.** For layered UI, assert with
  `document.elementFromPoint()`, not "element exists".
- **Tests assert the current rule.** If a design rule is reversed on
  purpose, update the test in the same commit and say so.
- **Honesty guardrails stay**: correlations need ≥6 paired days and show
  n and r; micronutrients state coverage; unplaceable lifts are named,
  not dropped; never invent data. Marketing numbers must add up.
- **Accessibility**: inputs ≥16px (iOS zoom), number inputs `step="1"` or
  `"any"` with `inputmode`, contrast checked when adding colours.
- **Commits**: small, descriptive, both branches pushed. Commit trailer:
  `Co-Authored-By: <model> <noreply@anthropic.com>` and the session link.
  Never put a model name in code or commit subjects.
- **No PR unless she asks.** Draft PR #1 already exists and builds the
  preview.
- **Update this file** when you change a rule, a file, or the plan.

---

## 8. What is missing (honest state)

In priority order. This is a strong single-user prototype, not yet a
multi-customer product.

1. **No accounts, no server database.** Everything lives in one browser.
   Clearing site data loses it; a new phone starts over; there is no way
   to have real gym members. The ChatGPT API keeps a server *copy* in
   Netlify Blobs, but that is not an account system. → **Supabase (next).**
2. **Coach hub stores one weight per member per lift.** Real gyms log
   each set (reps × weight, climbing, different set counts, bonus sets —
   see the paper sheets she sent). The marketing video already shows a
   per-set table. → build it.
3. **Plan repeat by date range** ("every Monday, Dec 1 – Dec 28") and the
   **PR lift-out card** exist only in the video. → build them so the demo
   matches the marketing.
4. **No privacy policy, terms, or delete-my-data.** Required for health
   data and for the App Store.
5. **No App Store build.** See §10.
6. **Light-ground colour themes** blocked on text colour (§4).
7. **No error tracking or analytics.**
8. **Food database depth** (~355 local foods + OpenFoodFacts). USDA
   FoodData Central would add real whole-food micronutrients.
9. **Brain dump** needs Anthropic credits.
10. `app.js` is one 15k-line file. Works; expensive to onboard others.

---

## 9. Marketing assets (`tracker-ad/`, Remotion 4.0.290)

Separate project; `npm install` inside it. `/tracker-ad/*` is 404'd on the
public site. Render with
`npx remotion render src/index.ts <Id> out/<file>.mp4`
(add `--browser-executable=/opt/pw-browsers/chromium` in the cloud).

| Composition | What | Output |
|---|---|---|
| `SiteClip` (1080×2208, ~29 s, loops) | Website phone clip: app screens redrawn and animated — plan Monday → December fills, class set table with a PR lift-out, member page, Today, muscles worked. | `site/fitness.mp4` (720×1472), `site/fitness-full.mp4`, `site/fitness-p.jpg` |
| `InstaReel` (1080×1920, ~26 s) | Her gym clip → app in a phone with "Every month, planned. / Every member. / Every PR. / Every lift. / Every muscle." → beach clip → BERMO end card with the art credit. Needs her clips (gitignored). | `out/insta-reel.mp4` (not committed) |
| `InstaPhoto` (1080×1350 still) | Upright phone, PR card and "4 MONDAYS" block floating over it, cobalt field. 130 px side padding. | `site/insta-photo.png` |
| `BrandBoards`, `App*` stills | Colourway exploration boards. | `out/` |
| `Ad` | The first 9:16 ad (old violet/teal look). Superseded by `InstaReel`. | — |

Notes: `SiteClip`'s palette is mutable; `<Themed theme>` swaps it for a
subtree. The drawn `Phone` lives in `Insta.tsx`. Video palette =
`BASE_THEME` in `SiteClip.tsx` (bright cobalt, yellow spark).

**Still true about the videos:** the reel is silent (add music in
Instagram); the phone is a render, not a hand-held phone (she would need
to film one); the opening gym clip is a screen recording. The website
clip goes on her **new site**
(`bermo-site--quiet-youtiao-0e2544.netlify.app`, a different repo) in
`media/apps/`, replacing `fitness.mp4` / `fitness-p.jpg`. That site
labels the phone "Live" — she wants neither "live" nor "concept"; that
edit happens in the new site's repo.

---

## 10. The plan

### Next: accounts + database (Supabase)
She has a Supabase account (also used for her CRM). Use a **new,
separate project** (`bermo-tracker`) — never the CRM project.

Waiting on her: create the project, send the **Project URL** (safe to
share). Then request the **anon/public key** through the secure
credential form. **Never** use or ask for the `service_role` key.

Build:
1. `@supabase/supabase-js` from a pinned CDN URL; config (URL + anon key)
   via a small generated file or Netlify env at build time.
2. Auth: email magic link + Sign in with Apple (Apple will require it once
   other sign-ins exist in the iOS app).
3. Tables with **row-level security on every table**:
   `profiles`, `days` (or normalised `meals`, `sessions`), `weights`,
   `plans`, `gyms`, `memberships` (user ↔ gym, role coach/member),
   `classes`, `class_sets`.
4. Sync: keep localStorage as the offline cache; write-through to
   Supabase; merge on login; one-time import of existing local data.
5. Move the ChatGPT API off Netlify Blobs onto Supabase with a per-user
   token.
6. Delete-my-data and export in Settings.
7. Free tier pauses after a week idle: tell her to upgrade (~$25/mo)
   before real members use it.

### Then: make the app match the marketing
- Per-set class logging for coaches (Set / Previous / Lbs / Reps / tick,
  bonus sets), last time prefilled.
- Plan repeat by weekday + date range.
- PR lift-out moment in the app.
- Per-gym theme entry + demo link (`?demo=gym&theme=<gym>`).

### Then: App Store
1. Apple Developer account ($99/yr) — hers.
2. Wrap with **Capacitor** (WebView shell around this app).
3. Add native value or Apple rejects it under Guideline 4.2: HealthKit
   sync and push notifications.
4. Privacy policy + terms URLs, delete-account in app.
5. Build on a Mac with Xcode → TestFlight → submit.
- The ChatGPT API still works from the App Store build (it is
  server-side), but needs per-user tokens once there are many users.

### Blocked on her
Supabase URL; Apple Developer account; filming her phone in hand for the
reel; music; Anthropic credits; a 512×512 app icon; editing the "Live"
label on the new site.

---

## 11. Version history (short)

v7–v41 rebuilds, IA, design system, one write path, week durability ·
v42–v45 Home + Hevy-style workout flow · v48–v51 exercise libraries + line
art · v53 Lifts page · v54 hardening (local dates, schema migrate, error
ring, clamps) + orphan sweep · v55 ChatGPT API · v56/v58 Coach hub · v57
setup wizard · v59–v63 body figure, This workout, Add one more · v64 demo
mode · v65 native look, one accent, dead-CSS sweep (271 rules) · **v66
colour options (four themes, colours moved to variables / `TC`)** ·
**v67 Night theme uses cobalt instead of violet..** ·
**v68 muscle emphasis per lift (see below).**

### Muscle emphasis (v68)
`emphasisForExercise(name)` gives every lift a 1-5 rating per region
(5 main target, 4 primary, 2-3 secondary, 1 light). Sources in order: the
hand-rated `EMPH_RULES` table (specific names above general ones, first
match wins), then RepDB / free-exercise-db primary and secondary muscles,
then the name resolver (unranked). `emphCredit`: 4-5 = 1 set, 2-3 = half a
set, 1 = nothing. Everything that counts muscle work goes through it:
`subCoverageForRange`, `bodyPartTrends`, the body figure (solid = trained
directly, stripes = assisted), Recovery (direct work only) and gaps (only
direct work clears a gap). A part takes the largest credit among its
regions, so one set never counts twice. The lift page shows the panel
(`emphasisPanelHtml`). Rules: ratings are a guide, and the app says so; where
studies show no real difference (grip width on a pulldown) the ratings are
equal on purpose; never show "assisted" as a faded or grey fill, use the
stripe pattern; no equipment brand names in lift names or copy.

Full detail: `tracker/docs/HISTORY.md`.
