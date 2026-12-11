import { defineConfig, devices } from '@playwright/test'

// Browser tests of the built site (npm run build first, then npm run test:e2e).
// No server is started: e2e/site.js hands the browser the files in dist/ and a
// stand-in answer for every call to the reading service, so the tests need
// neither the backend nor the network, and never touch real accounts.
// Locally they use the installed Google Chrome (PW_CHANNEL=chrome, the default
// outside CI); in CI, Playwright's own Chromium (npx playwright install chromium).
const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : 'chrome')

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://site.test/',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', testMatch: /desktop\.spec\.js/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, channel } },
    { name: 'phone', testMatch: /phone\.spec\.js/, use: { ...devices['Pixel 7'], channel } },
    { name: 'narrow-phone', testMatch: /phone\.spec\.js/, use: { ...devices['Pixel 7'], viewport: { width: 320, height: 640 }, channel } },
  ],
})
