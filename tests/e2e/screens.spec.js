import { test, expect } from './_test.js';
import { boot, fixDay, pick, answer, read, seedLift, acceptBodyweight } from './_helpers.js';

/** The controls on Today, Progress and an exercise's own screen that no other spec taps. */

const tap = (page, text) => page.locator('#app button', { hasText: text }).first().click();
/** Emulated touch gives WebKit no mouse events, so a chart is pressed directly. */
const press = (chart, at) =>
  chart.evaluate((svg, at) => {
    const r = svg.getBoundingClientRect();
    const o = { bubbles: true, clientX: r.left + r.width * at, clientY: r.top + r.height / 2, buttons: 1 };
    svg.dispatchEvent(new PointerEvent('pointerdown', o));
    svg.dispatchEvent(new PointerEvent('pointermove', o));
  }, at);

test('Today: an optional card starts its session', async ({ page }) => {
  await boot(page);
  const optional = page.locator('.section-label', { hasText: 'Optional' });
  // Look for the day instead of repeating the weekly template here.
  for (let d = 0; d < 7 && !(await optional.count()); d++) {
    await fixDay(page, new Date(2026, 8, 20 + d, 10));
    await page.goto('./#/history');
    await expect(page.locator('.page-title')).toHaveText('History');
    await page.goto('./#/');
    await expect(page.locator('[data-programs]').first()).toBeVisible();
  }
  await optional.locator('..').locator('button').first().click();
  await acceptBodyweight(page);
  await expect(page.locator('.screen--session')).toBeVisible();
});

test('Today: the main button starts the lift that is due', async ({ page }) => {
  await fixDay(page);
  await boot(page);
  await page.locator('button.btn--xl', { hasText: 'Start Lower' }).click();
  await acceptBodyweight(page);
  await expect(page.locator('.screen--session h1')).toContainText('Lower');
});

test('Today: the running-injury question can be answered No', async ({ page }) => {
  await boot(page);
  await page.locator('.banner button', { hasText: 'Answer' }).click();
  await pick(page, /^No$/);
  await expect(page.locator('.banner button', { hasText: 'Answer' })).toHaveCount(0);
  expect(await read(page, (s) => s.getState().meta.priorLowerLimbInjury)).toBe(false);
});

test('Today: a settled session opens its record', async ({ page }) => {
  await fixDay(page);
  await boot(page);
  await seedLift(page, { date: '2026-09-21', name: 'Morning Lower' });
  await page.locator('.listitem', { hasText: 'Morning Lower' }).click();
  await expect(page.locator('h1')).toHaveText('Morning Lower');
});

test('an exercise: set its weight step and put it back, inspect the chart, open a session, go back', async ({ page }) => {
  await boot(page);
  for (const [i, kg] of [100, 105, 110].entries()) await seedLift(page, { date: `2026-09-0${i + 1}`, weightKg: kg });
  await page.goto('./#/exercise/back-squat');

  const step = page.locator('.stepper').first();
  await step.locator('.stepper-value').click();
  await answer(page, '1.25');
  await expect(page.locator('.toast').last()).toContainText('Steps of 1.25');
  await expect(page.locator('#app')).toContainText('Custom — the default');
  await page.locator('.stepper').first().locator('.stepper-value').click();
  await page.locator('.sheet .numfield').fill('');
  await pick(page, /^Set$/);
  await expect(page.locator('.toast').last()).toContainText('Using the default step');

  const card = page.locator('.chart-card', { hasText: 'Top set weight' });
  await press(card.locator('svg'), 0.98);
  await expect(card.locator('.chart-caption')).toContainText('110kg · 5 reps');
  await press(card.locator('svg'), 0.02);
  await expect(card.locator('.chart-caption')).toContainText('100kg');

  await page.locator('.listgroup .listitem').first().click();
  await expect(page.locator('h1')).toHaveText('Seeded Lower');
  await page.goto('./#/exercise/back-squat');
  await tap(page, '‹ Progress');
  await expect(page.locator('.page-title')).toHaveText('Progress');
});

test('an exercise done at two gyms shows one gym at a time', async ({ page }) => {
  await boot(page);
  const [a, b] = await read(page, (s) => [s.addGym('North').id, s.addGym('South').id]);
  await seedLift(page, { exerciseId: 'cable-lateral-raise', gymId: a, weightKg: 10, date: '2026-09-01' });
  await seedLift(page, { exerciseId: 'cable-lateral-raise', gymId: b, weightKg: 20, date: '2026-09-02' });
  await page.goto('./#/exercise/cable-lateral-raise');
  await page.locator('[data-gym-filter] .chip', { hasText: 'South' }).click();
  await expect(page.locator('.listgroup .listitem')).toHaveCount(1);
  await expect(page.locator('.listgroup .listitem')).toContainText('20×5');
  await page.locator('[data-gym-filter] .chip', { hasText: 'North' }).click();
  await expect(page.locator('.listgroup .listitem')).toContainText('10×5');
});

test('Progress: the lift chart changes measure, and the running bars can be inspected', async ({ page }) => {
  await boot(page);
  for (const [i, kg] of [70, 75].entries()) {
    await read(
      page,
      async (store, { kg, date }) => {
        const s = store.startSession(
          { kind: 'lift', dayKey: 'lift:A', name: 'Push', entries: [{ exerciseId: 'incline-bench', plannedSets: [{ type: 'probe', weightKg: kg, targetReps: 4 }] }] },
          { date },
        );
        store.logSet(s.id, 'e0', 's0', { weightKg: kg, reps: 4, rpe: 8 });
        store.completeSession(s.id);
        const r = store.startSession({ kind: 'run', variant: 'long', name: 'Long Run', target: { kind: 'distance', km: 5 }, entries: [] }, { date });
        store.completeSession(r.id, { run: { distanceKm: 5 + kg / 100, durationSec: 2000, effort: 4 } });
        await store.flush();
      },
      { kg, date: `2026-09-0${1 + i * 7}` },
    );
  }
  await fixDay(page);
  await page.goto('./#/progress');
  for (const [chip, title] of [['Est. 1RM', 'Estimated 1RM'], ['% of start', 'Progress vs start'], ['Top set', 'Top set weight']]) {
    await page.locator('.chart-card .chip', { hasText: chip }).click();
    await expect(page.locator('.chart-card .chip', { hasText: chip })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.chart-title', { hasText: title }).first()).toBeVisible();
  }
  await page.locator('.chips button', { hasText: 'Running' }).click();
  const bars = page.locator('.chart-card', { hasText: 'Weekly distance' });
  await expect(bars.locator('.chart-caption')).toContainText('tap to inspect');
  await press(bars.locator('svg'), 0.98);
  await expect(bars.locator('.chart-caption')).toContainText('km');
  await expect(bars.locator('.chart-caption')).not.toContainText('tap to inspect');
});

test('a planned workout in the Calendar shows its exercises', async ({ page }) => {
  await fixDay(page);
  await boot(page);
  await page.goto('./#/calendar');
  await page.locator('.listitem', { hasText: /Upper|Lower/ }).first().click();
  await expect(page.locator('.sheet li').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet')).toHaveCount(0);
});
