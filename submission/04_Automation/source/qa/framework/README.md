# QA orchestration framework

One command runs the whole FinPilot qualification as a dependent, sequential suite. It covers
hosting (Docker or local processes), DB reset/migrate/seed, lint/types, unit, API, SQL, the
finance oracle, Playwright UI, performance and evidence collection. It replaces running
`docker-qa.sh`, `ci-local.sh` and `reset-db.sh` by hand. Those scripts still work.

The model is a TestNG `<suite>`:

| TestNG                        | Here                                            |
| ----------------------------- | ----------------------------------------------- |
| `@Test` method                | `this.step(name, fn, options)`                  |
| `dependsOnMethods`            | `dependsOn: ['db:reset']` (failed dep → SKIPPED) |
| `alwaysRun = true`            | `alwaysRun: true`                               |
| `groups`                      | `groups: ['gate']`, selected with `--group`     |
| `enabled = false`             | `enabled: false`                                |
| `IRetryAnalyzer`              | `retries`, `retryDelayMs` (exponential), `beforeRetry` |
| `timeOut`                     | `timeoutMs` (kills the step's process tree)     |
| `ITestContext` attributes     | `ctx.state` (shared `Map`)                      |
| `@AfterSuite`                 | `ctx.onTeardown(...)` (reverse order, always runs) |

It also has `failsBuild: false` for **report-only** steps. The `[DEF-xxx]` reproductions use it:
they are expected to fail while the defects are open, so they are recorded but do not fail the
exit code.

## Requirements

Node **>= 22.18** runs the TypeScript directly, with no build step and no extra dependency. You
also need pnpm 11, bash and Python 3. Add Docker for `--mode docker`, or psql / Docker for the SQL
steps. On Windows, run it from Git Bash. If `bash` resolves to WSL instead, set
`QA_BASH="C:/Program Files/Git/bin/bash.exe"`, and set `QA_PYTHON=python` if `python3` is not on PATH.

## Run

```bash
# from the repo root
node qa/framework/run.ts --list                    # print the step plan, run nothing
node qa/framework/run.ts --mode local              # postgres via Docker (or host), API + web started by the suite
node qa/framework/run.ts                           # everything, stack in Docker Compose (blocked by DEF-018, see below)
node qa/framework/run.ts --mode external           # stack already running (QA_API_URL / QA_WEB_URL)
node qa/framework/run.ts --group gate              # PR gate only (+ dependencies)
node qa/framework/run.ts --group ui --keep-up      # UI suite, leave the stack running afterwards
node qa/framework/run.ts --group ui --headed --slowmo 500   # watch the browser run the UI tests
node qa/framework/run.ts --only db:sql-assertions  # one step and what it depends on
node qa/framework/run.ts --skip perf:steady --retries 2 --fail-fast --no-install

# same via the package scripts
pnpm --filter @finpilot/qa suite -- --mode local
pnpm --filter @finpilot/qa suite:gate
pnpm --filter @finpilot/qa test:framework           # self-tests of the engine (no stack needed)
```

**Docker mode and DEF-018.** On `main@15fe014` the API image has no `apps/api/node_modules`, so the
`api` container exits with `ERR_MODULE_NOT_FOUND` and `infra:up` fails (its dependants are skipped).
This is a product defect in `apps/api/Dockerfile`, not a suite problem. Use `--mode local` until it is
fixed. Docker is then used only for the `postgres` container, or not at all with `QA_LOCAL_PG=host`.

Exit code: `0` when every build-failing step passed, `1` otherwise, `2` on a usage error.
Reports land in `qa/reports/orchestrator/`:

- `summary.json`: every step, its status, attempts and skip reasons.
- `junit.xml`: one test case per step, with attempt history on failure.
- `environment.json`: git SHA, OS, tool versions, URLs and time zone (the baseline manifest).
- `sql-assertions.json`
- `logs/<step>.log`, plus `api-server.log`, `web-server.log` and `docker-compose.log`.

The underlying tools still write their own reports to `qa/reports/`, as before (Vitest JUnit/JSON,
the Playwright HTML report and traces, perf raw JSON).

## Steps (`--list`)

```
env:preflight → deps:install → build:shared → static:lint | static:type-check | unit:api | unit:web
env:preflight → infra:up → db:reset → api:start → smoke
db:reset → api:e2e-existing | db:sql-assertions;  env:preflight → finance:oracle
smoke + unit:api + api:e2e-existing + db:sql-assertions + finance:oracle → api:gate
api:gate → db:reset:defects → api:known-defects                 (report-only)
api:start → web:start + db:reset:ui → ui:gate → ui:known-defects (report-only)
smoke → perf:steady                                              (report-only)
diagnostics:collect                                              (alwaysRun)
```

### Retry policy

- **Infrastructure steps** (`infra:up`, `db:reset`, `api:start`, `web:start`, `smoke`) retry 2–3 times with backoff.
- **Gate test suites** retry once, after `beforeRetry` resets the database and waits out the API rate-limit window. A retry never sees the previous attempt's writes.
- **UI retries** re-run only the tests that failed (`playwright test --last-failed`).
- **Known-defect and report-only steps** are not retried: they fail deterministically while the defect is open.

Every attempt is in the reports. A step that passed on attempt 2 is flagged ("2 attempts") rather
than shown as a clean pass, so flakiness stays visible.

## Build your own suite from the base class

```ts
import { BaseSuite } from '../core/BaseSuite.ts';
import { run, waitForHttp } from '../core/shell.ts';

export class NightlySuite extends BaseSuite {
  readonly name = 'nightly';

  protected define() {
    this.step('stack:up', (ctx) => run('docker compose up -d --wait', { signal: ctx.signal, logFile: ctx.logFile }), {
      retries: 2, retryDelayMs: 5_000,
    });
    this.step('api:ready', (ctx) => waitForHttp('http://localhost:3001/api/v1/health', { signal: ctx.signal }), {
      dependsOn: ['stack:up'],
    });
    this.step('api:tests', (ctx) => run('pnpm --filter @finpilot/qa test:api', { signal: ctx.signal }), {
      dependsOn: ['api:ready'], groups: ['api'], retries: 1,
      beforeRetry: (ctx) => run('bash qa/scripts/reset-db.sh', { signal: ctx.signal }).then(() => undefined),
    });
    this.step('logs', (ctx) => run(`docker compose logs > ${ctx.reportsDir}/stack.log`), { alwaysRun: true, failsBuild: false });
  }
}

const result = await new NightlySuite({ reportsDir: 'reports/nightly' }).run({ groups: ['api'] });
process.exitCode = result.success ? 0 : 1;
```

The reusable modules in `modules/` (`DockerCompose`, `Database`, `AppServices`, `Runners`,
`preflight`) are what `FinPilotSuite` is built from. Use them in new suites instead of shelling
out by hand.

## Layout

```
qa/framework/
  core/        BaseSuite (engine), shell (processes, health polling), reporter (JSON/JUnit), types
  modules/     environment (preflight + manifest), docker, database, services (host API/web), runners
  suites/      FinPilotSuite - the qualification run
  config.ts    defaults <- .env <- environment <- CLI
  run.ts       CLI
  __tests__/   engine self-tests (node --test)
qa/ui/                       Playwright, page-object model
  pages/       BasePage, LoginPage, CustomersPage, CustomerOverviewPage, GoalsPage, AdminImportsPage
  fixtures/    test.ts - `test` extended with page objects and signIn(role)
  data/        users, goal inputs, import CSV builders, oracle (expected values from seed CSVs)
  specs/       auth, customers, portfolio, goals, admin-imports (UI-E2E-01..12, titles unchanged)
```

Page objects expose locators and user actions. Assertions stay in the specs, so each test still
reads as its requirement.

## Configuration (environment or `.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `QA_MODE` | `docker` | `docker` / `local` / `external` |
| `QA_API_URL`, `QA_WEB_URL` | `http://localhost:3001/api/v1`, `http://localhost:3000` | system under test |
| `DATABASE_URL` | `postgresql://finpilot:finpilot@localhost:5432/finpilot` | local DB (reset is destructive) |
| `QA_LOCAL_PG` | – | `host` = local mode uses a host PostgreSQL instead of the postgres container |
| `QA_WEB_CMD` | `pnpm --filter @finpilot/web dev` | how local mode starts the web app |
| `QA_THROTTLE_COOLDOWN` | `61` | seconds to let the API's 100 req/min window reset before big API suites |
| `QA_PERF_DURATION`, `QA_PERF_RPS` | `60`, `1.5` | perf:steady workload |
| `QA_PERF_MAX_ERROR_PCT`, `QA_PERF_MAX_P95_MS` | `1`, `500` | perf thresholds (laptop evidence, never an SLA) |
| `QA_PYTHON`, `QA_BASH` | `python3` (`python` on Windows), `bash` | interpreters |
| `QA_INSTALL=0`, `QA_KEEP_UP=1` | – | same as `--no-install`, `--keep-up` |
| `QA_REUSE_RUNNING=1` | – | local mode: reuse a FinPilot API/web already running on the port (off by default: it may run other code than this checkout) |
