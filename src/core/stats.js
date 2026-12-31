/**
 * Series builders for the progress screens. DOM-free, pure.
 * Everything here takes the raw session list and returns plain arrays ready to plot.
 */

import { getExercise, MUSCLE_LABELS } from '../program/exercises.js';
import { bestE1rm, effectiveLoad, e1rm, paceSecPerKm } from './progression.js';
import { startOfWeek, daysBetween, trainingDate } from './dates.js';

const completed = (sessions) =>
  [...sessions].filter((s) => s.status === 'completed').sort((a, b) => (a.date < b.date ? -1 : 1));

/**
 * Sessions where this exercise was trained as the day's heavy top-set lift.
 *
 * Every main lift is trained twice a week — heavy (top set + back-offs) and
 * volume (8–12s at a much lighter load). Plotting both in one line produces a
 * zigzag between two unrelated loads that reads as wild week-to-week swings.
 * The heavy exposure is the strength signal, so strength charts use only it.
 */
const hasTopSet = (entry) => (entry.sets ?? []).some((x) => x.done && (x.type === 'top' || x.type === 'probe'));

/**
 * Estimated 1RM over time for one exercise, one point per session.
 * For pull-ups the point uses bodyweight + added load, so the line stays honest
 * across bodyweight changes.
 *
 * @param {{heavyOnly?:boolean}} opts
 */
export function e1rmSeries(sessions, exerciseId, opts = {}) {
  const ex = getExercise(exerciseId);
  const out = [];
  for (const s of completed(sessions)) {
    const entry = s.entries?.find((e) => e.exerciseId === exerciseId);
    if (!entry) continue;
    if (opts.heavyOnly && !hasTopSet(entry)) continue;
    const value = bestE1rm(entry.sets ?? [], ex, s.bodyweightKg);
    if (!value) continue;

    let bestSet = null;
    let bestVal = 0;
    for (const set of entry.sets ?? []) {
      if (!set.done || !set.reps) continue;
      const v = e1rm(effectiveLoad(set, ex, s.bodyweightKg), set.reps, set.rpe);
      if (v > bestVal) { bestVal = v; bestSet = set; }
    }

    out.push({
      date: s.date,
      value: Math.round(value * 10) / 10,
      weightKg: bestSet?.weightKg ?? null,
      reps: bestSet?.reps ?? null,
      rpe: bestSet?.rpe ?? null,
      sessionId: s.id,
    });
  }
  return out;
}

/**
 * The estimated 1RM a goal lift's probes show (the glossary's "estimated
 * 1RM"): one point per probe set, never a back-off or a volume day, through
 * the engine's own e1RM formula, which reads RPE when it is logged. Unlike the
 * block reference this can fall, so a bad month shows.
 *
 * A probe's block is the one its session recorded (`programRef.mesocycle` —
 * the "Block N" Today showed when it was lifted). The engine can hand a number
 * out twice (the entry deload and the first block are both 1, and a lift-count
 * fallback can renumber), so a new block starts whenever the recorded number
 * changes or a deload ends, as blockShortfall() splits the ledger. Each block's
 * best probe is the point that counts for it; `best` is the all-time best.
 *
 * Every point carries `systemKg`, the estimate on what was actually moved. For
 * the weighted pull-up that is bodyweight + belt, and `value` is the belt load
 * it implies at one current bodyweight — `bodyweightKg`, else the latest one
 * logged — so a bodyweight change cannot pass for a strength change. With no
 * bodyweight anywhere it is null. For every other lift `value` is `systemKg`.
 *
 * @returns {{ points:Array<{date, block, value, systemKg, sessionId}>, blockBests:Array, best:object|null }}
 */
export function estimated1rmSeries(sessions, exerciseId, { bodyweightKg = null } = {}) {
  const ex = getExercise(exerciseId);
  const isBeltLoaded = ex.loadModel === 'bodyweight_plus';
  const currentBw = bodyweightKg ?? completed(sessions).findLast((s) => s.bodyweightKg != null)?.bodyweightKg ?? null;
  const round = (v) => Math.round(v * 10) / 10;
  const valueOf = (system) => (!isBeltLoaded ? round(system) : currentBw != null ? round(system - currentBw) : null);
  const points = [];
  for (const s of completed(sessions)) {
    for (const entry of s.entries ?? []) {
      if (entry.exerciseId !== exerciseId) continue;
      for (const set of entry.sets ?? []) {
        if (!set.done || set.type !== 'probe' || !set.reps) continue;
        const system = e1rm(effectiveLoad(set, ex, s.bodyweightKg), set.reps, set.rpe);
        points.push({
          date: s.date,
          block: s.programRef?.mesocycle ?? null,
          role: s.programRef?.role ?? null,
          value: valueOf(system),
          systemKg: round(system),
          sessionId: s.id,
        });
      }
    }
  }
  // Ranked on system mass: it orders the same as the belt load, and exists even without a bodyweight.
  const blockBests = [];
  for (const [i, p] of points.entries()) {
    const prev = points[i - 1];
    const newBlock = !prev || p.block !== prev.block || (prev.role === 'deload' && p.role !== 'deload');
    if (newBlock) blockBests.push(p);
    else if (p.systemKg > blockBests.at(-1).systemKg) blockBests[blockBests.length - 1] = p;
  }
  const best = blockBests.reduce((a, p) => (!a || p.systemKg > a.systemKg ? p : a), null);
  return { points, blockBests, best };
}

/** Heaviest working weight actually lifted per session — the number you feel. */
export function topSetSeries(sessions, exerciseId, opts = {}) {
  const out = [];
  for (const s of completed(sessions)) {
    const entry = s.entries?.find((e) => e.exerciseId === exerciseId);
    if (!entry) continue;
    if (opts.heavyOnly && !hasTopSet(entry)) continue;
    let best = null;
    for (const set of entry.sets ?? []) {
      if (!set.done || !set.reps) continue;
      if (!best || (set.weightKg ?? 0) > (best.weightKg ?? 0)) best = set;
    }
    if (best) {
      out.push({ date: s.date, value: best.weightKg ?? 0, reps: best.reps, rpe: best.rpe });
    }
  }
  return out;
}

/**
 * One point per completed run.
 *
 * `variant` filters to 'easy' or 'long'. Charting both together is the same
 * mistake as charting heavy and volume lift exposures on one line: easy runs are
 * short and quick, long runs are long and slow, so a combined series zigzags
 * between two unrelated things and hides the trend inside each.
 */
export function runSeries(sessions, { variant } = {}) {
  return completed(sessions)
    .filter((s) => s.kind === 'run' && s.run?.distanceKm)
    .filter((s) => !variant || s.variant === variant)
    .map((s) => ({
      date: s.date,
      km: s.run.distanceKm,
      sec: s.run.durationSec,
      pace: paceSecPerKm(s.run.distanceKm, s.run.durationSec),
      variant: s.variant,
      effort: s.run.effort ?? null,
      boss: !!s.prescriptionSnapshot?.isBoss,
      walk: !!s.prescriptionSnapshot?.isWalkRun,
      season: s.programRef?.runSeason ?? null,
      hasTrack: (s.run.track?.length ?? 0) > 1,
      sessionId: s.id,
    }));
}

/** How far back an easy run still counts toward the athlete's easy pace. */
export const EASY_PACE_WINDOW_DAYS = 28;

/**
 * The athlete's easy pace: the median s/km of recent easy runs. The median,
 * not the mean, so one walk-run day does not drag it. Null with no recent
 * easy run — a stale pace would quietly mislead a time target.
 */
export function easyPaceSecPerKm(sessions, today = trainingDate()) {
  // A season's long runs are easy runs too, apart from the races
  // and the ones with walk breaks.
  const paces = runSeries(sessions)
    .filter((r) => (r.variant === 'easy' || (r.season && r.variant === 'long' && !r.boss)) && !r.walk && r.pace && r.date <= today && daysBetween(r.date, today) <= EASY_PACE_WINDOW_DAYS)
    .map((r) => r.pace)
    .sort((a, b) => a - b);
  if (!paces.length) return null;
  const mid = Math.floor(paces.length / 2);
  return paces.length % 2 ? paces[mid] : (paces[mid - 1] + paces[mid]) / 2;
}

/** Weekly running distance, Monday-anchored, with empty weeks filled in as zero. */
export function weeklyRunVolume(sessions, today = trainingDate()) {
  const runs = runSeries(sessions);
  if (runs.length === 0) return [];

  const byWeek = new Map();
  for (const r of runs) {
    const wk = startOfWeek(r.date);
    byWeek.set(wk, (byWeek.get(wk) ?? 0) + r.km);
  }

  const weeks = [...byWeek.keys()].sort();
  const first = weeks[0];
  const last = startOfWeek(today);
  const out = [];
  let cursor = first;
  let guard = 0;
  while (cursor <= last && guard++ < 260) {
    out.push({ weekStart: cursor, km: Math.round((byWeek.get(cursor) ?? 0) * 10) / 10 });
    const d = new Date(cursor.slice(0, 4), Number(cursor.slice(5, 7)) - 1, Number(cursor.slice(8, 10)));
    d.setDate(d.getDate() + 7);
    cursor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return out;
}

/** Best effort per session for a core exercise — seconds for holds, reps otherwise. */
export function coreSeries(sessions, exerciseId) {
  const ex = getExercise(exerciseId);
  const isTime = ex.metric === 'time';
  const out = [];
  for (const s of completed(sessions)) {
    // Standalone core sessions and core work attached to a lift day both count.
    const entry = s.entries?.find((e) => e.exerciseId === exerciseId && (s.kind === 'core' || e.group === 'core'));
    if (!entry) continue;
    let best = 0;
    for (const set of entry.sets ?? []) {
      if (!set.done) continue;
      const v = isTime ? (set.seconds ?? 0) : (set.reps ?? 0);
      if (v > best) best = v;
    }
    if (best) out.push({ date: s.date, value: best, unit: isTime ? 's' : 'reps' });
  }
  return out;
}

/** Direct sets per muscle for a given week — every completed working set, credited to the primary muscle. */
export function weeklyVolumeByMuscle(sessions, weekStartDate) {
  const counts = new Map();
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    if (startOfWeek(s.date) !== weekStartDate) continue;
    for (const entry of s.entries ?? []) {
      const ex = getExercise(entry.exerciseId);
      if (!ex.muscle) continue;
      const direct = (entry.sets ?? []).filter((x) => x.done && x.type !== 'warmup').length;
      if (direct) counts.set(ex.muscle, (counts.get(ex.muscle) ?? 0) + direct);
    }
  }
  return [...counts.entries()]
    .map(([muscle, sets]) => ({ muscle, label: MUSCLE_LABELS[muscle] ?? muscle, sets }))
    .sort((a, b) => b.sets - a.sets);
}

/**
 * A muscle's weekly direct-set band, `{ min, max }`, from the program's own
 * content — or null when the program sets none for it (v2 had no bands). The
 * one way any reader gets a band, so Today's sets per muscle (through
 * weekPicture) and the review report cannot drift apart.
 */
export function targetBand(program, muscle) {
  return program.volumeTargets?.[muscle] ?? null;
}

/**
 * Core adherence: of the lift sessions that carry core work at the end, how
 * many actually logged any of it? Below 75% the placement is wrong again
 * (SYNTHESIS §5.4) — the mat programme failed the same way.
 */
export function coreAdherence(sessions, program, { since = null } = {}) {
  const attach = new Set(program.core?.attachTo ?? []);
  if (attach.size === 0) return null;
  const hosts = completed(sessions).filter(
    (s) => s.kind === 'lift' && attach.has(s.dayKey) && (!since || s.date >= since) &&
      (s.entries ?? []).some((e) => e.group === 'core'),
  );
  const done = hosts.filter((s) =>
    (s.entries ?? []).some((e) => e.group === 'core' && (e.sets ?? []).some((x) => x.done)),
  );
  const standalone = completed(sessions).filter((s) => s.kind === 'core' && (!since || s.date >= since)).length;
  return {
    hosts: hosts.length,
    done: done.length,
    pct: hosts.length ? Math.round((done.length / hosts.length) * 100) : null,
    standalone,
    ok: hosts.length === 0 || done.length / hosts.length >= 0.75,
  };
}

/**
 * Easy-run effort by weekday — the data that decides whether the Tuesday run
 * (the day after legs) stays on Tuesday (SYNTHESIS §4.3). CR10 and Talk Test.
 */
export function easyRunEffortByWeekday(sessions, { since = null } = {}) {
  const out = {};
  for (const s of completed(sessions)) {
    if (s.kind !== 'run' || s.variant !== 'easy' || !s.run) continue;
    if (since && s.date < since) continue;
    const dow = new Date(Number(s.date.slice(0, 4)), Number(s.date.slice(5, 7)) - 1, Number(s.date.slice(8, 10))).getDay();
    const row = (out[dow] ??= { dow, runs: 0, rpeSum: 0, rpeN: 0, talkNo: 0, talkN: 0 });
    row.runs++;
    if (s.run.effort) { row.rpeSum += s.run.effort; row.rpeN++; }
    if (s.run.talkTest) { row.talkN++; if (s.run.talkTest === 'no') row.talkNo++; }
  }
  return Object.values(out).map((r) => ({
    dow: r.dow,
    runs: r.runs,
    meanRpe: r.rpeN ? Math.round((r.rpeSum / r.rpeN) * 10) / 10 : null,
    talkNegativePct: r.talkN ? Math.round((r.talkNo / r.talkN) * 100) : null,
  }));
}

/** All-time bests for an exercise. */
export function personalBests(sessions, exerciseId) {
  const ex = getExercise(exerciseId);
  let heaviest = null;
  let bestE1 = null;
  let bestReps = null;

  for (const s of completed(sessions)) {
    const entry = s.entries?.find((e) => e.exerciseId === exerciseId);
    if (!entry) continue;
    for (const set of entry.sets ?? []) {
      if (!set.done) continue;
      const rec = { ...set, date: s.date, bodyweightKg: s.bodyweightKg };
      if (set.reps && (!heaviest || (set.weightKg ?? 0) > (heaviest.weightKg ?? 0))) heaviest = rec;
      if (set.reps && (!bestReps || set.reps > bestReps.reps)) bestReps = rec;
      if (set.reps) {
        const v = e1rm(effectiveLoad(set, ex, s.bodyweightKg), set.reps, set.rpe);
        if (!bestE1 || v > bestE1.value) bestE1 = { ...rec, value: v };
      }
      if (ex.metric === 'time' && set.seconds) {
        if (!bestReps || set.seconds > (bestReps.seconds ?? 0)) bestReps = rec;
      }
    }
  }
  return { heaviest, bestE1rm: bestE1, bestReps };
}

/** Adherence over a trailing window, split by modality. */
export function adherence(sessions, today = trainingDate(), days = 28) {
  const recent = sessions.filter(
    (s) => daysBetween(s.date, today) <= days && daysBetween(s.date, today) >= 0,
  );
  const tally = (kind) => ({
    completed: recent.filter((s) => s.kind === kind && s.status === 'completed').length,
    skipped: recent.filter((s) => s.kind === kind && s.status === 'skipped').length,
  });
  return { days, lift: tally('lift'), run: tally('run'), core: tally('core') };
}

/**
 * Total distance and time for the block of runs that ended at the goal, plus
 * whether the 10K has actually been banked.
 */
export function runMilestones(sessions) {
  const runs = runSeries(sessions);
  const longest = runs.reduce((a, r) => (r.km > (a?.km ?? 0) ? r : a), null);
  const total = runs.reduce((sum, r) => sum + r.km, 0);
  return {
    totalKm: Math.round(total * 10) / 10,
    runCount: runs.length,
    longest,
    hitTenK: runs.some((r) => r.km >= 10),
  };
}
