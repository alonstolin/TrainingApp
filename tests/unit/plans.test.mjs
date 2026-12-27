import test from 'node:test';
import assert from 'node:assert/strict';
import { miniPack } from '../fixtures/mini-pack.mjs';
import { mkSession, mkSet } from './_fixtures.mjs';
import { setPackExercises } from '../../src/program/exercises.js';
import program from '../../src/program/program.v3.js';
import { buildCalendar } from '../../src/core/calendar.js';
import { deriveCursors } from '../../src/core/schedule.js';
import { sessionIntegrity, validateBackup, buildBackup, mergeMeta, migrate, DEFAULT_META, SCHEMA_VERSION } from '../../src/core/schema.js';
import {
  validatePack, findProgram, planCursor, weekInfo, sameLoad, lastMachineFor, suggestPlanSets, resolvePlanWorkout,
  nextPlanEntry, mergePlanCalendar, exerciseScopes, scopeSessions, logProgress, defaultDays, packFitsLogs, mergePacks,
} from '../../src/core/plans.js';

const pack = miniPack();
setPackExercises(pack.exercises);
const alpha = findProgram(pack, 'alpha');
const log = { id: 'L1', programId: 'alpha', startedAt: '2026-01-05', days: [1, 3], swaps: {} };

const sets = (...xs) => xs.map(([weightKg, reps, rpe = 9]) => mkSet({ weightKg, reps, rpe }));
const row = (o) => ({ date: '2026-01-05', sessionId: 'x', logId: 'L1', slotKey: 'upper-1', gymId: 'g1', machineId: 'm1', planned: 2, light: false, ...o });
const planSession = (week, workoutKey, o = {}) =>
  mkSession({ dayKey: `plan:${workoutKey}`, programRef: { programId: 'alpha', logId: 'L1', week, workoutKey, version: 1, dayKey: `plan:${workoutKey}` }, ...o });
const ctx = (rows = [], o = {}) => ({ logId: 'L1', gymId: 'g1', machines: [], rows: (id) => (id === 'tp:row-machine' ? rows : []), ...o });

// ---- the file

test('a programs file is accepted, from text or parsed', () => {
  assert.equal(validatePack(pack).ok, true);
  assert.equal(validatePack(JSON.stringify(pack)).ok, true);
});

test('anything else is refused with a reason, never half-loaded', () => {
  const broken = (f) => {
    const p = miniPack();
    f(p);
    return validatePack(p);
  };
  assert.equal(validatePack('not json').ok, false);
  assert.equal(validatePack({ sessions: [] }).ok, false, 'a backup is not a programs file');
  assert.match(broken((p) => { p.programs[0].workouts[0].slots[0].exerciseId = 'tp:nope'; }).errors[0], /unknown exercise/);
  assert.match(broken((p) => { p.programs[0].workouts[1].slots[0].key = 'upper-1'; }).errors[0], /repeated/);
  assert.match(broken((p) => { p.programs[0].workouts[0].slots[0].weeks.pop(); }).errors[0], /4 weeks/);
  assert.match(broken((p) => { p.programs[0].workouts[0].slots[0].weeks[0].rir = [1]; }).errors[0], /sets or RIR/);
  assert.match(broken((p) => { p.exercises['tp:squat'].video = 'javascript:alert(1)'; }).errors[0], /web link/);
  assert.match(broken((p) => { p.programs[0].workouts[1].key = 'upper'; }).errors[0], /workout key repeated/);
  assert.match(broken((p) => { p.programs[1].id = 'alpha'; }).errors[0], /listed twice/);
  assert.match(broken((p) => { p.programs[0].workouts[0].slots = []; }).errors[0], /no exercises/);
  assert.match(broken((p) => { p.programs[0].workouts[0].slots[0].weeks[0].rir = ['1', null]; }).errors[0], /sets or RIR/);
  assert.match(broken((p) => { p.programs[0].workouts[0].slots[0].weeks[0] = { sets: 1, rir: '1' }; }).errors[0], /sets or RIR/);
});

test('a newer file must still read everything logged', () => {
  const logged = [planSession(2, 'upper', { entries: [
    { exerciseId: 'tp:row-machine', slotKey: 'upper-1', sets: [] },
    { exerciseId: 'custom:mine', slotKey: 'added:custom:mine', added: true, sets: [] },
  ] })];
  const fits = (f = () => {}, l = log) => {
    const p = miniPack();
    f(p);
    return packFitsLogs(p, logged, [l]);
  };
  assert.equal(fits(), true);
  assert.equal(fits((p) => { p.programs.shift(); }), false, 'the program is gone');
  assert.equal(fits((p) => { p.programs[0].workouts[0].key = 'renamed'; }), false);
  assert.equal(fits((p) => { p.programs[0].workouts[0].slots[0].key = 'renamed'; }), false);
  assert.equal(fits((p) => { p.programs[0].weeks = 1; }), false);
  assert.equal(fits((p) => { delete p.exercises['tp:row-machine']; }), false);
  assert.equal(fits((p) => { delete p.exercises['tp:curl']; }, { ...log, swaps: { any: { 'upper-1': 'tp:curl' } } }), false, 'a standing swap needs its exercise');
});

test('two programs files merge, the first winning where both have a program', () => {
  const a = miniPack();
  const b = miniPack();
  a.programs.pop();
  b.programs[0].name = 'Other Alpha';
  assert.deepEqual(mergePacks(a, b).programs.map((p) => p.name), ['Program Alpha', 'Program Beta']);
  assert.equal(mergePacks(null, b), b);
  assert.equal(mergePacks(null, null), null);
});

// ---- where a log stands

test('the next workout is the first unsettled one, so order can change without losing any', () => {
  assert.deepEqual(planCursor([], log, alpha).next, { week: 1, workoutKey: 'upper' });
  const c = planCursor([planSession(1, 'lower')], log, alpha);
  assert.deepEqual(c.next, { week: 1, workoutKey: 'upper' });
  assert.deepEqual(planCursor([planSession(1, 'lower'), planSession(1, 'upper')], log, alpha).next, { week: 2, workoutKey: 'upper' });
});

test('a skip moves on, an unfinished session does not, and another log does not count', () => {
  assert.equal(planCursor([planSession(1, 'upper', { status: 'skipped' })], log, alpha).next.workoutKey, 'lower');
  assert.equal(planCursor([planSession(1, 'upper', { status: 'in_progress' })], log, alpha).next.workoutKey, 'upper');
  const other = planSession(1, 'upper');
  other.programRef.logId = 'L2';
  assert.equal(planCursor([other], log, alpha).completed, 0);
});

test('a log finishes after its last workout', () => {
  const all = [1, 2, 3, 4].flatMap((w) => [planSession(w, 'upper'), planSession(w, 'lower')]);
  const c = planCursor(all, log, alpha);
  assert.equal(c.finished, true);
  assert.equal(c.completed, 8);
});

test('weeks know their block and label', () => {
  assert.deepEqual(weekInfo(alpha, 1), { block: 'Block 1', label: 'Intro week', light: true });
  assert.equal(weekInfo(alpha, 3).block, 'Block 2');
});

// ---- machines

test('a machine weight only compares with the same machine; a barbell compares anywhere', () => {
  const at = { machineId: 'm1', gymId: 'g1' };
  assert.equal(sameLoad('tp:row-machine', row({}), at), true);
  assert.equal(sameLoad('tp:row-machine', row({ machineId: 'm2' }), at), false, 'same gym, other machine');
  assert.equal(sameLoad('tp:row-machine', row({ machineId: null }), at), false, 'an untagged row is not evidence');
  assert.equal(sameLoad('tp:row-machine', row({ machineId: null }), { machineId: null, gymId: 'g2' }), false);
  assert.equal(sameLoad('tp:squat', row({ machineId: null, gymId: 'g2' }), { gymId: 'g1' }), true);
});

test('the machine used last time in this gym is picked again', () => {
  const machines = [{ id: 'm1', gymId: 'g1', exerciseIds: ['tp:row-machine'] }, { id: 'm2', gymId: 'g2', exerciseIds: ['tp:row-machine'] }];
  assert.equal(lastMachineFor([row({ machineId: 'm2' }), row({})], machines, 'tp:row-machine', 'g1'), 'm1');
  assert.equal(lastMachineFor([], machines, 'tp:row-machine', 'g2'), 'm2', 'the only one there');
  const early = [{ id: 'm0', gymId: null, exerciseIds: ['tp:row-machine'] }];
  assert.equal(lastMachineFor([row({ machineId: 'm0', gymId: null })], early, 'tp:row-machine', 'g1'), null, 'saved before there were gyms: ask once');
  assert.equal(lastMachineFor([row({ machineId: 'm0', gymId: 'g1' })], early, 'tp:row-machine', 'g1'), 'm0', 'then it is known here');
  assert.equal(lastMachineFor([row({ machineId: 'm0', gymId: 'g1' })], early, 'tp:row-machine', 'g2'), null, 'and nowhere else');
  machines.push({ id: 'm3', gymId: 'g2', exerciseIds: ['tp:row-machine'] });
  assert.equal(lastMachineFor([], machines, 'tp:row-machine', 'g2'), null, 'two to choose from: ask');
});

test('a new machine never inherits a weight: the old number is a labelled hint, not a prefill', () => {
  const rows = [row({ sets: sets([60, 8], [60, 8]) })];
  const machines = [{ id: 'm1', gymId: 'g1', exerciseIds: [] }, { id: 'm2', gymId: 'g2', exerciseIds: [] }];
  const same = resolvePlanWorkout(alpha, 2, 'upper', ctx(rows, { machines })).entries[0];
  assert.equal(same.machineId, 'm1');
  assert.equal(same.plannedSets[0].weightKg, 65);
  const elsewhere = resolvePlanWorkout(alpha, 2, 'upper', ctx(rows, { machines, gymId: 'g2' })).entries[0];
  assert.equal(elsewhere.plannedSets[0].weightKg, null);
  assert.equal(elsewhere.lastTime, null);
  assert.equal(elsewhere.hint.otherMachine, true);
});

test('another program’s numbers are a hint too, never this log’s last time', () => {
  const rows = [row({ logId: 'L2', slotKey: 'full-1', sets: sets([60, 8], [60, 8]) })];
  const e = resolvePlanWorkout(alpha, 2, 'upper', ctx(rows, { machines: [{ id: 'm1', gymId: 'g1', exerciseIds: [] }] })).entries[0];
  assert.equal(e.lastTime, null);
  assert.equal(e.plannedSets[0].weightKg, null);
  assert.equal(e.hint.logId, 'L2');
  assert.equal(e.hint.otherMachine, false);
});

test('the same exercise listed twice in a workout keeps two histories', () => {
  const rows = [
    { ...row({ slotKey: 'lower-2', machineId: null, sets: sets([60, 20], [60, 20]) }) },
    { ...row({ slotKey: 'lower-1', machineId: null, sets: sets([100, 7], [100, 6]) }) },
  ];
  const { entries } = resolvePlanWorkout(alpha, 2, 'lower', { ...ctx(), rows: (id) => (id === 'tp:squat' ? rows : []) });
  assert.equal(entries[0].plannedSets[0].weightKg, 100);
  assert.equal(entries[1].plannedSets[0].weightKg, 62.5);
});

// ---- progression

const spec = { repMin: 6, repMax: 8, sets: 2 };
const suggest = (...rows) => suggestPlanSets(rows, spec, 'tp:squat').sets;

test('first time: no weight is made up', () => {
  assert.equal(suggest()[0].weightKg, null);
});

test('add weight only when every set reached the top of the range', () => {
  assert.deepEqual(suggest(row({ sets: sets([100, 8], [100, 8]) })).map((s) => s.weightKg), [102.5, 102.5]);
  assert.deepEqual(suggest(row({ sets: sets([100, 8], [100, 7]) })), [{ weightKg: 100, reps: 8 }, { weightKg: 100, reps: 8 }]);
  assert.equal(suggest(row({ sets: sets([100, 8]) }))[0].weightKg, 100, 'one set of the two is not all of them');
});

test('too big a jump: go back, work past the range, then try again', () => {
  const ok = row({ sets: sets([100, 8], [100, 8]) });
  const tooHeavy = row({ sets: sets([102.5, 5], [102.5, 4]) });
  assert.deepEqual(suggest(tooHeavy, ok)[0], { weightKg: 100, reps: 9 });
  const back = row({ sets: sets([100, 9], [100, 9]) });
  assert.equal(suggest(back, tooHeavy, ok)[0].weightKg, 100, '9 is not yet 10');
  const ready = row({ sets: sets([100, 10], [100, 10]) });
  assert.equal(suggest(ready, tooHeavy, ok)[0].weightKg, 102.5);
});

test('a light week is not read as failing the weight', () => {
  const ok = row({ sets: sets([100, 8], [100, 8]) });
  assert.equal(suggest(row({ light: true, sets: sets([102.5, 5], [102.5, 5]) }), ok)[0].weightKg, 102.5);
});

test('a light week never lowers the next one, unless it was the better week', () => {
  const light = (...x) => row({ light: true, sets: sets(...x) });
  const full = (...x) => row({ sets: sets(...x) });
  assert.equal(suggest(light([80, 8], [80, 8]), full([100, 8], [100, 8]))[0].weightKg, 102.5);
  assert.deepEqual(suggest(light([100, 5], [100, 5]), full([100, 7], [100, 7]))[0], { weightKg: 100, reps: 8 });
  assert.equal(suggest(light([100, 8], [100, 8]), full([100, 6], [100, 6]))[0].weightKg, 102.5, 'more reps at the same weight count');
  assert.equal(suggest(light([100, 5], [100, 5]), full([90, 8], [100, 8], [100, 8]))[1].weightKg, 102.5, 'only the heaviest sets are compared');
  assert.equal(suggest(full([62.5, 5], [62.5, 5]), light([40, 8], [40, 8]), full([60, 8], [60, 8]))[0].weightKg, 60, 'back to the last full week');
});

test('a reps-only exercise never gets a weight', () => {
  const reps = { metric: 'reps', increment: 2.5, unit: 'kg', loadModel: 'external' };
  const next = suggestPlanSets([row({ sets: [mkSet({ reps: 12 }), mkSet({ reps: 10 })] })], { repMin: 8, repMax: 12, sets: 2 }, reps);
  assert.deepEqual(next.sets, [{ weightKg: null, reps: 13 }, { weightKg: null, reps: 11 }]);
});

// ---- the workout

test('a hold starts at 30 seconds, then builds on the longest one of a full week', () => {
  const hold = (rows = []) => resolvePlanWorkout(alpha, 2, 'lower', ctx([], { rows: (id) => (id === 'tp:hang' ? rows : []) })).entries[2].plannedSets[0].targetSeconds;
  const held = (seconds, light) => row({ slotKey: 'lower-3', light, sets: [mkSet({ seconds })] });
  assert.equal(hold(), 30);
  assert.equal(hold([held(40, false)]), 45);
  assert.equal(hold([held(30, true), held(60, false)]), 65);
});

test('a hold swapped for a lift gets a rep range', () => {
  const e = resolvePlanWorkout(alpha, 2, 'lower', ctx([], { swaps: { 'lower-3': 'tp:curl' } })).entries[2];
  assert.equal(e.label, '2 × 8–12');
  assert.equal(e.plannedSets[0].targetReps, 8);
});

test('a week resolves its own sets, effort and technique', () => {
  const w1 = resolvePlanWorkout(alpha, 1, 'upper', ctx());
  assert.equal(w1.weekLabel, 'Intro week');
  assert.equal(w1.isDeload, true);
  assert.deepEqual(w1.entries[0].plannedSets.map((s) => s.rpeTarget), [7, 8]);
  assert.equal(w1.entries[0].technique, null);
  assert.equal(resolvePlanWorkout(alpha, 3, 'upper', ctx()).entries[0].technique, 'Test finisher');
  assert.equal(resolvePlanWorkout(alpha, 1, 'lower', ctx()).entries[2].label, '2 × hold');
});

test('a standing swap applies and remembers what it replaced', () => {
  const e = resolvePlanWorkout(alpha, 2, 'upper', ctx([], { swaps: { 'upper-1': 'tp:cable-row' } })).entries[0];
  assert.equal(e.exerciseId, 'tp:cable-row');
  assert.equal(e.swappedFrom, 'tp:row-machine');
  assert.equal(e.slotKey, 'upper-1');
});

test('supersets alternate, everything else finishes first', () => {
  const e = (superset, ...done) => ({ superset, sets: done.map((d) => ({ done: !!d })) });
  assert.equal(nextPlanEntry([e(null, 1, 0), e('S1', 0, 0), e('S1', 0, 0)], 0), 0);
  assert.equal(nextPlanEntry([e(null, 1, 1), e('S1', 1, 0), e('S1', 0, 0)], 1), 2);
  assert.equal(nextPlanEntry([e(null, 1, 1), e('S1', 1, 0), e('S1', 1, 0)], 2), 1);
  assert.equal(nextPlanEntry([e(null, 0, 1), e('S1', 1, 1), e('S1', 1, 1)], 2), 0, 'back to what was left');
  assert.equal(nextPlanEntry([e(null, 1)], 0), -1);
  assert.equal(nextPlanEntry([e('S1', 0, 0), e('S1', 1, 0)], 1), 0, 'started on the second one');
  assert.equal(nextPlanEntry([e('S1', 1, 0, 0), e('S1', 0, 0)], 0), 1, 'the other one, even with fewer sets left');
  assert.equal(nextPlanEntry([e('S1', 1, 1, 0), e('S1', 1, 1)], 0), 0, 'the same one once the other is done');
  assert.equal(nextPlanEntry([e('S1', 1, 0), e('S1', 0, 1), e('S1', 0, 0)], 0), 2, 'of three, the one furthest behind');
});

// ---- the rest of the app

test('program workouts never move the original program or fail its record check', () => {
  const s = planSession(1, 'upper', { prescriptionSnapshot: { dayKey: 'plan:upper', name: 'Alpha Upper', entries: [] } });
  const before = deriveCursors([], program, { today: '2026-01-10' });
  const after = deriveCursors([s, planSession(1, 'lower')], program, { today: '2026-01-10' });
  assert.equal(after.lift.completed, before.lift.completed);
  assert.equal(sessionIntegrity(s, program).ok, true);
});

test('the calendar puts workouts on the chosen days and drops lifts that are no longer owed', () => {
  const meta = { ...DEFAULT_META, programLogs: [log], activeLogId: 'L1' };
  const opts = { from: '2026-01-05', to: '2026-01-14', today: '2026-01-05', includeOptional: true };
  const days = mergePlanCalendar(buildCalendar({ sessions: [], meta }, program, opts), { sessions: [], meta, pack, today: opts.today });
  const lifts = days.flatMap((d) => d.entries.filter((e) => e.track !== 'run').map((e) => [d.date, e.name]));
  assert.deepEqual(lifts, [['2026-01-05', 'Alpha Upper'], ['2026-01-07', 'Alpha Lower'], ['2026-01-12', 'Alpha Upper'], ['2026-01-14', 'Alpha Lower']]);
  assert.ok(days.some((d) => d.entries.some((e) => e.track === 'run')), 'the 10K stays');
});

test('the calendar plans no workout twice, and keeps what was missed before the first program', () => {
  const meta = { ...DEFAULT_META, startDate: '2025-12-29', programLogs: [log], activeLogId: 'L1' };
  const opts = { from: '2025-12-29', to: '2026-01-14', today: '2026-01-05', includeOptional: true };
  const lifts = (sessions, date) =>
    mergePlanCalendar(buildCalendar({ sessions: [], meta }, program, opts), { sessions, meta, pack, today: opts.today })
      .find((d) => d.date === date).entries.filter((e) => e.track === 'lift').map((e) => [e.name, e.status]);
  const upper = (status) => [planSession(1, 'upper', { status, prescriptionSnapshot: { name: 'Alpha Upper' } })];
  assert.deepEqual(lifts(upper('in_progress'), '2026-01-05'), [['Alpha Upper', 'in_progress']]);
  assert.deepEqual(lifts(upper('in_progress'), '2026-01-07'), [['Alpha Lower', 'projected']]);
  assert.deepEqual(lifts(upper('skipped'), '2026-01-05'), [['Alpha Upper', 'skipped'], ['Alpha Lower', 'projected']], 'a skip leaves the day open');
  assert.equal(lifts([], '2025-12-29').length, 1, 'the old program was still owed then');
});

test('default training days leave the running days clear', () => {
  for (const n of [4, 5]) {
    assert.equal(defaultDays(n).length, n);
    assert.ok(!defaultDays(n).includes(2) && !defaultDays(n).includes(6));
  }
});

// ---- reading back

test('one series per log, line and machine', () => {
  const rows = [row({ sessionId: 'a' }), row({ sessionId: 'b', machineId: 'm2' }), row({ sessionId: 'c', logId: 'L2', slotKey: 'full-1' }), row({ sessionId: 'd' })];
  const scopes = exerciseScopes(rows, 'tp:row-machine');
  assert.deepEqual(scopes.map((s) => s.rows.length), [2, 1, 1]);
  const session = (id, machineId) => planSession(1, 'upper', { id, entries: [{ exerciseId: 'tp:row-machine', slotKey: 'upper-1', machineId, sets: [] }, { exerciseId: 'tp:curl', slotKey: 'upper-2', sets: [] }] });
  const cut = scopeSessions([session('a', 'm1'), session('b', 'm2')], 'tp:row-machine', scopes[0]);
  assert.deepEqual(cut.map((s) => [s.id, s.entries.length]), [['a', 1]]);
});

test('the old program still splits by gym only when there is more than one', () => {
  const old = (gymId) => row({ logId: null, slotKey: null, machineId: null, gymId });
  assert.equal(exerciseScopes([old('g1'), old(null)], 'tp:row-machine').length, 1);
  assert.equal(exerciseScopes([old('g1'), old('g2'), old(null)], 'tp:row-machine').length, 2);
  assert.equal(exerciseScopes([old('g1'), old('g2')], 'tp:squat').length, 1);
});

test('log progress compares the first and latest time on the same machine', () => {
  const index = new Map([['tp:row-machine', [
    row({ date: '2026-01-20', machineId: 'm2', sets: sets([45, 8]) }),
    row({ date: '2026-01-15', machineId: 'm1', sets: sets([70, 6]) }),
    row({ date: '2026-01-10', machineId: 'm2', sets: sets([40, 7]) }),
  ]]]);
  const x = logProgress(index, log, alpha)[0].slots[0];
  assert.equal(x.machineId, 'm2');
  assert.equal(x.count, 2);
  assert.deepEqual([x.first.weightKg, x.latest.weightKg], [40, 45]);
});

test('the best set is the heaviest, then the most reps, then the longest hold', () => {
  const best = (slotKey, id, ...x) => logProgress(new Map([[id, [row({ slotKey, sets: x })]]]), log, alpha).flatMap((w) => w.slots).find((x) => x.slot.key === slotKey).latest;
  assert.equal(best('upper-2', 'tp:curl', ...sets([40, 6], [40, 8], [35, 12])).reps, 8);
  assert.equal(best('lower-3', 'tp:hang', mkSet({ seconds: 20 }), mkSet({ seconds: 45 })).seconds, 45);
});

// ---- backup

const machine = { id: 'm1', name: 'Black one', gymId: 'g1', exerciseIds: ['tp:row-machine'], photo: 'data:image/jpeg;base64,AAAA', updatedAt: 1 };

test('a backup carries the programs, the machines and their photos', () => {
  const meta = { ...DEFAULT_META, programLogs: [log], activeLogId: 'L1' };
  const r = validateBackup(JSON.stringify(buildBackup(meta, [planSession(1, 'upper')], [], 'test', { machines: [machine], pack })));
  assert.equal(r.ok, true, r.errors?.join());
  assert.equal(r.data.machines[0].photo, machine.photo);
  assert.equal(r.data.pack.programs.length, 2);
  assert.equal(r.data.meta.programLogs[0].id, 'L1');
});

test('merging two phones keeps the logs of both', () => {
  const a = { ...DEFAULT_META, programLogs: [log], activeLogId: 'L1' };
  const b = { ...DEFAULT_META, programLogs: [{ ...log, id: 'L2' }], gyms: [{ id: 'g9', name: 'Other' }] };
  const m = mergeMeta(a, b);
  assert.deepEqual(m.programLogs.map((l) => l.id).sort(), ['L1', 'L2']);
  assert.equal(m.gyms.length, 1);
  assert.equal(mergeMeta({ ...a, activeLogId: null }, { ...b, activeLogId: 'L2' }).activeLogId, null, 'a phone with logs keeps its own choice');
  assert.equal(mergeMeta(DEFAULT_META, { ...b, activeLogId: 'L2' }).activeLogId, 'L2');
});

test('a backup from the previous version upgrades, following no structured program yet', () => {
  const old = migrate({ schemaVersion: 2, meta: { schemaVersion: 2, bodyweightKg: 80 }, sessions: [mkSession()] });
  assert.equal(old.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(old.meta.programLogs, []);
  assert.equal(old.meta.activeLogId, null);
  assert.equal(old.sessions.length, 1);
});
