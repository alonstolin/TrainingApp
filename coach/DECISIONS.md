# Decisions

Dated. Newest first. Each entry says what changed, what data or evidence it
rested on, and where the detail lives. This is the memory of the program that
survives any chat.

## 2026-12-30 — A beginner running season replaces the 10K plan

**What:** the goal is now to run 5 km faster, not only to cover 10 km. Beside a
structured program the athlete runs a 12-week season (`src/program/running.js`,
engine in `src/core/running.js`): a skill run and a long run each week, an
optional easy third, and a 5K race in weeks 6 and 12. The stages are base,
hills, tempo, intervals, with light weeks in 4 and 10. The old 10K plan stays
in the original program.

- **Position** comes from the season's own runs. The long run moves the week on.
  10 days off step back one week, 21 days two; so do 21 and 42 days without a
  long run. It never goes back to a race already done.
  A race counts from 4.9 km by GPS; a shorter one is raced again.
- **Pain** of 3/10 or more the next morning repeats the week, easy running only,
  until a later run is answered with no.
  Warm-up weeks keep their walk breaks instead, also on the optional run.
- **A race waits** until a run of 5.5 km in the last 30 days: with its 1 km
  warm-up it is about 6 km, the 10% limit. While waiting, the long run is a
  distance that builds to 5.5 km inside that limit.
- **Load warnings:** the 30% weekly one stays quiet for a run that kept to its
  target, since light weeks make the next look like a jump. The 10% one gives
  such a run room for a quicker day (15%; 30% in week 1 and the walk weeks).
- **One of each run a week:** a long run done on another day fills that week's.
  A skill run is dropped the day after a long run, not moved.
- **Ladders:** 5 km time from races only, Legend at 27:30; and the weekly long
  run up to 10 km, credited only up to 110% of the 30-day longest. Attendance
  and extra kilometres earn nothing. They use the strength ranks' names and
  show beside the strength rank, not mixed into its average.

**Basis:** the athlete's decision, 2026-12-30. The order follows a 26-week
trial in untrained adults (PMC10794323), where raising intensity after a base
gained more fitness than staying easy. This reverses the earlier rule of no
faster running before the 10K and three months of steady running
(`research/running.md`), which was set for a goal of distance only. Higher
effort did go with more injuries in novices (Kluitenberg 2016), hence the small
doses. The minutes and rungs are planning, not something a study tested.

## 2026-12-30 — Strength ranks: what earns one

**What:** each weight lift in a structured program can have a goal, a weight
for a number of reps that the athlete picks. Eight ranks, Iron to Legend, run
from the first weight logged to that goal, on weights that can be loaded.

- **Only the weight lifted moves a rank.** Workouts done, runs and extra sets
  earn nothing. A rank never drops.
- A set counts once it has the goal's reps. The start is the first full week,
  because a light week is light on purpose, so there is no rank before it.
- A lift is one exercise on one machine, so two machines have two goals and
  two ranks. A barbell or dumbbell is one lift everywhere. An earlier program
  counts too, since strength carries over. That is for ranks only: which
  weight is filled in still follows the rule of 2026-12-26.
- The rank on Today is the average of the lifts that have one.
- The **ghost** is the last full week on the same line and machine. Heavier
  inside the rep range beats it, or more reps at that weight. One set in range
  at the heavier weight is enough. A set short of the range sets no weight, and
  sets beyond the plan change nothing. A light week
  has no ghost, so nothing pushes the athlete to go hard in it.

No prescription changed.

**Basis:** the athlete's decision, 2026-12-30: ranks are for feats of strength,
towards a weight chosen per exercise.

## 2026-12-26 — Ready-made programs replace the custom one

**What:** the athlete no longer follows the custom program (v3). They choose
one of four bought 12-week programs, each with its own log. The 10K plan
carries on beside them on Tuesday and Saturday. The custom program's sessions
stay as a read-only log.

- **Progression** follows the programs' own rule: every set at the top of the
  range, add weight; if that drops below the range, return to the old weight
  and reach two reps past the top first. The v3 reference engine does not
  apply to them.
- **What a weight may be compared with:** the same line of the same log, and
  for cables, machines and Smith bars the same physical machine. Anything
  else is shown for reference and never filled in.
- **Position** follows completed and skipped workouts, not the calendar, as
  before. A program's own light weeks come with it and are not tied to the
  running down-weeks.
- **The review's lifting rules** (stall, volume, deload, core) stop firing
  while a structured program is followed; the running rules stay.

**Basis:** the athlete's decision, 2026-12-26. The programs' content is not in
this public repository.

## 2026-12-26 — The research team is retired

**What:** the strength, hypertrophy and concurrent-training agents and the
`program-reviewer` are deleted. A program change now needs the athlete's
approval and an entry here, not a reviewer pass. `running-coach` and
`physique-analyst` stay, because the 10K plan and the physique audits do. No
prescription changed.

**Basis:** the athlete is replacing the custom program with ready-made
structured programs, so there is no program design left for that team to argue
with. Their reports stay in `research/`, because v3's numbers cite them.

## 2026-10-03 — Goal headlines: how the estimated 1RM is read

**What:** Progress now opens on the two goals (issue #7). The order is the
three goal-lift cards and the 10K, then Attendance, then everything that was
already there, under Details.

- The **estimated 1RM** comes from **probe sets only**, through the engine's
  own e1RM formula. Back-offs and volume days never count. It is kept apart
  from the block reference, which only rises, so it can fall and a bad month
  shows.
- Each **block's best probe** is that block's point, and the all-time best is
  ringed. A probe's block is the one its session recorded. Because the engine
  can issue the same number twice, a new block starts whenever that number
  changes or a deload ends. That covers the entry deload and the first block
  (both "1"), and a lift-count fallback that renumbers.
- The **weighted pull-up** is computed on system mass and shown as **belt load
  at one current bodyweight**: the bodyweight in Settings, else the latest one
  logged. Every point uses the same bodyweight, so a bodyweight change cannot
  pass for a strength change.
- The **10K card** shows the longest completed run in the last 28 days, today
  included, against the goal distance, and the date from the goal-date
  projection. It reads as done only once the plan's goal week is banked. A
  single 10 km easy run does not count.
- Accepted, not fixed: until RPE is logged on probes, a probe without RPE is
  read as taken to failure, so estimates read low. The card says so in one
  line.

## 2026-10-03 — Attendance on Progress: what a block is

**What:** Progress gains an Attendance section (issue #6) that reads the same
ledger as the review report, `attendanceLedger` then `shortfallByMuscle`, with
no second calculation. It shows sessions per week, then the skip ledger, then
shortfall by muscle for the current block beside the previous one.

- A **block** is a run of ledger weeks ending in its deload. A new block starts
  with the first week that is not a deload after one that was. A repeated
  deload week (a down-week's long run skipped, or a break taken in a deload)
  therefore stays in its block rather than becoming a one-week block of its
  own. The v3 entry deload is a block by itself. The weeks' roles are the
  ledger's. On the lift-count clock a deload can straddle two calendar weeks,
  and the split is then only as exact as the ledger's per-week role.
- The ledger runs from the v3 marker, as the report's does, so the two agree
  on which weeks are partial.
- Sessions per week and the skip ledger cover the same two blocks as the
  shortfall, so the section reads as one comparison. The whole history since
  v3 is the review report's.

## 2026-10-03 — Sets per muscle on Today: when a muscle reads as short

**What:** Today shows the current week's direct sets per muscle, done plus
still ahead, against the program's band (`weekPicture` in `core/attendance.js`,
issue #5). The rules:

- **Still ahead** is read off the calendar projection, which follows the cursor,
  not the weekday layout. A missed day therefore shows up as a day dropping out
  of the week, and Today and the Calendar cannot disagree about it.
- A muscle is **short** only when done plus still ahead is below the band's low
  edge. Being early in the week flags nothing.
- In a **deload** the band is scaled by the deload's own set multiplier,
  **rounding outward**: the low edge down and the high edge up. The deload
  rounds each block's halved sets to the nearest whole set, so it lands at or
  a little over half the template, and a band rounded inward would call a
  correctly run deload short. Side delts 8–10 become 4–5; back 7–13 becomes 3–7.
- The week's role is the one its sessions recorded, as in the shortfall ledger,
  so a deload week is not re-judged as a probe week once the cursor moves past
  it mid-week.

The count is **direct sets**. The "Hard sets this week" panel left Progress,
because it never checked effort.

## 2026-10-03 — How a week is judged for shortfall

**What:** the shortfall ledger (`core/attendance.js`, issue #3) judges every week
since v3 against the program, and the review report gains a "Shortfall since v3"
section built on it. The Progress tab will read the same function. The rules:

- A week counts against the **template week of the program version in force
  that week**: the version its sessions recorded (the latest, if it changed
  mid-week). A week with no sessions takes the version in force at the end of
  the week before, or the current program if there is none.
- The template is resolved **under that week's role**, through the same
  resolver the app prescribes with, so a **deload** week is measured against
  the deload's halved sets and shows no phantom shortfall. The role is the one
  the week's sessions recorded; a week without any takes the role the engine
  would have served on its Monday.
- **Bonus-day** sets count as performed and can pay a shortfall back. The bonus
  day never counts toward the session target.
- A **skipped session** costs its day's direct sets: shortfall is owed for every
  day the week settled, completed or skipped. A **missed day** costs no muscle,
  because the cursor still owes it. It shows only as a lower session count. So
  per muscle the ledger carries `template` (the whole template week), `owed`
  (the settled part of it) and `performed`. Shortfall is owed minus performed.
- A week only partly inside the period is **partial**. That covers the v3 entry
  week, since v3 began on a Sunday, and the current week. Days outside the
  period are neither done nor missed. A partial week's attendance is judged on
  the days settled so far. Otherwise a set dropped this week would read as a
  schedule problem.
- Each muscle's shortfall is split by whether the week that produced it had
  **complete attendance** (every template day done, nothing skipped or missed).
  Short with full attendance is the only case that argues for more volume.
  Short in weeks with skips or misses is a schedule problem.

**Basis:** the design discussion in issue #1. A per-muscle count alone cannot
tell a muscle the program under-doses from one whose day was skipped, and the
two call for opposite responses. The partial-week rule came from running the
ledger on the 2026-10-01 backup. Without it, the entry week charged two v2
sessions against the v3 template.

**Note:** the issue named the Upper Pull swap (v3 → v4) as the fixture for
"an earlier version counts against its own template". That swap moves no direct
set, because the lat pulldown and the straight-arm pulldown both credit back,
and versions 3 and 4 resolve to the same file. The test pins the version
recorded per week on that fixture. A separate test uses a hypothetical earlier
version, one set different, to show the version's own template is the one
charged.

**Known limit:** the ledger is only as faithful to old weeks as the program
registry. Versions 3, 4 and 5 all map to `program.v3.js`. An in-place edit that
changes a day's set counts would therefore re-judge every past week under those
versions, which is what "editing the program doesn't rewrite my past shortfall"
(#1) asks to avoid. No edit so far has changed a direct-set count. A future one
that does should split the file, or the ledger should move to each session's
frozen `prescriptionSnapshot` for the days it settled.

## 2026-10-03 — Volume targets move into the program (program v5)

**What:** the weekly direct-set band per muscle (SYNTHESIS §2.1) is now program
content, `volumeTargets` in `program.v3.js`, read through `targetBand()` in
`core/stats.js`. The Progress sets panel and the review report's volume section
both read it there; each used to keep its own hand-copied table. Program version
bumped 4 → 5. **No band and no prescription changed** — the review report on the
2026-10-01 backup is identical apart from the version in its header.

**Basis:** issue #2, the prefactor for the shortfall ledger (#3) and Today's sets
per muscle. Three readers of one target need one source. Being program content,
a band can only change with a version bump. That alone does not stop a band edit
re-judging old weeks: versions 3–5 all map to `program.v3.js`, and both readers
judge against the current program. A band change that must leave old weeks
alone has to split the file, as any shape change does.

## 2026-09-30 — The block reference is monotone (R1)

**What:** a test-week probe now seeds the next block's reference **only if it
exceeds the current one**. Otherwise the reference, its source, its date and the
stall counter are all left untouched and the seed is discarded. Three lines in
`blockReference()`, plus the direction written into SYNTHESIS §1.1, which had
been silent on it.

**Basis:** `research/REVIEW-reference-seeding.md` (program-reviewer, Opus), rated
MAJOR. Verified here by running it:

- The probe is prefilled at `round(reference / 1.1333)`, and that rounding goes
  down about half the time — so a test performed at **exactly** the prescribed
  load, reps and RPE seeded a lower reference (ref 100 → prefills 87.5 → seeds
  99.17). Being penalised for doing what the app asked is what proves the
  behaviour was unintended rather than a judgement call.
- The signal is inside the noise: 1 RPE ≈ 1 rep ≈ 2.9% of e1RM at 3 reps,
  against ~1% rating error (Helms 2017) and 1.25–3.33% CV for a proper 1RM in
  trained men. The observed drop was 2.8%, from one set taken at peak block
  fatigue and applied after the deload that resolves it.
- It blinded both regression detectors — §5.3(a) measures the probe against the
  reference, and the unconditional `stalls = 0` hid the stall it should count.
- Asymmetric loss decides it: a reference 3% high costs one visibly
  under-performed set; 3% low costs an undetectable sub-threshold block, which
  is the v2 failure v3 exists to fix.

**Applies retroactively.** The reference is derived from the log on every read,
never stored, so any past test week that pulled it down is undone the moment the
fix ships.

**Known gap, accepted:** R1 removes the engine's only downward path. §1.4's
"reset the reference 5% and rebuild" is prose the review tool prints, not code,
and the reviewer's R2 ("deload first, then confirm") depends on §5.3's reactive
trigger, which is not built. Until it is, genuine detraining should **prompt**
via the review flags rather than silently move loads.

## 2026-09-30 — Upper Pull: lat pulldown → straight-arm cable pullover (program v4)

**What:** Day C's third exercise changes from the lat pulldown to a straight-arm
cable pullover. Same prescription — 3 × 10–12 @ RPE ≤ 9, 120 s rest — only the
exercise changes. Program version bumped 3 → 4.

**Basis:** `research/pull-day-vertical-redundancy.md` (hypertrophy-coach). The
athlete noticed the day carried two vertical pulls. Several small EMG studies
converge that pull-ups and pulldowns produce essentially equivalent lat
activation — the pull-up adds elbow-flexor and trunk load, not more lat stimulus
— and Baz-Valle 2019 (trained, volume-matched) found exercise variation itself
adds nothing over a fixed selection. **No trial in any population** compares
pull-up-only against pull-up + pulldown for lat growth, so this is second-order;
the specialist said so rather than manufacturing a distinction, and rated its
confidence low-moderate on *which* fix.

The one thing that was not a toss-up: a **bent-arm** dumbbell or barbell
pullover is not a lat exercise (three independent EMG studies — it is pec- and
triceps-long-head dominant). Only the straight-arm cable version is, which is
why the exercise is named and cued the way it is.

**Effect:** back direct sets are unchanged at 12/week (it was the other option,
dropping the slot, that would have cut them). A biceps credit the day does not
need is dropped — five direct biceps sets follow it in the same session — and a
modest triceps-long-head contribution is gained, which is not counted in
`trains` because that field drives fatigue scheduling, not volume.

**Process note:** the Opus `program-reviewer` was **skipped by agreement** for
this one. `coach/README.md` says program changes go through it; this was a
like-for-like accessory substitution the specialist had already rated
second-order, with the one real hazard (bent-arm vs straight-arm) identified and
handled. Recorded here so the deviation is visible rather than assumed.

## 2026-09-30 — Physique assessment: agent and capture protocol

**What:** a sixth project agent, `physique-analyst`, plus a weekly capture
protocol (`coach/PHYSIQUE.md`) and `tools/physique.mjs`. It answers two
questions — what is lagging, what is asymmetrical — and briefs the specialists.
It changes nothing on its own.

**Decisions made while designing it:**
- **No in-app photo analysis.** The app has no server and the repo is public, so
  there is nowhere to put an API key. Capture happens on the phone's camera;
  analysis happens here, in the same loop as `/review`.
- **No computer-vision model.** Visual read of frames with a stated confidence.
  A silhouette measures width, and width is posture-confounded, so a model would
  buy precision without buying validity.
- **Per-side set logging declined.** This is the constraint that matters: arm
  and calf asymmetry has a tape number behind it, and torso/lat asymmetry has
  the frames alone. The agent is required to say so in every such finding.
- **Criteria before conclusions.** The agent's first job is research —
  `research/physique-metrics.md` — establishing by what metric a muscle counts
  as lagging and whether a validated asymmetry protocol exists at all (leads:
  photogrammetric postural assessment, the Limb Symmetry Index, ISAK girth
  measurement). Criteria invented by the lead would be exactly the unmeasured
  expert opinion this project already threw out once, when the RP volume
  landmarks turned out to cite nothing.

**Also:** `tools/review.mjs` now reports direct sets per muscle per week against
the §2.1 bands — the log half of "what is lagging", which it previously did not
compute.

## 2026-09-20 — Program v3 adopted

**What:** Replaced v2 with v3 as specified in `research/SYNTHESIS.md`
(revision 2, after `research/REVIEW.md`). Heavy days invert to a probe plus
back-offs at 80% of a block reference; volume days 3×6–8; accessories flat at
~8–10 direct sets with the last set to failure; legs to maintenance with a
split squat; 4-week blocks aligned to the running down-weeks during the 10K
build; run ladder from 5.5 km in ≤ 9% steps; spike rail at 10%; loaded core at
the end of Lower and Push; day D renamed "Shoulders & Triceps".

**Basis:** Five-agent research pass (four Sonnet specialists, one Opus
reviewer). The reviewer found a blocker in the lead's own synthesis — a
back-off band whose corner was past failure — which set the 80% figure.
The athlete brief is `research/BRIEF.md`.

**Open questions the data will answer** (review after one block):
- Tuesday easy run the day after legs: keep, or move to Thursday? Decided by
  logged CR10 and talk test on Tuesday vs Thursday runs (§4.3).
- Core placement: at the end of Lower and Push. Under 75% adherence means the
  placement is wrong again (§5.4).
- Whether the reference-anchored back-offs progress at ~one increment per block
  per lift (§1.4: one per block is success; two blocks without is a stall).

## 2026-09-20 — Features around the program

Gyms and stations (stack history per gym, per station; standing swaps),
exercise alternatives, routes on a real map with live position, and this
review pipeline. None change the program; all change what the review can see.
