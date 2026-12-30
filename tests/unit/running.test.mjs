/** The running season: which week is due, the safety rules, and the two ladders. */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkSession, program } from './_fixtures.mjs';
import { SEASON_WEEKS } from '../../src/program/running.js';
import {
  withSeason, seasonPosition, validRunDays, extraRunDay, painQuestion, speedLadder, distanceLadder, resolveSeasonRun, changeRunDays, seasonWarnings, BOSS_READY_KM,
} from '../../src/core/running.js';
import { deriveCursors, resolveToday } from '../../src/core/schedule.js';
import { buildCalendar, projectNextBoss } from '../../src/core/calendar.js';
import { easyPaceSecPerKm } from '../../src/core/stats.js';
import { validateSession, mergeMeta, buildBackup, DEFAULT_META } from '../../src/core/schema.js';
import { routesThatFit, onTarget } from '../../src/core/routes.js';
import { addDays } from '../../src/core/dates.js';

const START = '2027-01-04'; // a Monday
const season = (o = {}) => ({ id: 'season-1', startedAt: START, entry: 'base', days: { skill: 2, long: 6 }, ...o });
const S = withSeason(program, season());

const run = (date, variant, week, km, o = {}) =>
  mkSession({
    kind: 'run', date, variant, dayKey: `run:${variant}`,
    programRef: { runSeason: 'season-1', runWeek: week },
    prescriptionSnapshot: { isBoss: !!o.boss },
    run: { distanceKm: km, durationSec: o.sec ?? km * 410, painNext: o.pain ?? null },
  });
const oldRun = (date, km, sec, variant = 'long') => mkSession({ kind: 'run', date, variant, run: { distanceKm: km, durationSec: sec } });

test('the plan has two bosses, two light weeks, and no long run over 110% of the longest before it', () => {
  assert.deepEqual(SEASON_WEEKS.flatMap((w, i) => (w.long.boss ? [i + 1] : [])), [6, 12]);
  assert.deepEqual(SEASON_WEEKS.flatMap((w, i) => (w.down ? [i + 1] : [])), [4, 10]);
  let longest = SEASON_WEEKS[0].long.minutes;
  for (const { long } of SEASON_WEEKS) {
    if (long.boss) continue;
    assert.ok(long.minutes <= longest * 1.1 + 1e-9, `${long.minutes} min after ${longest}`);
    longest = Math.max(longest, long.minutes);
  }
});

test('without a season the program is untouched, and old runs still drive the 10K plan', () => {
  assert.equal(withSeason(program, null), program);
  const old = [oldRun('2026-08-01', 5, 2100), oldRun('2026-08-08', 5, 2150)];
  assert.equal(deriveCursors(old, program, { today: START }).run.week, 3);
  assert.equal(deriveCursors([...old, run('2027-01-09', 'long', 1, 4.5)], program, { today: START }).run.week, 3);
});

test('a season starts at week 1 whatever was logged before, and moves on with the long run only', () => {
  const old = [oldRun('2026-08-01', 5, 2100)];
  assert.equal(seasonPosition(old, S, START).week, 1);
  const skill = run('2027-01-05', 'skill', 1, 3.6);
  assert.equal(seasonPosition([...old, skill], S, '2027-01-06').week, 1);
  const long = run('2027-01-09', 'long', 1, 4.4);
  assert.equal(seasonPosition([...old, skill, long], S, '2027-01-10').week, 2);
  assert.equal(deriveCursors([...old, skill, long], S, { today: '2027-01-10' }).run.week, 2);
});

test('an entry with walk breaks puts three weeks in front', () => {
  const walk = withSeason(program, season({ entry: 'walk' }));
  assert.equal(walk.runPlan.length, 15);
  assert.equal(walk.runPlan[0].label, 'Warm-up A');
  assert.equal(walk.runPlan[3].label, 'Week 1');
  assert.equal(walk.runPlan[14].week, 15);
  // Neither pain nor the optional run takes the walk breaks away.
  assert.equal(resolveSeasonRun(walk, 'skill', 1, { easyOnly: true }).name, 'Run / Walk');
  assert.match(resolveSeasonRun(walk, 'easy', 1).steps[0], /6 × 2 min easy run, 1 min walk/);
  assert.equal(resolveSeasonRun(walk, 'easy', 4).target.minutes, 20);
});

test('a skill run from an earlier season keeps its label on the calendar', () => {
  const state = { sessions: [run('2027-01-05', 'skill', 1, 3.6)], meta: {} };
  const next = withSeason(program, season({ id: 'season-2', startedAt: '2027-04-05' }));
  for (const p of [next, program]) {
    const [day] = buildCalendar(state, p, { from: '2027-01-05', to: '2027-01-05', today: '2027-04-05' });
    assert.equal(day.entries.find((e) => e.key === 'run:skill').short, 'Skill');
  }
});

test('time off steps back one week after 10 days and two after 21, never below week 1', () => {
  const log = [run('2027-01-23', 'long', 3, 5.2)];
  assert.equal(seasonPosition(log, S, '2027-02-01').week, 4);
  assert.deepEqual(seasonPosition(log, S, '2027-02-02'), { week: 3, reason: 'gap', easyOnly: false, buildKm: null });
  assert.equal(seasonPosition(log, S, '2027-02-13').week, 2);
  assert.equal(seasonPosition([run('2027-01-09', 'long', 1, 4)], S, '2027-03-30').week, 1);
  assert.match(resolveSeasonRun(S, 'long', 3, { reason: 'gap' }).note, /step back/);
});

test('next-morning pain repeats the week with easy running only, until a run without it', () => {
  const log = [run('2027-02-13', 'long', 5, 5.6, { pain: 'yes' })];
  const pos = seasonPosition(log, S, '2027-02-15');
  assert.equal(pos.week, 5);
  assert.equal(pos.easyOnly, true);
  assert.equal(resolveSeasonRun(S, 'skill', 5, pos).name, 'Easy Run');
  assert.equal(resolveSeasonRun(S, 'skill', 5).name, 'Hill Repeats');
  const healed = [...log, run('2027-02-16', 'skill', 5, 3.6, { pain: 'no' })];
  assert.equal(seasonPosition(healed, S, '2027-02-17').easyOnly, false);
});

test('a boss waits for a long enough recent run, and the wait builds toward it inside 10%', () => {
  const short = [run('2027-02-06', 'long', 5, 4.5)];
  const pos = seasonPosition(short, S, '2027-02-08');
  assert.deepEqual(pos, { week: 5, reason: 'boss-waits', easyOnly: false, buildKm: 4.9 });
  const long = resolveSeasonRun(S, 'long', 5, pos);
  assert.deepEqual(long.target, { kind: 'distance', km: 4.9, minutes: null });
  assert.match(long.note, /The boss waits/);

  // The waiting week's skill run does not send the build-up back to minutes.
  assert.deepEqual(seasonPosition([...short, run('2027-02-09', 'skill', 5, 3)], S, '2027-02-10'), pos);

  const ready = seasonPosition([run('2027-02-06', 'long', 5, BOSS_READY_KM)], S, '2027-02-08');
  assert.equal(ready.week, 6);
  assert.equal(resolveSeasonRun(S, 'long', 6, ready).isBoss, true);
  assert.equal(seasonPosition([run('2027-02-06', 'long', 5, 6, { pain: 'yes' })], S, '2027-02-08').week, 5);
  // Pain on the skill run of a boss week holds the race back too.
  const hurt = [run('2027-02-06', 'long', 5, 6), run('2027-02-09', 'skill', 6, 3, { pain: 'yes' })];
  assert.deepEqual(seasonPosition(hurt, S, '2027-02-10'), { week: 5, reason: 'pain', easyOnly: true, buildKm: null });
});

test('after the last boss the plan holds, with the optional run always the same', () => {
  const rest = resolveSeasonRun(S, 'long', 13);
  assert.equal(rest.weekLabel, 'Season clear · Between seasons');
  assert.equal(rest.target.minutes, 40);
  const extra = resolveSeasonRun(S, 'easy', 6);
  assert.equal(extra.target.minutes, 20);
  assert.match(extra.note, /Optional/);
});

test('running days need a full day between them; the optional run gets a clear day or none', () => {
  assert.equal(validRunDays({ skill: 2, long: 6 }), true);
  assert.equal(validRunDays({ skill: 6, long: 0 }), false);
  assert.equal(validRunDays({ skill: 3, long: 3 }), false);
  assert.equal(extraRunDay({ skill: 2, long: 6 }), 4);
  assert.equal(extraRunDay({ skill: 1, long: 4 }), 6);
  const today = resolveToday({ sessions: [], meta: {} }, S, '2027-01-05');
  assert.equal(today.also.concat(today.primary).find((c) => c.track === 'run').session.name, 'Easy Run');
});

test('the calendar follows the season: past days before it are not missed, future weeks climb, the boss is dated', () => {
  const state = { sessions: [run('2027-01-09', 'long', 1, 4.4)], meta: {} };
  const days = buildCalendar(state, S, { from: '2026-12-28', to: '2027-02-28', today: '2027-01-10' });
  const at = (date) => days.find((d) => d.date === date).entries.filter((e) => e.track === 'run');
  assert.equal(at('2026-12-29').length, 0);
  assert.equal(at('2027-01-05')[0].status, 'missed');
  assert.equal(at('2027-01-05')[0].name, 'Skill Run');
  assert.equal(at('2027-01-16')[0].runWeek, 2);
  assert.equal(at('2027-01-30')[0].isDown, true);
  assert.deepEqual(projectNextBoss(state, S, '2027-01-10'), { date: '2027-02-13', weeksAway: 5 });
  assert.equal(projectNextBoss({ sessions: [run('2027-01-09', 'long', 12, 6)], meta: {} }, S, '2027-01-10'), null);
});

test('the pain question is asked from the next morning until it is answered', () => {
  const log = [run('2027-01-09', 'long', 1, 4.4)];
  assert.equal(painQuestion(log, null, '2027-01-10'), null);
  assert.equal(painQuestion(log, season(), '2027-01-09'), null);
  assert.equal(painQuestion(log, season(), '2027-01-10'), log[0]);
  assert.equal(painQuestion(log, season(), '2027-01-19'), null);
  assert.equal(painQuestion([run('2027-01-09', 'long', 1, 4.4, { pain: 'no' })], season(), '2027-01-10'), null);
  assert.ok(validateSession(run('2027-01-09', 'long', 1, 4.4, { pain: 'maybe' })).some((e) => /painNext/.test(e)));
});

test('speed ladder: the approved rungs, and only boss runs climb', () => {
  assert.equal(speedLadder([]), null);
  const start = oldRun('2026-08-01', 5, 2100);
  const base = speedLadder([start]);
  assert.deepEqual(base.steps.map((s) => s.at), [2100, 2036, 1971, 1907, 1843, 1779, 1714, 1650]);
  assert.equal(base.rank, 'Iron');
  assert.equal(base.next.rank, 'Bronze');

  // A fast easy run earns nothing; the boss does. A slower boss later loses nothing.
  const fastEasy = run('2027-02-06', 'long', 5, 5.6, { sec: 5.6 * 360 });
  assert.equal(speedLadder([start, fastEasy]).rank, 'Iron');
  const boss = run('2027-02-13', 'long', 6, 5, { sec: 1960, boss: true });
  const slower = run('2027-03-27', 'long', 12, 5, { sec: 1980, boss: true });
  const after = speedLadder([start, fastEasy, boss, slower]);
  assert.equal(after.rank, 'Silver');
  assert.equal(after.value, 1960);
  assert.ok(after.progress > 0 && after.progress < 0.2);

  assert.equal(speedLadder([boss]).rank, 'Iron', 'with nothing before the season, its first 5 km is the start');
  assert.equal(speedLadder([start, run('2027-03-27', 'long', 12, 5, { sec: 1640, boss: true })]).next, null);
});

test('distance ladder: credit stops at 110% of the longest run in the last 30 days', () => {
  assert.equal(distanceLadder([]).rank, null);
  const a = run('2027-01-09', 'long', 1, 5);
  assert.equal(distanceLadder([a]).rank, 'Iron');
  assert.equal(distanceLadder([a, run('2027-01-16', 'long', 2, 9)]).value, 5.5);
  assert.equal(distanceLadder([a, run('2027-01-16', 'long', 2, 9)]).rank, 'Bronze');
  assert.equal(distanceLadder([run('2027-01-09', 'long', 1, 9)]).value, 5, 'no recent run to compare with');
  assert.equal(distanceLadder([run('2027-01-09', 'skill', 1, 9)]).rank, null, 'long runs only');
  assert.equal(distanceLadder([a, run(addDays('2027-01-09', 40), 'long', 2, 9)]).rank, 'Iron');
});

test('a beaten boss is not raced again after time off, and a cleared season stays cleared', () => {
  const beaten = [run('2027-02-06', 'long', 5, 5.7), run('2027-02-13', 'long', 6, 5)];
  assert.equal(seasonPosition(beaten, S, '2027-02-14').week, 7);
  assert.deepEqual(seasonPosition(beaten, S, '2027-02-24'), { week: 5, reason: 'gap', easyOnly: false, buildKm: null });
  assert.equal(seasonPosition([...beaten, run('2027-02-27', 'long', 5, 5.7)], S, '2027-02-28').week, 7);
  const clear = [run('2027-03-20', 'long', 11, 6), run('2027-03-27', 'long', 12, 5)];
  assert.equal(seasonPosition(clear, S, '2027-03-28').week, 13);
  assert.equal(seasonPosition(clear, S, '2027-05-01').week, 13);
});

test('a race that came up short leaves the boss standing; GPS reading a little short does not', () => {
  const ready = run('2027-02-06', 'long', 5, 5.7);
  const short = seasonPosition([ready, run('2027-02-13', 'long', 6, 2, { boss: true })], S, '2027-02-14');
  assert.equal(short.week, 6);
  assert.equal(short.reason, 'boss-short');
  assert.match(resolveSeasonRun(S, 'long', 6, short).note, /came up short/);
  const gps = run('2027-02-13', 'long', 6, 4.93, { boss: true, sec: 1850 });
  assert.equal(seasonPosition([ready, gps], S, '2027-02-14').week, 7);
  assert.equal(speedLadder([oldRun('2026-08-01', 5, 2100), gps]).value, 1876);
});

test('an unanswered run after a painful one does not bring hard running back', () => {
  const log = [run('2027-02-04', 'long', 5, 5.6, { pain: 'yes' }), run('2027-02-06', 'easy', 5, 3)];
  assert.equal(seasonPosition(log, S, '2027-02-08').easyOnly, true);
  assert.equal(seasonPosition([...log, run('2027-02-08', 'skill', 5, 3, { pain: 'no' })], S, '2027-02-09').easyOnly, false);
});

test('a run outside the season, later on, does not move the 5K rungs', () => {
  const log = [oldRun('2026-08-01', 5, 2100), run('2027-02-13', 'long', 6, 5, { sec: 1850, boss: true })];
  assert.equal(speedLadder(log).rank, 'Gold');
  assert.equal(speedLadder([...log, oldRun('2027-04-10', 5, 1840)]).rank, 'Gold');
});

test('the calendar shows the same run as Today when the last one hurt, and dates a boss only after the build-up', () => {
  const hurt = { sessions: [run('2027-02-20', 'long', 7, 6, { pain: 'yes' })], meta: {} };
  const tue = buildCalendar(hurt, S, { from: '2027-02-23', to: '2027-02-23', today: '2027-02-21' })[0].entries.find((e) => e.track === 'run');
  assert.equal(tue.name, 'Easy Run');
  assert.equal(resolveSeasonRun(S, 'skill', tue.runWeek, tue.position).name, 'Easy Run');

  // From 4 km the long runs go 4.4, 4.8, 5.2, 5.5; the race is the week after.
  const short = { sessions: [run('2027-02-06', 'long', 5, 4)], meta: {} };
  assert.equal(projectNextBoss(short, S, '2027-02-08').date, '2027-03-13');
});

test('changing the running days leaves past weeks judged by the old days', () => {
  const log = [run('2027-01-05', 'skill', 1, 3.6), run('2027-01-09', 'long', 1, 4.4)];
  const moved = changeRunDays(season(), { skill: 3, long: 0 }, '2027-01-11');
  assert.equal(changeRunDays(moved, { skill: 4, long: 0 }, '2027-01-11').dayChanges.length, 1, 'one entry a day');
  const days = buildCalendar({ sessions: log, meta: {} }, withSeason(program, moved), { from: START, to: '2027-01-17', today: '2027-01-11' });
  const runs = days.flatMap((d) => d.entries.filter((e) => e.track === 'run' && !e.optional).map((e) => [d.date, e.status]));
  assert.deepEqual(runs, [['2027-01-05', 'completed'], ['2027-01-09', 'completed'], ['2027-01-13', 'projected'], ['2027-01-17', 'projected']]);
});

test('a run moved to the day after it was done is not asked for again that week', () => {
  const log = [run('2027-01-05', 'long', 1, 4.4)];
  const moved = withSeason(program, changeRunDays(season({ days: { skill: 6, long: 2 } }), { skill: 6, long: 4 }, '2027-01-06'));
  const state = { sessions: log, meta: {} };
  const long = (day) => {
    const t = resolveToday(state, moved, day);
    return [t.primary, ...t.also].some((c) => c?.key === 'run:long');
  };
  assert.equal(long('2027-01-07'), false);
  assert.equal(long('2027-01-14'), true);
  const days = buildCalendar(state, moved, { from: '2027-01-06', to: '2027-01-14', today: '2027-01-08' });
  const longs = days.flatMap((d) => d.entries.filter((e) => e.key === 'run:long').map(() => d.date));
  assert.deepEqual(longs, ['2027-01-14']);
});

test('pain never makes a run longer, a missed long run keeps the build-up, and a race needs a full 5 km route', () => {
  assert.equal(resolveSeasonRun(S, 'skill', 4, { easyOnly: true }).target.minutes, 22);
  assert.equal(resolveSeasonRun(S, 'skill', 5, { easyOnly: true }).target.minutes, 25);

  const missed = [run('2027-02-06', 'long', 5, 4.5), run('2027-02-09', 'skill', 5, 3), run('2027-02-16', 'skill', 5, 3)];
  assert.equal(seasonPosition(missed, S, '2027-02-20').buildKm, 4.9);

  const routes = [{ km: 4.6 }, { km: 5 }, { km: 5.4 }];
  assert.deepEqual(routesThatFit(routes, resolveSeasonRun(S, 'long', 6).target).routes.map((r) => r.km), [5, 5.4]);
  assert.deepEqual([4.86, 5, 5.1, 5.2].map((km) => onTarget(km, 5, true)), [false, true, true, false]);
  assert.equal(onTarget(4.86, 5), true);
});

test('5.5 km that GPS reads as 5.4 is enough for a boss; run/walk weeks stay out of the easy pace', () => {
  assert.equal(seasonPosition([run('2027-02-06', 'long', 5, 5.4)], S, '2027-02-08').week, 6);
  const walked = run('2027-01-09', 'long', 1, 3, { sec: 1620 });
  walked.prescriptionSnapshot.isWalkRun = true;
  assert.equal(easyPaceSecPerKm([walked, run('2027-01-16', 'long', 2, 5, { sec: 2100 })], '2027-01-17'), 420);
  assert.equal(resolveSeasonRun(withSeason(program, season({ entry: 'walk' })), 'long', 1).isWalkRun, true);
});

test('correcting a pain answer gives the week back; a short race keeps the build-up', () => {
  const log = (pain) => [run('2027-01-23', 'long', 3, 5, { pain }), run('2027-01-26', 'skill', 3, 3.6, { pain: 'no' })];
  assert.equal(seasonPosition(log('yes'), S, '2027-01-27').week, 3);
  assert.equal(seasonPosition(log('no'), S, '2027-01-27').week, 4);

  const race = run('2027-03-06', 'long', 6, 4.6, { boss: true });
  const waits = { week: 5, reason: 'boss-waits', easyOnly: false, buildKm: 5 };
  assert.deepEqual(seasonPosition([race], S, '2027-03-07'), waits);
  assert.deepEqual(seasonPosition([race, run('2027-03-09', 'skill', 5, 3)], S, '2027-03-10'), waits);
  // Still ready: the race is simply run again, whatever comes in between.
  const ready = [run('2027-02-27', 'long', 5, 5.6), race, run('2027-03-09', 'skill', 6, 3)];
  assert.equal(seasonPosition(ready, S, '2027-03-10').week, 6);
});

test('a pain answer counts for its own run, whenever it is given', () => {
  const won = (pain) => [run('2027-02-06', 'long', 5, 5.7), run('2027-02-13', 'long', 6, 5, { pain }), run('2027-02-16', 'skill', 5, 3, { pain: 'no' })];
  assert.equal(seasonPosition(won('yes'), S, '2027-02-17').week, 5);
  assert.equal(seasonPosition(won('no'), S, '2027-02-17').week, 7);

  const late = [run('2027-01-23', 'long', 3, 5, { pain: 'yes' }), run('2027-01-26', 'skill', 4, 3)];
  assert.deepEqual(seasonPosition(late, S, '2027-01-27'), { week: 3, reason: 'pain', easyOnly: true, buildKm: null });
});

test('days changed after this week’s long run start next week', () => {
  // Changed the day after, the same evening, and on the season's first day.
  for (const [changed, startedAt] of [['2027-01-06', START], ['2027-01-05', START], ['2027-01-05', '2027-01-05']]) {
    const s = changeRunDays(season({ startedAt, days: { skill: 6, long: 2 } }), { skill: 1, long: 5 }, changed);
    const days = buildCalendar({ sessions: [run('2027-01-05', 'long', 1, 4.4)], meta: {} }, withSeason(program, s), { from: '2027-01-06', to: '2027-01-17', today: '2027-01-06' });
    assert.deepEqual(days.flatMap((d) => d.entries.filter((e) => e.key === 'run:long').map(() => d.date)), ['2027-01-15']);
  }
});

test('load warnings: quiet for the jumps the season plans, loud for a real one', () => {
  const weekly = { kind: 'weekly', ratio: 1.36 };
  const spike = (ratio) => ({ kind: 'spike', ratio });
  const first = resolveSeasonRun(S, 'long', 1);
  const fifth = resolveSeasonRun(S, 'long', 5);
  assert.deepEqual(seasonWarnings([weekly], fifth, { distanceKm: 5.6, durationSec: 40 * 60 }), []);
  assert.equal(seasonWarnings([weekly], fifth, { distanceKm: 8, durationSec: 55 * 60 }).length, 1, 'past the target');
  assert.deepEqual(seasonWarnings([spike(1.2)], first, { distanceKm: 4.4, durationSec: 30 * 60 }), []);
  assert.equal(seasonWarnings([spike(10)], first, { distanceKm: 44, durationSec: 30 * 60 }).length, 1, 'a mistyped distance');
  assert.equal(seasonWarnings([spike(1.7), weekly], fifth, { distanceKm: 6.9, durationSec: 39 * 60 }).length, 2);
  const race = resolveSeasonRun(S, 'long', 6);
  assert.deepEqual(seasonWarnings([weekly], race, { distanceKm: 5.1, durationSec: 1900 }), []);
  assert.equal(seasonWarnings([weekly], { target: { km: 5 } }, { distanceKm: 5, durationSec: 1900 }).length, 1, 'the old plan warns as before');
});

test('steps the plan itself makes do not warn', () => {
  const spike = (ratio) => [{ kind: 'spike', ratio }];
  const walk = resolveSeasonRun(withSeason(program, season({ entry: 'walk' })), 'skill', 2);
  assert.deepEqual(seasonWarnings(spike(1.25), walk, { distanceKm: 3.75, durationSec: 30 * 60 }), []);
  assert.deepEqual(seasonWarnings(spike(1.12), resolveSeasonRun(S, 'long', 2), { distanceKm: 4.6, durationSec: 33 * 60 }), []);
});

test('one long run a week: done early it fills Saturday, and one from another plan holds off the next day', () => {
  const longOn = (sessions, date, p = S) => {
    const t = resolveToday({ sessions, meta: {} }, p, date);
    return [t.primary, ...t.also].some((c) => c?.key === 'run:long');
  };
  assert.equal(longOn([run('2027-01-13', 'long', 2, 4.6)], '2027-01-16'), false);
  assert.equal(longOn([run('2027-01-13', 'long', 2, 4.6)], '2027-01-23'), true);
  const fresh = withSeason(program, season({ startedAt: '2027-01-08' }));
  assert.equal(longOn([oldRun('2027-01-08', 5, 2100)], '2027-01-09', fresh), false);
  assert.equal(longOn([oldRun('2027-01-04', 5, 2100)], '2027-01-09', fresh), true);
});

test('weeks without a long run step back too, and a break after the season makes its runs shorter', () => {
  const log = [run('2027-02-27', 'long', 8, 6.3)];
  for (let d = '2027-03-02'; d <= '2027-04-13'; d = addDays(d, 7)) log.push(run(d, 'skill', 9, 4));
  assert.equal(seasonPosition(log, S, '2027-03-19').week, 9);
  assert.equal(seasonPosition(log, S, '2027-03-20').week, 8);
  assert.equal(seasonPosition(log, S, '2027-04-14').week, 7);

  const clear = seasonPosition([run('2027-03-27', 'long', 12, 5)], S, '2027-07-03');
  assert.deepEqual(clear, { week: 13, reason: 'gap', easyOnly: false, buildKm: null });
  assert.equal(resolveSeasonRun(S, 'long', 13, clear).target.minutes, 33);
  assert.equal(resolveSeasonRun(S, 'long', 13, clear).weekLabel, 'Season clear · Between seasons');
});

test('merging a backup into a new phone brings the season along; a season on the phone wins', () => {
  assert.deepEqual(mergeMeta(DEFAULT_META, { ...DEFAULT_META, runSeason: season() }).runSeason, season());
  const here = { ...DEFAULT_META, runSeason: season({ id: 'here' }) };
  const backup = { ...DEFAULT_META, runSeason: season() };
  const begun = { ...run('2027-01-09', 'long', 1, 4), programRef: { runSeason: 'here', runWeek: 1 } };
  const theirs = [run('2027-01-09', 'long', 1, 4)];
  const merged = (from, o) => mergeMeta(here, from, o).runSeason.id;
  assert.equal(merged(backup, { here: [begun], theirs }), 'here');
  assert.equal(merged(backup, { here: [], theirs }), 'season-1', 'one with no runs yet gives way to one with runs');
  assert.equal(merged(backup, { here: [], theirs: [] }), 'here');
  assert.equal(merged(backup, { here: theirs, theirs }), 'here', 'a restart is kept');
  assert.equal(merged(DEFAULT_META, { here: [], theirs }), 'here');
});

test('starting the season again does not clear a painful run', () => {
  const again = season({ id: 'season-2', startedAt: '2027-02-15' });
  const hurt = [run('2027-02-13', 'long', 6, 5, { pain: 'yes' })];
  assert.equal(seasonPosition(hurt, withSeason(program, again), '2027-02-15').easyOnly, true);
  assert.equal(seasonPosition(hurt, withSeason(program, again), '2027-03-20').easyOnly, false);
  const first = { ...run('2027-02-20', 'long', 1, 4), programRef: { runSeason: 'season-2', runWeek: 1 } };
  assert.equal(seasonPosition([...hurt, first], withSeason(program, again), '2027-02-21').week, 1, 'unanswered, so week 1 repeats');
  const open = [run('2027-02-13', 'long', 6, 5)];
  assert.equal(painQuestion(open, again, '2027-02-15'), open[0]);
});

test('no skill run the morning after a long run done late', () => {
  const skillOn = (longDate) => {
    const t = resolveToday({ sessions: [run(longDate, 'long', 1, 4.4)], meta: {} }, S, '2027-01-12');
    return [t.primary, ...t.also].some((c) => c?.key === 'run:skill');
  };
  assert.equal(skillOn('2027-01-11'), false);
  assert.equal(skillOn('2027-01-10'), true);
});

test('one undone run is missed once, also when the long run moved', () => {
  const long = run('2027-01-14', 'long', 1, 4.4);
  const missed = buildCalendar({ sessions: [long], meta: {} }, S, { from: '2027-01-11', to: '2027-01-17', today: '2027-01-18' })
    .flatMap((d) => d.entries.filter((e) => e.track === 'run' && e.status === 'missed').map(() => d.date));
  assert.deepEqual(missed, ['2027-01-12']);
});

test('a planned run warns about the week when something extra was run in it', () => {
  const weekly = [{ kind: 'weekly', ratio: 1.5 }];
  const long = [weekly, resolveSeasonRun(S, 'long', 5), { distanceKm: 5, durationSec: 39 * 60 }];
  const planned = { ...run('2027-02-02', 'skill', 5, 3, { sec: 32 * 60 }), prescriptionSnapshot: resolveSeasonRun(S, 'skill', 5) };
  assert.deepEqual(seasonWarnings(...long, { sessions: [planned], date: '2027-02-06' }), []);
  assert.deepEqual(seasonWarnings(...long, { sessions: [planned, run('2027-02-04', 'easy', 5, 4)], date: '2027-02-06' }), weekly);
  assert.deepEqual(seasonWarnings(...long, { sessions: [run('2027-01-28', 'easy', 5, 4)], date: '2027-02-06' }), []);
});

test('the optional run is still counted against the weekly 30%', () => {
  const extra = resolveSeasonRun(S, 'easy', 5);
  assert.equal(seasonWarnings([{ kind: 'weekly', ratio: 2 }], extra, { distanceKm: 3, durationSec: 20 * 60 }).length, 1);
});

test('after a cleared season, a break shortens the runs even when the last one hurt', () => {
  const pos = seasonPosition([run('2027-03-27', 'long', 12, 5, { pain: 'yes' })], S, '2027-04-25');
  assert.equal(resolveSeasonRun(S, 'long', pos.week, pos).target.minutes, 33);
  assert.equal(pos.easyOnly, true);
});

test('with a previous injury the 10% warning keeps its place', () => {
  const second = resolveSeasonRun(S, 'long', 2);
  assert.equal(seasonWarnings([{ kind: 'spike', ratio: 1.12 }], second, { distanceKm: 4.6, durationSec: 33 * 60 }, { priorInjury: true }).length, 1);
});

test('the review names the season week and counts every run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'season-review-'));
  try {
    const meta = {
      ...DEFAULT_META, startDate: '2026-09-01', runSeason: season(), activeLogId: 'L1',
      programLogs: [{ id: 'L1', programId: 'alpha', startedAt: START, days: [1, 3, 5], swaps: {} }],
    };
    const sessions = [oldRun('2026-08-01', 5, 2100), run('2027-01-05', 'skill', 1, 3.6), run('2027-01-09', 'long', 1, 4.4)];
    const file = path.join(dir, 'backup.json');
    fs.writeFileSync(file, JSON.stringify({ ...buildBackup(meta, sessions), exportedAt: '2027-01-10T12:00:00Z' }));
    const r = spawnSync(process.execPath, ['tools/review.mjs', file, '--stdout'], { encoding: 'utf8' });
    assert.match(r.stdout, /running season: week 2/, r.stderr);
    assert.match(r.stdout, /2 long \/ 1 other runs/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a season’s long runs count toward the easy pace, its races do not', () => {
  const log = [run('2027-02-06', 'long', 5, 5, { sec: 2000 }), run('2027-02-13', 'long', 6, 5, { sec: 1700, boss: true })];
  assert.equal(easyPaceSecPerKm(log, '2027-02-14'), 400);
});
