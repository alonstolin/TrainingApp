import { test, expect } from './_test.js';
import { fixDay, pick, read, TUESDAY, MONDAY } from './_helpers.js';
import { loadPack, startProgram } from './_programs.js';

/** The running season end to end: set up, run, the pain question, the calendar, the ladders. */

const SATURDAY = new Date(2026, 8, 26, 10, 0, 0);
const SUNDAY = new Date(2026, 8, 27, 10, 0, 0);

const setUp = async (page, when, { walk = false } = {}) => {
  await fixDay(page, when);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await page.locator('[data-running-banner] button').click();
  if (walk) await page.locator('[data-entry="walk"]').click();
  await page.locator('button', { hasText: 'Start the season' }).click();
  await expect(page.locator('[data-running]')).toBeVisible();
};

/** Seed a completed season run. */
const seedRun = (page, o) =>
  read(
    page,
    async (store, { date, variant, week, km, sec, boss }) => {
      const s = store.startSession(
        { kind: 'run', dayKey: `run:${variant}`, variant, name: 'Seeded run', runWeek: week, runSeason: store.runSeason().id, weekLabel: `Week ${week}`, isBoss: !!boss, label: 'seeded' },
        { date },
      );
      store.updateSession(s.id, (x) => { x.run = { ...x.run, distanceKm: km, durationSec: sec }; });
      store.completeSession(s.id);
      await store.flush();
    },
    o,
  );

test('set up the season, run its first long run, answer the pain question and move to week 2', async ({ page }) => {
  await setUp(page, SATURDAY);
  const card = page.locator('[data-run-card]');
  await expect(card).toContainText('Week 1 · Base · 30 min easy');
  await expect(card.locator('[data-run-steps]')).toContainText('30 min easy');
  await expect(page.locator('[data-running-banner]')).toHaveCount(0);

  await card.locator('button', { hasText: 'Start Long Run' }).click();
  await expect(page.locator('.screen--session')).toContainText('Week 1 · Base');
  await expect(page.locator('.screen--session')).toContainText('aim for 3–4');
  await page.locator('.stepper').first().locator('.stepper-value').click();
  await page.locator('.sheet .numfield').fill('4.4');
  await pick(page, /^Set$/);
  await page.locator('button', { hasText: 'Log run' }).click();
  await expect(page.locator('.screen--session')).toHaveCount(0);
  await expect(page.locator('[data-pain-question]')).toHaveCount(0);

  await fixDay(page, SUNDAY);
  await page.reload();
  await page.locator('[data-pain-question] button', { hasText: 'No' }).click();
  await expect(page.locator('[data-pain-question]')).toHaveCount(0);
  await page.locator('[data-running]').click();
  await expect(page.locator('[data-season-weeks] [data-state="now"]')).toContainText('Week 2');
});

test('pain the next morning turns the skill run into an easy one', async ({ page }) => {
  await setUp(page, TUESDAY);
  await seedRun(page, { date: '2026-09-19', variant: 'long', week: 5, km: 5.6, sec: 2300 });
  await expect(page.locator('[data-run-card]')).toContainText('20 min');
  await page.locator('[data-pain-question] button', { hasText: 'Yes' }).click();
  await expect(page.locator('[data-run-card]')).toContainText('easy running only');

  // A wrong tap can be put right on the run itself.
  const id = await read(page, (store) => store.getState().sessions.find((s) => s.kind === 'run').id);
  await page.goto(`./#/session/${id}`);
  await page.locator('[data-pain-answer] button', { hasText: 'No' }).click();
  await page.goto('./#/');
  await expect(page.locator('[data-run-card]')).toContainText('Week 6');
});

test('with the original program active, the season waits and cannot be overwritten', async ({ page }) => {
  await setUp(page, MONDAY);
  await read(page, (store) => store.setMeta({ activeLogId: null }));
  await page.goto('./#/running');
  await expect(page.locator('[data-running-unavailable]')).toBeVisible();
  await expect(page.locator('button', { hasText: 'Start the season' })).toHaveCount(0);
  await page.locator('button', { hasText: 'Choose a program' }).click();
  await expect(page.locator('[data-program="alpha"]')).toBeVisible();
});

test('a run can still be picked for any day once the lifting program is finished', async ({ page }) => {
  await setUp(page, MONDAY);
  await read(page, async (store) => {
    const { planCursor } = await import('/TrainingApp/src/core/plans.js');
    for (;;) {
      const { meta, sessions } = store.getState();
      const log = meta.programLogs[0];
      const { finished, next } = planCursor(sessions, log, store.programOf(log));
      if (finished) return;
      store.skipSession(store.resolveWorkout(next.week, next.workoutKey, log), { date: '2026-09-01' });
    }
  });
  await expect(page.locator('[data-finished]')).toBeVisible();
  await page.locator('button', { hasText: 'Something else' }).click();
  await page.locator('.sheet button', { hasText: 'Long Run' }).click();
  await expect(page.locator('.screen--session')).toContainText('Week 1 · Base');
});

test('the planner aims for the distance a waiting boss asks for', async ({ page }) => {
  await setUp(page, SATURDAY);
  await seedRun(page, { date: '2026-09-19', variant: 'long', week: 5, km: 4.5, sec: 1900 });
  await page.goto('./#/routes');
  await expect(page.locator('.screen')).toContainText('Next long run: 4.9 km');

  // Once the race is due, a route under 5 km is not marked as fitting it.
  await seedRun(page, { date: '2026-09-22', variant: 'long', week: 5, km: 5.6, sec: 2300 });
  await expect(page.locator('.screen')).toContainText('Routes of that distance or up to 3% longer');
});

test('a boss is raced from Today, shows on the calendar, and moves the 5K ladder', async ({ page }) => {
  await setUp(page, SATURDAY);
  await seedRun(page, { date: '2026-09-19', variant: 'long', week: 5, km: 5.6, sec: 2300 });
  const card = page.locator('[data-run-card]');
  await expect(card).toContainText('BOSS');
  await expect(card).toContainText('don’t track it');

  await page.goto('./#/calendar');
  await expect(page.locator('.page-sub')).toContainText('Next 5K boss');
  await page.locator('.cal-cell--today').click();
  await expect(page.locator('.sheet')).toContainText('BOSS');
  await expect(page.locator('.sheet [data-run-steps]')).toContainText('race 5 km');

  await read(page, (store) => store.saveRoute({ name: 'Long way', waypoints: [{ lat: 32, lon: 34.8 }, { lat: 32.0482, lon: 34.8 }] }).id);
  await page.goto('./#/');
  await expect(page.locator('[data-run-card] [data-route-fit]')).toContainText('Long way');
  await page.locator('[data-run-card] button', { hasText: 'Start Boss' }).click();
  await expect(page.locator('.screen--session')).toContainText('aim for 8–9');
  await page.locator('button', { hasText: 'Stopwatch' }).waitFor();
  // A longer route does not make the race longer, or the 5K time would flatter.
  await page.locator('button', { hasText: 'Pick a route' }).click();
  await page.locator('[data-pick-route]').click();
  await expect(page.locator('[data-route-card]')).toContainText('Long way · 5.3');
  expect(await read(page, (store) => store.activeSession().run.distanceKm)).toBe(5);
  await page.locator('.stepper').nth(1).locator('.stepper-value').click();
  await page.locator('.sheet .numfield').fill('31');
  await pick(page, /^Set$/);
  await page.locator('button', { hasText: 'Log run' }).click();
  await expect(page.locator('.toast').last()).toContainText('Rank up: Gold, 5K time');

  // The rank shows beside the strength rank, and its ladder opens from the Ranks screen.
  await expect(page.locator('[data-run-rank]')).toContainText('5K time: Gold');
  await page.locator('[data-rank-panel]').click();
  await page.locator('[data-ranks="running"] [data-ladder="speed"]').click();
  await expect(page.locator('.sheet .ladder-rung[data-state="here"]')).toContainText('Gold');
  await expect(page.locator('.sheet .ladder-rung').first()).toContainText('27:30');
  await pick(page, 'Close');

  await page.goto('./#/progress');
  await page.locator('[data-log-filter] .chip', { hasText: 'Running' }).click();
  await expect(page.locator('[data-ladder="speed"]')).toContainText('Next: ');
  await expect(page.locator('[data-ladder="distance"]')).toContainText('Bronze');
  await expect(page.locator('.screen')).toContainText('5K bosses');
});

test('setup: walk breaks first, days need a gap, and the days and the season can be changed later', async ({ page }) => {
  await fixDay(page, MONDAY);
  await loadPack(page);
  await startProgram(page, 'alpha');
  await page.locator('[data-running-banner] button').click();
  await page.locator('[data-run-days="skill"] [data-dow="5"]').click();
  await expect(page.locator('button', { hasText: 'Start the season' })).toBeDisabled();
  await page.locator('[data-run-days="skill"] [data-dow="3"]').click();
  await page.locator('[data-entry="walk"]').click();
  await page.locator('button', { hasText: 'Start the season' }).click();

  await page.locator('[data-running]').click();
  await expect(page.locator('[data-season-weeks] [data-state="now"]')).toContainText('Warm-up A');
  await page.locator('[data-run-days="long"] [data-dow="0"]').click();
  expect(await read(page, (store) => store.runSeason().days)).toEqual({ skill: 3, long: 0 });

  // Starting again asks the first question again, on the last answer.
  const restart = page.locator('button', { hasText: 'Restart the season' });
  await restart.click();
  await expect(page.locator('[data-entry="walk"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('button', { hasText: 'Keep the current season' }).click();
  await expect(page.locator('[data-season-weeks] [data-state="now"]')).toContainText('Warm-up A');
  await restart.click();
  await page.locator('[data-entry="base"]').click();
  await page.locator('button', { hasText: 'Start the season' }).click();
  await page.locator('[data-running]').click();
  await expect(page.locator('[data-season-weeks] [data-state="now"]')).toContainText('Week 1');

  await seedRun(page, { date: '2026-09-21', variant: 'long', week: 12, km: 5, sec: 1900, boss: true });
  await expect(page.locator('[data-season-clear]')).toBeVisible();
  await page.locator('button', { hasText: '‹ Today' }).click();
  await expect(page.locator('[data-running]')).toBeVisible();
});
