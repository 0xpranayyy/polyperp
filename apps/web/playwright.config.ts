import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests against a local server and Polymarket's live public
 * API (read-only; no wallet, no orders). Locally they use the installed
 * Chrome; CI installs Playwright's Chromium.
 */
const PORT = 3100;
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  retries: ci ? 1 : 0,
  // One server, several heavy pages: run serially so pages do not time out on a cold server.
  workers: 1,
  reporter: ci ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    ...(ci ? {} : { channel: 'chrome' }),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    // A production build in its own folder: closer to the real site than dev
    // mode, and a running local server is not disturbed.
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 300_000,
    reuseExistingServer: !ci,
    env: { NEXT_DIST_DIR: '.next-e2e', NEXT_PUBLIC_PRIVY_APP_ID: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? 'clpispdty00ycl0fpooq1abcd' },
  },
});
