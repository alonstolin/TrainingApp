/**
 * Application state.
 *
 * Every session lives in memory (a few hundred records, ~2MB after years) and
 * derived indexes are maintained incrementally. Consequence: every read the UI
 * performs is a SYNCHRONOUS array or Map lookup. No screen ever awaits anything
 * to render, which is what lets the "last time you did this" row appear the
 * instant you tap into an exercise.
 *
 * Writes go the other way: a set is persisted the moment it is logged (iOS kills
 * backgrounded web apps constantly), coalesced through a short debounce so
 * hammering the stepper does not thrash IndexedDB.
 */

import * as db from './db.js';
import { newId } from '../core/ids.js';
import { trainingDate, startOfWeek } from '../core/dates.js';
import { DEFAULT_META, SCHEMA_VERSION } from '../core/schema.js';
import { CURRENT_PROGRAM, PROGRAMS } from '../program/index.js';
import { deriveCursors, makeHistoryLookup } from '../core/schedule.js';
import { withSeason, changeRunDays } from '../core/running.js';
import { resolveBlock, weekModifier } from '../core/prescribe.js';
import { backoffLoad, loadFromReference, e1rm, effectiveLoad } from '../core/progression.js';
import {
  getExercise, setIncrementOverrides, setCustomExercises, setPackExercises, defineCustomExercise, slugify, CUSTOM_PREFIX,
} from '../program/exercises.js';
import { makeRoute } from '../core/routes.js';
import {
  validatePack, packFitsLogs, findProgram, activeLog, resolvePlanWorkout, resolveSlot, withoutPlanSessions, defaultDays, isPlanSession,
} from '../core/plans.js';
import { liftKey } from '../core/ranks.js';

const PERSIST_DEBOUNCE_MS = 250;

const state = {
  ready: false,
  meta: { ...DEFAULT_META },
  sessions: [],
  /** Planned running routes — see core/routes.js. */
  routes: [],
  /** Physical machines: { id, name, gymId, exerciseIds, photo }. */
  machines: [],
  /** The imported programs file, or null. Private content: never in the repo. */
  pack: null,
  /** exerciseId → [{date, sessionId, sets, bodyweightKg}], newest first */
  index: new Map(),
  storage: { persisted: false, supported: false },
};

const listeners = new Set();
const dirty = new Set();
const dirtyMachines = new Set();
let persistTimer = null;
let metaDirty = false;

export const getState = () => state;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  for (const fn of listeners) {
    try {
      fn(state);
    } catch (e) {
      console.error('store listener failed', e);
    }
  }
}

// ---------------------------------------------------------------------------
// Indexing
// ---------------------------------------------------------------------------

/** Newest-first by date, then by start time within a day. */
const byRecency = (a, b) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : (b.startedAt ?? 0) - (a.startedAt ?? 0);

function rebuildIndex() {
  const idx = new Map();
  const done = state.sessions.filter((s) => s.status === 'completed').sort(byRecency);
  for (const s of done) {
    for (const [i, entry] of (s.entries ?? []).entries()) {
      if (!entry.sets?.some((x) => x.done)) continue;
      if (!idx.has(entry.exerciseId)) idx.set(entry.exerciseId, []);
      idx.get(entry.exerciseId).push({
        date: s.date,
        sessionId: s.id,
        sets: entry.sets,
        bodyweightKg: s.bodyweightKg,
        startedAt: s.startedAt,
        // All drive progression filtering; see makeHistoryLookup in core/schedule.js.
        // dayKey keeps heavy and volume exposures of the same lift from reading
        // each other's sets; isDeload keeps deloads from becoming the new baseline;
        // role lets a test-week probe seed the NEXT block's reference; gym and
        // station keep one cable stack's numbers from being read as another's.
        dayKey: s.dayKey,
        isDeload: !!s.programRef?.isDeload,
        role: s.programRef?.role ?? null,
        programVersion: s.programRef?.version ?? null,
        gymId: s.gymId ?? null,
        station: entry.station ?? null,
        // Structured programs scope by log, line and machine instead.
        logId: s.programRef?.logId ?? null,
        slotKey: entry.slotKey ?? null,
        machineId: entry.machineId ?? null,
        planned: s.prescriptionSnapshot?.entries?.[i]?.plannedSets?.length ?? null,
        light: !!s.programRef?.isDeload,
      });
    }
  }
  state.index = idx;
}

/** What did I do last time on this exercise? O(1). */
export function lastTime(exerciseId) {
  return state.index.get(exerciseId)?.[0] ?? null;
}

export function historyFor(exerciseId, n = 10) {
  return (state.index.get(exerciseId) ?? []).slice(0, n);
}

/** The running season beside a structured program; the original program keeps its own 10K plan. */
export const runSeason = () => (activeLog(state.meta) ? state.meta.runSeason : null) ?? null;

/** The program whose running half is in force: what every running screen reads. */
export const runProgram = () => withSeason(CURRENT_PROGRAM, runSeason());

export const runCursor = () => deriveCursors(state.sessions, runProgram(), { meta: state.meta, today: trainingDate() }).run;

/** Start a running season from its first week. Runs already logged stay as they are. */
export function startRunSeason({ entry, days }) {
  setMeta({ runSeason: { id: newId('season'), startedAt: trainingDate(), entry, days } });
}

export function setRunDays(days) {
  setMeta({ runSeason: changeRunDays(state.meta.runSeason, days) });
}

export const cursors = () =>
  deriveCursors(state.sessions, CURRENT_PROGRAM, { meta: state.meta, today: trainingDate() });

/**
 * The state as the original program and the running plan see it. Their screens
 * and calculations count lifts, so a structured program's workouts must not be
 * in there: each program has its own log.
 */
export const baseState = () => ({ ...state, sessions: withoutPlanSessions(state.sessions) });

/** Record a bodyweight reading: current value plus the dated log the drift flag reads. */
export function logBodyweight(kg, date = trainingDate()) {
  if (!Number.isFinite(kg)) return;
  const log = (state.meta.bodyweightLog ?? []).filter((r) => r.date !== date);
  log.push({ date, kg });
  log.sort((a, b) => (a.date < b.date ? -1 : 1));
  setMeta({ bodyweightKg: kg, bodyweightLog: log.slice(-400) });
}

/**
 * One-time v3 entry marker (SYNTHESIS §4.4). Written at the first boot on a
 * program with `blocks`, from the state of the log at that moment:
 *  - runWeekAtStart: the run week as of Monday of this week, so the block
 *    boundaries line up with the calendar week the athlete is in
 *  - deloadFirst: v2 was in week ≥ 3, so a deload precedes the probe week
 */
function stampProgramStart() {
  if (!CURRENT_PROGRAM.blocks || state.meta.v3StartedAt) return;
  const today = trainingDate();
  const weekStart = startOfWeek(today);
  const settled = state.sessions.filter((s) => s.status === 'completed');
  const lifts = settled.filter((s) => s.kind === 'lift' && s.dayKey !== 'lift:E');
  const longBefore = settled.filter((s) => s.kind === 'run' && s.variant === 'long' && s.date < weekStart).length;
  const legacy = PROGRAMS[2];
  const v2 = legacy && !legacy.blocks ? deriveCursors(state.sessions, legacy, { today }) : null;
  state.meta.v3StartedAt = {
    date: today,
    weekStart,
    runWeekAtStart: longBefore + 1,
    liftCompleted: lifts.length,
    deloadFirst: !!(v2 && lifts.length > 0 && v2.weekInMeso >= 3 && !v2.isDeload),
  };
  state.meta.programVersion = CURRENT_PROGRAM.version;
  metaDirty = true;
  schedulePersist();
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(flush, PERSIST_DEBOUNCE_MS);
}

/**
 * Serialises all writes. `flush()` returns this chain, so awaiting it awaits
 * everything already queued — not just the caller's own batch.
 *
 * Without the chain, flush() collected the dirty set and returned a promise for
 * only that batch. A flush triggered while an earlier one was still writing
 * would find an empty dirty set and resolve instantly, so `await flush()` in the
 * pagehide handler could return while a just-logged set was still in flight —
 * and iOS tears the page down immediately after pagehide.
 */
let writeChain = Promise.resolve();

async function doPersist() {
  const ids = [...dirty];
  dirty.clear();
  const machineIds = [...dirtyMachines];
  dirtyMachines.clear();
  const wasMetaDirty = metaDirty;
  metaDirty = false;
  if (!ids.length && !machineIds.length && !wasMetaDirty) return;

  try {
    if (ids.length) {
      const records = ids
        .map((id) => state.sessions.find((s) => s.id === id))
        .filter(Boolean);
      if (records.length) await db.putMany(db.STORES.sessions, records);
      const removed = ids.filter((id) => !state.sessions.some((s) => s.id === id));
      for (const id of removed) await db.del(db.STORES.sessions, id);
    }
    if (wasMetaDirty) {
      await db.put(db.STORES.meta, { key: 'meta', value: state.meta });
    }
  } catch (e) {
    // Re-mark dirty so a later write retries rather than silently losing data.
    for (const id of ids) dirty.add(id);
    if (wasMetaDirty) metaDirty = true;
    console.error('persist failed', e);
  }
  // On their own: a photo that does not fit must not keep the sessions and
  // settings above from being saved.
  for (const id of machineIds) {
    const m = machineById(id);
    try {
      await (m ? db.put(db.STORES.machines, m) : db.del(db.STORES.machines, id));
    } catch (e) {
      dirtyMachines.add(id);
      console.error('persist failed', e);
    }
  }
}

export function flush() {
  clearTimeout(persistTimer);
  persistTimer = null;
  // Chained on both settle paths so one failed write cannot wedge the queue.
  writeChain = writeChain.then(doPersist, doPersist);
  return writeChain;
}

function touch(id) {
  dirty.add(id);
  schedulePersist();
}

export function setMeta(patch) {
  state.meta = { ...state.meta, ...patch };
  // Increments feed the pure prescription layer through a module registry, so a
  // change here has to be pushed across or the next session is resolved with the
  // old step size.
  if ('increments' in patch) setIncrementOverrides(state.meta.increments);
  if ('customExercises' in patch) setCustomExercises(state.meta.customExercises);
  metaDirty = true;
  schedulePersist();
  notify();
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export async function init() {
  try {
    const [sessions, metaRows, routes, machines, packs] = await Promise.all([
      db.getAll(db.STORES.sessions),
      db.getAll(db.STORES.meta),
      db.getAll(db.STORES.routes).catch(() => []),
      db.getAll(db.STORES.machines).catch(() => []),
      db.getAll(db.STORES.packs).catch(() => []),
    ]);
    state.machines = machines;
    state.pack = packs.find((p) => p.id === PACK_ID)?.pack ?? null;
    state.routes = routes.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    state.sessions = sessions.sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startedAt ?? 0) - (b.startedAt ?? 0),
    );
    const stored = metaRows.find((r) => r.key === 'meta')?.value;
    state.meta = { ...DEFAULT_META, ...(stored ?? {}) };
    state.meta.schemaVersion = SCHEMA_VERSION;
  } catch (e) {
    console.error('store init failed — running with empty state', e);
    state.sessions = [];
    state.meta = { ...DEFAULT_META };
  }

  // Custom increments and custom exercises are configuration for the pure
  // prescription layer, so both have to be installed before anything resolves
  // a session — otherwise a session referencing one renders as a placeholder.
  setIncrementOverrides(state.meta.increments);
  setCustomExercises(state.meta.customExercises);
  setPackExercises(state.pack?.exercises);

  // First launch IS day one. Without this the drift calculation has no anchor
  // and the Today screen can never tell you that you are behind.
  if (!state.meta.startDate) {
    state.meta.startDate = trainingDate();
    metaDirty = true;
    schedulePersist();
  }

  rebuildIndex();
  stampProgramStart();
  state.ready = true;
  state.storage = await db.requestPersistence();
  notify();
  return state;
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

/** A logged-session entry from a resolved prescription entry. */
function entryFromPlanned(e, entryId, order) {
  return {
    entryId,
    exerciseId: e.exerciseId,
    order: e.order ?? order,
    group: e.group ?? null,
    station: e.station ?? null,
    swappedFrom: e.swappedFrom ?? null,
    ...(e.slotKey ? { slotKey: e.slotKey, machineId: e.machineId ?? null, superset: e.superset ?? null } : {}),
    sets: (e.plannedSets ?? []).map((p, j) => ({
      setId: `s${j}`,
      index: j,
      type: p.type ?? 'work',
      weightKg: p.weightKg ?? null,
      reps: null,
      seconds: null,
      rpe: null,
      targetReps: p.targetReps ?? null,
      targetSeconds: p.targetSeconds ?? null,
      rpeTarget: p.rpeTarget ?? null,
      derivedFromTop: p.derivedFromTop ?? false,
      pctOfTop: p.pctOfTop ?? null,
      derivedFromReference: p.derivedFromReference ?? false,
      pctOfReference: p.pctOfReference ?? null,
      done: false,
      ts: null,
    })),
  };
}

/**
 * Create a session from a resolved prescription and store the prescription
 * snapshot on it. That snapshot is why program.v1.js can be edited freely
 * forever without rewriting what past sessions said to do.
 */
export function startSession(resolved, opts = {}) {
  const now = Date.now();
  const date = opts.date ?? trainingDate();

  const session = {
    id: newId(resolved.kind),
    date,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
    status: 'in_progress',
    kind: resolved.kind,
    dayKey: resolved.dayKey,
    variant: resolved.variant ?? null,
    gymId: opts.gymId ?? resolved.gymId ?? null,
    programRef: resolved.plan ? { ...resolved.plan, dayKey: resolved.dayKey, isDeload: !!resolved.isDeload } : {
      programId: CURRENT_PROGRAM.programId,
      version: CURRENT_PROGRAM.version,
      dayKey: resolved.dayKey,
      mesocycle: opts.mesocycle ?? null,
      week: resolved.weekInMeso ?? null,
      role: resolved.role ?? null,
      isDeload: !!resolved.isDeload,
      runWeek: resolved.runWeek ?? null,
      runSeason: resolved.runSeason ?? null,
      corePhase: resolved.phase ?? resolved.corePhase ?? null,
    },
    prescriptionSnapshot: resolved,
    bodyweightKg: opts.bodyweightKg ?? state.meta.bodyweightKg ?? null,
    entries: (resolved.entries ?? []).map((e, i) => entryFromPlanned(e, `e${i}`, i)),
    run:
      resolved.kind === 'run'
        ? { distanceKm: null, durationSec: null, effort: null, talkTest: null, notes: '' }
        : null,
    notes: '',
    feeling: null,
  };

  state.sessions.push(session);
  touch(session.id);
  notify();
  // Persist the envelope straight away so a session killed before its first set
  // is still resumable rather than vanishing.
  flush().catch((e) => console.error('session create persist failed', e));
  return session;
}

export const getSession = (id) => state.sessions.find((s) => s.id === id) ?? null;

export const activeSession = () =>
  state.sessions.find((s) => s.status === 'in_progress') ?? null;

/**
 * Apply a mutation to a session, persist it, and notify.
 *
 * `immediate` bypasses the write debounce. Logging a set uses it: the debounce
 * exists to coalesce rapid stepper fiddling, but a committed set is the one piece
 * of work that must never be lost, and iOS can kill a backgrounded web app inside
 * a 250ms window without warning.
 */
export function updateSession(id, fn, { immediate = false } = {}) {
  const s = getSession(id);
  if (!s) return null;
  fn(s);
  s.updatedAt = Date.now();
  touch(id);
  if (s.status === 'completed') rebuildIndex();
  notify();
  if (immediate) flush().catch((e) => console.error('immediate persist failed', e));
  return s;
}

/**
 * Log (or re-log) one set.
 *
 * When the TOP set of a main lift is logged, every back-off set that has not yet
 * been performed is recalculated from the load actually hit — not the load that
 * was planned. Back-offs should reflect the day you are having.
 */
export function logSet(sessionId, entryId, setId, values) {
  return updateSession(
    sessionId,
    (s) => {
      const entry = s.entries.find((e) => e.entryId === entryId);
      if (!entry) return;
      const set = entry.sets.find((x) => x.setId === setId);
      if (!set) return;

      Object.assign(set, values, { done: true, ts: Date.now() });

      if (set.type === 'top' && set.weightKg != null) {
        const ex = getExercise(entry.exerciseId);
        for (const other of entry.sets) {
          if (other.derivedFromTop && !other.done) {
            other.weightKg = backoffLoad(set.weightKg, other.pctOfTop ?? 0.85, ex);
          }
        }
      }

      // v3: the probe establishes the block reference on the first heavy session
      // of a block, and a probe at ≤ RPE 8 that beats the reference raises it.
      // Either way the back-offs not yet performed follow (SYNTHESIS §1.1). A
      // harder-than-planned probe changes nothing — the dose is protected.
      if (set.type === 'probe' && set.reps) {
        const ex = getExercise(entry.exerciseId);
        const idx = s.entries.indexOf(entry);
        const snapEntry = s.prescriptionSnapshot?.entries?.[idx];
        const current = snapEntry?.reference?.e1rm ?? null;
        const probeE1 = e1rm(effectiveLoad(set, ex, s.bodyweightKg), set.reps, set.rpe);
        const beats = current == null || ((set.rpe == null || set.rpe <= 8) && probeE1 > current);
        if (beats && probeE1 > 0) {
          if (snapEntry) {
            snapEntry.reference = {
              e1rm: Math.round(probeE1 * 10) / 10,
              source: current == null ? 'probe' : 'probe-raise',
              date: s.date,
              pct: snapEntry.reference?.pct ?? entry.sets.find((x) => x.pctOfReference)?.pctOfReference ?? 0.8,
            };
          }
          for (const other of entry.sets) {
            if (other.derivedFromReference && !other.done) {
              other.weightKg = loadFromReference(probeE1, other.pctOfReference ?? 0.8, ex, s.bodyweightKg);
            }
          }
        }
      }
    },
    { immediate: true },
  );
}

export function unlogSet(sessionId, entryId, setId) {
  return updateSession(
    sessionId,
    (s) => {
      const set = s.entries.find((e) => e.entryId === entryId)?.sets.find((x) => x.setId === setId);
      if (set) {
        Object.assign(set, { done: false, reps: null, seconds: null, rpe: null, ts: null });
        delete set.technique;
      }
    },
    { immediate: true },
  );
}

/** Add an extra set to an entry, copying the last one as the starting point. */
export function addSet(sessionId, entryId) {
  return updateSession(sessionId, (s) => {
    const entry = s.entries.find((e) => e.entryId === entryId);
    if (!entry) return;
    const { technique, ...prev } = entry.sets[entry.sets.length - 1] ?? {};
    void technique; // the finisher was done on that set, not on this one
    entry.sets.push({
      ...prev,
      setId: `s${entry.sets.length}-${Date.now().toString(36)}`,
      index: entry.sets.length,
      type: prev.type === 'top' ? 'work' : (prev.type ?? 'work'),
      reps: null,
      seconds: null,
      rpe: null,
      done: false,
      ts: null,
    });
  });
}

/**
 * Re-resolve ONE entry of an in-progress lift session — a substitution or a
 * station change — against the new exercise's own history. Only allowed while
 * nothing has been logged on it: after a set exists the honest move is to add a
 * second entry, not rewrite the first.
 *
 * @param over { exerciseId?, station? }
 */
export function reresolveEntry(sessionId, entryId, over = {}) {
  return updateSession(sessionId, (s) => {
    if (s.status !== 'in_progress' || s.kind !== 'lift' || isPlanSession(s)) return;
    const idx = s.entries.findIndex((e) => e.entryId === entryId);
    if (idx < 0) return;
    const entry = s.entries[idx];
    if (entry.sets.some((x) => x.done)) return;
    const snap = s.prescriptionSnapshot;
    const snapEntry = snap?.entries?.[idx];
    if (!snapEntry) return;

    const program = CURRENT_PROGRAM;
    const letter = (s.dayKey ?? '').split(':')[1];
    const day = program.liftDays?.[letter] ?? null;
    // The block this entry came from: by original exercise for programmed
    // blocks, by phase for attached core work.
    const original = snapEntry.swappedFrom ?? entry.swappedFrom ?? snapEntry.exerciseId;
    let block = day?.blocks.find((b) => b.exerciseId === original) ?? null;
    if (!block && snapEntry.group === 'core') {
      for (const phase of program.core?.phases ?? program.corePhases ?? []) {
        const b = phase.blocks.find((x) => x.exerciseId === original);
        if (b) block = { ...b, group: 'core' };
      }
    }
    if (!block) return;

    const byRole = program.weekModifiers.some((w) => w.role);
    const mod = weekModifier(program, byRole ? (snap.role ?? 'probe') : (snap.weekInMeso ?? 1));
    const resolved = resolveBlock(
      program,
      block,
      {
        dayKey: s.dayKey,
        mod,
        day,
        historyFor: makeHistoryLookup(state.sessions, state.index),
        bodyweightKg: s.bodyweightKg,
        raceWeek: snap.raceWeek ?? null,
        gymId: s.gymId ?? null,
        order: snapEntry.order ?? idx,
      },
      {
        exerciseId: over.exerciseId ?? entry.exerciseId,
        station: over.station === undefined ? (entry.station ?? null) : over.station,
      },
    );
    // A swap back to the programmed exercise is not a swap.
    if (resolved.exerciseId === block.exerciseId) resolved.swappedFrom = null;
    snap.entries[idx] = resolved;
    s.entries[idx] = entryFromPlanned(resolved, entry.entryId, entry.order);
  });
}

/** Append an exercise to an in-progress lift session ("do this as well"). */
export function addEntry(sessionId, exerciseId, { sets = 3, repMin = 8, repMax = 12, rpeCap = 9 } = {}) {
  return updateSession(sessionId, (s) => {
    if (s.status !== 'in_progress' || s.kind !== 'lift') return;
    if (isPlanSession(s)) {
      addPlanEntry(s, exerciseId);
      return;
    }
    const snap = s.prescriptionSnapshot;
    const byRole = CURRENT_PROGRAM.weekModifiers.some((w) => w.role);
    const mod = weekModifier(CURRENT_PROGRAM, byRole ? (snap?.role ?? 'probe') : (snap?.weekInMeso ?? 1));
    const ex = getExercise(exerciseId);
    const block =
      ex.metric === 'time'
        ? { exerciseId, scheme: 'time', sets: 2, seconds: 30, restSec: 45 }
        : ex.metric === 'weight_time'
          ? { exerciseId, scheme: 'weight_time', sets: 2, seconds: 40, restSec: 45 }
          : ex.metric === 'reps'
            ? { exerciseId, scheme: 'reps', sets, repMin, repMax, restSec: 60 }
            : { exerciseId, scheme: 'double_progression', sets, repMin, repMax, rpeCap, restSec: 90 };
    const order = s.entries.length;
    const resolved = resolveBlock(
      CURRENT_PROGRAM,
      block,
      {
        dayKey: s.dayKey,
        mod,
        day: null,
        historyFor: makeHistoryLookup(state.sessions, state.index),
        bodyweightKg: s.bodyweightKg,
        gymId: s.gymId ?? null,
        order,
      },
    );
    resolved.added = true;
    if (snap) snap.entries = [...(snap.entries ?? []), resolved];
    const entry = entryFromPlanned(resolved, `e${order}-${Date.now().toString(36)}`, order);
    entry.added = true;
    s.entries.push(entry);
  });
}

/**
 * Change which gym an in-progress session is at; remembered for next time.
 * Entries nothing has been logged on are re-resolved against the new gym's
 * history (and its standing substitutions) — a cable number from the other
 * gym must not sit there as a target.
 */
export function setSessionGym(sessionId, gymId) {
  const r = updateSession(sessionId, (s) => {
    s.gymId = gymId ?? null;
  });
  setMeta({ lastGymId: gymId ?? null });
  const s = getSession(sessionId);
  if (isPlanSession(s)) reresolvePlanSession(sessionId);
  else if (s?.status === 'in_progress' && s.kind === 'lift') {
    const subs = gymId != null ? (state.meta.substitutions?.[gymId] ?? {}) : {};
    for (const entry of [...s.entries]) {
      if (entry.sets.some((x) => x.done) || entry.added) continue;
      const original = entry.swappedFrom ?? entry.exerciseId;
      reresolveEntry(sessionId, entry.entryId, { exerciseId: subs[original] ?? original, station: null });
    }
  }
  return r;
}

// ---------------------------------------------------------------------------
// Gyms
// ---------------------------------------------------------------------------

export function addGym(name) {
  const gym = { id: newId('gym'), name: String(name).trim() };
  const gyms = [...(state.meta.gyms ?? []), gym];
  setMeta({ gyms, lastGymId: state.meta.lastGymId ?? gym.id });
  return gym;
}

export function renameGym(id, name) {
  setMeta({ gyms: (state.meta.gyms ?? []).map((g) => (g.id === id ? { ...g, name: String(name).trim() } : g)) });
}

/** Sessions keep their gymId — history is never rewritten; the label falls back. */
export function removeGym(id) {
  const gyms = (state.meta.gyms ?? []).filter((g) => g.id !== id);
  const subs = { ...(state.meta.substitutions ?? {}) };
  delete subs[id];
  setMeta({ gyms, substitutions: subs, lastGymId: state.meta.lastGymId === id ? (gyms[0]?.id ?? null) : state.meta.lastGymId });
}

export const gymName = (id) =>
  id == null ? null : ((state.meta.gyms ?? []).find((g) => g.id === id)?.name ?? 'Deleted gym');

/** "Always at this gym": swap `exerciseId` for `altId` whenever a session is resolved there. */
export function setSubstitution(gymId, exerciseId, altId) {
  if (gymId == null) return;
  const subs = { ...(state.meta.substitutions ?? {}) };
  const forGym = { ...(subs[gymId] ?? {}) };
  if (altId == null || altId === exerciseId) delete forGym[exerciseId];
  else forGym[exerciseId] = altId;
  subs[gymId] = forGym;
  setMeta({ substitutions: subs });
}

/**
 * Add an exercise the catalogue does not have. Returns the stored record.
 *
 * The id is derived from the name and made unique, because ids are permanent:
 * two machines both called "Row" must not end up sharing a history.
 */
export function addCustomExercise(spec) {
  const existing = state.meta.customExercises ?? {};
  let id = `${CUSTOM_PREFIX}${slugify(spec.name)}`;
  for (let n = 2; existing[id]; n++) id = `${CUSTOM_PREFIX}${slugify(spec.name)}-${n}`;
  const ex = defineCustomExercise({ ...spec, id });
  if (!ex) return null;
  setMeta({ customExercises: { ...existing, [id]: ex } });
  return ex;
}

/** Rename or retire one. History keeps the id, so nothing logged is lost. */
export function updateCustomExercise(id, patch) {
  const existing = state.meta.customExercises ?? {};
  if (!existing[id]) return null;
  const next = { ...existing[id], ...patch };
  setMeta({ customExercises: { ...existing, [id]: next } });
  return next;
}

/**
 * Station tags seen for an exercise, most recent first. With a gym set, only
 * that gym's; with none configured, every station it has been logged on — the
 * tag is what keeps the numbers comparable either way.
 */
export function stationsFor(exerciseId, gymId) {
  const seen = [];
  for (const row of state.index.get(exerciseId) ?? []) {
    if (gymId != null && row.gymId !== gymId) continue;
    if (row.station && !seen.includes(row.station)) seen.push(row.station);
  }
  return seen;
}

export function removeSet(sessionId, entryId, setId) {
  return updateSession(sessionId, (s) => {
    const entry = s.entries.find((e) => e.entryId === entryId);
    if (entry && entry.sets.length > 1) {
      entry.sets = entry.sets.filter((x) => x.setId !== setId);
    }
  });
}

export function completeSession(id, patch = {}) {
  return updateSession(
    id,
    (s) => {
      Object.assign(s, patch);
      s.status = 'completed';
      s.completedAt = Date.now();
      // Sets left untouched are dropped rather than recorded as zeros — an unlogged
      // set is a set you did not do, not a set of nothing.
      for (const entry of s.entries ?? []) {
        entry.sets = entry.sets.filter((x) => x.done);
      }
      state.meta.sessionsSinceExport = (state.meta.sessionsSinceExport ?? 0) + 1;
      metaDirty = true;
    },
    { immediate: true },
  );
}

/** Record a session as deliberately missed. Advances the cursor; stays in history. */
export function skipSession(resolved, opts = {}) {
  const s = startSession(resolved, opts);
  return updateSession(
    s.id,
    (x) => {
      x.status = 'skipped';
      x.completedAt = Date.now();
      x.entries = [];
      x.notes = opts.reason ?? '';
    },
    { immediate: true },
  );
}

export function abandonSession(id) {
  const i = state.sessions.findIndex((s) => s.id === id);
  if (i === -1) return;
  state.sessions.splice(i, 1);
  touch(id);
  rebuildIndex();
  notify();
}

export function deleteSession(id) {
  abandonSession(id);
}

// ---------------------------------------------------------------------------
// Structured programs (core/plans.js)
// ---------------------------------------------------------------------------

const PACK_ID = 'programs';

/** Load the private programs file. Replaces an earlier one; logs are untouched. */
export async function importPack(raw) {
  const r = validatePack(raw);
  if (!r.ok) return r;
  // A program that has been trained must stay readable.
  const logs = state.meta.programLogs ?? [];
  if (!logs.every((l) => findProgram(r.pack, l.programId))) return { ok: false, errors: ['That file does not contain a program you have already logged.'] };
  if (!packFitsLogs(r.pack, state.sessions, logs)) {
    return { ok: false, errors: ['That file changes workouts you have already logged, so your place and history would be lost. Nothing was changed.'] };
  }
  await db.put(db.STORES.packs, { id: PACK_ID, pack: r.pack });
  state.pack = r.pack;
  setPackExercises(r.pack.exercises);
  notify();
  return r;
}

export const programLog = (id) => (state.meta.programLogs ?? []).find((l) => l.id === id) ?? null;
export const programOf = (log) => findProgram(state.pack, log?.programId);

/** A log's display name; numbered when a program has been started more than once. */
export function logName(id) {
  if (id == null) return 'Old program';
  const log = programLog(id);
  const name = programOf(log)?.name ?? 'Removed program';
  const same = (state.meta.programLogs ?? []).filter((l) => l.programId === log?.programId);
  const n = same.findIndex((l) => l.id === id) + 1;
  return n > 1 ? `${name} (${n})` : name;
}

/** Begin a new time through a program. It becomes the one Today serves. */
export function startProgram(programId, days) {
  const program = findProgram(state.pack, programId);
  if (!program) return null;
  const log = {
    id: newId('log'), programId, startedAt: trainingDate(), updatedAt: Date.now(),
    days: days ?? defaultDays(program.workouts.length), swaps: {}, startedFrom: state.meta.activeLogId ?? null,
  };
  setMeta({ programLogs: [...(state.meta.programLogs ?? []), log], activeLogId: log.id });
  return log;
}

/** Switch to an existing log, keeping its place; null goes back to the old program. */
export const activateLog = (id) => setMeta({ activeLogId: id });

function patchLog(id, patch) {
  setMeta({
    programLogs: (state.meta.programLogs ?? []).map((l) => (l.id === id ? { ...l, ...patch, updatedAt: Date.now() } : l)),
  });
}
export const setLogDays = (id, days) => patchLog(id, { days });

/** Remove a log nothing has been recorded in: a program started by mistake. */
export function removeEmptyLog(id) {
  if (state.sessions.some((s) => s.programRef?.logId === id)) return false;
  const before = programLog(programLog(id)?.startedFrom)?.id ?? null;
  setMeta({
    programLogs: (state.meta.programLogs ?? []).filter((l) => l.id !== id),
    activeLogId: state.meta.activeLogId === id ? before : state.meta.activeLogId,
  });
  return true;
}

/** The weight to chase on a lift (core/ranks.js); null drops it. */
export function setStrengthGoal(key, goal) {
  const { [key]: _, ...others } = state.meta.strengthGoals ?? {};
  setMeta({ strengthGoals: goal ? { ...others, [key]: goal } : others });
}

/** A lift whose every set turned out to be on another machine takes its goal along. */
function moveGoal(exerciseId, from, to) {
  const goals = state.meta.strengthGoals ?? {};
  const [old, now] = [liftKey(exerciseId, from), liftKey(exerciseId, to)];
  if (!goals[old] || goals[now] || state.index.get(exerciseId)?.some((r) => r.logId != null && liftKey(exerciseId, r) === old)) return;
  const { [old]: goal, ...others } = goals;
  setMeta({ strengthGoals: { ...others, [now]: goal } });
}

const gymKey = (gymId) => gymId ?? 'any';
/** Standing swaps at a gym. Those made before there were gyms hold until the gym has its own. */
const swapsAt = (log, gymId) => log?.swaps?.[gymKey(gymId)] ?? log?.swaps?.any ?? {};

const planCtx = (log, gymId) => ({
  logId: log.id,
  gymId: gymId ?? null,
  machines: state.machines,
  rows: (exerciseId) => state.index.get(exerciseId) ?? [],
  swaps: swapsAt(log, gymId),
});

export function resolveWorkout(week, workoutKey, log = activeLog(state.meta)) {
  return resolvePlanWorkout(programOf(log), week, workoutKey, planCtx(log, state.meta.lastGymId));
}

const untouched = (entry) => !entry.sets.some((x) => x.done);

/** One line of an open workout as it would be served now, or null when its program is gone. */
function resolveLine(s, idx, over) {
  const entry = s.entries[idx];
  const snapEntry = s.prescriptionSnapshot.entries[idx];
  const log = programLog(s.programRef.logId);
  const program = programOf(log);
  const slot =
    program?.workouts.find((w) => w.key === s.programRef.workoutKey)?.slots.find((x) => x.key === entry.slotKey) ??
    snapEntry.addedSlot;
  if (!slot) return null;
  const resolved = resolveSlot(program, slot, { ...planCtx(log, s.gymId), week: s.programRef.week, order: idx }, over);
  if (snapEntry.addedSlot) Object.assign(resolved, { added: true, addedSlot: slot });
  return resolved;
}

/** Re-resolve one line of an open workout: a swap, or a different machine. */
function reresolveSlot(s, idx, over) {
  const entry = s.entries[idx];
  const resolved = resolveLine(s, idx, over);
  if (!resolved) return;
  s.prescriptionSnapshot.entries[idx] = resolved;
  s.entries[idx] = { ...entryFromPlanned(resolved, entry.entryId, idx), ...(entry.added ? { added: true } : {}) };
}

/** Swap a line's exercise. `standing` keeps it for the rest of this program at this gym. */
export function swapPlanExercise(sessionId, entryId, exerciseId, { standing = false } = {}) {
  const s = getSession(sessionId);
  const idx = s?.entries.findIndex((e) => e.entryId === entryId) ?? -1;
  if (idx < 0 || !untouched(s.entries[idx])) return;
  const log = programLog(s.programRef.logId);
  if (standing && log) {
    const key = gymKey(s.gymId);
    const forGym = { ...swapsAt(log, s.gymId) };
    const programmed = s.entries[idx].swappedFrom ?? s.entries[idx].exerciseId;
    if (exerciseId === programmed) delete forGym[s.entries[idx].slotKey];
    else forGym[s.entries[idx].slotKey] = exerciseId;
    patchLog(log.id, { swaps: { ...(log.swaps ?? {}), [key]: forGym } });
  }
  updateSession(sessionId, (x) => reresolveSlot(x, idx, { exerciseId }));
}

/**
 * Say which machine a line is done on. Before the first set it re-reads that
 * machine's own numbers. Afterwards the sets done keep theirs, since only what
 * they were lifted on is being corrected, but nothing of the other machine may
 * stay in the sets still to do.
 */
export function setEntryMachine(sessionId, entryId, machineId) {
  const m = machineById(machineId);
  const s = getSession(sessionId);
  const idx = s?.entries.findIndex((e) => e.entryId === entryId) ?? -1;
  if (idx < 0) return;
  const { exerciseId, machineId: before } = s.entries[idx];
  if (m && !m.exerciseIds?.includes(exerciseId)) saveMachine({ ...m, exerciseIds: [...(m.exerciseIds ?? []), exerciseId] });
  updateSession(sessionId, (x) => {
    if (x.status === 'in_progress' && untouched(x.entries[idx])) reresolveSlot(x, idx, { exerciseId, machineId: machineId ?? null });
    else {
      const entry = x.entries[idx];
      const changed = (entry.machineId ?? null) !== (machineId ?? null);
      entry.machineId = machineId ?? null;
      const snapEntry = x.prescriptionSnapshot?.entries?.[idx];
      if (snapEntry) snapEntry.machineId = machineId ?? null;
      const now = changed && x.status === 'in_progress' ? resolveLine(x, idx, { exerciseId, machineId: machineId ?? null }) : null;
      if (now) {
        Object.assign(snapEntry, { lastTime: now.lastTime, hint: now.hint, suggestion: now.suggestion });
        // With no history on this machine, the set just done on it is the guide.
        const lifted = entry.sets.findLast((set) => set.done).weightKg;
        entry.sets.forEach((set, i) => {
          if (set.done) return;
          const plan = now.plannedSets[Math.min(i, now.plannedSets.length - 1)];
          Object.assign(set, { weightKg: now.lastTime ? plan.weightKg : lifted, targetReps: plan.targetReps, targetSeconds: plan.targetSeconds });
        });
      }
    }
  }, { immediate: true });
  if (s.status === 'completed') moveGoal(exerciseId, { machineId: before, gymId: s.gymId }, { machineId, gymId: s.gymId });
}

/** The gym changed: every line not started yet is re-read for the new one. */
function reresolvePlanSession(sessionId) {
  updateSession(sessionId, (s) => {
    if (s.status !== 'in_progress') return;
    const swaps = swapsAt(programLog(s.programRef.logId), s.gymId);
    s.entries.forEach((e, i) => {
      if (!untouched(e)) return;
      reresolveSlot(s, i, { exerciseId: swaps[e.slotKey] ?? e.swappedFrom ?? e.exerciseId });
    });
  });
}

/** "+ Add exercise" in a program workout: two sets, logged like any other line. */
function addPlanEntry(s, exerciseId) {
  const log = programLog(s.programRef.logId);
  const program = programOf(log);
  if (!program) return;
  const order = s.entries.length;
  // The same exercise added twice is two lines, with two histories.
  const base = `added:${exerciseId}`;
  const n = s.entries.filter((e) => e.slotKey === base || e.slotKey?.startsWith(`${base}:`)).length;
  const slot = {
    key: n ? `${base}:${n + 1}` : base, exerciseId, repMin: 8, repMax: 12, restSec: 90, alternatives: [],
    weeks: Array.from({ length: program.weeks }, () => ({ sets: 2, rir: [1, 1] })),
  };
  const resolved = resolveSlot(program, slot, { ...planCtx(log, s.gymId), week: s.programRef.week, order });
  Object.assign(resolved, { added: true, addedSlot: slot });
  s.prescriptionSnapshot.entries = [...s.prescriptionSnapshot.entries, resolved];
  s.entries.push({ ...entryFromPlanned(resolved, `e${order}-${Date.now().toString(36)}`, order), added: true });
}

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

/** True while the last change to a machine has not reached the phone's storage. */
export const machineUnsaved = (id) => dirtyMachines.has(id);

export const machineById = (id) => (id == null ? null : (state.machines.find((m) => m.id === id) ?? null));
/** A removed machine keeps its history; only the name and photo are gone. */
export const machineName = (id) => (id == null ? null : (machineById(id)?.name ?? 'Removed machine'));

/** Create or update one. Written straight through: a photo is not worth a debounce. */
export function saveMachine({ id, name, gymId = null, exerciseIds = [], photo = null }) {
  const old = machineById(id);
  const m = {
    id: old?.id ?? newId('mc'), name: String(name).trim(), gymId, exerciseIds, photo,
    createdAt: old?.createdAt ?? Date.now(), updatedAt: Date.now(),
  };
  state.machines = [...state.machines.filter((x) => x.id !== m.id), m];
  dirtyMachines.add(m.id);
  flush();
  notify();
  return m;
}

export function deleteMachine(id) {
  state.machines = state.machines.filter((m) => m.id !== id);
  dirtyMachines.add(id);
  flush();
  notify();
}

// ---------------------------------------------------------------------------
// Bulk operations (import)
// ---------------------------------------------------------------------------

export async function replaceAllData(meta, sessions, { routes = null, machines = null, pack = null } = {}) {
  const next = {
    meta: { ...DEFAULT_META, ...meta, schemaVersion: SCHEMA_VERSION },
    sessions: [...sessions].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startedAt ?? 0) - (b.startedAt ?? 0),
    ),
    ...(routes ? { routes: [...routes].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)) } : {}),
    ...(machines ? { machines: [...machines] } : {}),
  };
  // Nothing older may still be on its way to the database when the import lands.
  await flush();
  await db.replaceStores({
    ...next,
    meta: [{ key: 'meta', value: next.meta }],
    ...(pack ? { packs: [{ id: PACK_ID, pack }] } : {}),
  });
  Object.assign(state, next, pack ? { pack } : {});
  // The registries feed the pure layer; without this an imported custom
  // exercise or step size only takes effect after a relaunch.
  setIncrementOverrides(state.meta.increments);
  setCustomExercises(state.meta.customExercises);
  setPackExercises(state.pack?.exercises);
  rebuildIndex();
  notify();
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const getRoute = (id) => state.routes.find((r) => r.id === id) ?? null;

/** Create or update a route. Persisted immediately — a route is a few hundred bytes. */
export function saveRoute({ id, name, waypoints }) {
  const existing = id ? getRoute(id) : null;
  const route = makeRoute({ id: existing?.id ?? id ?? newId('rt'), name, waypoints });
  if (existing) route.createdAt = existing.createdAt;
  state.routes = [route, ...state.routes.filter((r) => r.id !== route.id)];
  db.put(db.STORES.routes, route).catch((e) => console.error('route persist failed', e));
  notify();
  return route;
}

export function deleteRoute(id) {
  state.routes = state.routes.filter((r) => r.id !== id);
  db.del(db.STORES.routes, id).catch((e) => console.error('route delete failed', e));
  notify();
}

/** Snapshot current data before a destructive import. Keeps the last 3. */
export async function snapshotBackup(payload, label) {
  const rec = { id: newId('bk'), createdAt: Date.now(), label, payload };
  await db.put(db.STORES.backups, rec);
  const all = await db.getAll(db.STORES.backups);
  const stale = all.sort((a, b) => b.createdAt - a.createdAt).slice(3);
  for (const s of stale) await db.del(db.STORES.backups, s.id);
  return rec;
}

export const listBackups = () =>
  db.getAll(db.STORES.backups).then((r) => r.sort((a, b) => b.createdAt - a.createdAt));
