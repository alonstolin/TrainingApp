import { test, expect } from './_test.js';
import { fixDay, pick, read } from './_helpers.js';
import { loadPack, startProgram, setWeight, logSet, finish } from './_programs.js';

/** Goals, ranks and ghosts on the invented programs file. */

/** One finished Alpha Lower: both sets of the first squat line. */
const squatDay = (page, week, date, kg, reps) =>
  read(page, async (store, o) => {
    const s = store.startSession(store.resolveWorkout(o.week, 'lower'), { date: o.date });
    for (const set of ['s0', 's1']) store.logSet(s.id, 'e0', set, { weightKg: o.kg, reps: o.reps, rpe: 9 });
    store.completeSession(s.id);
    await store.flush();
  }, { week, date, kg, reps });

const openLower = (page, week) =>
  page.evaluate(async (w) => {
    const store = await import('./src/data/store.js');
    const { begin } = await import('./src/ui/todayparts.js');
    begin(store.resolveWorkout(w, 'lower'));
  }, week);

const lift = (page) => page.locator('[data-lift="tp:squat"]');

test('set a goal, beat the ghost, rank up, and reach the goal', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await expect(page.locator('[data-rank-panel]')).toContainText('Finish a workout');
  await page.locator('[data-rank-panel]').click();
  await expect(page.locator('.screen')).toContainText('Log a workout in your program first');

  await squatDay(page, 2, '2026-09-14', 100, 7);
  await expect(lift(page)).toContainText('Set a goal');
  await lift(page).click();
  await expect(page.locator('.sheet')).toContainText('Your best so far is 100 kg × 6');
  await page.locator('[data-goal-fields] .stepper').first().locator('button', { hasText: '+' }).click(); // 110 → 112.5
  await page.locator('[data-goal-fields] .stepper').last().locator('button', { hasText: '+' }).click(); // 6 → 7 reps
  await pick(page, 'Save goal');
  await expect(lift(page)).toContainText('100 / 112.5 kg');
  await expect(lift(page).locator('.sprite')).toHaveAttribute('aria-label', 'Iron rank');

  await page.locator('button', { hasText: '‹ Today' }).click();
  await expect(page.locator('[data-rank-panel]')).toContainText('Next: Test Squat, 102.5 kg × 7 for Bronze');

  await openLower(page, 3);
  await expect(page.locator('[data-ghost="racing"]')).toContainText('100×7');
  for (let i = 0; i < 2; i++) {
    await setWeight(page, 105);
    await page.locator('.chips--scroll .chip', { hasText: /^7$/ }).click();
    await logSet(page);
  }
  await expect(page.locator('.toast').last()).toContainText('Set 2 logged · Ghost beaten!');
  await page.locator('.exnav button').first().click();
  await expect(page.locator('[data-ghost="beaten"]')).toBeVisible();
  await finish(page);

  const clear = page.locator('[data-stage-clear]');
  await expect(clear).toContainText('Rank up:');
  await expect(clear).toContainText('100 → 105 kg');
  await expect(clear).toContainText('1 of 1');
  await page.locator('[data-rank-panel]').click();
  await lift(page).click();
  await expect(page.locator('[data-ladder] [data-state="here"]')).toContainText('105 kg');

  // Saving the same goal again keeps the step it was set with.
  await pick(page, 'Close');
  await read(page, (store) => store.setStrengthGoal('tp:squat', { weightKg: 112.5, reps: 7, increment: 1.25 }));
  await lift(page).click();
  await pick(page, 'Change goal');
  await pick(page, 'Save goal');
  expect(await read(page, (store) => store.getState().meta.strengthGoals['tp:squat'].increment)).toBe(1.25);
  await lift(page).click();

  // The ladder leads to the goal, where it can be dropped.
  await pick(page, 'Change goal');
  await pick(page, 'Remove goal');
  await expect(lift(page)).toContainText('Set a goal');
});

test('reaching the goal is Legend, and a goal nobody has the reps for has no rank', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await squatDay(page, 2, '2026-09-14', 100, 7);
  await expect(page.locator('[data-rank-panel]')).toContainText('Set a goal weight for a lift');
  await read(page, (store) => store.setStrengthGoal('tp:squat', { weightKg: 105, reps: 6 }));
  await openLower(page, 3);
  for (let i = 0; i < 2; i++) {
    await setWeight(page, 105);
    await logSet(page);
  }
  await finish(page);
  await expect(page.locator('[data-stage-clear]')).toContainText('Goal reached: Legend!');
  await page.locator('[data-stage-done]').click();
  await expect(page.locator('[data-stage-clear]')).toHaveCount(0);
  await expect(page.locator('[data-rank-panel]')).toContainText('Every goal reached');
  await page.locator('[data-rank-panel]').click();
  await expect(lift(page)).toContainText('Goal reached');

  await read(page, (store) => store.setStrengthGoal('tp:squat', { weightKg: 105, reps: 30 }));
  await expect(page.locator('.page-sub')).toContainText('Your goals are set');
  await expect(lift(page)).toContainText('Not ranked until a set of 30');
  await lift(page).click();
  await expect(page.locator('.sheet')).toContainText('Your first set of 30 reps in a full week');
});

test('a light week has no ghosts, and the first full workout sets them', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await openLower(page, 1);
  await expect(page.locator('[data-slot="lower-1"]')).toBeVisible();
  await expect(page.locator('[data-ghost]')).toHaveCount(0);
  await setWeight(page, 80);
  await logSet(page);
  await finish(page);
  await expect(page.locator('[data-stage-clear]')).toContainText('A light week has no ghosts to race');

  await openLower(page, 2);
  await setWeight(page, 80);
  await logSet(page);
  await finish(page);
  await expect(page.locator('[data-stage-clear]')).toContainText('the ghosts you race from now on');
});

test('a goal follows its lift when the machine is filled in afterwards', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  const goals = await read(page, async (store) => {
    const day = (date) => {
      const s = store.startSession(store.resolveWorkout(2, 'upper'), { date });
      store.logSet(s.id, 'e0', 's0', { weightKg: 50, reps: 7, rpe: 9 });
      store.completeSession(s.id);
      return s.id;
    };
    const [a, b] = [day('2026-09-14'), day('2026-09-16')];
    const goal = { weightKg: 80, reps: 6, increment: 5 };
    store.setStrengthGoal('tp:row-machine|gym:', goal);
    const m = store.saveMachine({ name: 'Test machine', exerciseIds: ['tp:row-machine'] });
    const keys = () => Object.keys(store.getState().meta.strengthGoals).map((k) => k.replace(m.id, 'ID'));
    store.setEntryMachine(a, 'e0', m.id);
    const one = keys();
    store.setEntryMachine(b, 'e0', m.id);
    return [one, keys()];
  });
  expect(goals).toEqual([['tp:row-machine|gym:'], ['tp:row-machine|machine:ID']]);
});

test('a lift short of the reps still suggests a goal near its own weight', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await squatDay(page, 2, '2026-09-14', 100, 4);
  await page.locator('[data-rank-panel]').click();
  await lift(page).click();
  await expect(page.locator('[data-goal-fields] .stepper').first()).toContainText('110');

  // A weight already lifted is no goal: it would be Legend for nothing new.
  await page.locator('[data-goal-fields] .stepper').first().locator('button', { hasText: '−' }).click();
  for (let i = 0; i < 3; i++) await page.locator('[data-goal-fields] .stepper').first().locator('button', { hasText: '−' }).click();
  for (let i = 0; i < 2; i++) await page.locator('[data-goal-fields] .stepper').last().locator('button', { hasText: '−' }).click();
  await pick(page, 'Save goal');
  await expect(page.locator('.toast').last()).toContainText('You have already lifted that');
  await expect(lift(page)).toContainText('Set a goal');

  // Reps never done are a goal at any weight.
  await lift(page).click();
  await page.locator('[data-goal-fields] .stepper').last().locator('button', { hasText: '+' }).click();
  await pick(page, 'Save goal');
  await expect(lift(page)).toContainText('Not ranked until a set of 7');
});

test('the pixel font is the app’s own file', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  expect(await page.evaluate(async () => (await document.fonts.load("20px 'Jersey 10'")).length)).toBe(1);
});
