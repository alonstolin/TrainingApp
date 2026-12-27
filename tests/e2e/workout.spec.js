import { test, expect } from './_test.js';
import { boot, fixDay, pick, answer, read, seedLift, startLift, acceptBodyweight } from './_helpers.js';

/** Every control in the lift logger that no other spec taps. */

const logSet = (page) => page.locator('button', { hasText: /^Log set$/ }).click();
const typeWeight = async (page, kg) => {
  await page.locator('.stepper').first().locator('.stepper-value').click();
  await answer(page, String(kg));
};

test('leaving with ‹ Today, resuming, and discarding from Today', async ({ page }) => {
  await boot(page);
  await startLift(page);
  await page.locator('button', { hasText: '‹ Today' }).click();
  await expect(page.locator('.page-title')).toHaveText('Session in progress');
  await page.locator('button', { hasText: 'Resume session' }).click();
  await expect(page.locator('.screen--session')).toBeVisible();

  await page.locator('button', { hasText: '‹ Today' }).click();
  await page.locator('button', { hasText: 'Discard it' }).click();
  await pick(page, 'Keep it');
  await page.locator('button', { hasText: 'Discard it' }).click();
  await pick(page, /^Discard$/);
  await expect(page.locator('.toast').last()).toContainText('Session discarded');
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(0);
});

test('sets: add one, undo a log, delete a logged one', async ({ page }) => {
  await boot(page);
  await startLift(page);
  const rows = page.locator('.setrow');
  const before = await rows.count();
  await page.locator('button', { hasText: '+ Add a set' }).click();
  await expect(rows).toHaveCount(before + 1);

  await typeWeight(page, 60);
  await page.locator('button[aria-label="increase reps"]').click();
  await expect(page.locator('.setrow--active, [data-editor]').last()).toContainText(/5\s*reps/);
  await logSet(page);
  await expect(page.locator('.setrow--done')).toHaveCount(1);
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  await expect(page.locator('.setrow--done')).toHaveCount(0);

  await typeWeight(page, 62.5);
  await logSet(page);
  await page.locator('.setrow--done').first().click();
  await pick(page, 'Delete set');
  await expect(rows).toHaveCount(before);
  await expect(page.locator('.setrow--done')).toHaveCount(0);
});

test('the last set of an exercise leads on, and the last of the day offers to finish', async ({ page }) => {
  await boot(page);
  await startLift(page);
  const first = await page.locator('h2').first().textContent();

  // Two exercises of one set each, the second done first, so both endings show.
  await read(page, async (store) => {
    const s = store.activeSession();
    store.updateSession(s.id, (x) => {
      x.entries = x.entries.slice(0, 2);
      x.prescriptionSnapshot.entries = x.prescriptionSnapshot.entries.slice(0, 2);
      for (const e of x.entries) e.sets = e.sets.slice(0, 1);
    });
    await store.flush();
  });
  await page.reload();
  await expect(page.locator('h2').first()).toHaveText(first);
  await page.locator('.exnav button').nth(1).click();
  await typeWeight(page, 40);
  await logSet(page);
  await page.locator('button', { hasText: /^Next exercise$/ }).click();
  await expect(page.locator('h2').first()).toHaveText(first);
  await typeWeight(page, 60);
  await logSet(page);
  await expect(page.locator('.exnav button').first()).toHaveAttribute('data-complete', 'true');
  await page.locator('button', { hasText: /^Finish session$/ }).click();
  await page.locator('.sheet .chip', { hasText: 'Strong' }).click();
  await pick(page, /^Finish$/);
  await expect(page.locator('.screen--session')).toHaveCount(0);
  expect(await read(page, (s) => s.getState().sessions[0].feeling)).toBe(5);

  await page.locator('.listitem', { hasText: 'Upper Push' }).first().click();
  await expect(page.locator('.page-title, h1').first()).toContainText('Upper Push');
});

test('changing the gym inside a session, and swapping just for today or back again', async ({ page }) => {
  await boot(page);
  const [north, south] = await read(page, (s) => [s.addGym('North').id, s.addGym('South').id]);
  await startLift(page);
  await page.locator('[data-gym-pill]').click();
  await pick(page, 'South');
  await expect(page.locator('[data-gym-pill]')).toHaveText('South');
  expect(await read(page, (s) => s.activeSession().gymId)).toBe(south);
  expect(north).not.toBe(south);

  const programmed = await page.locator('h2').first().textContent();
  await page.locator('[data-swap]').click();
  await page.locator('.sheet .listgroup').first().locator('[data-pick-exercise]').first().click();
  await pick(page, 'Just today');
  await expect(page.locator('h2').first()).not.toHaveText(programmed);
  // Coming back to the app mid-workout changes nothing on screen.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('[data-swap]')).toHaveText('Swapped · change');
  await page.locator('[data-swap]').click();
  await expect(page.locator('.sheet')).toContainText('Back to the programmed exercise');
  await page.locator('.sheet .listgroup').first().locator('[data-pick-exercise]').first().click();
  await expect(page.locator('h2').first()).toHaveText(programmed);
});

test('an exercise of your own: what it trains, how it is logged, and its machine tag cleared', async ({ page }) => {
  await boot(page);
  await startLift(page);
  await page.locator('[data-swap]').click();
  await page.locator('[data-exercise-search]').fill('row');
  const names = await page.locator('.sheet [data-pick-exercise] .listitem-title').allTextContents();
  expect(names.length).toBeGreaterThan(1);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  await page.locator('[data-exercise-search]').fill('');
  await page.locator('[data-create-exercise]').click();
  await pick(page, 'Add it');
  await expect(page.locator('.toast').last()).toContainText('Give it a name first');

  await page.locator('[data-swap]').click();
  await page.locator('[data-create-exercise]').click();
  await page.locator('[data-custom-name]').fill('Garage press');
  await page.locator('.sheet [data-muscle="side-delts"], .sheet [data-muscle]').first().click();
  await page.locator('.sheet .chip', { hasText: 'Reps only' }).click();
  await page.locator('.sheet .chip', { hasText: 'Weight × reps' }).click();
  const stack = page.locator('.sheet .chip', { hasText: 'Stack or machine' });
  await stack.click();
  await expect(stack).toHaveAttribute('aria-pressed', 'false');
  await stack.click();
  await pick(page, 'Add it');
  await expect(page.locator('h2').first()).toHaveText('Garage press');

  await page.locator('[data-station]').click();
  await pick(page, 'Name this machine');
  await answer(page, 'Left stack');
  await expect(page.locator('[data-station]')).toContainText('Left stack');
  await page.locator('[data-station]').click();
  await pick(page, 'Untagged');
  await expect(page.locator('[data-station]')).not.toContainText('Left stack');
});

test('the rest timer runs down, says when it is over, and can be skipped', async ({ page }) => {
  await boot(page);
  await startLift(page);
  await typeWeight(page, 60);
  await logSet(page);
  const bar = page.locator('#rest-bar');
  await expect(bar).toContainText('Rest ·');
  await page.evaluate(async () => (await import('/TrainingApp/src/ui/timer.js')).startRest(1, 'Bench'));
  await expect(bar).toContainText('Bench — ready', { timeout: 4_000 });
  await expect(bar).toHaveClass(/rest-bar--done/);
  await bar.locator('button', { hasText: 'Skip' }).click();
  await expect(bar).toBeHidden();
});

test('a timed hold counts up, pauses and logs its seconds', async ({ page }) => {
  await boot(page);
  await startLift(page);
  const id = await page.evaluate(async () => {
    const { allExercises } = await import('/TrainingApp/src/program/exercises.js');
    return Object.values(allExercises()).find((e) => e.metric === 'time' && !e.retired).id;
  });
  await read(page, async (store, x) => { store.addEntry(store.activeSession().id, x); await store.flush(); }, id);
  await page.reload();
  await page.locator('.exnav button').last().click();
  await page.locator('button', { hasText: 'Log hold' }).click();
  await expect(page.locator('.toast').last()).toContainText('Start the timer first');
  await page.locator('button', { hasText: 'Start hold' }).click();
  await page.waitForTimeout(1200);
  await page.locator('button', { hasText: /^Stop$/ }).click();
  await expect(page.locator('button', { hasText: /^Resume$/ })).toBeVisible();
  await page.locator('button', { hasText: 'Log hold' }).click();
  await expect(page.locator('.setrow--done').first()).toContainText(/[1-9]s/);
});

test('a pull-up day can keep the last bodyweight, and the − button holds to repeat', async ({ page }) => {
  await boot(page);
  await read(page, (s) => s.logBodyweight(82));
  await page.locator('button', { hasText: /Something else|Train something anyway/ }).first().click();
  await page.locator('.sheet .listitem', { hasText: /Upper Pull/ }).first().click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('Bodyweight today?');
  const minus = sheet.locator('.stepper button').first();
  await minus.dispatchEvent('pointerdown', { pointerId: 1, button: 0 });
  await page.waitForTimeout(900);
  await minus.dispatchEvent('pointerup', { pointerId: 1 });
  expect(Number(await sheet.locator('.stepper-num').textContent())).toBeLessThanOrEqual(81);
  await pick(page, 'Keep last');
  await expect(page.locator('.screen--session')).toBeVisible();
  expect(await read(page, (s) => s.getState().meta.bodyweightKg)).toBe(82);
});

test('a session that is gone says so and leads back', async ({ page }) => {
  await boot(page);
  await page.goto('./#/session/nope');
  await expect(page.locator('#app')).toContainText('That session no longer exists');
  await page.locator('button', { hasText: 'Back to today' }).click();
  await expect(page.locator('.page-title')).toBeVisible();
});

test('the Today card swaps to the suggested day when the same muscles were trained yesterday', async ({ page }) => {
  await fixDay(page);
  await boot(page);
  // One lift done makes the second day of the cycle the next one; find a day that clashes with it.
  const clash = await page.evaluate(async () => {
    const { CURRENT_PROGRAM: p } = await import('/TrainingApp/src/program/index.js');
    const { overlapWarning } = await import('/TrainingApp/src/core/schedule.js');
    return p.liftCycle.find((d) => {
      const w = overlapWarning([{ kind: 'lift', status: 'completed', dayKey: d, date: '2026-09-20', completedAt: Date.now() }], p, p.liftCycle[1]);
      return w?.suggestion;
    });
  });
  await seedLift(page, { date: '2026-09-20', dayKey: clash });
  await page.goto('./#/progress');
  await page.goto('./#/');
  const swap = page.locator('button', { hasText: /^Do .* instead$/ });
  const name = (await swap.textContent()).replace(/^Do | instead$/g, '');
  await swap.click();
  await acceptBodyweight(page);
  await expect(page.locator('.screen--session h1')).toContainText(name);
});
