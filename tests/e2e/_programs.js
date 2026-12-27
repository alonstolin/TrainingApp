import { expect } from './_test.js';
import { boot } from './_helpers.js';
import { miniPack } from '../fixtures/mini-pack.mjs';

/** Steps shared by the specs that follow a structured program, on the invented programs file. */

export const packFile = () => ({ name: 'programs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(miniPack())) });
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export const loadPack = async (page) => {
  await boot(page);
  await page.locator('[data-programs-banner] button').click();
  await page.locator('[data-pack-input]').setInputFiles(packFile());
  await expect(page.locator('[data-program="alpha"]')).toBeVisible();
};

export const startProgram = async (page, id) => {
  await page.locator(`[data-program="${id}"] button`, { hasText: 'Start this program' }).click();
  await page.locator('.sheet button', { hasText: 'Start program' }).click();
  await expect(page.locator('[data-plan-week]')).toBeVisible();
};

export const addGym = async (page, name) => {
  await page.locator('[data-add-gym]').click();
  await page.locator('.sheet .numfield').fill(name);
  await page.locator('.sheet button', { hasText: /^Save$/ }).click();
  await expect(page.locator('[data-gym-picker] .chip', { hasText: name })).toHaveAttribute('aria-pressed', 'true');
};

export const addMachine = async (page, name, photo = true) => {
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

export const setWeight = async (page, kg) => {
  await page.locator('.stepper').first().locator('.stepper-value').click();
  await page.locator('.sheet .numfield').fill(String(kg));
  await page.locator('.sheet button', { hasText: /^Set$/ }).click();
};
export const logSet = (page) => page.locator('button', { hasText: /^Log (set|hold)$/ }).click();
export const finish = async (page) => {
  await page.locator('button', { hasText: /^Finish$/ }).click();
  await page.locator('.sheet button', { hasText: /^Finish$/ }).click();
  await expect(page.locator('.screen--session')).toHaveCount(0);
};
