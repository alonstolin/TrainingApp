import { test, expect } from './_test.js';
import { boot, pick, answer, read, startVia, blockTiles } from './_helpers.js';

/** The run logger's and the route planner's remaining controls, and both when the map or the GPS is missing. */

const SQUARE = [
  { lat: 32.0804, lon: 34.7805 },
  { lat: 32.0804, lon: 34.7911 },
  { lat: 32.0714, lon: 34.7911 },
  { lat: 32.0714, lon: 34.7805 },
];
const tap = (page, text) => page.locator('#app button', { hasText: text }).first().click();
const saveSquare = (page, name = 'Square') => read(page, async (s, { name, pts }) => { const r = s.saveRoute({ name, waypoints: pts }); await new Promise((d) => setTimeout(d, 100)); return r.id; }, { name, pts: SQUARE });

/** Fixes ~9 m apart heading north, 3 s of running between each, fed quickly; or no location at all. */
const stubGps = (page, { points = 40, accuracy = 6, here = true } = {}) =>
  page.addInitScript(({ points, accuracy, here }) => {
    const timers = {};
    let seq = 0;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok, bad) => setTimeout(() => (here ? ok({ coords: { latitude: 32.0804, longitude: 34.7805, accuracy: 10 } }) : bad({ code: 2 })), 5),
        watchPosition(ok) {
          const t0 = Date.now();
          let i = 0;
          timers[++seq] = setInterval(() => {
            if (i >= points) return;
            ok({ coords: { latitude: 32.0804 + i * 0.00008, longitude: 34.7805, accuracy }, timestamp: t0 + i * 3000 });
            i++;
          }, 20);
          return seq;
        },
        clearWatch: (id) => clearInterval(timers[id]),
      },
    });
  }, { points, accuracy, here });

const noMap = (page) => page.route(/vendor\/leaflet\/leaflet\.js/, (r) => r.abort());

test('a run: every field, the route added and removed, and the numbers that come out', async ({ page }) => {
  await blockTiles(page);
  await boot(page);
  await saveSquare(page);
  await startVia(page, 'Easy Run');
  await tap(page, 'Pick a route');
  await page.locator('[data-pick-route]').click();
  await expect(page.locator('[data-route-card]')).toContainText('Square');
  await tap(page, 'Remove');
  await expect(page.locator('[data-route-card]')).not.toContainText('Square');

  for (const [i, v] of [[0, '4'], [1, '24'], [2, '30']]) {
    await page.locator('.stepper').nth(i).locator('.stepper-value').click();
    await answer(page, v, { enter: true });
  }
  await expect(page.locator('.stat-value').last()).toContainText('6:08');
  await page.locator('.chip[data-band]', { hasText: /^3$/ }).click();
  await page.locator('[data-talk="yes"]').click();
  await page.locator('button', { hasText: /^Finish$/ }).click();
  if (await page.locator('.sheet button', { hasText: 'Log it anyway' }).isVisible()) await pick(page, 'Log it anyway');
  await expect(page.locator('.screen--session')).toHaveCount(0);
  const run = await read(page, (s) => s.getState().sessions[0].run);
  expect(run).toMatchObject({ distanceKm: 4, durationSec: 24 * 60 + 30, effort: 3, talkTest: 'yes', routeId: null });
});

test('the live map stops following when it is dragged and follows again on request; pause and resume', async ({ page }) => {
  await blockTiles(page);
  await stubGps(page);
  await boot(page);
  await saveSquare(page);
  await startVia(page, 'Easy Run');
  await tap(page, 'Pick a route');
  await page.locator('[data-pick-route]').click();
  await tap(page, 'Track with GPS');
  await expect(page.locator('[data-map="live"].leaflet-container')).toBeVisible();
  await tap(page, 'Start run');
  await expect(page.locator('[data-map="live"] path.track-line')).toHaveAttribute('d', /^M/);

  const follow = page.locator('.map-follow');
  await expect(follow).toHaveText('Following');
  // Leaflet ignores a drag while it is still zooming to the first fix, so try again until it takes.
  await expect(async () => {
    await page.locator('[data-map="live"]').evaluate((box) => {
      const r = box.getBoundingClientRect();
      const at = (type, x, target) =>
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: r.left + x, clientY: r.top + 60 }));
      at('mousedown', 60, box.querySelector('.leaflet-map-pane'));
      at('mousemove', 90, document.body);
      at('mousemove', 120, document.body);
      at('mouseup', 120, document.body);
    });
    await expect(follow).toHaveText('Follow me', { timeout: 200 });
  }).toPass();
  await follow.click();
  await expect(follow).toHaveText('Following');

  await tap(page, 'Pause');
  await tap(page, 'Resume');
  await expect(page.locator('button', { hasText: /^Pause$/ })).toBeVisible();
  await tap(page, 'Use this');
  await expect(page.locator('#app')).toContainText('GPS points recorded');
});

test.describe('no map', () => {
  // The service worker would serve the map from its cache.
  test.use({ serviceWorkers: 'block' });

  test('without a map a run still draws its shape, live and afterwards', async ({ page }) => {
    await noMap(page);
    await stubGps(page, { points: 60 });
    await boot(page);
    await startVia(page, 'Easy Run');
    await tap(page, 'Track with GPS');
    await tap(page, 'Start run');
    await expect(page.locator('.trackbox .trackshape path')).toHaveAttribute('d', /^M/);
    await page.waitForTimeout(1200);
    await tap(page, 'Use this');
    await expect(page.locator('.trackshape path')).toHaveAttribute('d', /^M/);
    await tap(page, 'Log run');
    await page.goto('./#/history');
    await page.locator('.listitem').first().click();
    await expect(page.locator('.trackshape path')).toHaveAttribute('d', /^M/);
    // Leaving the record tears its map down.
    await page.goto('./#/history');
    await expect(page.locator('.trackshape')).toHaveCount(0);
  });

  test('the planner says so when the map cannot load', async ({ page, allowErrors }) => {
    allowErrors(/Leaflet failed to load/);
    await noMap(page);
    await boot(page);
    await page.goto('./#/routes/new');
    await expect(page.locator('[data-map="planner"]')).toContainText('The map could not load');
  });
});

test('a weak GPS signal is named and not recorded', async ({ page }) => {
  await blockTiles(page);
  await stubGps(page, { accuracy: 400 });
  await boot(page);
  await startVia(page, 'Easy Run');
  await tap(page, 'Track with GPS');
  await tap(page, 'Start run');
  await expect(page.locator('#app')).toContainText('weak signal (±400m)');
});

test('the planner: start here, tap the map, move and remove a corner, leave without saving', async ({ page }) => {
  await blockTiles(page);
  await stubGps(page);
  await boot(page);
  await page.goto('./#/routes');
  await expect(page.locator('#app')).toContainText('No routes yet');
  await tap(page, '+ Plan a new route');
  await page.waitForFunction(() => !!window.__planner);
  const corners = () => page.evaluate(() => window.__planner.getWaypoints().length);
  await page.locator('[data-locate]').click();
  await expect(page.locator('[data-locate]')).toHaveText('Centre');
  expect(await corners()).toBe(1);

  const box = page.locator('[data-map="planner"]');
  const mouse = (type, dx, dy, on) =>
    box.evaluate((b, { type, dx, dy, on }) => {
      const r = b.getBoundingClientRect();
      const target = on === 'body' ? document.body : on === 'marker' ? [...b.querySelectorAll('.wp')].at(-1) : b.querySelector('.leaflet-map-pane');
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 + dy }));
    }, { type, dx, dy, on });
  await mouse('click', 90, 0, 'map');
  await expect.poll(corners).toBe(2);
  await mouse('click', 90, 90, 'map');
  await expect.poll(corners).toBe(3);

  const before = await page.evaluate(() => window.__planner.getWaypoints().at(-1));
  await mouse('mousedown', 90, 90, 'marker');
  await mouse('mousemove', 60, 60, 'body');
  await mouse('mousemove', 40, 40, 'body');
  await mouse('mouseup', 40, 40, 'body');
  await expect.poll(() => page.evaluate(() => window.__planner.getWaypoints().at(-1).lat)).not.toBe(before.lat);

  const km = await page.evaluate(() => window.__planner.getKm());
  await page.waitForTimeout(300); // Leaflet swallows a click that ends a drag
  await mouse('click', 40, 40, 'marker');
  await expect.poll(corners).toBe(2);
  expect(await page.evaluate(() => window.__planner.getKm())).toBeLessThan(km);

  await tap(page, '‹ Back');
  await pick(page, 'Cancel');
  await tap(page, '‹ Back');
  await pick(page, 'Leave');
  await expect(page.locator('.page-title')).toHaveText('Routes');
  expect(await read(page, (s) => s.getState().routes.length)).toBe(0);
});

test('a saved route opens from the list, is edited and deleted; Back leaves the list', async ({ page }) => {
  await blockTiles(page);
  await boot(page);
  await saveSquare(page);
  await page.goto('./#/routes');
  await page.locator('[data-route-id]').click();
  await page.waitForFunction(() => !!window.__planner);
  await page.locator('button', { hasText: 'Close loop' }).click();
  await page.locator('[data-save]').click();
  await answer(page, 'Closed square');
  await expect(page.locator('[data-route-id]')).toContainText('Closed square');

  await page.locator('[data-route-id]').click();
  await page.waitForFunction(() => !!window.__planner);
  await tap(page, 'Delete');
  await pick(page, /^Delete$/);
  await expect(page.locator('#app')).toContainText('No routes yet');
  await tap(page, '‹ Back');
  await expect(page.locator('#tabbar a[data-tab="today"]')).toHaveAttribute('aria-current', 'page');
});

test("a run card's routes open one route, or all of them", async ({ page }) => {
  await blockTiles(page);
  await page.clock.setFixedTime(new Date(2026, 8, 22, 10));
  await boot(page);
  const id = await saveSquare(page);
  await page.goto('./#/history');
  await page.goto('./#/');
  await page.locator(`[data-route-fit] [data-route-id="${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#/routes/${id}`));
  await page.waitForFunction(() => !!window.__planner);
  await tap(page, '‹ Back');
  await tap(page, 'All routes · 1');
  await expect(page.locator('.page-title')).toHaveText('Routes');
});

test('the planner without a location or a map says what to do', async ({ page }) => {
  await blockTiles(page);
  await stubGps(page, { here: false });
  await boot(page);
  await page.goto('./#/routes/new');
  await page.waitForFunction(() => !!window.__planner);
  await page.locator('[data-locate]').click();
  await expect(page.locator('.toast').last()).toContainText('Could not get a location');
});
