# FinPilot RC — SDET qualification package

Candidate: QA (Dipranjan Upadhyay) · Executed 5 Dec 2026, revised and extended 8 Dec 2026 · **Recommendation: NO-GO** (see `10_Final_Test_Report`)

## At a glance

| | |
|
| Designed / executed cases | **275 / 270** (98.2 % execution coverage), 208 distinct scenarios, 5 documented deviations |
| Passed / failed | **214 / 56**, pass rate 79.3 % (pass ÷ [pass + fail]); every failure is linked to an open defect |
| Defects | **22 open**: 2 Critical, 7 High, 9 Medium, 4 Low; plus 12 observations and 6 correctly handled data anomalies |
| Release blockers | Non-atomic import and NaN amounts (DEF-002, DEF-008), auth (DEF-015, DEF-016), financial rounding (DEF-001), cash-flow window (DEF-006), crash on DB restart (DEF-017), API Docker image (DEF-018) |

## Git

> **GitHub repository: <https://github.com/Dipranjan-Upadhyay/FinPilot_SDET_Assignment>**. It holds all five branches below; the bundle in `04_Automation/` is an offline copy of the same history.

| Item | Value |
|---|---|
| System under test | `main` @ `15fe0141376d1e49f4b73e84e24b169827026f60` (unchanged by QA work) |
| **QA branch to review** | **`qa/brief-gaps` @ `3453dedfe4c987ac7d9212d07ab01585758432eb`**: 12 commits on `15fe014`, contains everything below |
| Earlier QA states (kept for traceability) | `qa/sdet-assessment` @ `da60826` (5 Dec run, `998e0a5` = the measured state) → `qa/orchestrator-pom` @ `e430fff` (suite orchestrator, page objects) → `qa/brief-gaps` (SQL-12..26, EXPLAIN, cross-browser, accessibility, component and transactions tests) |
| Disposable mutation branch | `qa/mutation-disposable` @ `0c12426`: 3 mutant commits, each followed by its revert |
| Delivery | `04_Automation/finpilot-qa.bundle`: all five branches, HEAD = `qa/brief-gaps`. Restore with `git clone finpilot-qa.bundle finpilot` (lands on `qa/brief-gaps`). Also `04_Automation/patches/0001..0012` (`git format-patch 15fe014..qa/brief-gaps`) and `04_Automation/source/` (the 81 files the QA branch adds or changes) |

### Commit IDs in older evidence

The QA commits were re-recorded with a single author before publishing. File contents are unchanged (each pair below has the identical git tree), but the commit IDs changed. Logs, evidence files, `CHANGES_2026-12-08.md` and the Word/PDF reports were captured before that and quote the earlier IDs:

| Earlier ID | Published ID | Commit |
|---|---|---|
| `8fc798f` | `e4add4f` | qa: independent oracle, SQL assertions, API/UI/unit suites, perf scripts |
| `37824cb` | `8d5f555` | qa: reliable DEF-007 race detection, suite scripts |
| `2809e4d` | `f1835d9` | qa: role-metadata unit test (closes survived mutant M2), QA CI workflow, mutation harness |
| `86ecae3` | `3352d59` | qa: fix lint (no-explicit-any) and ESM import extensions in QA specs |
| `8496e3c` | `39f1355` | qa(ci): api package is 'api' - add --fail-if-no-match |
| `3f5547e` | `998e0a5` | qa: INV-2 fixture (non-numeric amount) |
| `cac5677` | `da60826` | qa(docker): QA runner image + compose `qa` profile |
| `489dc11` | `48fc0b0` | qa: progress logging and Windows-portable helper scripts |
| `fef6137` | `e430fff` | qa: TestNG-style suite orchestrator and page-object Playwright suite |
| `d8f1639` | `a2c1531` | qa: SQL-12..26, EXPLAIN, [INT] tags, unique test IDs, Windows portability |
| `07b4c91` | `8291fe4` | qa: cross-browser/mobile Playwright projects, axe a11y + UX specs |
| `2a5b7e9` | `3453ded` | docs: Docker Compose path is blocked by DEF-018 |
| `01d94f2` / `8504786` | `195f783` / `00a365c` | MUTANT M1 / revert |
| `d46dec3` / `de82cdb` | `dc042f0` / `d8d5fc1` | MUTANT M2 / revert |
| `0a9dc85` / `da8836a` | `e70bcc5` / `0c12426` | MUTANT M3 / revert |

## Environment manifest

| | 5 Dec (sandbox) | 8 Dec (candidate laptop) |
|---|---|---|
| OS / machine | Ubuntu 24.04, 2 vCPU, 8 GB RAM | Windows 11 Home (build 26300), Intel i5-12450H 8C/12T, 15.7 GB RAM, India Standard Time |
| Node / pnpm | 22.23.5 / 11.10.0 | 24.11.0 / 11.10.0 |
| PostgreSQL | 16.15 (native service) | 16.16 (host; disposable instance on port 55432 for the 8 Dec re-run) |
| Browsers | Chrome for Testing 158 | Playwright 1.63: Chrome, Firefox 155, Pixel 7 emulation |
| Other | Python 3.13 (oracle, stdlib only), Vitest 4.1, pgbench 16 | Python 3.13.7, Docker Desktop 29.10.1 (WSL2), @axe-core/playwright 4.14.1 |
| URLs | web http://localhost:3000, API http://localhost:3001/api/v1 | web :3100, API :3101 (3000/3001 were used by another copy) |
| Clock | API real date (2026-12-05); web `SYSTEM_TODAY` 2026-10-31 (DEF-013); data snapshot 2026-09-18 | same rules; API date 2026-12-08 |

Fixture identity: SHA-256 of every seed CSV, QA fixture and the migration, LF canonical and Windows CRLF: `evidence/baseline/fixture_hashes_sha256.txt`. Seed counts reproduce on both machines: 120 customers, 982 unique holdings (3 duplicates removed), 4,552 transactions (1 duplicate and 1 invalid FK rejected, 1 future-dated flagged), 177 goals. The orchestrator writes a machine-readable manifest per run to `qa/reports/orchestrator/environment.json`.

## Setup and teardown

```bash
git clone 04_Automation/finpilot-qa.bundle finpilot && cd finpilot      # on qa/brief-gaps
pnpm install --frozen-lockfile
cp .env.example .env                                                    # local only, never committed
# one command: start PostgreSQL (container or host), reset/migrate/seed, start API + web, run every suite, tear down
node qa/framework/run.ts --mode local                                   # Node >= 22.18
QA_LOCAL_PG=host node qa/framework/run.ts --mode local                  # use a host PostgreSQL instead of the container
```

Manual alternative: `pnpm --filter @finpilot/shared build`, `pnpm --filter @finpilot/qa reset-db`, then start `apps/api` (load the root `.env`, see DEF-016) and `apps/web` (`next dev`). Teardown: stop both processes; `reset-db` restores the seed.

**Docker:** `docker compose up` (the product README's recommended path) **does not work** on `main@15fe014`. The API image has no `apps/api/node_modules`, so the container exits with `ERR_MODULE_NOT_FOUND` and restarts forever (DEF-018; reproduced on a clean worktree of `main`). The orchestrator's default `--mode docker` therefore fails at `infra:up` by design. Use `--mode local`.

**On Windows:** run package scripts from **Git Bash** (from PowerShell, `bash` is the WSL launcher), put PostgreSQL's `bin` on `PATH`, and set `QA_PYTHON=python` if `python3` is the Microsoft Store stub.

## One-command suites

| Suite | Command | Needs |
|---|---|---|
| **Everything, dependency-ordered** | `node qa/framework/run.ts --mode local` (`--list` shows the 25 steps; `--group gate` for the PR gate) | DB |
| Smoke | `curl -sf localhost:3001/api/v1/health && curl -sf -XPOST localhost:3001/api/v1/auth/login -H 'content-type: application/json' -d '{"email":"viewer@finpilot.test","password":"Viewer#2026"}'` | API |
| Finance oracle (brief §10 fixture) | `pnpm --filter @finpilot/qa test:oracle` | Python 3 |
| Database checks SQL-01..26 (exit 1 on any violation) | `pnpm --filter @finpilot/qa test:sql` (gate subset: `test:sql:gate`) | DB |
| SQL sensitivity | `ADMIN_DATABASE_URL=<superuser url> bash qa/mutation/sql_sensitivity.sh` | DB |
| Query plans, EXPLAIN (ANALYZE, BUFFERS) | `pnpm --filter @finpilot/qa perf:explain` | DB |
| API black-box (full, incl. `[DEF]` reproductions) | `pnpm --filter @finpilot/qa reset-db && pnpm --filter @finpilot/qa test:api` | API + DB |
| API gate subset / integration subset `[INT]` | `pnpm --filter @finpilot/qa test:gate` / `test:int` | API + DB |
| Transactions API (API-TX-01..15) | `cd qa && QA_API_URL=http://localhost:3001/api/v1 npx vitest run api/transactions.test.ts` | API + DB |
| Backend unit (new) | `pnpm --filter api exec vitest run src/database/anomaly-rules.qa.spec.ts src/goals/goals.service.qa.spec.ts src/admin/admin.controller.qa.spec.ts` | — |
| Web unit + components (new) | `pnpm --filter @finpilot/web exec vitest run __tests__/qa-sdet.test.ts __tests__/qa-components.test.tsx` | — |
| UI E2E, Chrome + Firefox + Pixel 7, incl. axe | `pnpm --filter @finpilot/qa reset-db && cd qa && QA_WEB_URL=http://localhost:3000 QA_API_URL=http://localhost:3001/api/v1 npx playwright test` (one browser: `--project=chromium`) | API + web |
| Load (P1) | `pnpm --filter @finpilot/qa perf:steady` | API |
| Local CI | `bash qa/scripts/ci-local.sh qa/reports/ci-local.log` | DB |
| Mutation | `git checkout qa/mutation-disposable` then `bash qa/mutation/run_mutation.sh M1` (M2, M3) | DB |

Tests named `[DEF-xxx]` reproduce open defects and are expected to fail until the fix; gates exclude them by name. The API throttles at 100 requests/min per IP per route. The API suites wait on HTTP 429 automatically, so leave about 60 s between back-to-back suites.

## Package contents

| # | Artefact | Format |
|---|---|---|
| 01 | Test plan (scope, risk register R1–R10, levels, entry/exit gates, environments) | `01_Test_Plan.docx` + `.pdf` |
| 02 | Architecture and audit (component view, 4 sequence diagrams, route inventory, dependency and impact matrices, 21 code-review findings, baseline manifest, coverage) | `02_Architecture_and_Audit.pdf` + `.docx` |
| 03 | Test inventory: Cases (275 IDs), RTM (27 requirements), field matrix, coverage, summary formulas | `03_Test_Inventory.xlsx` + `.csv` |
| 04 | Automation: git bundle, patches, source snapshot, raw reports | `04_Automation/` |
| 05 | Data and finance: oracle, fixture results, two-customer reconciliation, SQL-01..26, sensitivity | `05_Data_and_Finance/` |
| 06 | Performance and resilience: P1–P5, F1–F3, concurrency | `06_Performance_and_Resilience/` |
| 07 | Defect register: 22 defects, 12 observations, classification | `07_Defect_Register.xlsx` + `.csv` |
| 08 | Three worked investigations (INV-1 financial, INV-2 cross-layer, INV-3 reliability) | `08_Worked_Investigations.pdf` + `.docx` |
| 09 | CI and deployment: workflow, local CI pass and controlled fail, DEF-018 Docker evidence | `09_CI_and_Deployment/` |
| 10 | Final test report and release decision | `10_Final_Test_Report.docx` + `.pdf` |
| — | What changed on 8 Dec and why | `CHANGES_2026-12-08.md` |
| — | SHA-256 and size of every file in this package | `MANIFEST_SHA256.txt` |

## Evidence index (file → test IDs)

| Evidence file | Test / defect IDs |
|---|---|
| `04_Automation/reports/final/api-junit.xml`, `api-results.json` | API-AUTH-*, API-CUS-*, API-GOAL-*, API-IMP-*, API-CON-*, FIN-FX-*, FIN-API-*, FIN-CF-* (5 Dec) |
| `04_Automation/reports/windows-2026-12-08/` | Windows re-run: full API suite, `[INT]` subset, unit suites (suffixed IDs), SQL-01..26, EXPLAIN |
| `04_Automation/reports/final/api-unit-qa-junit.xml` | UNIT-IMP-*, UNIT-GOAL-*, UNIT-AUTHZ-* |
| `04_Automation/reports/final/web-qa-junit.xml` | UI-GOAL-*, UI-DATE-*, UI-FMT-*, UI-PROXY-01 |
| `04_Automation/reports/final/ui-junit.xml`, `ui-html/`, `ui-artifacts/` | UI-E2E-01..12 (5 Dec, Chrome) |
| `04_Automation/reports/ui-multi-2026-12-08/SUMMARY.md`, `ui-multi-run.log`, `ui-junit-multi.xml`, `ui-html-multi/`, `screenshots/` | UI-E2E-*, UI-UX-01..10, UI-A11Y-01..10, DSN-02 in Chrome, Firefox and Pixel 7; DEF-001, 012, 013, 019, 020, 021 |
| `04_Automation/reports/ui-multi-2026-12-08/web-components-junit.xml` | UI-CMP-01..06 (DEF-008 in UI-CMP-04.3) |
| `04_Automation/reports/ui-multi-2026-12-08/api-tx-junit.xml`, `api-tx-results.json` | API-TX-01..15 (DEF-022 in API-TX-14.*) |
| `evidence/a11y/README.md`, `UI-A11Y-0*-chromium.json`, `keyboard_focus_walk.md` | UI-A11Y-01..10, keyboard/focus walk; DEF-020, DEF-021 |
| `evidence/DEF-019_mobile_nav_after_toggle.png` | UI-UX-10, DEF-019 |
| `evidence/DEF-022_malformed_date_probe.txt` | API-TX-14, DEF-022 |
| `09_CI_and_Deployment/DEF-018_docker_api_image.txt` | DSN-06, DEF-018 |
| `04_Automation/reports/stability/run1..3.json` | Stability ×3 |
| `04_Automation/reports/mutation/M1..M3/` | Mutants M1–M3 (diff, mutated and reverted results) |
| `04_Automation/reports/coverage-{api,web}-{before,after}/` | Coverage (5 Dec) |
| `05_Data_and_Finance/reconcile_asof_serverdate.json` | REC-01, DEF-001 (1,001 comparisons; 96 of 527 money totals out of tolerance) |
| `05_Data_and_Finance/reconciliation_two_customers.md`, `evidence/ui-overview-C000{2,20}.png` | REC-02, UI-E2E-06, INV-1 |
| `05_Data_and_Finance/sql_assertions_result.txt` | SQL-01..11 (5 Dec) |
| `05_Data_and_Finance/sql_assertions_SQL01-26_result.txt`, `assertions_finance.sql`, `run-sql.sh` | SQL-01..26 (8 Dec): 24 pass; SQL-14 (DEF-001) and SQL-25 (DEF-008) fail |
| `05_Data_and_Finance/sql_sensitivity_result.txt` | SQL-12..26 fail on targeted data and view-logic changes |
| `06_Performance_and_Resilience/results/*` | P1–P4 |
| `06_Performance_and_Resilience/EXPLAIN_analysis.md`, `results/explain_plans_*.txt` | P5: EXPLAIN (ANALYZE, BUFFERS) at 1× and 10× ledger |
| `06_Performance_and_Resilience/faults/F1..F3, DEF016_*` | F1, F2, F3, SEC-01; DEF-014, DEF-017, DEF-002, DEF-016 |
| `06_Performance_and_Resilience/concurrency/*` | P3, API-CON-01/02; DEF-004, DEF-007 |
| `evidence/INV2_*` | INV-2, DEF-008 |
| `evidence/INV_import_partial*` | INV-3 exploratory probe, DEF-002, DEF-003 |
| `evidence/api_probe_round1.txt` | Exploratory probes; DEF-005, DEF-009, OBS-01 |
| `evidence/baseline/` | Existing suites 216/216, git SHA, API log excerpt, fixture hashes |
| `09_CI_and_Deployment/ci-local-*.log` | CI pass and controlled fail (5 Dec; predate the SQL-12..26 step) |

## Known blockers and limitations

* Hosted site not tested (not authorised), so there is no hosted-vs-local comparison.
* Docker Compose cannot start the API (DEF-018); services ran as local processes.
* `next build` is blocked offline by Google Fonts (OBS-03); `next dev` was used.
* GitHub Actions was not run; the local CI-equivalent script was used.
* WebKit/Safari was not run. Firefox and the Pixel 7 viewport cover the `@xb` subset only.
* Accessibility: axe in Chromium plus a keyboard walk; no screen-reader or zoom audit.
* A single client cannot load past the per-route throttle.
* The coverage figures date from 5 Dec and exclude the 8 Dec component tests.
* Not done: `pnpm audit` / secret scanning, and API/UI tests for risk-profile and KYC/segment filters.
* The raw API request log (157 MB) is excluded; an excerpt is included.

## Time spent

5 Dec: about 5 hours in total. Discovery and code audit took ~1.5 h; setup, oracle and SQL ~1 h; API, unit and UI automation ~1.5 h; performance, resilience, mutation and CI ~1 h; reporting ~1 h. These partly overlapped with long-running suites.
8 Dec (orchestrator, Windows re-run, brief-gap additions and revisions): **TODO: hours**.

## AI and tool disclosure

This work was enhanced with an AI assistant (Claude by Anthropic) acting under my direction, on 5 Dec in a sandbox and on 8 Dec on my laptop. It read the code, ran the system, and verified the oracle, tests, scripts, test orchestrator and reports. On 6 Dec that included the cross-browser, accessibility, component and transactions tests.

Every result in this package comes from commands actually executed against the local deployment, and the raw outputs are included. No result was typed in by hand, no expected value was taken from FinPilot's own output, and no assertion was weakened to make a test pass.

Mistakes the process caught and corrected are recorded rather than hidden:

* a lint failure in a QA test;
* a CI false green caused by a wrong pnpm filter;
* a mislabelled mutation commit history that was rebuilt;
* a misread fault-injection result (F2);
* the DEF-001 root cause, which was moved from the service to the database view on 8 Dec;
* the DEF-002 fixture reference;
* the reconciliation denominator ("96 of 600" corrected to "96 of 527 money totals within 1,001 comparisons").

Tools: pnpm, Vitest (+ V8 coverage), Playwright (+ @axe-core/playwright), Python `decimal`, psql/pgbench, curl, Docker Desktop, Graphviz, Mermaid, pandoc, LibreOffice, Microsoft Word (PDF export), openpyxl, python-docx, matplotlib.

## Repository

Published at <https://github.com/Dipranjan-Upadhyay/FinPilot_SDET_Assignment>: branches `main`, `qa/sdet-assessment`, `qa/orchestrator-pom`, `qa/brief-gaps` and `qa/mutation-disposable`; this package is in `submission/` on `main`.

```bash
git clone https://github.com/Dipranjan-Upadhyay/FinPilot_SDET_Assignment.git finpilot
cd finpilot && git checkout qa/brief-gaps
```
