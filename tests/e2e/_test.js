import { writeFileSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';

/**
 * The `test` every spec imports, instead of Playwright's own.
 *
 * Two things happen around each test without the spec asking:
 *
 * - An uncaught exception, a `console.error` or a same-origin file that fails
 *   to load fails the test, even when every assertion passed.
 * - During `npm run test:all` it writes down which functions the test ran, for
 *   the last step of that command (see tools/functions.mjs).
 */
export const test = base.extend({
  /** `allowErrors(/pattern/)`: an error this test provokes on purpose. */
  allowErrors: async ({}, use) => {
    const allowed = [];
    await use(Object.assign((rx) => allowed.push(rx), { allowed }));
  },
  watched: [
    async ({ page, allowErrors }, use, testInfo) => {
      const problems = [];
      page.on('pageerror', (e) => problems.push(`uncaught: ${e.stack ?? e.message}`));
      page.on('console', (m) => {
        // The browser logs its own line for a request that failed; the response
        // check below covers the ones that matter, and tests go offline on purpose.
        if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`);
      });
      page.on('response', (r) => {
        if (r.status() >= 400 && r.url().startsWith('http://localhost')) problems.push(`${r.status()}: ${r.url()}`);
      });
      const dir = process.env.REPORT_FUNCTIONS;
      const ran = new Set();
      if (dir) {
        await page.exposeFunction('__report', (ids) => ids.forEach((id) => ran.add(id)));
        await page.addInitScript(() => {
          const told = new Set();
          let batch = null;
          window.__ran = (id) => {
            if (told.has(id)) return;
            told.add(id);
            if (batch) batch.push(id);
            else {
              batch = [id];
              queueMicrotask(() => {
                window.__report(batch);
                batch = null;
              });
            }
          };
        });
      }

      await use();

      if (dir) writeFileSync(`${dir}/${testInfo.testId}-${testInfo.repeatEachIndex}.json`, JSON.stringify([...ran]));
      const unexpected = problems.filter((p) => !allowErrors.allowed.some((rx) => rx.test(p)));
      expect(unexpected, 'errors in the page while the test ran').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
