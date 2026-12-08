import { defineConfig, devices } from '@playwright/test';

// UI E2E (page-object model) against a running web app (QA_WEB_URL, default http://localhost:3000) + API + seeded DB.
// Uses the locally installed Chrome (PW_CHROME_PATH) when the bundled Chromium is unavailable.
const suffix = process.env.QA_UI_REPORT_SUFFIX ?? '';
// Watch mode: QA_HEADED=1 opens a visible browser window; QA_SLOWMO=<ms> pauses after every action
// so each click and keystroke can be followed. Headless (CI default) otherwise.
const headed = process.env.QA_HEADED === '1';
const slowMo = Number(process.env.QA_SLOWMO ?? 0);

const chromeLaunch = {
  ...(process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {}),
  ...(slowMo > 0 ? { slowMo } : {}),
};

// Projects (brief §6: Chromium + a second browser, at least two viewports):
//   chromium          Desktop Chrome 1280x720 - every spec (the original 12 UI-E2E tests + a11y + UX)
//   firefox           Desktop Firefox 1280x720 - the cross-browser subset, tagged @xb
//   mobile-chromium   Pixel 7 (412x915, touch, mobile UA) - @xb subset (not @xb-desktop) + @responsive checks
// Select one with --project=<name>. WebKit is installed but not claimed: see the README (not executed).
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
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: chromeLaunch },
    },
    {
      name: 'firefox',
      grep: /@xb/,
      use: { ...devices['Desktop Firefox'], ...(slowMo > 0 ? { launchOptions: { slowMo } } : {}) },
    },
    {
      name: 'mobile-chromium',
      // @xb-desktop tests use the side rail, which DEF-019 makes unreachable below 900px.
      grep: /@xb(?!-desktop)|@responsive/,
      use: { ...devices['Pixel 7'], launchOptions: chromeLaunch },
    },
  ],
  outputDir: `reports/ui-artifacts${suffix}`,
});
