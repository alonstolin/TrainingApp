import { test, expect } from './_test.js';
import { boot } from './_helpers.js';

/** The Ranks tab and the page that explains the ranks. */

test('the Ranks tab explains how strength and running ranks work', async ({ page }) => {
  await boot(page);
  const tab = page.locator('#tabbar a[data-tab="ranks"]');
  await tab.click();
  await expect(page.locator('[data-rank-tabs] [aria-pressed="true"]')).toHaveText('My ranks');

  await page.locator('[data-rank-tabs] .chip', { hasText: 'How it works' }).click();
  await expect(page.locator('[data-rank-tabs] [aria-pressed="true"]')).toHaveText('How it works');
  await expect(tab).toHaveAttribute('aria-current', 'page');

  const rungs = (key) => page.locator(`[data-guide="${key}"] .ladder-rung`);
  await expect(rungs('strength')).toHaveCount(8);
  await expect(rungs('strength').first()).toContainText('Legend80 kg');
  await expect(rungs('strength').last()).toContainText('Iron60 kg');
  await expect(page.locator('[data-guide="speed"]')).toContainText('27:30');
  await expect(rungs('distance').first()).toContainText('Legend10 km');
  await expect(rungs('distance').last()).toContainText('Iron5 km');

  await page.locator('[data-rank-tabs] .chip', { hasText: 'My ranks' }).click();
  // Without a program there is nothing to rank yet, so the tab leads to one.
  await page.locator('[data-ranks-no-program] button').click();
  await expect(page.locator('.page-title')).toHaveText('Programs');
});
