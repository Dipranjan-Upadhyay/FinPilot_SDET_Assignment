import { defineConfig } from '@playwright/test';

// UI E2E against a running web app (QA_WEB_URL, default http://localhost:3000) + API + seeded DB.
// Uses the locally installed Chrome (PW_CHROME_PATH) when the bundled Chromium is unavailable.
export default defineConfig({
  testDir: 'ui',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list'], ['junit', { outputFile: 'reports/ui-junit.xml' }], ['html', { outputFolder: 'reports/ui-html', open: 'never' }]],
  use: {
    baseURL: process.env.QA_WEB_URL ?? 'http://localhost:3000',
    screenshot: 'on',
    trace: 'retain-on-failure',
    launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
  },
  outputDir: 'reports/ui-artifacts',
});
