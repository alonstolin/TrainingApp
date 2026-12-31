---
paths:
  - "src/core/**"
  - "src/program/**"
  - "src/data/store.js"
---
# Programs, schedule and progression

## Two kinds of program

- Structured programs (`core/plans.js`) are what the athlete follows. Their content is a private JSON file imported on the phone, never in the repo. The original program and the old 10K plan run on the older engine in `src/program/` and the rest of `core/`.
- The two must not count each other. Anything about the original program or running reads `store.baseState()`, which leaves program sessions out.
- The running season (`program/running.js`, `core/running.js`) replaces the 10K plan beside a structured program. Running screens read `store.runProgram()` and `store.runCursor()`, never `CURRENT_PROGRAM.runPlan`. A run belongs to a season by `programRef.runSeason`, and neither plan counts the other's runs.
- A log is one time through a program. `meta.activeLogId: null` means the original program. The position in a program (`planCursor()`) and in the schedule (`deriveCursors()`) is worked out from the sessions on every read; never store it.
- Program history is scoped by log, slot and machine. A slot is one line of a workout, because a program may list an exercise twice in a day. `sameLoad()` alone decides whether two weights compare; any other number is a labelled hint and is never prefilled.
- Ranks and ghosts (`core/ranks.js`) are worked out from the logged sets on every read. Only the goal is stored, in `meta.strengthGoals`. The running ranks (`core/running.js`) are worked out from the logged runs and never count toward the strength rank.
- Effort is stored as RPE and shown as RIR (`10 − RPE`) in program sessions.

## Editing the original program

- Bump `version` on any edit to a program file. Logged sessions are checked against the day's exercises only when the versions match, so an edit without a bump flags every past session of that day.
- Start a new program file only when its shape changes. `program.v1.js` holds version 2; keep it, because old sessions are read through it.
- Exercise ids are permanent, custom ones (`custom:…`) included. Never rename or delete one; set `retired: true`.
- Pickers offer `allExercises()`; `EXERCISES` alone misses the custom ones.
- Moving an exercise to another day orphans its history: set `historyAliasDayKey` on the block.
- No two consecutive days in `liftCycle`, the wrap-around included, share a hard-trained muscle.

## The engine

- `research/SYNTHESIS.md` is the spec.
- `blockReference()` only ever raises the reference. A bad spell shows as failed back-offs and a stall flag, never as a quietly lowered target.
- Week modifiers go by role (`probe`, `test`, `deload`) from `mesoState()`, not by week number. The calendar's projection calls the same function, so Today and Calendar agree.
- The mesocycle week advances only on completed sessions, so skipping cannot reach a deload. Future calendar dates are projections and are shown as such.
- Progression history is scoped by `dayKey` and leaves deloads out. Without the first, a heavy day reads the volume day and restarts from zero; without the second, every block restarts from the deload.
- For cable, machine and Smith exercises, history looks at the same station, then the same gym, then anywhere, and labels which. Station tags work with no gym set up.
- `resolveBlock()` is the only place a block becomes planned sets.
- `core/attendance.js` is the only place a week is judged. Today, Progress and the review read it; don't count beside it.
