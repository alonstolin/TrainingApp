# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A single-user offline iPhone PWA. The athlete follows one of several imported 12-week structured programs, each with its own log, beside a 10K running plan, and logs every set and run. The original strength + hypertrophy program it was built around stays in the code as a readable log and as the home of the running plan. Vanilla JS ES modules, **no build step, no bundler, and no runtime dependencies except one**: Leaflet 1.9.4, vendored and pinned in `vendor/leaflet/` and loaded lazily by `src/ui/map.js` only on screens that show a map. Do not add another. Deployed to GitHub Pages at `https://alonstolin.github.io/TrainingApp/` from `main`. The repo is public.

README.md carries the program design, the research behind it, and the rationale for the non-obvious engineering decisions. Read it before changing the program or the scheduler.

## Commands

```bash
npm test                                   # unit tests (node --test, no browser)
node --test tests/unit/schedule.test.mjs   # one unit file
node --test --test-name-pattern="deload" "tests/unit/**/*.test.mjs"   # tests matching a name
npm run test:e2e                           # Playwright, WebKit + iPhone 14 emulation; starts its own server
npx playwright test tests/e2e/sheet.spec.js            # one e2e file
npx playwright test -g "swiping"                       # e2e tests matching a name
npm run serve                              # http://localhost:4173/TrainingApp/ — same subpath as Pages
npm run build:sw                           # regenerate sw.js precache list + version stamp
npm run check:sw                           # fail if that list is stale (CI runs this)
npm run verify                             # check:sw + unit
npm run verify:live                        # smoke-test the DEPLOYED site in an iPhone browser
npm run shots                              # seed 6 weeks of data, screenshot every screen (SHOT_DIR=… to redirect)
npm run review -- coach/data/backups/x.json   # coaching report from a backup → coach/reports/ (or /review)
```

**Run `npm run build:sw` before every commit that adds, removes or edits a served file.** The service worker precaches from a generated list; a file missing from it makes the app boot to a blank screen offline. `check:sw` catches drift and CI fails on it. `npm run deploy` does build:sw + commit + push.

After deploying, run `npm run verify:live`. It catches the failures that only exist in production: the `/TrainingApp/` subpath, real HTTPS, GitHub Pages cache headers, service-worker scope, and a full log-a-set-and-reload round trip. Pages takes ~30–60s to publish; poll `sw.js` for the new version string before running it.

## Architecture

### `src/core/` is strictly DOM-free

Everything hard lives here — schedule, prescription, progression, stats, calendar projection, GPS maths, update policy — and is unit-tested in Node with no browser. Keep it that way: no `document`, no `window`, no imports from `src/ui/` or `src/data/`. If logic needs testing and touches the DOM, extract the decision into core (see `core/updates.js` for the pattern).

### The program is static, versioned content

`src/program/program.v3.js` is the current program and is never written at runtime; `program.v1.js` carries `version: 2` and stays as the record old sessions ran under (`PROGRAMS` in `program/index.js`). A file is split off only when the SHAPE changes; a content edit bumps the number in place and maps both at the same file — program.v3.js currently carries `version: 5`. **Bumping is load-bearing, not bookkeeping:** `sessionIntegrity` only checks logged entries against a day's block list when the session's version equals the program's, so editing a day without bumping flags every past session of that day as a mismatch. Every logged session freezes its own `prescriptionSnapshot` plus the program version it ran under, so the program can be edited freely without rewriting what past sessions said to do. **Bump `version` on any edit.** Exercises are referenced by permanent `id` slug — never rename or delete one; set `retired: true`. The spec the program implements is `research/SYNTHESIS.md`; get the athlete's approval before changing what the program prescribes.

### Structured programs (`core/plans.js`)

What the athlete follows now. The v3 engine below serves only the original program and the 10K plan.

- **The programs are bought material and this repo is public.** Their content is one private JSON file (the *pack*) imported on the phone into the `packs` store. Never commit it, the PDFs, text copied from them or a gym photo; tests and screenshots use the invented `tests/fixtures/mini-pack.mjs`. `training programs/` and `*programs.json` are gitignored.
- **A log is one time through a program** (`meta.programLogs`, `meta.activeLogId`). `activeLogId: null` means the original program. Sessions carry `programRef.logId`; `planCursor()` derives the position from them, never stored.
- **The two worlds must not count each other.** Anything about the original program or running reads `store.baseState()`, which drops program sessions; `deriveCursors` ignores them too.
- **History is scoped by log + slot + machine.** A *slot* is one line of a workout, because a program may list an exercise twice in a day. `sameLoad()` is the only judge of whether two weights compare: for cable, machine and Smith exercises it needs the same `machineId`. Any other number is shown as a labelled hint and is **never prefilled**.
- **Machines** (`machines` store) belong to one gym and carry a photo as a JPEG data URL, about 100 KB. They travel in the backup.
- **Effort is stored as RPE** (`10 − RIR`) and shown as RIR in program sessions.

### v3 engine invariants

- **Heavy days are `probe_backoff`**: the probe is a measurement, the three back-offs at 80% of a block-reference e1RM are the dose. `blockReference()` in `core/progression.js` folds the heavy-day history (rows carry `role` and `isDeload`); the reference only moves on evidence, and a back-off raise is anchored on the load actually lifted so the bar moves by exactly one step after rounding. **The reference is monotone** — every clause raises it or leaves it alone, including the test-week seed, which applies only if it beats the current value. There is deliberately no downward path in the engine: regression surfaces as failed back-offs and a stall flag in the review, not as a quietly lowered target. `tests/unit/reference.test.mjs` pins every rule, and `prescribe.test.mjs` asserts every generated back-off's implied RPE lies in [6.5, 8.5] — the reviewer's blocker. Pull-ups compute everything on system mass (`loadFromReference` hands back the belt load).
- **Week modifiers are keyed by role** (`probe` | `test` | `deload`), not week number. `mesoState()` in `core/schedule.js` derives the role: during the 10K build the lifting week is the run week as of Monday, deloads land on the running down-weeks, and a 14-day gap in long runs falls back to the lift count. The calendar's forward simulation calls the same function, so Today and Calendar cannot disagree. `meta.v3StartedAt` is the one-time entry marker written by `store.init`.
- **Core is attached at resolution** to the days in `program.core.attachTo` as entries with `group: 'core'`; `coreCompleted` counts any completed session with logged core work (`hasCoreWork`). The lift logger is metric-aware per entry (`weight_reps` | `reps` | `time` | `weight_time`); there is no separate core logger.
- **`resolveBlock()`** resolves one block and is what `store.reresolveEntry` uses for substitutions and station changes — keep it the only place a block becomes planned sets.
- **`sessionIntegrity()`** (`core/schema.js`) is read-only and strict only against the program version the session ran under.
- **Custom exercises** are the athlete's own, stored in `meta.customExercises` and installed into a module registry at boot (`setCustomExercises`, exactly like `setIncrementOverrides`) so `getExercise` resolves them and the prescription layer stays pure. Ids are namespaced `custom:` — the permanent-id rule applies to them too, so rename freely, never re-key. `allExercises()` is what pickers offer; `EXERCISES` alone misses them.
- **Gym scoping** lives in `makeHistoryLookup`: for `gymSpecific` exercises (cable/machine/smith) the lookup runs exact station → same gym → anywhere and labels the hit `scope`. Sessions carry `gymId`, entries carry `station` and `swappedFrom`; `meta.substitutions[gymId]` are standing swaps applied in `resolveLiftSession`. Never chart two gyms on one line (the exercise screen filters per gym). **With no gyms configured the station tag scopes on its own** — machine tagging must never be gated behind gym setup, which is what it was.

### The schedule is cursor-driven, not calendar-driven

`deriveCursors()` in `core/schedule.js` derives your position from the session log on every read — nothing is stored. The lift cursor advances when a session is completed or skipped; the mesocycle week advances only on completions, so skipping cannot fake a deload. Missing a day never loses a session; the Today screen offers the next thing owed. Future dates in the Calendar tab are therefore **projections**, flagged `projected` so the UI never renders a forecast as fact.

### Progression lookups are scoped by `dayKey` and skip deloads

`makeHistoryLookup()` filters history by the day the exercise was performed on, because every main lift appears twice a week under different schemes (heavy probe vs volume). Without that scope the heavy day reads the volume day's sets, finds no probe, and silently restarts from zero. Deloads are also excluded from the progression basis or every block would restart from the deload's lighter loads. **Moving an exercise between days orphans its history** — set `historyAliasDayKey` on the block (see `split.test.mjs`).

### Adjacent lift days share no primary muscle

`liftCycle` is ordered so that no two consecutive days — including the wrap-around, which is only 24h under the template — share a hard-trained muscle. `tests/unit/split.test.mjs` asserts this with a narrow allowlist. Reordering the cycle or moving exercises must keep that test green. `overlapWarning()` guards the runtime case where falling behind compresses two days together.

### Storage

IndexedDB, one record per session, all loaded into memory at boot (`src/data/store.js`). Every UI read is a synchronous lookup. Writes are debounced but serialised through a single chain so `await flush()` waits for everything in flight — `pagehide` is the only unload event iOS reliably fires, and it tears the page down immediately after. Backup is JSON export/import; there is no server and no account.

### Layout invariants

Three bugs here were all "the CSS said something that was not true", so the app measures instead of guessing:

- **`[hidden]` needs the `!important` reset in base.css.** It is a UA rule; any author `display` beats it, and three elements in this app are toggled by the attribute AND styled `display: flex`/`grid`. Without the reset they render as empty furniture.
- **`--bottom-chrome` / `--actionbar-h`** are written by `ui/chrome.js` from the real heights of the tab bar, rest bar and action bar. Anything reserving room at the bottom reads those, never a constant; the rest bar stacks on `--actionbar-h`. `revealBelowChrome()` nudges the set editor back into view when the rest bar appears over it. `tests/e2e/layout.spec.js` asserts the whole editor clears the chrome.
- **`.stack`/`.stack-lg` use `minmax(0, 1fr)` tracks.** An `auto` grid track is sized to the widest child's min-content, and `.truncate` (nowrap) reports its whole string — one long subtitle once stretched the Today column to 576px on a 390px screen.

### The coaching loop

`coach/` is the review side of the app: `tools/review.mjs` turns a backup JSON into a Markdown report by running the same `src/core/` modules the app runs and applying the synthesis's rules; `coach/DECISIONS.md` (committed) is the dated log of program decisions; `coach/data/` and `coach/reports/` are gitignored because the repo is public. **`coach/DECISIONS.md` and `docs/adr/` (see `docs/agents/domain.md`) are scoped by subject, not by which tool touched the file:** a decision about what the program prescribes or how a session is validated — a new exercise, a changed scheme, a progression rule, a version bump's rationale — goes in `coach/DECISIONS.md`, even if the change was made editing code. A decision about the app's own architecture — storage schema, service-worker strategy, a UI convention — goes in `docs/adr/`, even if a research agent's findings motivated it. The `/review` skill (`.claude/skills/review/SKILL.md`) drives it. A program change found in review needs the athlete's approval before `src/program/` changes, and a dated entry in `DECISIONS.md`. `tools/physique.mjs` + `coach/PHYSIQUE.md` + the `physique-analyst` agent are the parallel loop for "what is lagging, what is asymmetrical"; no physique photo touches the app or the repo. `tests/unit/review.test.mjs` simulates six weeks of v3 and checks the report end to end. Two rules there are easy to get subtly wrong and have named tests: a probe is judged against the reference it was lifted AGAINST (comparing it to the reference after its own back-offs raised it made every good session look like a 3% shortfall), and a stall is counted in complete blocks (the `stalls` counter resets on the deload after a test week, so "two blocks without an increment" is unreachable through it).

### Attendance is one calculation

`core/attendance.js` is the only place a week is judged against the template week: `attendanceLedger` (per week, under the version and role in force), `shortfallByMuscle`, `blockShortfall` (Progress's current vs previous block) and `weekPicture` (Today's sets per muscle, "ahead" read off `buildCalendar`). Today, Progress and `tools/review.mjs` all read it; never recompute a count beside it. The rules are in `coach/DECISIONS.md` (2026-10-03).

### Maps and routes

`src/ui/map.js` owns Leaflet: `loadLeaflet()` injects the vendored script once; `createMap(container)` returns the three layers the app draws (route dashed, track solid, position dot). Map containers are usually created before they are attached, so the wrapper watches the container with a ResizeObserver and replays a deferred `fit` — do not call Leaflet directly from a screen. Tiles come from one key-free host (OpenStreetMap) and are the only cross-origin requests the app makes; `sw.js` caches them in `training-tiles-v1` (cache-first, FIFO-trimmed, kept across app updates). Route maths is DOM-free in `core/routes.js`; routes live in their own IndexedDB store (`DB_VERSION 2`) and in the backup envelope. In e2e, abort the tile hosts with `page.route` and drive the planner through `window.__planner` — emulated touch never reaches Leaflet's handlers.

### Service worker and updates

Cache-first, precache-everything, `updateViaCache: 'none'` (GitHub Pages serves `sw.js` with `max-age=600`). `registerSW()` in `src/main.js` must check `reg.waiting` at startup, not just listen for `updatefound` — a worker that already installed never re-fires that event, and relying on it stranded the app on an old build once. Updates apply themselves at launch and only prompt mid-workout (`core/updates.js`).

### UI conventions

- Input is steppers and chips; the keyboard never opens by default. **Never snap typed input to the stepper grid** — that turned an entered 6.25 into 7.5. `+`/`−` move by the step from wherever the value is.
- Bottom sheets (`src/ui/sheet.js`) dismiss by swipe, backdrop tap or Escape. Sheets live in `#sheet-host` outside `#app`, so any handler that navigates **must close the sheet first** or its backdrop swallows every subsequent tap.
- Screens export `mount(root, params)` and return `{ unmount }`; register teardown via `ctx.onTeardown` for anything the router can't see (GPS watches, wake locks).
- Charts never use a dual y-axis, and never plot two different kinds of thing on one line — heavy and volume lift exposures, easy and long runs, are separate series.
- Sheets do not nest: opening a sheet clears `#sheet-host`. A stepper inside a sheet must pass `allowKeypad: false` or its keypad replaces the sheet it sits in.

### Testing notes

- Under WebKit touch emulation `page.mouse` produces **no events**; drag gestures in e2e tests dispatch real `PointerEvent`s (see `sheet.spec.js`).
- GPS tests stub `navigator.geolocation.watchPosition` via `addInitScript`. Fix timestamps must advance at a plausible pace — `core/geo.js` rejects implausible speeds, so emitting 9m-apart fixes 20ms apart looks like teleporting and every point is (correctly) dropped.
- `tests/unit/geo-accuracy.test.mjs` simulates runs with **autocorrelated** GPS error and asserts recorded distance against a known truth. White noise would overstate the problem and flatter any filter; a 400m track is included because over-smoothing shows up there as under-reporting.
- `tests/fixtures/mini-pack.mjs` is the invented programs file; `programs.spec.js` runs the whole flow on it.
- `tests/unit/_fixtures.mjs` has session/set builders and the loaded program (`program` is v3, `v2` the legacy file).
- **Never assume today's hero button starts a lift** — the Today screen serves the real weekday, so it is a run at weekends and nothing on Thursdays. Use `startLift`/`startVia` from `tests/e2e/_helpers.js`, and `fixDay` when a spec genuinely needs a given weekday.
- e2e specs that start a pull-up day must accept the bodyweight sheet first (`acceptBodyweight` in `_helpers.js`). Seeding lifts programmatically goes through `store.cursors()` for the role and `resolveSession` with `{ role, coreCompleted, historyFor, bodyweightKg }` — see `deload.spec.js`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`alonstolin/TrainingApp`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
