/**
 * An invented programs file. The real ones are bought material and this
 * repository is public, so tests and screenshots only ever use this.
 */

const weeks = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

const slot = (key, exerciseId, repMin, repMax, o = {}) => ({
  key, exerciseId, repMin, repMax,
  warmup: '1–2', rest: '2–3 min', restSec: 150, alternatives: [], notes: 'Made-up note for testing.',
  weeks: weeks(4, (w) => ({ sets: 2, rir: w === 1 ? [3, 2] : [1, 0], ...(o.technique && w >= 3 ? { technique: o.technique } : {}) })),
  ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'technique')),
});

export const miniPack = () => ({
  format: 'trainingapp-programs',
  packVersion: 1,
  exercises: {
    'tp:row-machine': { name: 'Test Row Machine', muscle: 'back', equipment: 'machine', increment: 5, video: 'https://example.com/row' },
    'tp:cable-row': { name: 'Test Cable Row', muscle: 'back', equipment: 'cable' },
    'tp:squat': { name: 'Test Squat', muscle: 'quads', equipment: 'barbell' },
    'tp:curl': { name: 'Test Curl', muscle: 'biceps', equipment: 'dumbbell', increment: 2 },
    'tp:pressdown': { name: 'Test Pressdown', muscle: 'triceps', equipment: 'cable' },
    'tp:hang': { name: 'Test Hang', muscle: 'forearms', equipment: 'bodyweight', metric: 'time' },
  },
  programs: [
    {
      id: 'alpha', name: 'Program Alpha', version: 1, weeks: 4, split: 'Upper / Lower', lightWeeks: [1], weekLabels: { 1: 'Intro week' },
      blocks: [{ name: 'Block 1', fromWeek: 1 }, { name: 'Block 2', fromWeek: 3 }],
      workouts: [
        {
          key: 'upper', name: 'Alpha Upper',
          slots: [
            slot('upper-1', 'tp:row-machine', 6, 8, { alternatives: ['tp:cable-row'], technique: 'Test finisher' }),
            slot('upper-2', 'tp:curl', 8, 10, { superset: 'S1', rest: '', restSec: 0 }),
            slot('upper-3', 'tp:pressdown', 8, 10, { superset: 'S1', rest: '1 min', restSec: 60 }),
          ],
        },
        {
          key: 'lower', name: 'Alpha Lower',
          slots: [
            slot('lower-1', 'tp:squat', 6, 8),
            slot('lower-2', 'tp:squat', 20, 20),
            slot('lower-3', 'tp:hang', null, null),
          ],
        },
      ],
    },
    {
      id: 'beta', name: 'Program Beta', version: 1, weeks: 4, split: 'Full', blocks: [],
      workouts: [{ key: 'full', name: 'Beta Full', slots: [slot('full-1', 'tp:row-machine', 6, 8)] }],
    },
  ],
});
