# MOVED (Dec 18, 2026). Do not work here.

The app now lives in its own folder and its own private repo:
`~/Desktop/Bermo Co/Fitness App` (GitHub `lbermingham-droid/bermofit`,
branch `main`). Read `tracker/CLAUDE.md` THERE. This copy is frozen at v70
and is kept only as history. Do not edit, test, push or publish from it.
The rules below still protect this repo: never push to `main`, never
merge PR #1, never run `netlify deploy`.

---

# BermoFit (was "BERMO Tracker") — handoff for the next Claude

**The name (Lexi, Dec 18, 2026): the app is called "BermoFit" for now.
Never "BERMO Tracker" in anything a person sees.** It may be renamed
again. Internal names stay as they are and must not be "fixed": the
`tracker/` folder and the `/tracker/` path, the storage keys
(`bermo.tracker.*`, renaming them would wipe every phone's log),
`window.BERMO_TRACKER`, the cache name, the Vercel project
`bermo-tracker` and the Supabase project `bermo-tracker`. Where this file
says "tracker" below it means those internals.

Read this whole file before touching anything. It is the current truth as of
**v70** (Dec 18, 2026). The long chronological record of every build, bug and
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
#    one command runs every suite plus the live checks (see §13):
(cd supabase/tests && npm install)      # once per clone: Playwright + PGlite
node tracker/tests/health.mjs           # expect "all N checks passed"
#    or one at a time (CI=1 NODE_PATH=supabase/tests/node_modules):
node --check tracker/app.js && node --check tracker/theme.js
node tracker/tests/smoke.js        # expect 49/49, 0 page errors
node tracker/tests/week.js         # expect 10/10
node tracker/tests/gpt-core.mjs    # expect 27/27
node tracker/tests/cloud.js        # expect 20/20  accounts in a real browser
(cd supabase/tests && node rls.mjs && node e2e.mjs)   # expect 26/26 and 21/21

# 4. push the work branch, then copy it to the deploy branch (see §0b)
git push -u origin claude/fix-links-quick-log-4saeO
git push origin claude/fix-links-quick-log-4saeO:claude/nutrition-fitness-tracker-iS7XZ
```

- Preview (send this link in **every** reply):
  `https://deploy-preview-1--quiet-youtiao-0e2544.netlify.app/tracker/`
  (v68 until the accounts branch is merged). The current build with accounts
  is at `https://bermofit.vercel.app/tracker/`.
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
| Accounts branch | `claude/accounts-and-gyms` (Dec 18, 2026): v69, accounts + gyms + sync + the weekly health check. Branched from the deploy branch at v68. **Not merged into the source-of-truth branch yet**, so the Netlify preview is still v68. Merge it into the source of truth when she has tried it; nothing else is needed to switch it on because accounts stay OFF until `cloud-config.js` is filled in. |
| Supabase | Project to be named `bermo-tracker` (not created yet). Her CRM is a different project in the same account. |
| Vercel | Project `bermo-tracker` (team `bermo-s-projects`), live at **https://bermofit.vercel.app/tracker/** since Dec 18, 2026 (accounts off). The project's first address, `bermo-tracker.vercel.app`, still answers but is not the one to share. Hosts only `tracker/`. Not connected to GitHub: it changes only when someone runs `vercel deploy --prod` from her Mac. See §12 "Hosting". |
| Pushing from her Mac | Since Dec 18, 2026 the clone on her Mac pushes with a deploy key for this one repo (`~/.ssh/bermo-tracker-deploy`, SSH host alias `github-bermo-tracker`, read/write; listed in the repo's Settings, Deploy keys). Fetch stays on HTTPS. A local `pre-push` hook in that clone refuses pushes to `main` and to the deploy branch (set `ALLOW_DEPLOY_PUSH=1` for the deliberate fast-forward copy). The key can technically write to `main`, so the hook and the rule above are the only guard: never bypass them. |
| Local path (her Mac) | `~/Desktop/Bermo Co/WEBSITE/outdated website (collective site + prototypes, Apr-May 2026)/bermo-collective-site` (the path has spaces and brackets: quote it). |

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
  (`bermo.tracker.demo` in demo mode; `bermo.tracker.u.<user id>` when
  signed in, see §12). `SCHEMA = 3`, `migrate()` runs in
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
| `tracker/tests/` | `smoke.js` (49), `week.js` (10), `gpt-core.mjs` (27), `cloud.js` (20, accounts in a real browser), `health.mjs` (runs everything, §13), `health-live.json` (addresses the health check opens). |
| `tracker/cloud-config.js` | Supabase URL + anon key. Empty = accounts OFF. |
| `tracker/cloud-core.js` | Pure sync logic (split the state into small documents, merge, safety nets). Used by the app and by the tests. |
| `tracker/vendor/supabase.js` | `@supabase/supabase-js` 2.109.0, vendored (no CDN at run time). Loaded only when accounts are on. |
| `supabase/migrations/0001_accounts_and_gyms.sql` | The whole database: tables, row level security, functions. |
| `supabase/tests/` | `rls.mjs` (26, who can read and write what), `e2e.mjs` (21, sync), `harness.mjs`. They run the real migration in an in-process Postgres (PGlite): no Supabase project or keys needed. |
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

1. **Accounts are built and tested but not switched on (v69).** The code,
   database and tests are done (§12). Still missing: the Supabase project
   itself, its email sender, and a privacy policy. Until `cloud-config.js`
   is filled in, everything still lives in one browser.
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

### Next: switch accounts on (the code is done, see §12)
She has a Supabase account (also used for her CRM). Use a **new,
separate project** (`bermo-tracker`), never the CRM project.

1. **Hers:** create the Supabase project `bermo-tracker` (she sets the
   database password; a Claude never types or sees it).
2. Run `supabase/migrations/0001_accounts_and_gyms.sql` in the SQL editor
   (after the Supabase safety checks in §0b).
3. Authentication settings: email provider on, "Confirm email" on, minimum
   password length 8, and the two email templates ("Confirm signup" and
   "Magic Link") changed to show the code: they must contain
   `{{ .Token }}`. The app asks for a 6 digit code, never a link, because
   a link opens Safari instead of the home-screen app on iPhone.
4. Custom SMTP (Resend) in the project's auth settings. The built-in
   sender only allows a few emails an hour, so a gym signing up on one
   evening would lock everyone out. The Resend key goes into the Supabase
   dashboard by her, never into chat or this repo.
5. Put the Project URL and the anon key in `tracker/cloud-config.js`
   (both are public by design). Record the URL in §0b. Bump the version.
6. Live test with two real phones, then run `node tracker/tests/health.mjs`.
7. Before real members: Supabase Pro (about $25 a month) for backups and
   no pausing, a privacy policy and terms, and her decision on under-18s.

### To do before real members (Lexi, Dec 18, 2026: "no point now")
Parked on purpose. None of it is needed for demos. All of it is needed
before a gym's real members sign in.

- [ ] **Privacy policy, terms, and a rule for under 18s.** Needs Lexi or a
      lawyer. Health data plus gym members who may be minors. The app
      needs a link to both on the sign-in screen and a tick box at sign-up.
- [ ] **Supabase Pro** (about $25 a month): daily backups, and the
      database stops pausing after a quiet week.
- [ ] **Resend connected as the email sender** in Supabase. The built-in
      sender allows only a few emails an hour, so a class signing up on
      one evening would be locked out.
- [ ] **Coach phone storage:** keep recent months on the device, load
      older class logs from Supabase on demand (see section 12, Known limits).
- [ ] **ChatGPT link and brain dump on Vercel** (see "After that" below).
- [ ] **A check that runs with the Mac off:** a Vercel cron calling the
      live checks, in place of the two desktop scheduled tasks.
- [ ] **Live test of real sign-in:** two real phones, real emails, one
      coach and one member, once the Supabase project exists.
- [ ] **Sign in with Apple** if the app goes to the App Store.
- [ ] **Per-set class logging** (section 8, item 2) so the hub matches how
      gyms really log.

### After that
- **ChatGPT link and brain dump.** Both are small server functions written
  for Netlify (the ChatGPT one also stores its copy in Netlify's own
  storage), so they do not exist on Vercel and the ChatGPT card is hidden
  there. Recommended home: **Supabase Edge Functions**, with one token per
  user and the data read straight from that user's account. It then works
  from Vercel, Netlify and an App Store build alike. Needs the Supabase
  project first, then the custom GPT's action address changed to the new
  one. A Vercel function would also work but would be a second place to
  keep keys and would still need per-user tokens.
- Sign in with Apple (required once there is an iOS build with other
  sign-ins).
- Move the coach hub's member logs out of the coach's phone storage (§12
  "Known limits").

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

**v69 (Dec 18, 2026): accounts, gyms, sync, weekly health check.** See §12
and §13. With `cloud-config.js` empty the app behaves exactly like v68.

**v70 (Dec 18, 2026): renamed to BermoFit** in the header, welcome screen,
browser tab, home screen name, install and notification text, and export
file names. No behaviour change.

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

---

## 12. Accounts, gyms and sync (v69)

**Off by default.** `tracker/cloud-config.js` has an empty `url` and
`anonKey`. Empty = no Account card, no sign-in, no network calls, same
app as v68. Filling both in switches everything below on.

**What a person sees**
- Settings → Account, and "Sign in or create an account" on the first
  setup screen. Email + password. The email is the username.
- "Get a new password": type the email, get a 6 digit code, choose a new
  password. If no account uses that email the app says so, which is also
  how someone finds out which email they used. Signed in: "Set a new
  password" in the Account card.
- **No stored password hint, on purpose.** A hint has to be shown to
  anyone who types the email, so it gives a stranger a clue to someone
  else's health log. "Show password" plus an always-available reset do
  the same job. Do not add a hint field.
- A gym owner taps "Create a gym", then hands out a member code or a coach
  code (8 characters, 14 days). A coach can also make a personal code that
  gives an existing roster entry its history ("Give an existing member
  their history").
- Signing out on a shared tablet removes that person's log from the
  device once it is saved. Delete my account removes the login and the
  saved log.

**How it is stored**
- The state is split into small documents so two devices never overwrite
  each other's whole log. Personal: `day:<date>`, `meta:<key>`,
  `meta:plan/<week>` in `user_docs`. Gym: `member:<id>`, `workout:<id>`,
  `plan:<date>`, `mday:<member>|<date>` in `gym_docs`. Every document is
  wrapped `{ "v": ... }` and has a server `rev`.
- A push only overwrites when its `base_rev` matches. Otherwise the server
  copy comes back and is merged; a merge never drops a logged item.
- Kept on the device only, never uploaded: `coach` (it becomes gym
  documents instead), `gpt`, `ai` (her own API key), `exPhotos`, `ui`.
- Local storage key per user: `bermo.tracker.u.<uid>`. The signed-in user
  id is in `localStorage["bermo.cloud.uid"]`; sync bookkeeping is in
  `bermo.cloud.sync.<uid>`. Sign-in and sign-out reload the page.
- All database access goes through functions (`push_user_docs`,
  `pull_user_docs`, `push_gym_docs`, `pull_gym_docs`, `my_gyms`,
  `create_gym`, `create_invite`, `join_gym`, `make_claim_code`,
  `claim_member`, `set_gym_role`, `leave_gym`, `delete_my_account`). Row
  level security is on every table and signed-out visitors get nothing.

**Who can see what** (proved by `supabase/tests/rls.mjs`)
- A personal log (food, weight, health notes) is readable and writable by
  its owner only. **A coach or gym owner can never read it.** There is no
  policy that lets them, so do not add one without her say-so.
- Members read the gym's plan and workouts and their own class log.
  Coaches read and write the roster and every member's class log. Only
  owners change roles; the last owner cannot be removed.
- Wrong codes are rate limited (10 an hour per person).

**Safety nets** (proved by `supabase/tests/e2e.mjs`)
- A blank phone that has synced before takes the account's copy instead
  of uploading "nothing".
- A sync that would delete 3 or more documents and over 30% of the account
  restores instead, unless the user chose Reset all.
- First contact merges with the account winning field by field.
- One coach pressing "clear" cannot wipe the gym. Inside a real gym the
  "Load demo gym" and "Clear coach data" buttons are hidden.
- An old app version cannot overwrite newer data (schema check).

**Known limits (not fixed)**
- **The roster and every class log ARE stored in Supabase** (`gym_docs`).
  The limit is the second copy: the coach's phone also keeps the whole
  gym on the device so the hub works with no signal, and a browser allows
  about 5 MB. Roughly 19,000 member-days fit: about a year for 100 active
  members. Nothing is lost when it fills (the server has it), but saving
  on that phone starts to fail. Fix: keep the last few months on the
  device and load older logs from Supabase on demand. In an App Store
  build the app can keep its copy in the phone's own storage instead of
  the browser's, which removes the 5 MB ceiling, but the load-on-demand
  change is still the right fix for a big gym.
- One gym per person. A coach who works at two gyms needs two logins.
- A coach correcting a member's lift after it synced updates the member's
  log but does not take back a PR the first entry created.
- The ChatGPT link is one shared token and a Netlify function, and the
  brain dump is a Netlify function. Neither exists on Vercel, so the
  ChatGPT card is hidden there (`hideGpt` in `cloud-config.js`).
- No Sign in with Apple yet. No privacy policy or terms yet.
- Not proved here: Supabase's own email delivery and the real
  `supabase-js` library against a real project. `cloud.js` swaps the
  client for a stand-in that sends the same database calls to the real
  SQL. The first live sign-in is the test for the rest.

**Test seam:** `window.__bermoTestClient` replaces the Supabase client
(used only by `tracker/tests/cloud.js`).

**Hosting (Vercel).** `vercel.json` and `.vercelignore` at the repo root
make a Vercel deploy contain only `tracker/` (plus the favicon), with `/`
sent to `/tracker/`. The old website is never uploaded there. Deploy with
`vercel deploy --prod` from the repo root only after `vercel project ls`
shows the linked project is `bermo-tracker`. This is separate from
Netlify: the "never run `netlify deploy`" rule in §0b still stands.

---

## 13. Weekly health check

`node tracker/tests/health.mjs` runs every suite, opens every address in
`tracker/tests/health-live.json`, and (once accounts are on) checks that
Supabase answers and that a signed-out visitor can read and write
nothing. It writes `tracker/tests/health-report/last.txt` and `last.json`
(ignored by git) and exits 1 if anything failed. It changes nothing.

Two scheduled tasks in the Claude desktop app on her Mac use it
(`~/.claude/scheduled-tasks/`):

| Task | When | What |
|---|---|---|
| `fitness-app-weekly-check` | Sunday 6:00 pm | Runs the check. All green: stops, no email. Anything red twice in a row: emails the report to her, filed straight into her Gmail label for health reports (never her inbox). Fixes nothing. How it files the email is written in the task's own prompt on her Mac, not in this public repo. |
| `fitness-app-monday-fix` | Monday 8:30 am | Looks in that label for a "Fitness app check" failure email from the past 8 days. Also checks the date in `last.json`: if the Sunday check did not run, it runs it now, so a silent week is never mistaken for a healthy one. Fixes what failed inside the rules in this file, re-runs the check, pushes the work branch, and files a second email in the same label with "Fixed" and "Needs you". |

If you are a Claude reading this on a Monday because of a failure email:
read this whole file first, reproduce the failure with the command above,
and never fix by pushing to `main`, the deploy branch, Netlify, or by
changing Supabase settings. Those go under "Needs you".

Limits: both tasks only run while the Claude app is open and the Mac is
awake (a missed run starts at the next launch). Change how often by
editing the task's schedule in the app. When the app is on Vercel with
real members, add a Vercel cron that calls the live checks so it runs
with the Mac off.
