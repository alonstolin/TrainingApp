import { test, expect } from './_test.js';
import { boot, fixDay, pick, answer, read, seedLift, MONDAY, TUESDAY } from './_helpers.js';
import { packFile, PNG, loadPack, startProgram, addGym, addMachine, setWeight, logSet, finish } from './_programs.js';

/** Every control around a structured program that programs.spec.js does not tap. */

const tap = (page, text) => page.locator('#app button', { hasText: text }).first().click();
const start = async (page, day = MONDAY) => {
  await fixDay(page, day);
  await loadPack(page);
  await startProgram(page, 'alpha');
};
/** Record workouts straight into the active log, without the logger. */
const settle = (page, n, how = 'completed') =>
  read(
    page,
    async (store, { n, how }) => {
      const { planCursor, activeLog } = await import('/TrainingApp/src/core/plans.js');
      for (let i = 0; i < n; i++) {
        const { meta, sessions } = store.getState();
        const log = activeLog(meta);
        const next = planCursor(sessions, log, store.programOf(log)).next;
        const w = store.resolveWorkout(next.week, next.workoutKey, log);
        if (how === 'skipped') store.skipSession(w, { date: '2026-09-01' });
        else store.completeSession(store.startSession(w, { date: '2026-09-01' }).id);
      }
      await store.flush();
    },
    { n, how },
  );

test('the file button on Programs opens the picker, before and after a first file', async ({ page }) => {
  await boot(page);
  await page.goto('./#/programs');
  let chooser = page.waitForEvent('filechooser');
  await tap(page, 'Choose the programs file');
  await (await chooser).setFiles(packFile());
  await expect(page.locator('.toast').last()).toContainText('2 programs loaded');
  chooser = page.waitForEvent('filechooser');
  await tap(page, 'Load a newer programs file');
  await (await chooser).setFiles(packFile());
  await expect(page.locator('[data-program]')).toHaveCount(2);
});

test('training days: a wrong count is refused, a right one is kept, and an empty log can be removed', async ({ page }) => {
  await start(page);
  await page.locator('button[data-programs]').click();
  await tap(page, 'Training days');
  const days = page.locator('[data-day-picker] .chip');
  const on = page.locator('[data-day-picker] .chip[aria-pressed="true"]');
  await expect(on).toHaveCount(2);
  await days.filter({ hasText: 'Sun' }).click();
  await expect(page.locator('.sheet')).toContainText('Pick 2 days (3 picked)');
  await pick(page, 'Save');
  await expect(page.locator('.toast').last()).toContainText('Not saved: pick 2 days');

  await tap(page, 'Training days');
  while (await on.count()) await on.first().click();
  await days.filter({ hasText: 'Wed' }).click();
  await days.filter({ hasText: 'Sun' }).click();
  await pick(page, 'Save');
  expect(await read(page, (s) => [...s.getState().meta.programLogs[0].days].sort())).toEqual([0, 3]);

  await seedLift(page); // other training does not stop it
  await tap(page, 'Remove this empty log');
  await expect(page.locator('[data-log]')).toHaveCount(0);

  // Starting needs the right number of days too.
  await page.locator('[data-program="alpha"] button', { hasText: 'Start this program' }).click();
  await days.filter({ hasText: 'Sun' }).click();
  await pick(page, 'Start program');
  await expect(page.locator('.toast').last()).toContainText('Not started: pick 2 days');
});

test('a newer programs file keeps the logs; one without a program already started is refused', async ({ page }) => {
  await start(page);
  await page.locator('button[data-programs]').click();
  const input = page.locator('[data-pack-input]');
  await input.setInputFiles(packFile());
  await expect(page.locator('.toast').last()).toContainText('2 programs loaded');
  await expect(page.locator('[data-program="alpha"]')).toContainText('FOLLOWING');
  const { buffer, ...file } = packFile();
  const without = JSON.parse(buffer.toString());
  without.programs = without.programs.filter((p) => p.id !== 'alpha');
  await input.setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(without)) });
  await expect(page.locator('.sheet')).toContainText('does not contain a program you have already logged');
  await pick(page, 'OK');

  // Nor one that renamed a workout already done, or while a workout is open.
  await settle(page, 1);
  const renamed = JSON.parse(buffer.toString());
  renamed.programs[0].workouts[0].key = 'renamed';
  await input.setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(renamed)) });
  await expect(page.locator('.sheet')).toContainText('changes workouts you have already logged');
  await pick(page, 'OK');
  await page.goto('./#/');
  await page.locator('[data-start-workout]').click();
  await page.goto('./#/programs');
  await tap(page, 'Load a newer programs file');
  await expect(page.locator('.toast').last()).toContainText('Finish or discard the open session first');
});

test('a machine and a swap from before the first gym are still there after it', async ({ page }) => {
  await start(page);
  await page.locator('[data-start-workout]').click();
  await addMachine(page, 'Black row');
  const id = await read(page, async (s) => {
    const open = s.activeSession();
    s.logSet(open.id, 'e0', 's0', { weightKg: 60, reps: 8, rpe: 8 });
    s.swapPlanExercise(open.id, 'e1', 'tp:pressdown', { standing: true });
    s.completeSession(open.id);
    const gym = s.addGym('North');
    const w = s.resolveWorkout(2, 'upper');
    return { swapped: w.entries[1].exerciseId, session: s.startSession(w, { gymId: gym.id }).id };
  });
  expect(id.swapped).toBe('tp:pressdown');
  await page.goto(`./#/session/${id.session}`);
  await page.locator('[data-machine-photo]').click();
  await page.locator('[data-pick-machine]', { hasText: 'Black row' }).click();
  await expect(page.locator('[data-machine-photo]')).toContainText('Black row');
  await expect(page.locator('.stepper-value').first()).toContainText('60');
});

test('an added set starts without the finisher, and one exercise added twice is two lines', async ({ page }) => {
  await start(page);
  await page.locator('[data-start-workout]').click();
  const got = await read(page, (s) => {
    const { id } = s.activeSession();
    s.logSet(id, 'e0', 's0', { weightKg: 60, reps: 8, rpe: 8, technique: true });
    s.logSet(id, 'e0', 's1', { weightKg: 60, reps: 8, rpe: 8, technique: true });
    s.addSet(id, 'e0');
    s.addEntry(id, 'tp:curl');
    s.addEntry(id, 'tp:curl');
    const { entries } = s.getSession(id);
    return { finisher: 'technique' in entries[0].sets[2], lines: entries.slice(-2).map((e) => e.slotKey) };
  });
  expect(got).toEqual({ finisher: false, lines: ['added:tp:curl', 'added:tp:curl:2'] });
});

test('removing a program started by mistake goes back to the one before it', async ({ page }) => {
  await start(page);
  await settle(page, 1);
  await page.goto('./#/programs');
  await startProgram(page, 'beta');
  await page.locator('button[data-programs]').click();
  await page.locator('[data-program="beta"] button', { hasText: 'Remove this empty log' }).click();
  await expect(page.locator('[data-program="alpha"]')).toContainText('FOLLOWING');
});

test('a workout with a bodyweight lift asks for bodyweight first', async ({ page }) => {
  await fixDay(page, MONDAY);
  await loadPack(page);
  await read(page, async (s) => {
    const pack = structuredClone(s.getState().pack);
    pack.exercises['tp:curl'].loadModel = 'bodyweight_plus';
    await s.importPack(pack);
    s.logBodyweight(80);
  });
  await startProgram(page, 'alpha');
  await page.locator('[data-start-workout]').click();
  await expect(page.locator('.sheet')).toContainText('Bodyweight today?');
  await page.locator('.sheet button[aria-label^="increase"]').click();
  await pick(page, 'Use this weight');
  await expect(page.locator('.screen--session')).toBeVisible();
  expect(await read(page, (s) => s.activeSession().bodyweightKg)).toBe(80.5);
});

test('a sheet scrolls once a photo makes it taller than the phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await start(page);
  await page.locator('[data-start-workout]').click();
  await page.locator('[data-machine-photo]').click();
  await page.locator('.sheet button', { hasText: 'Add a machine' }).click();
  await expect(page.locator('.sheet')).toHaveClass(/sheet--static/);
  await page.locator('[data-photo-input]').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.sheet .machine-photo')).toBeVisible();
  await expect(page.locator('.sheet')).not.toHaveClass(/sheet--static/);
});

test('the Calendar shows what a planned program workout holds', async ({ page }) => {
  await start(page);
  await page.goto('./#/calendar');
  await page.locator('.listitem', { hasText: 'Alpha Lower' }).first().click();
  await expect(page.locator('.sheet')).toContainText('Test Squat');
  await expect(page.locator('.sheet')).toContainText('Program Alpha');
});

test('with a workout open the program cannot be changed under it', async ({ page }) => {
  await start(page);
  await page.locator('[data-start-workout]').click();
  await page.locator('button', { hasText: '‹ Today' }).click();
  await page.locator('button[data-programs]').click();
  await tap(page, 'Start again from week 1');
  await expect(page.locator('.toast').last()).toContainText('Finish or discard the open session first');
});

test('something else: another workout out of order, or a run', async ({ page }) => {
  await start(page);
  await tap(page, 'Something else');
  await page.locator('.sheet .listitem', { hasText: 'Alpha Lower' }).first().click();
  await expect(page.locator('.screen--session h1')).toHaveText('Alpha Lower');
  await page.locator('button', { hasText: '‹ Today' }).click();
  await page.locator('button', { hasText: 'Discard it' }).click();
  await pick(page, /^Discard$/);
  await tap(page, 'Something else');
  await page.locator('.sheet .listitem', { hasText: 'Easy Run' }).first().click();
  await expect(page.locator('.screen--session')).toContainText('Log run');
});

test('a run due today can be skipped on its own; on a workout day it waits below', async ({ page }) => {
  await start(page, TUESDAY);
  await tap(page, 'Skip Easy Run');
  await pick(page, 'Cancel');
  await tap(page, 'Skip Easy Run');
  await pick(page, 'Mark as skipped');
  await expect(page.locator('.toast').last()).toContainText('Marked as skipped');
  expect(await read(page, (s) => s.getState().sessions.map((x) => [x.kind, x.status]))).toEqual([['run', 'skipped']]);

  // Make Tuesday a training day: the workout leads and the run is "also today".
  await read(page, (s) => {
    s.deleteSession(s.getState().sessions[0].id);
    s.setLogDays(s.getState().meta.activeLogId, [2, 5]);
  });
  await expect(page.locator('[data-workout]')).toContainText('Today’s workout');
  await expect(page.locator('.section-label', { hasText: 'Also today' })).toBeVisible();
});

test('the optional run is offered on its day and starts', async ({ page }) => {
  await start(page);
  // Find the day that offers it instead of pinning the running plan's template here.
  for (let d = 0; d < 7; d++) {
    await fixDay(page, new Date(2026, 8, 20 + d, 10));
    await page.goto('./#/history');
    await page.goto('./#/');
    await expect(page.locator('[data-plan-week]')).toBeVisible();
    if (await page.locator('.section-label', { hasText: 'Optional' }).count()) break;
  }
  await page.locator('.stack', { has: page.locator('.section-label', { hasText: 'Optional' }) }).last().locator('button', { hasText: 'Start' }).first().click();
  await expect(page.locator('.screen--session')).toContainText('Log run');
});

test('finishing a program says so and leads to the next one', async ({ page }) => {
  await start(page);
  await settle(page, 7);
  await settle(page, 1, 'skipped');
  await page.goto('./#/history');
  await page.goto('./#/');
  await expect(page.locator('[data-finished]')).toContainText('Program Alpha is finished');
  await tap(page, 'Choose the next program');
  await expect(page.locator('[data-program="alpha"]')).toContainText('Finished');
  await page.locator('[data-program="alpha"] button', { hasText: 'Start again from week 1' }).click();
  await pick(page, 'Start program');
  await expect(page.locator('.page-sub')).toContainText('Program Alpha (2) · Week 1');
});

test('a phone that lost the programs file is asked for it again', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const db = await import('/TrainingApp/src/data/db.js');
    await (await import('/TrainingApp/src/data/store.js')).flush();
    await db.clear(db.STORES.packs);
  });
  await page.reload();
  await expect(page.locator('.banner', { hasText: 'programs file is missing' })).toBeVisible();
  await tap(page, 'Load programs');
  await expect(page.locator('.page-title')).toHaveText('Programs');
});

test('machines: re-pick, edit, clear, and correct one on a finished workout', async ({ page }) => {
  await start(page);
  await addGym(page, 'North');
  await addGym(page, 'South');
  await page.locator('[data-gym-picker] .chip', { hasText: 'North' }).click();
  await expect(page.locator('[data-gym-picker] .chip', { hasText: 'North' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-start-workout]').click();

  await addMachine(page, 'Black row');
  await addMachine(page, 'White row', false);
  const line = page.locator('[data-machine-photo]').first();
  await line.click();
  await expect(page.locator('.sheet [data-pick-machine]')).toHaveCount(2);
  await page.locator('.sheet [data-pick-machine]', { hasText: 'Black row' }).click();
  await expect(line).toContainText('Black row');

  await line.click();
  await pick(page, 'Edit name or photo');
  await page.locator('[data-photo-input]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.locator('.toast').last()).toContainText('not a photo');
  await page.locator('[data-machine-name]').fill('Black row, window');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[data-add-photo]').click();
  await (await chooser).setFiles({ name: 'm.png', mimeType: 'image/png', buffer: PNG });
  await pick(page, /^Save$/);
  await expect(line).toContainText('Black row, window');

  await line.click();
  await pick(page, 'Clear the machine');
  await expect(line).not.toContainText('Black row');

  // Exercises can also be added to a program workout once something is logged.
  await line.click();
  await page.locator('.sheet [data-pick-machine]', { hasText: 'Black row' }).click();
  await setWeight(page, 60);
  await logSet(page);
  await page.locator('[data-add-exercise]').click();
  await page.locator('.sheet [data-pick-exercise="tp:squat"]').click();
  await expect(page.locator('.exline h2, h2').first()).toHaveText('Test Squat');
  await finish(page);

  await page.locator('.listitem', { hasText: 'Alpha Upper' }).first().click();
  await page.goto('./#/history');
  await page.locator('.listitem', { hasText: 'Alpha Upper' }).first().click();
  await page.locator('[data-machine-photo]').first().click();
  await page.locator('.sheet [data-pick-machine]', { hasText: 'White row' }).click();
  await expect(page.locator('.card', { hasText: 'Test Row Machine' })).toContainText('White row');
});

test('the Machines screen: see the photo, edit, remove', async ({ page }) => {
  await start(page);
  await addGym(page, 'North');
  await page.locator('[data-start-workout]').click();
  await addMachine(page, 'Black row');
  await addMachine(page, 'Plain row', false);
  await page.goto('./#/machines');
  const row = (name) => page.locator('[data-machine]', { hasText: name });

  await row('Black row').click();
  await pick(page, 'See photo');
  await expect(page.locator('.sheet .machine-photo')).toBeVisible();
  await pick(page, 'Close');
  await row('Plain row').click();
  await pick(page, 'See photo');
  await expect(page.locator('.sheet')).toContainText('No photo yet');
  await pick(page, 'Close');

  await row('Plain row').click();
  await pick(page, 'Edit name or photo');
  await page.locator('[data-machine-name]').fill('Grey row');
  await pick(page, /^Save$/);
  await row('Grey row').click();
  await pick(page, 'Remove');
  await pick(page, /^Remove$/);
  await expect(page.locator('[data-machine]')).toHaveCount(1);
});

test('swap just for today, then back; changing the gym re-reads the lines not started', async ({ page }) => {
  await start(page);
  await addGym(page, 'North');
  await addGym(page, 'South');
  await page.locator('[data-start-workout]').click();
  await page.locator('[data-swap]').click();
  await page.locator('.sheet [data-pick-exercise="tp:cable-row"]').click();
  await pick(page, 'Just today');
  await expect(page.locator('.exline h2')).toHaveText('Test Cable Row');
  await page.locator('[data-swap]').click();
  await page.locator('.sheet [data-pick-exercise="tp:row-machine"]').click();
  await pick(page, 'Just today');
  await expect(page.locator('.exline h2')).toHaveText('Test Row Machine');

  await addMachine(page, 'South row', false);
  await page.locator('[data-gym-pill]').click();
  await pick(page, 'North');
  await expect(page.locator('[data-machine-photo]').first()).not.toContainText('South row');
});

test('a timed line suggests beating the last hold', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const store = await import('/TrainingApp/src/data/store.js');
    const s = store.startSession(store.resolveWorkout(1, 'lower'), { date: '2026-09-14' });
    const hang = s.entries.at(-1);
    store.logSet(s.id, hang.entryId, hang.sets[0].setId, { seconds: 31 });
    store.completeSession(s.id);
    const { begin } = await import('/TrainingApp/src/ui/todayparts.js');
    begin(store.resolveWorkout(2, 'lower'));
  });
  await page.locator('.exnav button').last().click();
  await expect(page.locator('.suggestion')).toContainText('Best last time: 31s');
});

test('Progress: a line opens its own chart, and each machine is its own series', async ({ page }) => {
  await start(page);
  await seedLift(page, { exerciseId: 'back-squat' });
  await page.evaluate(async () => {
    const store = await import('/TrainingApp/src/data/store.js');
    const a = store.saveMachine({ name: 'Black row', exerciseIds: ['tp:row-machine'] });
    const b = store.saveMachine({ name: 'White row', exerciseIds: ['tp:row-machine'] });
    for (const [i, m] of [a, a, b].entries()) {
      const s = store.startSession(store.resolveWorkout(i + 1, 'upper'), { date: `2026-09-0${i + 1}` });
      const e = s.entries[0];
      store.setEntryMachine(s.id, e.entryId, m.id);
      for (const x of store.getSession(s.id).entries[0].sets) store.logSet(s.id, e.entryId, x.setId, { weightKg: 60 + i * 5, reps: 8, rpe: 8 });
      store.completeSession(s.id);
    }
    await store.flush();
  });
  await page.goto('./#/progress');
  await page.locator('[data-log-filter] .chip', { hasText: 'Program Alpha' }).click();
  await page.locator('[data-plan-progress] [data-slot="upper-1"]').click();
  await expect(page.locator('.page-title')).toHaveText('Test Row Machine');
  const series = page.locator('[data-gym-filter] .chip');
  await expect(series).toHaveCount(2);
  await series.filter({ hasText: 'Black row' }).click();
  await expect(page.locator('.listgroup .listitem')).toHaveCount(2);
  await series.filter({ hasText: 'White row' }).click();
  await expect(page.locator('.listgroup .listitem')).toHaveCount(1);
  await page.locator('.listgroup .listitem').first().click();
  await expect(page.locator('h1')).toContainText('Alpha Upper');
});

test('naming the machine after the first set keeps that set and drops the other machine’s numbers', async ({ page }) => {
  await start(page);
  await page.locator('[data-start-workout]').click();
  const got = await read(page, (s) => {
    const a = s.saveMachine({ name: 'A', exerciseIds: ['tp:row-machine'] });
    const b = s.saveMachine({ name: 'B', exerciseIds: ['tp:row-machine'] });
    const first = s.activeSession();
    s.setEntryMachine(first.id, 'e0', a.id);
    for (const id of ['s0', 's1']) s.logSet(first.id, 'e0', id, { weightKg: 60, reps: 7, rpe: 8 });
    s.completeSession(first.id);
    const { id } = s.startSession(s.resolveWorkout(2, 'upper'));
    const line = () => s.getSession(id).entries[0];
    const before = line().sets.map((x) => x.weightKg);
    s.logSet(id, 'e0', 's0', { weightKg: 40, reps: 8, rpe: 8 });
    s.setEntryMachine(id, 'e0', b.id);
    const after = line().sets.map((x) => [x.weightKg, x.targetReps]);
    const last = s.getSession(id).prescriptionSnapshot.entries[0].lastTime;
    s.setEntryMachine(id, 'e0', a.id);
    return { before, after, last, back: line().sets[1].weightKg };
  });
  expect(got).toEqual({ before: [60, 60], after: [[40, 8], [40, 6]], last: null, back: 60 });
});

test('Save waits for a photo that is still being made smaller', async ({ page }) => {
  await page.addInitScript(() => {
    const load = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...load,
      set(v) {
        if (String(v).startsWith('blob:')) setTimeout(() => load.set.call(this, v), 600);
        else load.set.call(this, v);
      },
    });
  });
  await start(page);
  await page.locator('[data-start-workout]').click();
  await page.locator('[data-machine-photo]').click();
  await pick(page, '+ Add a machine');
  await page.locator('[data-machine-name]').fill('Quick one');
  await page.locator('[data-photo-input]').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.sheet button', { hasText: /^Save$/ })).toBeDisabled();
  await pick(page, 'Save');
  await expect(page.locator('[data-machine-photo]')).toContainText('Quick one');
  await expect(page.locator('[data-machine-photo] img')).toBeVisible();
});

test('a phone out of space says so, and keeps what it had', async ({ page, allowErrors }) => {
  allowErrors(/persist failed/);
  await start(page);
  await seedLift(page);
  const full = (store) =>
    page.evaluate((store) => {
      const put = (window.__put ??= IDBObjectStore.prototype.put);
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === store) throw new DOMException('full', 'QuotaExceededError');
        return put.apply(this, args);
      };
    }, store);

  await page.locator('[data-start-workout]').click();
  await full('machines');
  await addMachine(page, 'Black row', false);
  await expect(page.locator('.toast').last()).toContainText('could not save this machine');
  // The workout itself is still saved, and the machine with the next write that works.
  await full('none');
  await read(page, async (s) => {
    s.setMeta({ bodyweightKg: 81 });
    await s.flush();
    s.setMeta({ bodyweightKg: 82 });
    await s.flush();
  });
  await page.reload();
  await expect(page.locator('.screen--session')).toBeVisible();
  expect(await read(page, (s) => [s.getState().machines.length, s.getState().meta.bodyweightKg])).toEqual([1, 82]);
  await read(page, (s) => s.abandonSession(s.activeSession().id));

  await page.goto('./#/programs');
  await full('packs');
  await page.locator('[data-pack-input]').setInputFiles(packFile());
  await expect(page.locator('.sheet')).toContainText('could not read or save it');
  await pick(page, 'OK');

  const text = await page.evaluate(async () => (await import('/TrainingApp/src/data/backup.js')).payloadText());
  const empty = JSON.stringify({ ...JSON.parse(text), sessions: [] });
  await page.goto('./#/settings');
  await tap(page, 'Restore from backup');
  await page.locator('.sheet textarea').fill(empty);
  await pick(page, 'Use pasted text');
  await pick(page, 'Replace everything');
  await expect(page.locator('.sheet')).toContainText('Nothing was changed');
  await page.reload();
  await expect(page.locator('.page-title')).toBeVisible();
  expect(await read(page, (s) => s.getState().sessions.length)).toBe(1);
});
