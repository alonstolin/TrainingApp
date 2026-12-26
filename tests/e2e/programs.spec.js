import { test, expect } from '@playwright/test';
import { fixDay, boot, MONDAY, TUESDAY } from './_helpers.js';
import { miniPack } from '../fixtures/mini-pack.mjs';

/**
 * Structured programs end to end, on an invented programs file: load it, pick
 * one, log against a photographed machine, and check that neither another
 * machine, another program nor the old program ever shares a weight or a log.
 */

const packFile = () => ({ name: 'programs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(miniPack())) });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const loadPack = async (page) => {
  await boot(page);
  await page.locator('[data-programs-banner] button').click();
  await page.locator('[data-pack-input]').setInputFiles(packFile());
  await expect(page.locator('[data-program="alpha"]')).toBeVisible();
};

const startProgram = async (page, id) => {
  await page.locator(`[data-program="${id}"] button`, { hasText: 'Start this program' }).click();
  await page.locator('.sheet button', { hasText: 'Start program' }).click();
  await expect(page.locator('[data-plan-week]')).toBeVisible();
};

const addGym = async (page, name) => {
  await page.locator('[data-add-gym]').click();
  await page.locator('.sheet .numfield').fill(name);
  await page.locator('.sheet button', { hasText: /^Save$/ }).click();
  await expect(page.locator('[data-gym-picker] .chip', { hasText: name })).toHaveAttribute('aria-pressed', 'true');
};

const addMachine = async (page, name, photo = true) => {
  await page.locator('[data-machine-photo]').click();
  await page.locator('.sheet button', { hasText: 'Add a machine' }).click();
  await page.locator('[data-machine-name]').fill(name);
  if (photo) {
    await page.locator('[data-photo-input]').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('.sheet .machine-photo')).toBeVisible();
  }
  await page.locator('.sheet button', { hasText: /^Save$/ }).click();
  await expect(page.locator('[data-machine-photo]')).toContainText(name);
};

const setWeight = async (page, kg) => {
  await page.locator('.stepper').first().locator('.stepper-value').click();
  await page.locator('.sheet .numfield').fill(String(kg));
  await page.locator('.sheet button', { hasText: /^Set$/ }).click();
};
const logSet = (page) => page.locator('button', { hasText: /^Log (set|hold)$/ }).click();
const finish = async (page) => {
  await page.locator('button', { hasText: /^Finish$/ }).click();
  await page.locator('.sheet button', { hasText: /^Finish$/ }).click();
  await expect(page.locator('.screen--session')).toHaveCount(0);
};

test('load the file, start a program, log on a photographed machine; another gym starts clean', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await expect(page.locator('[data-workout="upper"]')).toContainText('Test Row Machine');
  await expect(page.locator('[data-workout="upper"]')).toContainText('INTRO WEEK');
  await addGym(page, 'North');

  await page.locator('[data-start-workout]').click();
  await expect(page.locator('.page-sub')).toContainText('Program Alpha · week 1');
  await addMachine(page, 'Black row');
  await expect(page.locator('.exline .machine-thumb')).toHaveAttribute('src', /^data:image\/jpeg/);

  // No weight is invented for a first time, and none can be logged by accident.
  await logSet(page);
  await expect(page.locator('.toast').last()).toContainText('Add the weight first');
  await setWeight(page, 60);
  await page.locator('.chips--scroll .chip', { hasText: /^8$/ }).click();
  await page.locator('.chip', { hasText: /^3$/ }).last().click();
  await logSet(page);
  await expect(page.locator('.setrow--done').first()).toContainText('60 × 8 · RIR 3');
  await setWeight(page, 60);
  await page.locator('.chips--scroll .chip', { hasText: /^8$/ }).click();
  await logSet(page);

  // The superset alternates between its two lines.
  await expect(page.locator('[data-slot="upper-2"]')).toBeVisible();
  await setWeight(page, 12);
  await logSet(page);
  await expect(page.locator('[data-slot="upper-3"]')).toBeVisible();
  await finish(page);

  // The next time on this line in this gym: same machine, its photo, one step up.
  await page.evaluate(async () => {
    const store = await import('./src/data/store.js');
    const { begin } = await import('./src/ui/todayparts.js');
    begin(store.resolveWorkout(2, 'upper'));
  });
  await expect(page.locator('[data-machine-photo]')).toContainText('Black row');
  await expect(page.locator('.lasttime-sets')).toContainText('60×8');
  await expect(page.locator('.setrow').first()).toContainText('65 × 6');
  await expect(page.locator('.suggestion')).toContainText('Add 5kg');

  // A different machine in the SAME gym: nothing carried over, only a labelled hint.
  await addMachine(page, 'White row', false);
  await expect(page.locator('.setrow').first()).toContainText('— × 6');
  await expect(page.locator('.lasttime')).toContainText('First time on this machine');
  await expect(page.locator('[data-hint]')).toContainText('on Black row');
});

test('each program keeps its own log; the old program stays readable and the running stays on', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await page.evaluate(async () => {
    const store = await import('./src/data/store.js');
    const s = store.startSession({ kind: 'lift', dayKey: 'lift:B', name: 'Old Lower', entries: [{ exerciseId: 'back-squat', plannedSets: [{ type: 'work', weightKg: 100, targetReps: 5 }] }] });
    store.logSet(s.id, 'e0', 's0', { weightKg: 100, reps: 5 });
    store.completeSession(s.id);
    await store.flush();
  });
  await startProgram(page, 'alpha');
  await page.locator('button', { hasText: /^Skip$/ }).click();
  await page.locator('.sheet button', { hasText: 'Mark as skipped' }).click();
  await expect(page.locator('[data-workout="lower"]')).toBeVisible();

  // Switch to Beta: a fresh log at week 1. Switch back: Alpha is where it was.
  await page.locator('button[data-programs]').click();
  await startProgram(page, 'beta');
  await expect(page.locator('.page-sub')).toContainText('Program Beta · Week 1');
  await page.locator('button[data-programs]').click();
  await page.locator('[data-program="alpha"] button', { hasText: 'Continue' }).click();
  await expect(page.locator('[data-workout="lower"]')).toBeVisible();

  await page.goto('./#/history');
  const filter = page.locator('[data-log-filter]');
  await filter.locator('.chip', { hasText: 'Program Alpha' }).click();
  await expect(page.locator('.listitem')).toHaveCount(1);
  await expect(page.locator('.listitem')).toContainText('Alpha Upper');
  await filter.locator('.chip', { hasText: 'Old program' }).click();
  await expect(page.locator('.listitem')).toHaveCount(1);
  await expect(page.locator('.listitem')).toContainText('Old Lower');

  await page.goto('./#/progress');
  await expect(page.locator('[data-plan-progress]')).toBeVisible();
  await page.locator('[data-log-filter] .chip', { hasText: 'Running' }).click();
  await expect(page.locator('[data-goal="10k"]')).toBeVisible();
  await page.locator('[data-log-filter] .chip', { hasText: 'Old program' }).click();
  await expect(page.locator('[data-attendance]')).toBeVisible();
  await expect(page.locator('[data-goal="10k"]')).toHaveCount(0);
});

test('on a running day the run leads and the workout waits', async ({ page }) => {
  await fixDay(page, TUESDAY);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await expect(page.locator('[data-run-card]')).toContainText('Easy Run');
  await expect(page.locator('[data-workout]')).toContainText('Next workout · Wed');
  await page.locator('button', { hasText: 'Start Easy Run' }).click();
  await expect(page.locator('.screen--session')).toBeVisible();
});

test('swap a line for the rest of the program, and it holds next time', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await page.locator('[data-start-workout]').click();
  await page.locator('[data-swap]').click();
  await expect(page.locator('.sheet')).toContainText('The program’s substitutes');
  await page.locator('.sheet [data-pick-exercise="tp:cable-row"]').click();
  await page.locator('.sheet button', { hasText: 'For the rest of this program' }).click();
  await expect(page.locator('.exline h2')).toHaveText('Test Cable Row');
  const next = await page.evaluate(async () => (await import('./src/data/store.js')).resolveWorkout(2, 'upper').entries[0].exerciseId);
  expect(next).toBe('tp:cable-row');
});

test('the technique shows on the last set of the weeks that have one, and is logged', async ({ page }) => {
  await fixDay(page);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await page.evaluate(async () => {
    const store = await import('./src/data/store.js');
    const { begin } = await import('./src/ui/todayparts.js');
    begin(store.resolveWorkout(3, 'upper'));
  });
  await expect(page.locator('[data-technique-note]')).toContainText('Test finisher');
  await expect(page.locator('[data-technique]')).toHaveCount(0);
  await setWeight(page, 50);
  await logSet(page);
  await setWeight(page, 50);
  await page.locator('[data-technique]').click();
  await logSet(page);
  await page.locator('.exnav button').first().click();
  await expect(page.locator('.setrow--done').nth(1)).toContainText('+');
});

test('everything survives a reload and travels in the backup, photos included', async ({ page }) => {
  await fixDay(page, MONDAY);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await page.locator('[data-start-workout]').click();
  await addMachine(page, 'Black row');
  await setWeight(page, 60);
  await logSet(page);
  await finish(page);

  await page.reload();
  await expect(page.locator('[data-plan-week]')).toContainText('DONE');
  const back = await page.evaluate(async () => {
    const { payloadText, importBackup } = await import('./src/data/backup.js');
    const store = await import('./src/data/store.js');
    const text = payloadText();
    for (const m of [...store.getState().machines]) store.deleteMachine(m.id);
    store.setMeta({ programLogs: [], activeLogId: null });
    const r = await importBackup(text, 'replace');
    const s = store.getState();
    return { ok: r.ok, photo: s.machines[0]?.photo?.slice(0, 15), log: s.meta.programLogs.length, active: s.meta.activeLogId === s.meta.programLogs[0].id, programs: s.pack.programs.length };
  });
  expect(back).toEqual({ ok: true, photo: 'data:image/jpeg', log: 1, active: true, programs: 2 });

  await page.goto('./#/machines');
  await expect(page.locator('.listitem')).toContainText('Black row');
  await page.goto('./#/calendar');
  await expect(page.locator('.weekstrip')).toContainText('Alpha Upper');
});

test('a file that is not a programs file is refused and says so', async ({ page }) => {
  await boot(page);
  await page.goto('./#/programs');
  await page.locator('[data-pack-input]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"sessions":[]}') });
  await expect(page.locator('.sheet')).toContainText('not a programs file');
  await expect(page.locator('[data-program]')).toHaveCount(0);
});
