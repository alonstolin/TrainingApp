/**
 * THE RUNNING PROGRAM — static content. Approved by the athlete on 2026-12-30;
 * changing what it prescribes needs a new approval (coach/DECISIONS.md).
 *
 * Twelve weeks, two runs a week: a skill run and a long run. Easy running
 * first, then hills, tempo and intervals, with a 5K race ("boss") in weeks 6
 * and 12. The engine that decides which week is due is core/running.js.
 */

const easy = (minutes) => ({ name: 'Easy Run', minutes, effort: [3, 4], steps: [`${minutes} min easy`] });

const strides = (minutes, count) => ({
  name: 'Easy Run + Strides',
  minutes,
  effort: [3, 4],
  steps: [`${minutes} min easy, with the strides in the second half`, `${count} × 15 s stride: smooth and quick, not a sprint`, 'Walk until you feel fresh before the next one'],
});

/** Work in the middle, easy running on both sides. */
const session = (name, minutes, effort, work, focus) => ({
  name,
  minutes,
  effort,
  focus,
  steps: ['10 min easy', ...work, '5–10 min easy'],
});

const TEMPO = 'Tempo is effort 6–7: a few words at a time, and you could hold it for longer.';
const HARD = 'Hard is effort 8: one or two words. Stop with one more repeat left in you.';

const long = (minutes) => ({ name: 'Long Run', minutes, effort: [3, 4], steps: [`${minutes} min easy`] });

const BOSS = {
  name: 'Boss: 5K Race',
  km: 5,
  effort: [8, 9],
  boss: true,
  focus: 'Start slower than you want to. Nothing is left for talking in the last kilometre.',
  steps: ['Jog 1 km easy first, and don’t track it', 'Start tracking, then race 5 km', 'Walk for 5 minutes'],
};

const walkRun = (repeats, minutes) => ({
  name: 'Run / Walk',
  minutes: repeats * (minutes + 1),
  effort: [3, 4],
  steps: [`${repeats} × ${minutes} min easy run, 1 min walk`],
});
const walkWeek = (label, repeats, minutes, extraRepeats) => ({
  label,
  stage: 'Run / walk',
  walk: true,
  skill: walkRun(repeats, minutes),
  long: walkRun(repeats, minutes),
  easy: { ...walkRun(extraRepeats, minutes), name: 'Extra Run / Walk' },
});

/** For anyone who can't yet run 30 minutes easily. */
export const WARM_UP_WEEKS = [walkWeek('Warm-up A', 8, 2, 6), walkWeek('Warm-up B', 6, 4, 4), walkWeek('Warm-up C', 3, 9, 2)];

export const SEASON_WEEKS = [
  { label: 'Week 1', stage: 'Base', skill: easy(25), long: long(30) },
  { label: 'Week 2', stage: 'Base', skill: strides(25, 4), long: long(33) },
  { label: 'Week 3', stage: 'Base', skill: strides(25, 6), long: long(36) },
  { label: 'Week 4', stage: 'Light week', down: true, skill: easy(22), long: long(32) },
  {
    label: 'Week 5',
    stage: 'Hills',
    skill: session('Hill Repeats', 32, [7, 8], ['6 × 30 s strong uphill, walk back down'], 'Short steps, tall back. Hills are hard on the lungs and gentler on the legs.'),
    long: long(39),
  },
  { label: 'Week 6', stage: 'Boss 1', skill: strides(20, 4), long: BOSS },
  { label: 'Week 7', stage: 'Tempo', skill: session('Tempo Run', 35, [6, 7], ['3 × 5 min tempo, 2 min easy between'], TEMPO), long: long(40) },
  { label: 'Week 8', stage: 'Tempo', skill: session('Tempo Run', 40, [6, 7], ['3 × 6 min tempo, 2 min easy between'], TEMPO), long: long(44) },
  { label: 'Week 9', stage: 'Intervals', skill: session('Intervals', 33, [8, 8], ['6 × 1 min hard, 2 min easy between'], HARD), long: long(48) },
  { label: 'Week 10', stage: 'Light week', down: true, skill: strides(25, 4), long: long(40) },
  { label: 'Week 11', stage: 'Intervals', skill: session('Intervals', 36, [8, 8], ['5 × 2 min hard, 2 min easy between'], HARD), long: long(42) },
  { label: 'Week 12', stage: 'Boss 2', skill: strides(20, 4), long: BOSS },
];

/** After the last boss, until a new season starts: enough to hold the fitness. */
export const BETWEEN_SEASONS = { label: 'Season clear', stage: 'Between seasons', skill: strides(25, 4), long: long(40) };

/** Between seasons, the first week after a break. */
export const AFTER_A_BREAK = { ...BETWEEN_SEASONS, skill: easy(25), long: long(33) };

/** The optional third run. Never part of the progression. */
export const EXTRA_RUN = { ...easy(20), name: 'Extra Easy Run' };

/** What a skill run becomes when the last run left pain the next morning: easy, never longer than planned. */
export const painRun = (planned) => ({ ...easy(Math.min(25, planned.minutes)), focus: 'Your last run left pain the next morning, so this week is easy running only.' });

/** Ladder goals, in seconds and kilometres. Legend is the goal. */
export const SPEED_GOAL_SEC = 27 * 60 + 30;
export const DISTANCE_RUNGS = [5, 5.5, 6, 7, 7.5, 8.5, 9, 10];
