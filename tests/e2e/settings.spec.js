import { test, expect } from './_test.js';
import { boot, fixDay, pick, answer, read, seedLift } from './_helpers.js';

/** Every control on the Settings screen. */

const openSettings = async (page) => {
  await boot(page);
  await page.goto('./#/settings');
  await expect(page.locator('.page-title')).toHaveText('Settings');
};
const tap = (page, text) => page.locator('#app button', { hasText: text }).first().click();

test('Export backup hands the file to the share sheet, and a cancelled share is not a backup', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      if (window.__cancelShare) throw new DOMException('no', 'AbortError');
      window.__shared.push({ name: files[0].name, text: await files[0].text() });
    };
  });
  await openSettings(page);
  await seedLift(page);

  await page.evaluate(() => { window.__cancelShare = true; });
  await tap(page, 'Export backup');
  await expect(page.locator('.toast').last()).toContainText('Export cancelled');
  await expect(page.locator('#app')).toContainText('last backed up never');

  await page.evaluate(() => { window.__cancelShare = false; });
  await tap(page, 'Export backup');
  await expect(page.locator('.toast').last()).toContainText('Backup exported');
  await expect(page.locator('#app')).toContainText(/last backed up today/i);
  const [file] = await page.evaluate(() => window.__shared);
  expect(file.name).toMatch(/^training-backup-\d{8}-\d{4}\.json$/);
  expect(JSON.parse(file.text).sessions).toHaveLength(1);
});

test('without a share sheet the backup downloads, and without downloads it is shown to copy', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = undefined;
  });
  await page.clock.install();
  await openSettings(page);
  await seedLift(page);

  const download = page.waitForEvent('download');
  await tap(page, 'Export backup');
  expect((await download).suggestedFilename()).toMatch(/^training-backup-.*\.json$/);
  await page.clock.runFor(11_000); // the file's memory is let go after 10 s

  await page.evaluate(() => {
    URL.createObjectURL = () => { throw new Error('blocked'); };
  });
  await tap(page, 'Export backup');
  await expect(page.locator('.sheet')).toContainText('Copy your backup');
  expect(JSON.parse(await page.locator('.sheet textarea').inputValue()).sessions).toHaveLength(1);
  await pick(page, 'Done');

  await tap(page, 'Show backup as text');
  expect(JSON.parse(await page.locator('.sheet textarea').inputValue()).sessions).toHaveLength(1);
});

test('Restore: a chosen file merges, pasted text replaces, and a bad file changes nothing', async ({ page }) => {
  await openSettings(page);
  await seedLift(page);
  await read(page, async (store, routes) => {
    for (const r of routes) store.saveRoute(r);
    const s = store.startSession({ kind: 'run', variant: 'easy', name: 'Easy Run', entries: [] }, { date: '2026-09-13' });
    const track = [{ lat: 32.08, lon: 34.78, t: 0 }, { lat: 32.081, lon: 34.78, t: 30_000 }];
    store.completeSession(s.id, { run: { distanceKm: 3, durationSec: 1200, track } });
    await store.flush();
  }, ['One', 'Two'].map((name) => ({ name, waypoints: [{ lat: 32.08, lon: 34.78 }, { lat: 32.09, lon: 34.78 }] })));
  const backup = await page.evaluate(async () => (await import('/TrainingApp/src/data/backup.js')).payloadText());
  await seedLift(page, { date: '2026-09-15', name: 'Only on this phone' });

  const restore = async () => {
    await tap(page, 'Restore from backup');
    await expect(page.locator('.sheet')).toContainText('Restore a backup');
  };
  const count = () => read(page, (store) => store.getState().sessions.length);

  await restore();
  const chooser = page.waitForEvent('filechooser');
  await pick(page, 'Choose a file');
  await (await chooser).setFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await pick(page, 'Merge');
  await expect(page.locator('.toast').last()).toContainText('Imported');
  expect(await count()).toBe(3);

  await restore();
  await pick(page, 'Use pasted text');
  await expect(page.locator('.toast').last()).toContainText('Nothing pasted');
  await page.keyboard.press('Escape');

  await restore();
  await page.locator('.sheet textarea').fill('{"not":"a backup"}');
  await pick(page, 'Use pasted text');
  await pick(page, 'Replace everything');
  await expect(page.locator('.sheet')).toContainText('Import failed');
  await pick(page, 'OK');
  expect(await count()).toBe(3);

  await restore();
  await page.locator('.sheet textarea').fill(backup);
  await pick(page, 'Use pasted text');
  await pick(page, 'Replace everything');
  await expect(page.locator('.toast').last()).toContainText('2 added');
  expect(await count()).toBe(2);
  await page.reload(); // and both routes are still there at the next launch
  await expect(page.locator('.page-title')).toBeVisible();
  expect(await read(page, (store) => store.getState().routes.length)).toBe(2);

  // What was there before an import is kept, so a wrong one can be undone.
  const names = await page.evaluate(async () => {
    const { restoreSnapshot } = await import('/TrainingApp/src/data/backup.js');
    const store = await import('/TrainingApp/src/data/store.js');
    await restoreSnapshot((await store.listBackups())[0].id);
    return store.getState().sessions.map((s) => s.prescriptionSnapshot.name);
  });
  expect(names).toContain('Only on this phone');
});

test('gyms: add with the keyboard, rename, end a standing swap, remove', async ({ page }) => {
  await openSettings(page);
  await tap(page, '+ Add a gym');
  await answer(page, 'North', { enter: true });
  await expect(page.locator('.listitem', { hasText: 'North' })).toContainText('CURRENT');

  await seedLift(page, { gymId: await read(page, (s) => s.getState().meta.gyms[0].id) });
  await read(page, (s) => s.setSubstitution(s.getState().meta.gyms[0].id, 'back-squat', 'ohp'));
  await expect(page.locator('.listitem', { hasText: 'North' })).toContainText('1 sessions · 1 standing swap');

  await page.locator('.listitem', { hasText: 'North' }).click();
  await pick(page, 'Stop swapping');
  await expect(page.locator('.listitem', { hasText: 'North' })).not.toContainText('standing swap');

  await page.locator('.listitem', { hasText: 'North' }).click();
  await pick(page, 'Rename');
  await answer(page, 'North Hall');
  await expect(page.locator('.listitem', { hasText: 'North Hall' })).toBeVisible();

  await page.locator('.listitem', { hasText: 'North Hall' }).click();
  await pick(page, 'Remove gym');
  await pick(page, /^Remove$/);
  await expect(page.locator('.listitem', { hasText: 'North Hall' })).toHaveCount(0);
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(1);
});

test('bodyweight, the injury question, the start date and the links to other screens', async ({ page }) => {
  await openSettings(page);
  await page.locator('.stepper .stepper-value').first().click();
  await answer(page, '81.5', { enter: true });
  await expect(page.locator('.stepper').first()).toContainText('81.5');
  expect(await read(page, (s) => s.getState().meta.bodyweightLog.at(-1).kg)).toBe(81.5);
  // A second reading keeps its own date, in order, and the change since the first is shown.
  await read(page, (s) => s.logBodyweight(80, '2020-01-01'));
  await expect(page.locator('#app')).toContainText('2 readings');
  await expect(page.locator('#app')).toContainText('+1.5 kg overall');

  await page.locator('.chip', { hasText: /^Yes$/ }).click();
  await expect(page.locator('.chip', { hasText: /^Yes$/ })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.chip', { hasText: /^No$/ }).click();
  expect(await read(page, (s) => s.getState().meta.priorLowerLimbInjury)).toBe(false);

  await read(page, (s) => s.setMeta({ startDate: null }));
  await tap(page, 'Set today as the program start');
  await expect(page.locator('.toast').last()).toContainText('Start date set');
  await expect(page.locator('#app button', { hasText: 'Set today as the program start' })).toHaveCount(0);

  await page.locator('[data-machines]').click();
  await expect(page.locator('.page-title')).toHaveText('Machines');
  await tap(page, '‹ Settings');
  await page.locator('button[data-programs]').click();
  await expect(page.locator('.page-title')).toHaveText('Programs');
  await tap(page, '‹ Today');
  await expect(page.locator('#tabbar a[data-tab="today"]')).toHaveAttribute('aria-current', 'page');
});

test('Force update clears the app files and keeps the training data', async ({ page }) => {
  await openSettings(page);
  await seedLift(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(() => { window.__before = true; });
  await tap(page, 'Force update');
  await pick(page, 'Clear cache and reload');
  await page.waitForFunction(() => !window.__before && document.querySelector('.page-title'));
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(1);
});

test('Erase deletes everything, and only after it is confirmed', async ({ page }) => {
  await openSettings(page);
  await seedLift(page);
  await tap(page, 'Erase all training data');
  await pick(page, 'Cancel');
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(1);

  await page.evaluate(() => { window.__before = true; });
  await tap(page, 'Erase all training data');
  await pick(page, 'Erase everything');
  await page.waitForFunction(() => !window.__before && document.querySelector('.page-title'));
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(0);
});

test('the backup reminder and the bodyweight reminder on Today both lead to Settings', async ({ page }) => {
  await fixDay(page);
  await boot(page);
  await page.locator('.banner', { hasText: 'Set your bodyweight once' }).locator('button').click();
  await expect(page.locator('.page-title')).toHaveText('Settings');
  for (const date of ['2026-09-10', '2026-09-12', '2026-09-14']) await seedLift(page, { date });
  await page.goto('./#/');
  await page.locator('.banner', { hasText: 'never backed up' }).locator('button').click();
  await expect(page.locator('.page-title')).toHaveText('Settings');
});

test('a log from before the current program version is taken over at launch', async ({ page }) => {
  await boot(page);
  await seedLift(page);
  await read(page, async (s) => {
    s.setMeta({ v3StartedAt: null });
    await s.flush();
  });
  await page.reload();
  await expect(page.locator('.page-title')).toBeVisible();
  expect(await read(page, (s) => s.getState().meta.v3StartedAt.liftCompleted)).toBe(1);
});

test('putting the app away writes unsaved changes at once', async ({ page }) => {
  await boot(page);
  const kg = await page.evaluate(async () => {
    const store = await import('/TrainingApp/src/data/store.js');
    const db = await import('/TrainingApp/src/data/db.js');
    await store.flush();
    store.setMeta({ bodyweightKg: 77 });
    window.dispatchEvent(new Event('pagehide'));
    await new Promise((done) => setTimeout(done, 100)); // sooner than the ordinary delayed write
    return (await db.get(db.STORES.meta, 'meta')).value.bodyweightKg;
  });
  expect(kg).toBe(77);
});
