/**
 * The running season: which week is due, what a run asks for, and the two
 * ladders. DOM-free, pure.
 *
 * A season is stored as `meta.runSeason` = { id, startedAt, entry, days }.
 * Everything else is worked out from the logged runs on every read. A run
 * belongs to a season through `programRef.runSeason`, so the old 10K plan and
 * the season never count each other's runs.
 *
 * `withSeason()` returns the program with its running half replaced, so the
 * schedule, the calendar and the run screen read both plans the same way.
 */

import { daysBetween, startOfWeek, trainingDate } from './dates.js';
import { SPIKE_LIMIT } from './progression.js';
import { RANKS } from './ranks.js';
import {
  WARM_UP_WEEKS, SEASON_WEEKS, BETWEEN_SEASONS, AFTER_A_BREAK, EXTRA_RUN, painRun, SPEED_GOAL_SEC, DISTANCE_RUNGS,
} from '../program/running.js';

/** Days off after which the plan steps back one week, and then two. */
const GAP_DAYS = 10;
const LONG_GAP_DAYS = 21;
/** A boss needs a run this long in the last 30 days: 1 km easy + 5 km is 6 km, 110% of about 5.5. */
export const BOSS_READY_KM = 5.5;
const WINDOW_DAYS = 30;
/** How far a run that kept to its minutes may pass the longest one before it: room for a quicker day. */
const PACE_ROOM = 1.15;
/** Week 1 and the walk weeks take bigger steps, 25 to 30 minutes, from a small start. */
const FIRST_STEPS_ROOM = 1.3;
/** GPS reads a measured 5 km a little short; anything from here up is a 5K. */
const FIVE_K_MIN = 4.95;
/** GPS can lose 2% of a distance that was run in full, so a set distance counts from there. */
const GPS_ROOM = 0.98;
const BOSS_MIN = 5 * GPS_ROOM;

/** At least one full day between the skill run and the long run. */
export const daysApart = (a, b) => Math.min((a - b + 7) % 7, (b - a + 7) % 7);
export const validRunDays = (days) => daysApart(days.skill, days.long) >= 2;

/** The weekday for the optional run: a day clear of both others, or null. */
export function extraRunDay(days) {
  const free = [1, 2, 3, 4, 5, 6, 0].filter((d) => daysApart(d, days.skill) >= 2 && daysApart(d, days.long) >= 2);
  return free[0] ?? null;
}

/** The season with new running days, keeping which days applied before `today`. */
export function changeRunDays(season, days, today = trainingDate()) {
  const changes = season.dayChanges ?? [];
  const known = changes.at(-1)?.until === today;
  return { ...season, days, dayChanges: known ? changes : [...changes, { until: today, days: season.days }] };
}

/** The running days that applied on a date. */
export const runDaysOn = (season, date) => season.dayChanges?.find((c) => date < c.until)?.days ?? season.days;

/** The program with its running plan replaced by the season. */
export function withSeason(program, season) {
  if (!season) return program;
  const weekTemplate = {};
  for (let d = 0; d < 7; d++) weekTemplate[d] = (program.weekTemplate[d] ?? []).filter((s) => !s.key.startsWith('run:'));
  weekTemplate[season.days.skill].push({ key: 'run:skill' });
  weekTemplate[season.days.long].push({ key: 'run:long' });
  const extra = extraRunDay(season.days);
  if (extra != null) weekTemplate[extra].push({ key: 'run:easy', optional: true });

  const weeks = [...(season.entry === 'walk' ? WARM_UP_WEEKS : []), ...SEASON_WEEKS];
  return {
    ...program,
    season,
    weekTemplate,
    // Its rule reads the old plan's distances.
    thursdayRestWhen: null,
    runPlan: weeks.map((w, i) => ({ ...w, week: i + 1 })),
    runMaintenance: BETWEEN_SEASONS,
  };
}

const newestFirst = (a, b) => (a.date === b.date ? (b.startedAt ?? 0) - (a.startedAt ?? 0) : a.date < b.date ? 1 : -1);
const completedRuns = (sessions) => sessions.filter((s) => s.kind === 'run' && s.status === 'completed');

/** Whether a run belongs to the plan `program` describes. */
export const isPlanRun = (session, program) => (session.programRef?.runSeason ?? null) === (program.season?.id ?? null);

/** The season's completed runs, newest first. */
const seasonRuns = (sessions, season) =>
  completedRuns(sessions).filter((s) => s.programRef?.runSeason === season.id).sort(newestFirst);

/** Longest completed run in the 30 days up to `date`, leaving one session out. */
function longestBefore(sessions, date, exceptId = null) {
  let best = 0;
  for (const s of completedRuns(sessions)) {
    if (s.id === exceptId) continue;
    const age = daysBetween(s.date, date);
    if (age >= 0 && age <= WINDOW_DAYS) best = Math.max(best, s.run?.distanceKm ?? 0);
  }
  return best;
}

/**
 * The week due now, worked out from the last long run: done, it moves the week
 * on; painful the next morning, its week repeats. Skill runs never move it.
 * Every break since then steps back, and so do weeks without a long run. A boss waits until the legs are ready,
 * stays until 5 km are done, and is never asked for twice.
 *
 * @returns {{week:number, reason:null|'gap'|'pain'|'boss-waits'|'boss-short', easyOnly:boolean, buildKm:number|null}}
 */
export function seasonPosition(sessions, program, today = trainingDate()) {
  const runs = seasonRuns(sessions, program.season);
  const isBossWeek = (w) => !!program.runPlan[w - 1]?.long.boss;
  const longs = runs.filter((s) => s.variant === 'long');
  const weekOf = (s) => s.programRef.runWeek;
  const beaten = new Set(longs.filter((s) => isBossWeek(weekOf(s)) && (s.run?.distanceKm ?? 0) >= BOSS_MIN).map(weekOf));

  // The newest answer. An unanswered run is not a run without pain.
  const hurtAsOf = (list) => list.find((s) => s.run?.painNext != null)?.run.painNext === 'yes';
  // Starting the season again does not heal anything: until its first answer,
  // a recent answer from the season before still holds.
  const answered = runs.some((s) => s.run?.painNext != null);
  const recent = completedRuns(sessions).sort(newestFirst).filter((s) => daysBetween(s.date, today) < LONG_GAP_DAYS);
  const answers = answered ? runs : recent;
  const pain = hurtAsOf(answers);

  const last = longs[0];
  const at = runs.indexOf(last);
  let week = last ? weekOf(last) : 1;
  const cameUpShort = !!last && isBossWeek(week) && !beaten.has(week);
  const repeats = !!last && (last.run?.painNext === 'yes' || (pain && last.run?.painNext == null && hurtAsOf(answers.slice(answers.indexOf(last) + 1))));
  if (last && !cameUpShort && !repeats) week++;

  // Breaks since that long run, the one up to today included.
  const dates = [...(last ? runs.slice(0, at + 1) : runs).map((s) => s.date).reverse(), today];
  const breaks = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  const sinceLong = last ? daysBetween(last.date, today) : 0;
  const back = Math.max(
    breaks.reduce((n, days) => n + (days >= LONG_GAP_DAYS ? 2 : days >= GAP_DAYS ? 1 : 0), 0),
    sinceLong >= 2 * LONG_GAP_DAYS ? 2 : sinceLong >= LONG_GAP_DAYS ? 1 : 0,
  );
  // A cleared season stays cleared; a break only makes its runs shorter.
  const end = program.runPlan.length;
  if (beaten.has(end)) return { week: end + 1, reason: back ? 'gap' : pain ? 'pain' : null, easyOnly: pain, buildKm: null };

  const steppedBack = back > 0 && week > 1;
  week = Math.max(1, week - back);
  if (beaten.has(week)) week += steppedBack || repeats ? -1 : 1;
  let reason = pain ? 'pain' : steppedBack ? 'gap' : cameUpShort ? 'boss-short' : null;

  let buildKm = null;
  if (isBossWeek(week)) {
    const longest = longestBefore(sessions, today);
    if (pain || longest < BOSS_READY_KM * GPS_ROOM) {
      week--;
      if (!pain) {
        reason = 'boss-waits';
        // Toward the boss distance, inside the 10% limit. Without this a slower
        // runner would repeat the same minutes and never reach it.
        if (longest > 0) buildKm = Math.min(BOSS_READY_KM, Math.floor(longest * SPIKE_LIMIT * 10 + 1e-9) / 10);
      }
    }
  }
  return { week, reason, easyOnly: pain, buildKm };
}

/**
 * A planned run as if it had been done on `date` without pain, so the calendar
 * can ask seasonPosition() what comes next. `pace` turns minutes into km. A
 * skill run gets no distance: it is part walking, and a boss date that comes
 * forward is better than one that slips.
 */
export function forecastRun(program, variant, position, date, pace) {
  const spec = runSpec(program, variant, position.week, position);
  return {
    kind: 'run', status: 'completed', date, variant, startedAt: Number.MAX_VALUE,
    programRef: { runSeason: program.season.id, runWeek: position.week },
    run: { distanceKm: variant === 'long' ? spec.km ?? (spec.minutes * 60) / pace : null, painNext: 'no' },
  };
}

/**
 * A day's slots without the runs that come too soon. One skill run and one long
 * run a week is the plan, whichever day they were done. The same kind rests two
 * days, whatever plan it came from, and a skill run never follows a long run
 * the next morning. A run that drops out is not moved: nothing piles up, and
 * Today's list of other workouts still has it.
 */
export function openSlots(sessions, program, slots, date) {
  const { season } = program;
  if (!season) return slots;
  const recent = completedRuns(sessions).filter((s) => s.date < date);
  const tooSoon = (variant) =>
    recent.some((s) => {
      const age = daysBetween(s.date, date);
      if (variant === 'skill' && s.variant === 'long' && age === 1) return true;
      if (s.variant !== variant) return false;
      return age <= 2 || (s.programRef?.runSeason === season.id && startOfWeek(s.date) === startOfWeek(date));
    });
  return slots.filter((slot) => !slot.key.startsWith('run:') || !tooSoon(slot.key.split(':')[1]));
}

/** The spec for one run of a week. */
function runSpec(program, variant, week, { easyOnly = false, buildKm = null, reason = null } = {}) {
  const plan = program.runPlan[week - 1] ?? (reason === 'gap' ? AFTER_A_BREAK : program.runMaintenance);
  if (variant === 'easy') return plan.easy ?? EXTRA_RUN;
  // A warm-up week is already easier than the run that replaces a skill run.
  if (variant === 'skill' && easyOnly && !plan.walk) return painRun(plan.skill);
  const spec = plan[variant];
  if (variant !== 'long' || buildKm == null) return spec;
  return { ...spec, minutes: undefined, km: buildKm, steps: [`${buildKm} km easy`] };
}

const targetText = (spec) => (spec.km ? `${spec.km} km` : `${spec.minutes} min`);

/** A calendar label for one run, in the shape core/calendar.js uses. */
export function seasonSlotLabel(program, key, week, position) {
  const variant = key.split(':')[1];
  const short = { skill: 'Skill', long: 'Long', easy: 'Extra' }[variant];
  // The weekly rhythm and a missed day belong to no particular week.
  if (week == null) return { name: `${short} Run`, short, focus: '', target: '' };
  const spec = runSpec(program, variant, week, position);
  const plan = program.runPlan[week - 1];
  const target = targetText(spec);
  return {
    name: spec.name,
    short,
    focus: variant === 'easy' ? target : `${(plan ?? program.runMaintenance).label} · ${target}`,
    target,
    isBoss: !!spec.boss,
    isDown: variant !== 'easy' && !!plan?.down,
  };
}

const EASY_FOCUS = 'Full sentences the whole way. If you can’t talk, walk for a minute and carry on slower.';

/** Resolve one run into what the run screen shows. `position` is seasonPosition(). */
export function resolveSeasonRun(program, variant, week, position = {}) {
  const spec = runSpec(program, variant, week, position);
  const plan = program.runPlan[week - 1] ?? program.runMaintenance;
  const note =
    variant === 'easy'
      ? 'Optional. Leave it out whenever your legs feel heavy.'
      : position.reason === 'boss-waits'
        ? `The boss waits until you have a run of ${BOSS_READY_KM} km in the last 30 days.`
        : position.reason === 'boss-short'
          ? 'Your last race came up short of 5 km, so the boss is still standing.'
        : position.reason === 'gap'
          ? 'You had time off, so this is a step back. That is the plan, not a penalty.'
          : plan.down
            ? 'Light week: easier on purpose. Do not top it up.'
            : '';
  return {
    kind: 'run',
    dayKey: `run:${variant}`,
    variant,
    name: spec.name,
    runWeek: week,
    runSeason: program.season.id,
    weekLabel: `${plan.label} · ${plan.stage}`,
    isDown: variant !== 'easy' && !!plan.down,
    isBoss: !!spec.boss,
    isWalkRun: !!plan.walk,
    target: spec.km ? { kind: 'distance', km: spec.km, minutes: null, ...(spec.boss ? { full: true } : {}) } : { kind: 'time', minutes: spec.minutes, km: null },
    label: `${targetText(spec)}${spec.effort[1] <= 4 ? ' easy' : ''}`,
    steps: spec.steps,
    effort: spec.effort,
    focus: spec.focus ?? EASY_FOCUS,
    note,
  };
}

/** Whether a season run stayed inside its target, with a little room. */
function keptTarget(prescription, run) {
  const { target, runSeason } = prescription ?? {};
  if (!runSeason || !target) return false;
  return target.km ? run.distanceKm <= target.km * 1.05 : run.durationSec <= target.minutes * 60 * 1.1;
}

/**
 * The load warnings that say something the season has not allowed for. After a
 * light week the next one always looks like a jump, and a planned step can pass
 * 10% by a little. Anything else, the optional run included, or a run past its target, still warns.
 */
export function seasonWarnings(warnings, prescription, run, { priorInjury = false, sessions = [], date = null } = {}) {
  if (prescription?.variant === 'easy' || !keptTarget(prescription, run)) return warnings;
  // With a previous lower-limb injury, 10% is a stop and gets no extra room.
  const room = priorInjury ? 0 : prescription.runWeek === 1 || prescription.isWalkRun ? FIRST_STEPS_ROOM : PACE_ROOM;
  if (warnings.some((w) => w.kind === 'spike' && w.ratio > room)) return warnings;
  // The plan explains the week only while everything run in it was the plan.
  const extra = completedRuns(sessions).some(
    (s) => startOfWeek(s.date) === startOfWeek(date) && (s.variant === 'easy' || !keptTarget(s.prescriptionSnapshot, s.run)),
  );
  return extra ? warnings.filter((w) => w.kind === 'weekly') : [];
}

/** The last run, when its next-morning pain question is still open. */
export function painQuestion(sessions, season, today = trainingDate()) {
  // A run from the season before still gets its question after a restart.
  const last = season && completedRuns(sessions).filter((s) => s.programRef?.runSeason).sort(newestFirst)[0];
  if (!last || last.run?.painNext != null) return null;
  const age = daysBetween(last.date, today);
  return age >= 1 && age < GAP_DAYS ? last : null;
}

// ---------------------------------------------------------------------------
// The two ladders
// ---------------------------------------------------------------------------

/** Where a value stands on eight rungs. `reached` compares a value with a rung. */
function onLadder(rungs, value, reached) {
  const steps = rungs.map((at, i) => ({ rank: RANKS[i], at, reached: value != null && reached(value, at) }));
  const held = steps.filter((s) => s.reached).length - 1;
  const next = steps[held + 1] ?? null;
  const from = steps[held]?.at;
  const progress = !next ? 1 : held < 0 ? 0 : Math.max(0, Math.min(1, (value - from) / (next.at - from)));
  return { rank: held < 0 ? null : RANKS[held], steps, next, progress, value };
}

const isBossRun = (s) => !!s.prescriptionSnapshot?.isBoss;
const fiveK = (s) =>
  (s.run?.distanceKm ?? 0) >= (isBossRun(s) ? BOSS_MIN : FIVE_K_MIN) && s.run.durationSec > 0 ? Math.round((s.run.durationSec / s.run.distanceKm) * 5) : null;

/**
 * 5 km time. Iron is the fastest run of 5 km or more from before the seasons,
 * Legend is the goal, and only boss runs climb. With no such run, the first
 * 5 km of a season is the start. Null until there is one.
 */
export function speedLadder(sessions, goalSec = SPEED_GOAL_SEC) {
  const runs = completedRuns(sessions).filter((s) => fiveK(s) != null).sort(newestFirst).reverse();
  // Only what came before the first season, so a later run can't move the rungs.
  const firstSeason = completedRuns(sessions).filter((s) => s.programRef?.runSeason).map((s) => s.date).sort()[0];
  const before = runs.filter((s) => !s.programRef?.runSeason && (!firstSeason || s.date <= firstSeason)).map(fiveK);
  const start = before.length ? Math.min(...before) : runs.length ? fiveK(runs[0]) : null;
  if (start == null) return null;
  // Already past the goal: the ladder is over until a harder goal is set.
  const goal = Math.min(goalSec, start);
  const rungs = RANKS.map((_, i) => Math.round(start - ((start - goal) * i) / (RANKS.length - 1)));
  const best = Math.min(start, ...runs.filter(isBossRun).map(fiveK));
  return onLadder(rungs, best, (v, at) => v <= at);
}

/**
 * The longest long run, counted only up to 110% of the longest run in the 30
 * days before it, so running too far too soon earns nothing extra. With no
 * recent run to compare against, the first rung is the most it can earn.
 */
export function distanceLadder(sessions) {
  let best = null;
  for (const s of completedRuns(sessions)) {
    if (s.variant !== 'long' || !s.run?.distanceKm) continue;
    const recent = longestBefore(sessions, s.date, s.id);
    const credit = Math.min(s.run.distanceKm, recent ? recent * SPIKE_LIMIT : DISTANCE_RUNGS[0]);
    best = Math.max(best ?? 0, Math.floor(credit * 100 + 1e-6) / 100);
  }
  return onLadder(DISTANCE_RUNGS, best, (v, at) => v >= at);
}
