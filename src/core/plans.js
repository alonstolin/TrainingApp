/**
 * Structured programs: the engine for the imported 12-week programs. DOM-free, pure.
 *
 * The CONTENT of those programs is bought material and this repository is
 * public, so none of it is in here. It arrives as one private JSON file (the
 * "pack") that is loaded into the app on the phone; this module validates it
 * and turns (program, week, workout, history) into a session.
 *
 * Vocabulary:
 *   pack     — the imported file: exercises plus programs
 *   program  — 12 weeks of the same few workouts
 *   workout  — one training day ("Upper"); the same every week except for what
 *              each slot's `weeks` array says
 *   slot     — one LINE of a workout. The unit of history: a program may list
 *              the same exercise twice in one day (heavy, then a set of 20) and
 *              those two must never read each other's numbers
 *   log      — one time through a program. Starting a program again is a new
 *              log, so each has its own history, charts and week count
 *   machine  — one physical machine in one gym. The other half of the unit of
 *              history: 40 on one stack is not 40 on another
 */

import { getExercise, isCustomId, EXERCISES } from '../program/exercises.js';
import { addDays, dayOfWeek } from './dates.js';
import { roundToIncrement } from './progression.js';

export const PACK_FORMAT = 'trainingapp-programs';

/** How far past the top of the range to go when the next weight up is too heavy. */
export const RANGE_EXTENSION = 2;

const isStr = (v) => typeof v === 'string' && v.length > 0;

// ---------------------------------------------------------------------------
// The pack
// ---------------------------------------------------------------------------

/** @returns {{ok:boolean, errors:string[], pack?:object}} */
export function validatePack(raw) {
  let pack = raw;
  if (typeof raw === 'string') {
    try {
      pack = JSON.parse(raw);
    } catch {
      return { ok: false, errors: ['That file is not a programs file.'] };
    }
  }
  if (!pack || pack.format !== PACK_FORMAT) return { ok: false, errors: ['That file is not a programs file.'] };
  const errors = [];
  const exercises = pack.exercises && typeof pack.exercises === 'object' ? pack.exercises : {};
  for (const [id, ex] of Object.entries(exercises)) {
    if (!isStr(ex?.name)) errors.push(`exercise ${id} has no name`);
    // It becomes a link in the app, so nothing but a web address gets through.
    if (ex?.video != null && !/^https:\/\//.test(ex.video)) errors.push(`exercise ${id}: the video is not a web link`);
  }
  if (!Array.isArray(pack.programs) || !pack.programs.length) errors.push('The file has no programs in it.');
  const programIds = new Set();
  for (const p of Array.isArray(pack.programs) ? pack.programs : []) {
    const at = p?.name ?? p?.id ?? 'program';
    if (programIds.has(p?.id)) errors.push(`${at}: listed twice`);
    programIds.add(p?.id);
    if (!isStr(p?.id) || !isStr(p?.name) || !Number.isInteger(p?.weeks) || p.weeks < 1 || !Array.isArray(p?.workouts) || !p.workouts.length) {
      errors.push(`${at}: incomplete`);
      continue;
    }
    const keys = new Set();
    const workoutKeys = new Set();
    for (const w of p.workouts) {
      if (!isStr(w?.key) || !Array.isArray(w?.slots)) {
        errors.push(`${at}: a workout is incomplete`);
        continue;
      }
      // Progress is counted per week and workout key, so a repeat would never be served.
      if (workoutKeys.has(w.key)) errors.push(`${at}, ${w.name}: workout key repeated`);
      workoutKeys.add(w.key);
      if (!w.slots.length) errors.push(`${at}, ${w.name}: no exercises`);
      for (const s of w.slots) {
        const where = `${at}, ${w.name}, ${s?.key}`;
        if (!isStr(s?.key) || keys.has(s.key)) errors.push(`${where}: slot key missing or repeated`);
        keys.add(s?.key);
        for (const id of [s?.exerciseId, ...(s?.alternatives ?? [])]) if (!exercises[id]) errors.push(`${where}: unknown exercise ${id}`);
        if (!Array.isArray(s?.weeks) || s.weeks.length !== p.weeks) errors.push(`${where}: needs ${p.weeks} weeks`);
        else if (s.weeks.some((x) => !(x?.sets >= 1) || !Array.isArray(x.rir) || x.rir.length !== x.sets || !x.rir.every((r) => r >= 0 && r <= 10 && typeof r === 'number'))) errors.push(`${where}: a week has no sets or RIR`);
      }
    }
  }
  return errors.length ? { ok: false, errors: errors.slice(0, 5) } : { ok: true, errors: [], pack };
}

export const findProgram = (pack, id) => pack?.programs?.find((p) => p.id === id) ?? null;

/**
 * Can everything logged so far still be read with this pack? Sessions point at
 * a program's week, workout, lines and exercises, so a file that renamed one of
 * them would lose the athlete's place and history without a word.
 */
export function packFitsLogs(pack, sessions, logs) {
  const known = (id) => !!(pack?.exercises?.[id] ?? EXERCISES[id]) || isCustomId(id);
  for (const log of logs ?? []) {
    const program = findProgram(pack, log.programId);
    if (!program) return false;
    if (!Object.values(log.swaps ?? {}).every((forGym) => Object.values(forGym).every(known))) return false;
    for (const s of sessions) {
      if (logIdOf(s) !== log.id) continue;
      const workout = program.workouts.find((w) => w.key === s.programRef.workoutKey);
      if (!workout || s.programRef.week > program.weeks) return false;
      const lines = new Set(workout.slots.map((x) => x.key));
      if (!(s.entries ?? []).every((e) => (e.added || lines.has(e.slotKey)) && known(e.exerciseId))) return false;
    }
  }
  return true;
}

/** Two packs as one. Where both have a program or an exercise, `first` wins. */
export function mergePacks(first, second) {
  if (!first || !second) return first ?? second ?? null;
  return {
    ...first,
    exercises: { ...second.exercises, ...first.exercises },
    programs: [...first.programs, ...second.programs.filter((p) => !findProgram(first, p.id))],
  };
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

export const logIdOf = (session) => session?.programRef?.logId ?? null;
export const isPlanSession = (session) => logIdOf(session) != null;

/** Everything that is not part of a structured program: the old program and runs. */
export const withoutPlanSessions = (sessions) => sessions.filter((s) => !isPlanSession(s));

export const activeLog = (meta) => (meta?.programLogs ?? []).find((l) => l.id === meta.activeLogId) ?? null;

/**
 * Training weekdays offered when a program is started. Tuesday and Saturday
 * are left clear because the 10K plan runs on them.
 */
export const DEFAULT_DAYS = { 3: [1, 3, 5], 4: [1, 3, 5, 0], 5: [1, 3, 4, 5, 0] };
export const defaultDays = (n) => DEFAULT_DAYS[n] ?? [1, 3, 5, 0, 4, 2, 6].slice(0, n);

/**
 * Where a log stands. Derived from the sessions every time, never stored, so it
 * cannot drift from them (same principle as deriveCursors in schedule.js).
 *
 * The next workout is the FIRST one not yet settled rather than "count + 1", so
 * doing Lower before Upper neither loses Upper nor serves Lower twice.
 */
export function planCursor(sessions, log, program) {
  const settled = new Map();
  for (const s of sessions) {
    if (logIdOf(s) !== log.id || (s.status !== 'completed' && s.status !== 'skipped')) continue;
    const key = `${s.programRef.week}/${s.programRef.workoutKey}`;
    // Doing a skipped workout after all beats the skip.
    if (settled.get(key) !== 'completed') settled.set(key, s.status);
  }
  const queue = [];
  for (let week = 1; week <= program.weeks; week++) {
    for (const w of program.workouts) if (!settled.has(`${week}/${w.key}`)) queue.push({ week, workoutKey: w.key });
  }
  const next = queue[0] ?? null;
  const week = next?.week ?? program.weeks;
  const statuses = [...settled.values()];
  return {
    next,
    queue,
    week,
    finished: next == null,
    completed: statuses.filter((x) => x === 'completed').length,
    skipped: statuses.filter((x) => x === 'skipped').length,
    total: program.weeks * program.workouts.length,
    thisWeek: program.workouts.map((w) => ({ key: w.key, name: w.name, status: settled.get(`${week}/${w.key}`) ?? null })),
  };
}

/** "Intro week", "Deload week" or null, plus the block the week belongs to. */
export function weekInfo(program, week) {
  const block = [...(program.blocks ?? [])].reverse().find((b) => week >= b.fromWeek) ?? null;
  return { block: block?.name ?? null, label: program.weekLabels?.[week] ?? null, light: (program.lightWeeks ?? []).includes(week) };
}

// ---------------------------------------------------------------------------
// History, by slot and machine
// ---------------------------------------------------------------------------

/** A machine's load means nothing on another machine; a barbell's does. */
export const needsMachine = (exercise) => !!(typeof exercise === 'string' ? getExercise(exercise) : exercise).gymSpecific;

/**
 * May `row`'s weight be compared with what is about to be lifted?
 * An untagged row only matches an untagged entry in the same gym: "unknown
 * machine" is not evidence that it was this one.
 */
export function sameLoad(exercise, row, { machineId = null, gymId = null } = {}) {
  if (!needsMachine(exercise)) return true;
  if (machineId != null || row.machineId != null) return row.machineId === machineId;
  return (row.gymId ?? null) === (gymId ?? null);
}

/** The machine last used for this exercise in this gym, in any log. */
export function lastMachineFor(rows, machines, exerciseId, gymId) {
  const here = new Set(machines.filter((m) => (m.gymId ?? null) === (gymId ?? null)).map((m) => m.id));
  // One saved before there were gyms counts where it was last used, which the
  // sessions already say, so nothing has to be guessed or corrected.
  const anywhere = new Set(machines.filter((m) => m.gymId == null).map((m) => m.id));
  for (const r of rows ?? []) {
    if (here.has(r.machineId) || (anywhere.has(r.machineId) && r.gymId === gymId)) return r.machineId;
  }
  // Never used yet: only certain when the gym has exactly one.
  const known = machines.filter((m) => here.has(m.id) && (m.exerciseIds ?? []).includes(exerciseId));
  return known.length === 1 ? known[0].id : null;
}

// ---------------------------------------------------------------------------
// Progression — the program's own rule
// ---------------------------------------------------------------------------

const done = (sets) => (sets ?? []).filter((s) => s.done && s.reps);
const topWeight = (sets) => Math.max(...sets.map((s) => s.weightKg ?? 0));

/**
 * History to build on, newest first. A light week is lighter on purpose, so
 * building on it would set the athlete back every time: the last full week
 * stays the basis unless the light one beat it. `score(row, other)` puts a
 * number on a row.
 */
function fromFullWeek(rows, score) {
  const full = rows[0]?.light ? rows.findIndex((r) => !r.light) : 0;
  return full > 0 && score(rows[full], rows[0]) >= score(rows[0], rows[full]) ? rows.slice(full) : rows;
}

/**
 * The rule as the programs state it: when every working set reaches the top of
 * the rep range, add weight. If the added weight drops you below the range, go
 * back to the previous weight and work past the top of the range first.
 *
 * @param rows  this slot's comparable history, newest first: { sets, light }
 * @param spec  { repMin, repMax, sets } for the week being resolved
 * @returns {{sets:Array<{weightKg:number|null,reps:number}>, reason:string}}
 */
export function suggestPlanSets(rows, spec, exercise) {
  const ex = typeof exercise === 'string' ? getExercise(exercise) : exercise;
  const { repMin, repMax, sets: n } = spec;
  const all = (rows ?? []).filter((r) => done(r.sets).length);
  // Better means heavier; at the same weight, more reps over as many of those
  // sets as both weeks have; then more sets.
  const heavy = (r) => done(r.sets).filter((s) => (s.weightKg ?? 0) === topWeight(done(r.sets)));
  const past = fromFullWeek(all, (row, other) => {
    const n = Math.min(heavy(row).length, heavy(other).length);
    return topWeight(done(row.sets)) * 1000 + heavy(row).slice(0, n).reduce((sum, s) => sum + s.reps, 0) + heavy(row).length / 100;
  });
  const from = past === all ? '' : 'Building on your last full week. ';
  const fill = (fn) => Array.from({ length: n }, (_, i) => fn(i));
  if (!past.length) {
    return { sets: fill(() => ({ weightKg: ex.loadModel === 'bodyweight_plus' ? 0 : null, reps: repMin })), reason: '' };
  }

  // Reps only: there is no weight to add, so the reps are all that can grow.
  if (ex.metric === 'reps') {
    const sets = done(past[0].sets);
    return {
      sets: fill((i) => ({ weightKg: null, reps: Math.max(repMin, sets[Math.min(i, sets.length - 1)].reps + 1) })),
      reason: `${from}Aim for one more rep on every set.`,
    };
  }

  const last = done(past[0].sets);
  const at = (i) => last[Math.min(i, last.length - 1)];
  const range = repMin === repMax ? `${repMax}` : `${repMin}–${repMax}`;

  // Too heavy last time: every set fell short of the range, on more weight than
  // the time before, which had filled it. A light week is no evidence of that.
  const before = past.slice(1).find((r) => !r.light) ?? past[1];
  const prev = before ? done(before.sets) : null;
  if (
    prev && !past[0].light && topWeight(last) > topWeight(prev) &&
    last.every((s) => s.reps < repMin) && prev.every((s) => s.reps >= repMax)
  ) {
    const back = topWeight(prev);
    return {
      sets: fill((i) => ({ weightKg: prev[Math.min(i, prev.length - 1)].weightKg ?? 0, reps: repMax + 1 })),
      reason: `${from}${topWeight(last)}${ex.unit} dropped you below ${range}. Back to ${back}${ex.unit}: work up to ${repMax + RANGE_EXTENSION} reps, then try it again.`,
    };
  }

  // Has the next weight up from this one already proved too heavy?
  const w = topWeight(last);
  const failedAbove = past.slice(1).some((r) => {
    const s = done(r.sets);
    return !r.light && topWeight(s) > w && s.every((x) => x.reps < repMin);
  });
  const ceiling = repMax + (failedAbove ? RANGE_EXTENSION : 0);

  // Every set the program asked for has to be there: one good set out of two
  // is not "all sets at the top of the range".
  if (last.length >= Math.min(n, past[0].planned ?? n) && last.every((s) => s.reps >= ceiling)) {
    return {
      sets: fill((i) => ({ weightKg: roundToIncrement((at(i).weightKg ?? 0) + ex.increment, 0.25), reps: repMin })),
      reason: `${from}You reached ${ceiling} reps on every set. Add ${ex.increment}${ex.unit}.`,
    };
  }
  return {
    sets: fill((i) => ({ weightKg: at(i).weightKg ?? 0, reps: Math.min(ceiling, Math.max(repMin, at(i).reps + 1)) })),
    reason: failedAbove
      ? `${from}Same weight. Work up to ${ceiling} reps before adding more.`
      : `${from}Same weight. Aim for one more rep, up to ${repMax} on every set.`,
  };
}

// ---------------------------------------------------------------------------
// Resolving a workout
// ---------------------------------------------------------------------------

/**
 * One line of a workout as a session entry.
 *
 * @param ctx { rows(exerciseId) → history newest first, machines, gymId, logId, week, order }
 * @param over { exerciseId?, machineId? } — `machineId: null` means "untagged on purpose"
 */
export function resolveSlot(program, slot, ctx, over = {}) {
  const exerciseId = over.exerciseId ?? slot.exerciseId;
  const ex = getExercise(exerciseId);
  const wk = slot.weeks[Math.min(ctx.week, slot.weeks.length) - 1];
  const all = ctx.rows?.(exerciseId) ?? [];
  const machineId =
    !needsMachine(ex) ? null
    : over.machineId !== undefined ? over.machineId
    : lastMachineFor(all, ctx.machines ?? [], exerciseId, ctx.gymId);

  const scope = { machineId, gymId: ctx.gymId };
  const comparable = all.filter((r) => sameLoad(ex, r, scope));
  const own = comparable.filter((r) => r.logId === ctx.logId && r.slotKey === slot.key);
  const last = own[0] ?? null;

  // With nothing on this line yet, the nearest number is worth seeing, but only
  // as a labelled hint. It is never prefilled: it may be another rep range or
  // another machine, and a wrong number in the box is how the mix-up starts.
  let hint = null;
  if (!last) {
    const near = comparable[0] ?? (ex.legacyId && !needsMachine(ex) ? ctx.rows?.(ex.legacyId)?.[0] : null) ?? null;
    const row = near ?? all[0] ?? null;
    if (row) hint = { date: row.date, sets: row.sets, logId: row.logId ?? null, machineId: row.machineId ?? null, otherMachine: !near };
  }

  const timed = ex.metric === 'time' || ex.metric === 'weight_time';
  // A hold has no rep range. Swapped for an exercise that counts reps, it
  // needs one, or no target could ever be missed.
  const spec = { repMin: slot.repMin ?? 8, repMax: slot.repMax ?? 12, sets: wk.sets };
  const sugg = timed ? null : suggestPlanSets(own, spec, ex);
  const heaviest = (r) => topWeight(r.sets.filter((s) => s.done));
  // The longest hold with that weight: 60 s with 10 kg says nothing about 20 kg.
  const longest = (r) => Math.max(0, ...r.sets.filter((s) => s.done && (s.weightKg ?? 0) === heaviest(r)).map((s) => s.seconds ?? 0));
  const held = timed ? fromFullWeek(own, (r) => heaviest(r) * 10000 + longest(r))[0] : null;
  const lastLoad = held && ex.metric === 'weight_time' ? heaviest(held) : null;
  const lastBest = held ? longest(held) : 0;
  const reps = timed ? 'hold' : slot.repsText ?? (spec.repMin === spec.repMax ? `${spec.repMin}` : `${spec.repMin}–${spec.repMax}`);

  return {
    order: ctx.order ?? 0,
    slotKey: slot.key,
    exerciseId,
    name: ex.name,
    scheme: 'plan',
    label: timed ? `${wk.sets} × hold` : `${wk.sets} × ${reps}`,
    restSec: slot.restSec ?? 120,
    restText: slot.rest ?? '',
    warmup: slot.warmup ?? null,
    notes: slot.notes ?? '',
    technique: wk.technique ?? null,
    superset: slot.superset ?? null,
    alternatives: slot.alternatives ?? [],
    swappedFrom: exerciseId === slot.exerciseId ? null : slot.exerciseId,
    machineId,
    lastTime: last,
    hint,
    suggestion: timed ? (lastBest ? `${held === last ? 'Best last time' : 'Best in your last full week'}: ${lastBest}s. Try to add a few seconds.` : '') : sugg.reason,
    plannedSets: Array.from({ length: wk.sets }, (_, i) => ({
      type: 'work',
      weightKg: timed ? lastLoad : sugg.sets[i].weightKg,
      targetReps: timed ? null : sugg.sets[i].reps,
      targetSeconds: timed ? lastBest ? lastBest + 5 : 30 : null,
      // Stored as RPE so every reader of sets has one effort scale; the screen
      // shows it as the reps in reserve the program is written in.
      rpeTarget: 10 - wk.rir[i],
    })),
  };
}

/** @param ctx see resolveSlot, plus swaps: { slotKey → exerciseId } standing for this gym */
export function resolvePlanWorkout(program, week, workoutKey, ctx) {
  const workout = program.workouts.find((w) => w.key === workoutKey);
  if (!workout) throw new Error(`Unknown workout: ${workoutKey}`);
  const info = weekInfo(program, week);
  return {
    kind: 'lift',
    dayKey: `plan:${workoutKey}`,
    name: workout.name,
    focus: '',
    plan: { programId: program.id, programName: program.name, logId: ctx.logId, week, workoutKey, version: program.version ?? 1 },
    weekLabel: info.label,
    isDeload: info.light,
    gymId: ctx.gymId ?? null,
    entries: workout.slots.map((slot, order) =>
      resolveSlot(program, slot, { ...ctx, week, order }, ctx.swaps?.[slot.key] ? { exerciseId: ctx.swaps[slot.key] } : {}),
    ),
  };
}

/**
 * Which entry to show after logging a set on entry `i`. Supersets alternate;
 * everything else finishes an exercise before moving on.
 */
export function nextPlanEntry(entries, i) {
  const left = (e) => e.sets.filter((s) => !s.done).length;
  const group = entries[i]?.superset;
  if (group) {
    const pair = entries.map((e, j) => ({ e, j })).filter(({ e, j }) => j !== i && e.superset === group && left(e));
    // Another exercise of the superset goes next, the one with the most left to
    // do first. The same one again only when the others are finished.
    if (!pair.length && left(entries[i])) return i;
    if (pair.length) return pair.reduce((a, b) => (left(b.e) > left(a.e) ? b : a)).j;
  } else if (left(entries[i])) return i;
  const after = entries.findIndex((e, j) => j > i && left(e));
  return after >= 0 ? after : entries.findIndex((e) => left(e));
}

// ---------------------------------------------------------------------------
// Reading a log back
// ---------------------------------------------------------------------------

/**
 * Split an exercise's history into series that may share one line on a chart.
 * A program's rows split by log, line and machine; the old program's split by
 * gym, and only when the exercise has been trained in more than one.
 *
 * @param rows  history rows, newest first
 * @returns [{ key, logId, slotKey, machineId, gymId, rows }] newest series first
 */
export function exerciseScopes(rows, exercise) {
  const perMachine = needsMachine(exercise);
  const oldGyms = new Set(rows.filter((r) => r.logId == null && r.gymId != null).map((r) => r.gymId));
  const splitOld = perMachine && oldGyms.size > 1;
  const out = new Map();
  for (const r of rows) {
    if (r.logId == null && splitOld && r.gymId == null) continue;
    const machineId = r.logId != null && perMachine ? (r.machineId ?? null) : null;
    const gymId = r.logId == null ? (splitOld ? r.gymId : null) : perMachine && machineId == null ? (r.gymId ?? null) : null;
    const slotKey = r.logId == null ? null : (r.slotKey ?? null);
    const key = JSON.stringify([r.logId ?? null, slotKey, machineId, gymId]);
    if (!out.has(key)) out.set(key, { key, logId: r.logId ?? null, slotKey, machineId, gymId, untagged: r.logId != null && perMachine && machineId == null, rows: [] });
    out.get(key).rows.push(r);
  }
  return [...out.values()];
}

/** The sessions behind one scope, each cut down to the entry that belongs to it. */
export function scopeSessions(sessions, exerciseId, scope) {
  const ids = new Set(scope.rows.map((r) => r.sessionId));
  return sessions
    .filter((s) => ids.has(s.id))
    .map((s) =>
      scope.logId == null
        ? s
        : {
            ...s,
            entries: s.entries.filter(
              (e) => e.exerciseId === exerciseId && (e.slotKey ?? null) === scope.slotKey && (!needsMachine(exerciseId) || (e.machineId ?? null) === scope.machineId),
            ),
          },
    );
}

/**
 * A log line by line: what each is done on now, and how it has moved since the
 * first time on that same exercise and machine.
 *
 * @param index  exerciseId → history rows, newest first
 */
export function logProgress(index, log, program) {
  const bySlot = new Map();
  for (const [exerciseId, rows] of index) {
    for (const r of rows) {
      if (r.logId !== log.id) continue;
      const cur = bySlot.get(r.slotKey);
      if (!cur || r.date > cur.rows[0].date) bySlot.set(r.slotKey, { exerciseId, rows: rows.filter((x) => x.logId === log.id && x.slotKey === r.slotKey) });
    }
  }
  // The heaviest set; of two as heavy, the one with more reps or the longer hold.
  const beats = (a, b) => (a.weightKg ?? 0) - (b.weightKg ?? 0) || (a.reps ?? 0) - (b.reps ?? 0) || (a.seconds ?? 0) - (b.seconds ?? 0);
  const best = (row) => row.sets.filter((s) => s.done).sort((a, b) => beats(b, a))[0];
  return program.workouts.map((w) => ({
    key: w.key,
    name: w.name,
    slots: w.slots.map((slot) => {
      const hit = bySlot.get(slot.key);
      if (!hit) return { slot, exerciseId: slot.exerciseId, count: 0 };
      const now = hit.rows[0];
      const same = hit.rows.filter((r) => sameLoad(hit.exerciseId, r, now));
      return { slot, exerciseId: hit.exerciseId, count: same.length, machineId: now.machineId ?? null, first: best(same.at(-1)), latest: best(now) };
    }),
  }));
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/**
 * Put a program's workouts on a calendar built for everything else. Past days
 * are facts; future ones are projections onto the chosen training weekdays,
 * flagged as such, exactly as in core/calendar.js.
 *
 * @param days buildCalendar output for the sessions outside any program log
 */
export function mergePlanCalendar(days, { sessions, meta, pack, today }) {
  const log = activeLog(meta);
  const program = findProgram(pack, log?.programId);
  const byDate = new Map();
  for (const s of sessions.filter(isPlanSession)) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);

  const projected = new Map();
  if (log && program) {
    // An open workout is already on the calendar, so it is not planned again.
    const open = sessions.find((s) => logIdOf(s) === log.id && s.status === 'in_progress')?.programRef;
    const queue = planCursor(sessions, log, program).queue.filter((w) => w.week !== open?.week || w.workoutKey !== open?.workoutKey);
    // The same rule as Today: a skipped workout leaves the day open for the next.
    const lifted = (byDate.get(today) ?? []).some((s) => logIdOf(s) === log.id && s.status !== 'skipped');
    const end = days.at(-1)?.date ?? today;
    for (let d = lifted ? addDays(today, 1) : today; d <= end && queue.length; d = addDays(d, 1)) {
      if (log.days.includes(dayOfWeek(d))) projected.set(d, queue.shift());
    }
  }

  const programsSince = (meta.programLogs ?? []).map((l) => l.startedAt).sort()[0];
  return days.map((day) => {
    // From the first program on, the old program's lift and core slots are no
    // longer owed, so only what was actually logged on them stays.
    const kept = log && day.date >= programsSince ? day.entries.filter((e) => e.track === 'run' || e.sessionId) : day.entries;
    const logged = (byDate.get(day.date) ?? []).map((s) => ({
      track: 'lift', key: s.dayKey, status: s.status, sessionId: s.id, projected: false,
      name: s.prescriptionSnapshot?.name ?? 'Workout', short: s.prescriptionSnapshot?.name ?? 'Lift',
      detail: `${s.prescriptionSnapshot?.plan?.programName ?? 'Program'} · week ${s.programRef.week}`,
    }));
    const next = projected.get(day.date);
    const w = next && program.workouts.find((x) => x.key === next.workoutKey);
    const planned = w
      ? [{ track: 'lift', key: `plan:${w.key}`, status: 'projected', projected: true, name: w.name, short: w.name, detail: `Week ${next.week} of ${program.weeks}`, plan: next }]
      : [];
    const entries = [...logged, ...planned, ...kept];
    return { ...day, entries, hasWork: entries.length > 0 };
  });
}
