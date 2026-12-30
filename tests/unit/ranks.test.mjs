import test from 'node:test';
import assert from 'node:assert/strict';
import { miniPack } from '../fixtures/mini-pack.mjs';
import { mkSession, mkSet } from './_fixtures.mjs';
import { setPackExercises } from '../../src/program/exercises.js';
import { findProgram } from '../../src/core/plans.js';
import { mergeMeta, DEFAULT_META } from '../../src/core/schema.js';
import { RANKS, liftKey, bestWeight, rankSteps, liftRank, programLifts, overallRank, suggestGoal, ghostOf, raceResult, race, workoutFeats } from '../../src/core/ranks.js';

const pack = miniPack();
setPackExercises(pack.exercises);
const alpha = findProgram(pack, 'alpha');
const log = { id: 'L1', programId: 'alpha' };

const sets = (...xs) => xs.map(([weightKg, reps]) => mkSet({ weightKg, reps }));
const row = (sessionId, xs, o = {}) => ({ sessionId, date: '2026-01-05', logId: 'L1', slotKey: 'lower-1', gymId: null, machineId: null, light: false, sets: sets(...xs), ...o });
const squat = (...rows) => new Map([['tp:squat', rows]]); // newest first
const at = (id, week, xs, o = {}) => mkSession({ id, programRef: { logId: 'L1', week, workoutKey: 'lower', isDeload: week === 1 }, entries: [{ exerciseId: 'tp:squat', slotKey: 'lower-1', sets: sets(...xs) }], ...o });

test('a machine is a lift of its own; a barbell is one lift everywhere', () => {
  assert.equal(liftKey('tp:squat', { gymId: 'g1' }), 'tp:squat');
  assert.notEqual(liftKey('tp:row-machine', { machineId: 'm1' }), liftKey('tp:row-machine', { machineId: 'm2' }));
  assert.notEqual(liftKey('tp:row-machine', { gymId: 'g1' }), liftKey('tp:row-machine', { gymId: 'g2' }));
  assert.equal(liftKey('tp:row-machine'), 'tp:row-machine|gym:');
});

test('a weight counts only with the reps the goal asks for', () => {
  assert.equal(bestWeight(sets([100, 5], [90, 6]), 6), 90);
  assert.equal(bestWeight(sets([100, 5]), 6), null);
});

test('the ranks run from the first weight to the goal, on weights that can be loaded', () => {
  const steps = rankSteps(60, 80, 2.5);
  assert.deepEqual(steps.map((s) => s.name), RANKS);
  assert.deepEqual(steps.map((s) => s.weightKg), [60, 65, 67.5, 70, 72.5, 75, 77.5, 80]);
  // A goal two steps away: ranks share weights, and none passes the goal.
  assert.deepEqual(rankSteps(60, 65, 2.5).map((s) => s.weightKg), [60, 62.5, 62.5, 62.5, 65, 65, 65, 65]);
});

test('only the weight lifted moves a rank, and it never drops', () => {
  const goal = { weightKg: 80, reps: 6 };
  assert.equal(liftRank([row('a', [[60, 5]])], goal, 2.5), null);
  assert.equal(liftRank([row('a', [[60, 6]])], goal, 2.5).rank, 0);
  const climbed = liftRank([row('c', [[60, 8]]), row('b', [[70, 6]]), row('a', [[60, 6]])], goal, 2.5);
  assert.equal(RANKS[climbed.rank], 'Gold');
  assert.equal(climbed.next.weightKg, 72.5);
  assert.equal(climbed.progress, 0.5);
  const reached = liftRank([row('b', [[82.5, 6]]), row('a', [[60, 6]])], goal, 2.5);
  assert.equal(RANKS[reached.rank], 'Legend');
  assert.equal(reached.next, null);
  assert.equal(reached.progress, 1);
  // The goal keeps the increment it was set with, so changing it later moves no rank.
  const kept = { weightKg: 80, reps: 6, increment: 2.5 };
  assert.equal(liftRank([row('b', [[65, 6]]), row('a', [[60, 6]])], kept, 10).rank, 1);
  // A goal at or under the first weight is already reached.
  assert.equal(liftRank([row('a', [[60, 6]])], { weightKg: 60, reps: 6 }, 2.5).progress, 1);
});

test('a lift starts from its first full week, and from the heavier of two lines in it', () => {
  const rows = [row('b', [[60, 20]], { slotKey: 'lower-2' }), row('b', [[90, 6]]), row('a', [[70, 6]], { light: true })];
  assert.equal(liftRank(rows, { weightKg: 120, reps: 6 }, 2.5).start, 90);
  // No rank from light weeks alone: it would drop when the first full week moves the start.
  assert.equal(liftRank(rows.slice(2), { weightKg: 120, reps: 6 }, 2.5), null);
});

test('the list holds the weight lifts of this log, and an earlier log still counts for strength', () => {
  const index = new Map([
    ['tp:squat', [row('b', [[90, 6]]), row('a', [[100, 6]], { logId: 'L0' }), row('z', [[200, 6]], { logId: null })]],
    ['tp:row-machine', [row('b', [[50, 7]], { slotKey: 'upper-1', machineId: 'm1' }), row('a', [[70, 7]], { slotKey: 'upper-1', machineId: 'm2' })]],
    ['tp:curl', [row('b', [[12, 9]], { slotKey: 'added:tp:curl' })]],
    ['tp:cable-row', [row('b', [[40, 9]], { slotKey: 'added:tp:cable-row' })]],
    ['tp:hang', [row('b', [], { slotKey: 'lower-3', sets: [mkSet({ seconds: 30 })] })]],
    ['tp:pressdown', [row('a', [[30, 9]], { logId: 'L0', slotKey: 'upper-3' })]],
  ]);
  const lifts = programLifts(index, log, alpha, { 'tp:squat': { weightKg: 120, reps: 6 } });
  assert.deepEqual(lifts.map((l) => l.key), ['tp:row-machine|machine:m1', 'tp:row-machine|machine:m2', 'tp:curl', 'tp:pressdown|gym:', 'tp:squat', 'tp:cable-row|gym:']);
  assert.equal(lifts[4].best, 100);
  assert.equal(lifts[4].rank.start, 100);
  assert.equal(lifts[0].rank, null);
  assert.equal(lifts[0].reps, 6);
  assert.equal(lifts[5].reps, 8);
  // A new program lists what it asks for, or was swapped to, before it is logged.
  const beta = findProgram(pack, 'beta');
  assert.deepEqual(programLifts(index, { id: 'L9' }, beta).map((l) => l.exerciseId), ['tp:row-machine', 'tp:row-machine']);
  assert.ok(programLifts(index, { id: 'L9', swaps: { any: { 'full-1': 'tp:squat' } } }, beta).some((l) => l.exerciseId === 'tp:squat'));
  // An extra line one day does not change the reps the program asks for.
  const extra = programLifts(squat(row('b', [[60, 10]], { slotKey: 'added:tp:squat' }), row('a', [[100, 6]])), log, alpha)[0];
  assert.deepEqual([extra.reps, extra.best], [6, 100]);
  assert.equal(programLifts(squat(row('a', [[100, 3]])), log, alpha)[0].best, null);
});

test('the overall rank is the average, and names the lift closest to its next', () => {
  assert.equal(overallRank([{ rank: null }]), null);
  const lift = (name, rank, best, next) => ({ name, increment: 2.5, goal: {}, rank: { rank, best, next: next && { weightKg: next } } });
  const o = overallRank([lift('far', 1, 60, 70), lift('near', 2, 60, 62.5), lift('done', 7, 90, null)]);
  assert.equal(o.rank, 3);
  assert.equal(o.reached, 1);
  assert.equal(overallRank([lift('done', 7, 90, null), { goal: {}, rank: null }, { goal: null, rank: null }]).goals, 2);
  assert.equal(o.closest.name, 'near');
  assert.equal(overallRank([lift('done', 7, 90, null)]).closest, null);
});

test('the suggested goal is a tenth up, and at least two steps', () => {
  assert.equal(suggestGoal(100, 2.5), 110);
  assert.equal(suggestGoal(10, 2), 14);
  assert.equal(suggestGoal(0, 2.5), 5);
});

test('the ghost is the last full week in range on this line, before this workout', () => {
  const now = at('now', 4, []);
  const entry = now.entries[0];
  const light = row('l', [[50, 8]], { light: true });
  const failed = row('f', [[70, 4]]);
  const full = row('u', [[65, 7]]);
  assert.equal(ghostOf([light, failed, full], now, entry, 6), full);
  assert.equal(ghostOf([light, failed], now, entry, 6), failed);
  assert.equal(ghostOf([light], now, entry, 6), null);
  assert.equal(ghostOf([row('x', [[65, 7]], { slotKey: 'lower-2' }), row('y', [[65, 7]], { logId: 'L2' })], now, entry, 6), null);
  // The same exercise on two lines of one workout: neither is the other's ghost.
  assert.equal(ghostOf([row('now', [[70, 6]], { slotKey: 'lower-2' }), row('now', [[70, 6]]), full], now, entry, 6), full);
  // Looking back at a finished workout: later ones are not its ghost.
  assert.equal(ghostOf([row('later', [[80, 8]]), row('now', [[70, 6]]), full], now, entry, 6), full);
});

test('beaten means heavier inside the range, or more reps at that weight', () => {
  const ghost = sets([60, 8], [60, 7]);
  assert.equal(raceResult(sets([62.5, 6], [62.5, 6]), ghost, 6), 'beaten');
  assert.equal(raceResult(sets([62.5, 6], [62.5, 5]), ghost, 6), 'beaten');
  assert.equal(raceResult(sets([70, 3], [70, 3]), ghost, 6), 'behind');
  // A set short of the range sets no weight to beat, on either side.
  assert.equal(raceResult(sets([95, 9], [95, 9]), sets([100, 6], [90, 10]), 8), 'beaten');
  assert.equal(raceResult(sets([105, 6], [100, 12], [100, 13]), sets([100, 10], [100, 10], [100, 10]), 8), 'beaten');
  assert.equal(raceResult(sets([60, 6]), sets([70, 4]), 6), 'beaten');
  assert.equal(raceResult(sets([70, 5]), sets([70, 4]), 6), 'beaten');
  assert.equal(raceResult(sets([75, 3]), sets([70, 4]), 6), 'behind');
  // Dropping the weight after one good set is not a win, and a set beyond the plan changes nothing.
  assert.equal(raceResult(sets([100, 9], [90, 8], [90, 8]), sets([100, 8], [100, 8], [100, 8]), 6), 'behind');
  assert.equal(raceResult(sets([100, 8], [100, 8], [90, 10]), sets([100, 8], [100, 8], [100, 8]), 6, 2), 'level');
  assert.equal(raceResult(sets([80, 10], [90, 8]), sets([90, 8]), 6), 'level');
  // Fewer sets asked for than last time: the ghost's heaviest still has to be beaten.
  assert.equal(raceResult(sets([95, 8], [95, 8]), sets([90, 8], [90, 8], [100, 8]), 6, 2), 'behind');
  // One set fewer or more was the program's choice; a lighter second set was not.
  assert.equal(raceResult(sets([60, 8]), ghost, 6), 'level');
  assert.equal(raceResult(sets([60, 8], [60, 7], [60, 6]), ghost, 6), 'level');
  assert.equal(raceResult(sets([60, 8], [55, 8]), ghost, 6), 'behind');
  assert.equal(raceResult(sets([60, 8], [60, 8]), ghost, 6), 'beaten');
  assert.equal(raceResult(sets([60, 8], [60, 7]), ghost, 6), 'level');
  assert.equal(raceResult(sets([60, 7], [60, 7]), ghost, 6), 'behind');
  assert.equal(raceResult(sets([55, 12], [55, 12]), ghost, 6), 'behind');
});

test('no race in a light week, on a hold or on a first time, and no result before the last set', () => {
  const index = squat(row('a', [[60, 8], [60, 7]]));
  assert.equal(race(index, alpha, at('n', 1, []), at('n', 1, []).entries[0]), null);
  assert.equal(race(index, alpha, at('n', 2, []), { exerciseId: 'tp:hang', slotKey: 'lower-3', sets: [] }), null);
  assert.equal(race(new Map(), alpha, at('n', 2, []), at('n', 2, []).entries[0]), null);
  const cut = at('n', 2, [[62.5, 7]]);
  assert.equal(race(index, alpha, cut, cut.entries[0]).result, 'beaten'); // its second set was deleted
  // Stopped after one good set of two: at the same weight that is not a win.
  const short = { ...at('n', 2, [[60, 9]]), prescriptionSnapshot: { entries: [{ plannedSets: [{}, {}] }] } };
  assert.equal(race(index, alpha, short, short.entries[0]).result, 'behind');
  const half = at('n', 2, [[62.5, 7]]);
  half.entries[0].sets.push(mkSet({ done: false }));
  assert.equal(race(index, alpha, half, half.entries[0]).result, null);
  // Asked for one set where the ghost did two: that one decides it.
  const fewer = { ...half, prescriptionSnapshot: { entries: [{ plannedSets: [{}] }] } };
  assert.equal(race(index, alpha, fewer, fewer.entries[0]).result, 'beaten');
  // A set the athlete added last time is not one to beat.
  const extra = squat(row('a', [[60, 8], [60, 7], [70, 6]], { planned: 2 }));
  assert.equal(race(extra, alpha, half, half.entries[0]).ghost.sets.length, 2);
  const full = at('n', 2, [[62.5, 7], [62.5, 6]]);
  assert.equal(race(extra, alpha, full, full.entries[0]).result, 'beaten');
  assert.equal(race(index, alpha, full, full.entries[0]).result, 'beaten');
});

test('a finished workout reports its new bests, ranks and ghosts', () => {
  const goals = { 'tp:squat': { weightKg: 80, reps: 6 } };
  const s = at('b', 2, [[65, 7], [65, 6]]);
  const before = row('a', [[60, 8], [60, 8]]);
  const f = workoutFeats(squat({ ...row('b', []), sets: s.entries[0].sets }, before), log, alpha, goals, s);
  assert.equal(f.lifts.length, 1);
  assert.deepEqual([f.lifts[0].previous, f.lifts[0].best, f.lifts[0].newBest, f.lifts[0].rankUp], [60, 65, true, true]);
  assert.deepEqual([f.raced, f.beaten], [1, 1]);
  const first = workoutFeats(squat({ ...row('b', []), sets: s.entries[0].sets }), log, alpha, goals, s);
  assert.deepEqual([first.lifts[0].newBest, first.lifts[0].rankUp, first.raced], [false, false, 0]);
  // A goal reached in the workout that earns the first rank is announced.
  const light = row('a', [[50, 8]], { light: true });
  const reached = workoutFeats(squat({ ...row('b', []), sets: s.entries[0].sets }, light), log, alpha, { 'tp:squat': { weightKg: 65, reps: 6 } }, s);
  assert.deepEqual([RANKS[reached.lifts[0].rank.rank], reached.lifts[0].rankUp], ['Legend', true]);
  // The first workout of a new program is measured against the program before it.
  const next = workoutFeats(squat({ ...row('b', []), sets: s.entries[0].sets }, { ...before, logId: 'L0' }), log, alpha, goals, s);
  assert.deepEqual([next.lifts[0].previous, next.lifts[0].newBest, next.lifts[0].rankUp], [60, true, true]);
  // Two rep ranges, no goal: today's 65 is no new best when 65 was done on this line before.
  const twice = squat({ ...row('b', []), sets: s.entries[0].sets }, row('a', [[40, 20]], { slotKey: 'lower-2' }), row('z', [[65, 8]]));
  assert.equal(workoutFeats(twice, log, alpha, {}, s).lifts[0].newBest, false);
});

test('goals come along in a merge import, and the phone wins', () => {
  const m = mergeMeta({ ...DEFAULT_META, strengthGoals: { a: 1 } }, { ...DEFAULT_META, strengthGoals: { a: 2, b: 3 } });
  assert.deepEqual(m.strengthGoals, { a: 1, b: 3 });
});
