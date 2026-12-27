import { defineConfig, devices } from '@playwright/test';

/**
 * WebKit + iPhone emulation, served from the SAME /TrainingApp/ subpath that
 * GitHub Pages uses. Testing at the server root hides every relative-path bug
 * until deploy — which is precisely when they become painful to debug.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4173/TrainingApp/',
    trace: 'retain-on-failure',
  },
  projects: [
    // CHROMIUM_PATH runs the suite in a Chromium that is already installed, for
    // machines where WebKit cannot be. WebKit is what the iPhone runs, and CI.
    process.env.CHROMIUM_PATH
      ? {
          name: 'iphone-chromium',
          use: { ...devices['iPhone 14'], browserName: 'chromium', launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
        }
      : {
          name: 'iphone-webkit',
          use: { ...devices['iPhone 14'], browserName: 'webkit' },
        },
  ],
  webServer: {
    command: 'node tools/serve.mjs',
    url: 'http://localhost:4173/TrainingApp/',
    // The full run needs its own server: see tools/functions.mjs.
    reuseExistingServer: !process.env.REPORT_FUNCTIONS,
    timeout: 20_000,
  },
});
