/**
 * Strength ranks and ghosts, for the structured programs. DOM-free, pure.
 *
 * A rank says how far a lift has come towards the weight the athlete chose for
 * it, and nothing else: attendance, runs and extra sets do not move it. Ranks
 * are worked out from the logged sets on every read. Only the goal is stored.
 *
 * Vocabulary:
 *   lift   — one exercise on one machine (a barbell or dumbbell has no machine,
 *            so it is one lift everywhere). The unit of a goal and a rank
 *   goal   — { weightKg, reps, increment }: that weight for at least that many
 *            reps. The increment is kept so that a later change to it cannot
 *            move the ranks already earned
 *   ghost  — the last time on the same line and machine: the one to beat today
 */

import { getExercise } from '../program/exercises.js';
import { needsMachine, sameLoad } from './plans.js';

/** Lowest first. The first is where the lift started and the last is the goal. */
export const RANKS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Legend'];

/** Reps asked for on an exercise the athlete added, which has no range of its own. */
const ADDED_REP_MIN = 8;

const doneSets = (sets) => (sets ?? []).filter((s) => s.done && s.reps);
const top = (sets) => Math.max(...sets.map((s) => s.weightKg ?? 0));
const tidy = (n) => Math.round(n * 100) / 100;

export function liftKey(exerciseId, { machineId = null, gymId = null } = {}) {
  if (!needsMachine(exerciseId)) return exerciseId;
  return machineId != null ? `${exerciseId}|machine:${machineId}` : `${exerciseId}|gym:${gymId ?? ''}`;
}

/** The heaviest weight done for at least `reps`, or null. */
export function bestWeight(sets, reps) {
  const enough = doneSets(sets).filter((s) => s.reps >= reps);
  return enough.length ? top(enough) : null;
}

export const bestOf = (rows, reps) => bestWeight(rows.flatMap((r) => r.sets), reps);

/**
 * What each rank takes, between the first weight logged and the goal, in steps
 * the bar or stack can actually make. A goal only a few steps away puts two
 * ranks on one weight, and reaching it earns both.
 */
export function rankSteps(start, goal, increment) {
  const last = RANKS.length - 1;
  return RANKS.map((name, i) => {
    const steps = Math.ceil(((goal - start) * i) / last / increment - 1e-9);
    return { name, weightKg: i === last ? goal : tidy(Math.min(goal, start + steps * increment)) };
  });
}

/**
 * @param rows this lift's history, newest first: { sets, light, sessionId }
 * @returns null until a full week has a set with the goal's reps. A light week is
 *   light on purpose: started from there, the ladder would move under a rank.
 */
export function liftRank(rows, goal, increment) {
  const tried = rows.map((r) => ({ light: r.light, sessionId: r.sessionId, kg: bestWeight(r.sets, goal.reps) })).filter((r) => r.kg != null);
  const first = tried.findLast((r) => !r.light);
  if (!first) return null;
  // A workout can hold the exercise twice, heavy and then light: the heavy one counts.
  const start = Math.max(...tried.filter((r) => r.sessionId === first.sessionId).map((r) => r.kg));
  const best = Math.max(...tried.map((r) => r.kg));
  const steps = rankSteps(start, goal.weightKg, goal.increment ?? increment);
  const rank = steps.findLastIndex((s) => best >= s.weightKg);
  return {
    start, best, steps, rank,
    next: steps[rank + 1] ?? null,
    progress: goal.weightKg > start ? Math.min(1, (best - start) / (goal.weightKg - start)) : 1,
  };
}

const slotOf = (program, key) => program.workouts.flatMap((w) => w.slots).find((s) => s.key === key) ?? null;
const repMinOf = (program, key) => slotOf(program, key)?.repMin ?? ADDED_REP_MIN;

/**
 * Every weight lift with history that `log` has trained or its program asks for,
 * in the program's order, with its goal and rank. An earlier program's sets
 * count, since strength carries over, so a new program does not start unranked.
 */
export function programLifts(index, log, program, goals = {}) {
  const slots = program.workouts.flatMap((w) => w.slots);
  const swaps = Object.values(log.swaps ?? {});
  const servedOn = (id) => slots.find((s) => s.exerciseId === id || swaps.some((forGym) => forGym[s.key] === id));
  const lifts = new Map();
  for (const [exerciseId, all] of index) {
    const exercise = getExercise(exerciseId);
    if (exercise.metric !== 'weight_reps') continue;
    const rows = all.filter((r) => r.logId != null && doneSets(r.sets).length);
    for (const key of new Set(rows.map((r) => liftKey(exerciseId, r)))) {
      const own = rows.filter((x) => liftKey(exerciseId, x) === key);
      const here = own.find((x) => x.logId === log.id);
      // The program's own line first, so an extra line added one day changes no
      // rep count. Another program's line keys mean nothing in this one.
      const slot = servedOn(exerciseId) ?? (here ? slotOf(program, here.slotKey) : null);
      if (!here && !slot) continue;
      const r = here ?? own[0];
      const goal = goals[key] ?? null;
      const reps = goal?.reps ?? slot?.repMin ?? ADDED_REP_MIN;
      lifts.set(key, {
        key, exerciseId, name: exercise.name, unit: exercise.unit, increment: exercise.increment,
        machineId: r.machineId ?? null, gymId: r.gymId ?? null, place: slot ? slots.indexOf(slot) : slots.length,
        rows: own, goal, reps, best: bestOf(own, reps),
        rank: goal ? liftRank(own, goal, exercise.increment) : null,
      });
    }
  }
  return [...lifts.values()].sort((a, b) => a.place - b.place);
}

/** The average rank of the lifts that have one, and the lift closest to its next. */
export function overallRank(lifts) {
  const ranked = lifts.filter((l) => l.rank);
  if (!ranked.length) return null;
  const gap = (l) => (l.rank.next.weightKg - l.rank.best) / l.increment;
  const climbing = ranked.filter((l) => l.rank.next).sort((a, b) => gap(a) - gap(b));
  return {
    rank: Math.floor(ranked.reduce((sum, l) => sum + l.rank.rank, 0) / ranked.length),
    goals: lifts.filter((l) => l.goal).length,
    reached: ranked.length - climbing.length,
    closest: climbing[0] ?? null,
  };
}

/** A goal to start the picker from: a tenth more, and never under two steps up. */
export const suggestGoal = (best, increment) => tidy(best + Math.max(2, Math.ceil((Math.abs(best) * 0.1) / increment)) * increment);

// ---------------------------------------------------------------------------
// Ghosts
// ---------------------------------------------------------------------------

/** The sets done in a past workout, without any the athlete added to the plan. */
const askedSets = (r) => doneSets(r.sets).slice(0, r.planned ?? undefined);

/**
 * The time to beat on this line. The last full week, because a light week would
 * be too easy, and rather not one that fell short of the rep range, because the
 * program goes back to the weight before it.
 */
export function ghostOf(rows, session, entry, repMin) {
  const at = rows.findIndex((r) => r.sessionId === session.id);
  const past = rows.slice(at + 1).filter(
    // A workout can hold the exercise twice, and must not race itself.
    (r) => r.sessionId !== session.id && !r.light && r.logId === session.programRef.logId && r.slotKey === entry.slotKey && doneSets(r.sets).length &&
      sameLoad(entry.exerciseId, r, { machineId: entry.machineId, gymId: session.gymId }),
  );
  return past.find((r) => askedSets(r).some((s) => s.reps >= repMin)) ?? past[0] ?? null;
}

/**
 * 'beaten' | 'level' | 'behind': heavier inside the rep range, or more reps at
 * that weight. Only the sets asked for count, best first, because the program
 * can ask for more or fewer than last time. A set asked for and not done has no reps.
 */
export function raceResult(sets, ghostSets, repMin, planned = doneSets(sets).length) {
  const mine = doneSets(sets).slice(0, planned);
  const theirs = doneSets(ghostSets);
  const [a, b] = [bestWeight(mine, repMin), bestWeight(theirs, repMin)];
  if (a !== b && (a == null || b == null)) return a == null ? 'behind' : 'beaten';
  if (a !== b) return a > b ? 'beaten' : 'behind';
  // Neither reached the range: only the same weight can be compared.
  const kg = a ?? top(theirs);
  if (a == null && top(mine) !== kg) return 'behind';
  const n = Math.min(planned, theirs.length);
  const reps = (list) =>
    list.map((x) => ((x.weightKg ?? 0) >= kg ? x.reps : 0)).sort((x, y) => y - x).slice(0, n).reduce((sum, r) => sum + r, 0);
  const lead = reps(mine) - reps(theirs);
  return lead > 0 ? 'beaten' : lead < 0 ? 'behind' : 'level';
}

/**
 * One line of a workout against its ghost, or null when there is nothing to
 * race: a first time, a light week, or an exercise without reps. `result` stays
 * null until every set the program asked for is done or deleted.
 */
export function race(index, program, session, entry) {
  if (session.programRef.isDeload || !['weight_reps', 'reps'].includes(getExercise(entry.exerciseId).metric)) return null;
  const repMin = repMinOf(program, entry.slotKey);
  const ghost = ghostOf(index.get(entry.exerciseId) ?? [], session, entry, repMin);
  if (!ghost) return null;
  const line = session.prescriptionSnapshot?.entries?.[session.entries.indexOf(entry)];
  const sets = askedSets(ghost);
  const planned = line?.plannedSets?.length ?? sets.length;
  // With a planned set deleted, the line is over once nothing is left to do.
  const done = doneSets(entry.sets).length;
  const enough = done >= planned || (done > 0 && entry.sets.every((s) => s.done));
  return { ghost: { date: ghost.date, sets }, result: enough ? raceResult(entry.sets, sets, repMin, planned) : null };
}

/** What a finished workout changed: new best weights, ranks gained, ghosts beaten. */
export function workoutFeats(index, log, program, goals, session) {
  const trained = new Set(session.entries.map((e) => liftKey(e.exerciseId, { machineId: e.machineId, gymId: session.gymId })));
  const lifts = programLifts(index, log, program, goals)
    .filter((l) => trained.has(l.key))
    .map((l) => {
      const earlier = l.rows.filter((r) => r.sessionId !== session.id);
      const previous = bestOf(earlier, l.reps);
      // Without an earlier rank it started at Iron, so a first rank above that is news.
      const was = (l.goal && liftRank(earlier, l.goal, l.increment)?.rank) ?? 0;
      return { ...l, previous, newBest: previous != null && l.best > previous, rankUp: l.rank != null && l.rank.rank > was };
    });
  const races = session.entries.map((e) => race(index, program, session, e)).filter((r) => r?.result);
  return { lifts, raced: races.length, beaten: races.filter((r) => r.result === 'beaten').length };
}
