import { defineConfig } from '@playwright/test';

// UI E2E (page-object model) against a running web app (QA_WEB_URL, default http://localhost:3000) + API + seeded DB.
// Uses the locally installed Chrome (PW_CHROME_PATH) when the bundled Chromium is unavailable.
const suffix = process.env.QA_UI_REPORT_SUFFIX ?? '';
// Watch mode: QA_HEADED=1 opens a visible browser window; QA_SLOWMO=<ms> pauses after every action
// so each click and keystroke can be followed. Headless (CI default) otherwise.
const headed = process.env.QA_HEADED === '1';
const slowMo = Number(process.env.QA_SLOWMO ?? 0);

export default defineConfig({
  testDir: 'ui/specs',          // page objects in ui/pages, fixtures in ui/fixtures, data in ui/data
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  // QA_UI_REPORT_SUFFIX lets the orchestrator keep one report set per run (e.g. -gate, -known-defects)
  // instead of each Playwright invocation overwriting the previous one's JUnit, HTML and artifacts.
  reporter: [['list'], ['junit', { outputFile: `reports/ui-junit${suffix}.xml` }], ['html', { outputFolder: `reports/ui-html${suffix}`, open: 'never' }]],
  use: {
    baseURL: process.env.QA_WEB_URL ?? 'http://localhost:3000',
    screenshot: 'on',
    trace: 'retain-on-failure',
    headless: !headed,
    launchOptions: {
      ...(process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {}),
      ...(slowMo > 0 ? { slowMo } : {}),
    },
  },
  outputDir: `reports/ui-artifacts${suffix}`,
});
