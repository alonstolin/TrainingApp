import { test, expect } from './_test.js';
import { boot, startLift } from './_helpers.js';

/**
 * Taking a new version, against a stand-in for the browser's service worker:
 * a real one cannot be made to wait on demand.
 */

const stubWorker = (page) =>
  page.addInitScript(() => {
    const target = () => new EventTarget();
    const reg = Object.assign(target(), { waiting: null, installing: null, update: async () => { window.__sw.updates++; if (window.__sw.failUpdate) throw new Error('offline'); } });
    const container = Object.assign(target(), { controller: {}, register: async () => reg, getRegistrations: async () => [], ready: Promise.resolve(reg) });
    window.__sw = {
      updates: 0,
      sent: [],
      reg,
      container,
      worker: () => Object.assign(target(), { state: 'installed', postMessage: (m) => window.__sw.sent.push(m.type) }),
    };
    if (sessionStorage.waiting) reg.waiting = window.__sw.worker();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
  });
const sent = (page) => page.evaluate(() => window.__sw.sent);
const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('a version waiting at launch is taken at once, and the app reloads once', async ({ page }) => {
  await stubWorker(page);
  await page.addInitScript(() => { sessionStorage.waiting = '1'; });
  await boot(page);
  // The stub reads the flag before this script sets it on the first load.
  await page.reload();
  await expect.poll(() => sent(page)).toEqual(['SKIP_WAITING']);
  await page.evaluate(() => { window.__before = true; });
  await page.evaluate(() => window.__sw.container.dispatchEvent(new Event('controllerchange')));
  await page.waitForFunction(() => !window.__before && document.querySelector('.page-title'));
});

test('mid-workout a new version waits behind a pill, and the pill applies it', async ({ page }) => {
  await stubWorker(page);
  await boot(page);
  await startLift(page);
  await page.evaluate(() => {
    const w = window.__sw.worker();
    window.__sw.reg.installing = w;
    window.__sw.reg.dispatchEvent(new Event('updatefound'));
    w.dispatchEvent(new Event('statechange'));
  });
  const pill = page.locator('#update-pill');
  await expect(pill).toContainText('Update ready');
  expect(await sent(page)).toEqual([]);
  await pill.locator('button', { hasText: 'Reload' }).click();
  await expect(pill).toBeHidden();
  expect(await sent(page)).toEqual(['SKIP_WAITING']);
});

test('coming back to the app looks for a new version at most every 15 minutes, and survives being offline', async ({ page }) => {
  await stubWorker(page);
  await page.clock.install({ time: new Date(2026, 8, 21, 10) });
  await boot(page);
  await comeBack(page);
  expect(await page.evaluate(() => window.__sw.updates)).toBe(0);
  await page.evaluate(() => { window.__sw.failUpdate = true; });
  await page.clock.fastForward('16:00');
  await comeBack(page);
  await comeBack(page);
  expect(await page.evaluate(() => window.__sw.updates)).toBe(1);
});

test('Check for updates reports each outcome', async ({ page }) => {
  await stubWorker(page);
  await boot(page);
  await page.goto('./#/settings');
  const check = page.locator('button', { hasText: 'Check for updates' });
  const toast = page.locator('.toast').last();
  await check.click();
  await expect(toast).toContainText('on the latest');
  await page.evaluate(() => { window.__sw.reg.installing = window.__sw.worker(); });
  await check.click();
  await expect(toast).toContainText('Downloading an update');
  await page.evaluate(() => { window.__sw.reg.waiting = window.__sw.worker(); });
  await check.click();
  await expect(toast).toContainText('Update found');
  await page.evaluate(() => { window.__sw.failUpdate = true; });
  await check.click();
  await expect(toast).toContainText('Could not reach the server');
});
