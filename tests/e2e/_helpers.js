import { expect } from './_test.js';

/**
 * Shared e2e helpers.
 *
 * The one that matters: **never assume today's hero button starts a lift.**
 * The Today screen serves the slots for the actual weekday, so on a Saturday it
 * offers the long run, on a Tuesday the easy run, and on a Thursday nothing at
 * all. Specs that clicked `button.btn--xl` and then looked for "Log set" passed
 * from Monday to Friday and failed at weekends — which is exactly the kind of
 * test that teaches you to distrust the suite. `startLift` goes through the
 * "Something else" sheet, which can reach any session on any day.
 */

export const boot = async (page) => {
  await page.goto('./');
  await expect(page.locator('.page-title')).toBeVisible({ timeout: 10_000 });
};

/** Days with a weighted pull-up ask for bodyweight before the session opens. */
export const acceptBodyweight = async (page) => {
  const use = page.locator('.sheet button', { hasText: 'Use this weight' });
  if (await use.isVisible().catch(() => false)) await use.click();
};

/** Open the "anything you could do today" sheet, whatever today happens to be. */
export const openAlternatives = async (page) => {
  // One locator that waits: counting first races the app's boot after a reload.
  await page.locator('button', { hasText: /Something else|Train something anyway/ }).first().click();
  await expect(page.locator('.sheet')).toBeVisible();
};

/** Start a session by name — 'Upper Push', 'Long Run', /Core — Phase/ … */
export const startVia = async (page, name) => {
  await openAlternatives(page);
  await page.locator('.sheet .listitem', { hasText: name }).first().click();
  await acceptBodyweight(page);
  await expect(page.locator('.screen--session')).toBeVisible();
};

/** A lift session with a weight-and-reps first exercise, on any day of the week. */
export const startLift = (page, name = 'Upper Push') => startVia(page, name);

/**
 * Freeze the clock on a date whose weekday the spec depends on. Monday is the
 * Lower day, so the Today screen leads with a lift.
 */
export const MONDAY = new Date(2026, 8, 21, 10, 0, 0); // 21 Sep 2026, local
export const fixDay = (page, when = MONDAY) => page.clock.setFixedTime(when);
/** Tuesday is an easy-run day: the Today screen leads with a run. */
export const TUESDAY = new Date(2026, 8, 22, 10, 0, 0); // 22 Sep 2026, local

/** Tap a button in the open sheet by its label. */
export const pick = (page, label) => page.locator('.sheet button', { hasText: label }).first().click();

/** Answer a one-line text sheet, with the button or the keyboard's Enter. */
export const answer = async (page, text, { enter = false } = {}) => {
  const field = page.locator('.sheet .numfield');
  await field.fill(text);
  if (enter) await field.press('Enter');
  else await pick(page, /^(Save|Set)$/);
};

/** Read from the live store: `read(page, (store) => store.getState().routes.length)`. */
export const read = (page, fn, arg) =>
  page.evaluate(
    async ([src, a]) => {
      const store = await import('/TrainingApp/src/data/store.js');
      // eslint-disable-next-line no-new-func
      return new Function(`return (${src})`)()(store, a);
    },
    [fn.toString(), arg],
  );

/** Log one completed session with a single exercise, on any date. */
export const seedLift = (page, o = {}) =>
  read(
    page,
    async (store, { date, exerciseId, weightKg, reps, rpe, gymId, dayKey, name }) => {
      const s = store.startSession(
        { kind: 'lift', dayKey, name, gymId, entries: [{ exerciseId, plannedSets: [{ type: 'work', weightKg, targetReps: reps }] }] },
        { date },
      );
      store.logSet(s.id, 'e0', 's0', { weightKg, reps, rpe });
      store.completeSession(s.id);
      await store.flush();
      return s.id;
    },
    { date: '2026-09-14', exerciseId: 'back-squat', weightKg: 100, reps: 5, rpe: 8, gymId: null, dayKey: 'lift:B', name: 'Seeded Lower', ...o },
  );

/** Map tiles never leave the test machine. */
export const blockTiles = (page) =>
  page.route(/basemaps\.cartocdn\.com|tile\.openstreetmap\.org/, (route) => route.abort());
