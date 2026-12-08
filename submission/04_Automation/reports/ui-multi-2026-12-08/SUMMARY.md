# Playwright multi-project run, 8 Dec 2026

Command: `npx playwright test` from `qa/` with `QA_WEB_URL=http://localhost:3100 QA_API_URL=http://localhost:3101/api/v1 QA_UI_REPORT_SUFFIX=-multi` (1 worker).

Result: **57 tests: 50 passed, 6 failed, 1 skipped (2.8 min)**. All 6 failures are tests named `[DEF-xxx]` that reproduce open defects; every gate test passed in all three projects.

| Project | Browser / device | Passed | Failed | Skipped |
|---|---|---|---|---|
| chromium | Desktop Chrome 1280x720 | 26 | 5 | 1 |
| firefox | Desktop Firefox 155 | 11 | 0 | 0 |
| mobile-chromium | Pixel 7 emulation (412x915, touch) | 13 | 1 | 0 |

Failed (expected, `[DEF]` reproductions):

* [chromium] UI-A11Y-09 [DEF-020] text colour contrast meets WCAG 1.4.3 (4.5:1) on all eight core routes @a11y
* [chromium] UI-A11Y-10 [DEF-021] customer rows: accessible name contains the visible text (WCAG 2.5.3) @a11y
* [chromium] UI-E2E-08 [DEF-012] overfunded goal can be created from the UI (brief §10)
* [chromium] UI-E2E-09 [DEF-013] a date the API rejects (yesterday) is blocked in the form, not after submit
* [chromium] UI-E2E-06 [DEF-001] C0002 overview shows AUM equal to oracle (rounded once, for display)
* [mobile-chromium] UI-UX-10 [DEF-019] mobile: the navigation menu opens and exposes Sign out @responsive

Files: `ui-multi-run.log` (authoritative list, project-prefixed), `ui-junit-multi.xml` (JUnit; test names repeat across projects, so use the log for per-project counts), `ui-html-multi/` (HTML report; trace zips removed to save 25 MB, re-run to regenerate), `screenshots/` (failure screenshots), `api-tx-junit.xml` + `api-tx-results.json` (API-TX-01..15: 23 passed, 3 failed = DEF-022), `web-components-junit.xml` (UI-CMP-01..06: 15 passed, 1 failed = DEF-008).
