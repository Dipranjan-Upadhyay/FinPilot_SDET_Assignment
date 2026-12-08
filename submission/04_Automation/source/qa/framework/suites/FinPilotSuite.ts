// The full FinPilot qualification run as one dependent, sequential suite.
//
// Step graph (-> = dependsOn). A step whose dependency failed is SKIPPED, independent steps still run.
//
//   env:preflight ─> deps:install ─> build:shared ─┬─> static:lint
//                                                  ├─> static:type-check
//                                                  ├─> unit:api ─────────────┐
//                                                  └─> unit:web              │
//   env:preflight ─> infra:up ─> db:reset ─> api:start ─> smoke             │
//                                  │            │           └─> api:gate <───┘ (also needs sql + e2e)
//                                  ├─> api:e2e-existing ────────┘
//                                  └─> db:sql-assertions ─> db:sql-finance ┘
//   env:preflight ─> finance:oracle ────────────────────────────┘
//   api:gate ─> db:reset:defects ─> db:sql-known-defects, api:known-defects  (report-only)
//   api:start ─> web:start ──┐
//   api:start ─> db:reset:ui ┴─> ui:gate ─> ui:known-defects      (report-only)
//   smoke ─> perf:steady                                          (report-only)
//   diagnostics:collect                                           (alwaysRun)
//
// "gate" steps decide the exit code (PR gate). [DEF-xxx] reproductions are report-only while the
// defects are open, exactly as in qa/scripts/docker-qa.sh and .github/workflows/qa.yml.
import fs from 'node:fs';
import path from 'node:path';
import { BaseSuite, type SuiteSettings } from '../core/BaseSuite.ts';
import { sleep } from '../core/shell.ts';
import type { StepContext } from '../core/types.ts';
import type { QaConfig } from '../config.ts';
import { preflight, toolbox, TOOLBOX_KEY } from '../modules/environment.ts';
import { DockerCompose } from '../modules/docker.ts';
import { Database } from '../modules/database.ts';
import { AppServices } from '../modules/services.ts';
import { Runners } from '../modules/runners.ts';

const MIN = 60_000;

export class FinPilotSuite extends BaseSuite {
  readonly name = 'finpilot-qualification';

  private readonly cfg: QaConfig;
  private readonly docker: DockerCompose;
  private readonly db: Database;
  private readonly apps: AppServices;
  private readonly tests: Runners;

  constructor(cfg: QaConfig, settings: Partial<SuiteSettings> = {}) {
    super({ reportsDir: cfg.reportsDir, defaultRetries: 1, defaultRetryDelayMs: 3_000, ...settings });
    this.cfg = cfg;
    this.docker = new DockerCompose(cfg);
    this.db = new Database(cfg);
    this.apps = new AppServices(cfg);
    this.tests = new Runners(cfg);
  }

  /** Wait out the API's global rate-limit window so a large API suite does not start throttled. */
  private cooldown = async (ctx: StepContext) => {
    if (this.cfg.throttleCooldownSec <= 0) return;
    ctx.log.info(`waiting ${this.cfg.throttleCooldownSec}s for the API rate-limit window (100 req/min) to reset`);
    await sleep(this.cfg.throttleCooldownSec * 1000, ctx.signal);
  };

  /** Fresh database before a retry, so a retried test suite never sees the previous attempt's writes. */
  private resetBeforeRetry = async (ctx: StepContext) => {
    ctx.log.warn('resetting the database before retry');
    await this.db.reset(ctx);
    await this.cooldown(ctx);
  };

  protected define(): void {
    const { cfg } = this;
    const setup = cfg.install ? 'deps:install' : 'env:preflight';

    // ── setup ──────────────────────────────────────────────────────────────
    this.step('env:preflight', async (ctx) => {
      ctx.state.set(TOOLBOX_KEY, await preflight(cfg, ctx));
    }, { description: 'check tools, write environment manifest', groups: ['setup', 'gate'], retries: 0 });

    this.step('deps:install', (ctx) => this.tests.pnpm(ctx, 'install --frozen-lockfile'), {
      description: 'pnpm install --frozen-lockfile', dependsOn: ['env:preflight'], groups: ['setup', 'gate'],
      enabled: cfg.install, retries: 2, retryDelayMs: 10_000, timeoutMs: 20 * MIN,
    });

    this.step('build:shared', (ctx) => this.tests.pnpm(ctx, '--filter @finpilot/shared build'), {
      description: 'build @finpilot/shared contracts', dependsOn: [setup], groups: ['setup', 'gate'],
    });

    // ── static + unit (no running stack needed) ────────────────────────────
    this.step('static:lint', (ctx) => this.tests.pnpm(ctx, 'lint'), {
      description: 'oxlint + eslint', dependsOn: ['build:shared'], groups: ['static', 'gate'], retries: 0,
    });
    this.step('static:type-check', (ctx) => this.tests.pnpm(ctx, 'type-check'), {
      description: 'tsc --noEmit in every package', dependsOn: ['build:shared'], groups: ['static', 'gate'], retries: 0,
    });
    this.step('unit:api', (ctx) => this.tests.unitGate(ctx, 'api', 'api-unit-junit.xml'), {
      description: 'API unit tests (gate subset)', dependsOn: ['build:shared'], groups: ['unit', 'gate'],
    });
    this.step('unit:web', (ctx) => this.tests.unitGate(ctx, '@finpilot/web', 'web-unit-junit.xml'), {
      description: 'web unit tests (gate subset)', dependsOn: ['build:shared'], groups: ['unit', 'gate'],
    });

    // ── infrastructure + hosting ───────────────────────────────────────────
    this.step('infra:up', async (ctx) => {
      if (cfg.mode === 'docker') {
        await this.docker.up(ctx, ['postgres', 'api', 'web']);
        ctx.onTeardown('docker compose down', () => (cfg.keepUp ? undefined : this.docker.down(ctx)));
      } else if (cfg.mode === 'local' && (await this.tryStartLocalPostgres(ctx))) {
        ctx.log.info('started the postgres container only; API and web run on the host');
      }
      await this.db.ping(ctx);
    }, {
      description: `bring up infrastructure (mode=${cfg.mode})`, dependsOn: ['env:preflight'],
      groups: ['infra', 'gate'], retries: 2, retryDelayMs: 5_000, timeoutMs: 30 * MIN,
    });

    this.step('db:reset', (ctx) => this.db.reset(ctx).then(() => undefined), {
      description: 'drop schema, migrate, seed', dependsOn: ['infra:up', 'build:shared'],
      groups: ['db', 'gate'], retries: 2, timeoutMs: 10 * MIN,
    });

    this.step('api:start', (ctx) => (cfg.mode === 'local' ? this.apps.startApi(ctx) : this.apps.waitForApi(ctx)), {
      description: 'host the API and wait for /health', dependsOn: ['db:reset'], groups: ['infra', 'gate'],
      retries: 2, retryDelayMs: 5_000, timeoutMs: 10 * MIN,
    });

    this.step('smoke', (ctx) => this.tests.smoke(ctx), {
      description: 'health, login, authenticated read, rejected login', dependsOn: ['api:start'],
      groups: ['smoke', 'gate'], retries: 3, retryDelayMs: 2_000, timeoutMs: 2 * MIN,
    });

    // ── gate: data, finance and API ───────────────────────────────────────
    this.step('api:e2e-existing', (ctx) => this.tests.pnpm(ctx, '--fail-if-no-match --filter api test:e2e'), {
      description: 'product e2e suite (not run by the product CI)', dependsOn: ['db:reset'], groups: ['api', 'gate'],
      beforeRetry: this.resetBeforeRetry,
    });

    this.step('finance:oracle', (ctx) => this.tests.oracleFixture(ctx), {
      description: 'independent oracle vs hand-computed §10 fixture', dependsOn: ['env:preflight'],
      groups: ['finance', 'gate'], retries: 0,
    });

    this.step('db:sql-assertions', async (ctx) => {
      const rows = await this.db.assertions(ctx);
      fs.writeFileSync(path.join(ctx.reportsDir, 'sql-assertions.json'), JSON.stringify(rows, null, 2));
      for (const r of rows) ctx.log.info(`${r.id} ${r.violations === 0 ? 'ok  ' : 'FAIL'} ${r.description} (${r.violations})`);
      const bad = rows.filter((r) => r.violations !== 0);
      if (bad.length) throw new Error(`SQL assertions with violations: ${bad.map((r) => `${r.id}=${r.violations}`).join(', ')}`);
    }, { description: 'independent SQL data-integrity checks', dependsOn: ['db:reset'], groups: ['db', 'gate'], retries: 0 });

    this.step('db:sql-finance', async (ctx) => {
      if (toolbox(ctx).sqlVia !== 'psql') throw new Error('SQL-12..26 need psql on the host (\\copy reads db/seed/data); install the PostgreSQL client');
      await this.tests.sqlChecks(ctx, true);
    }, {
      description: 'SQL-01..26: source CSV -> DB reconciliation, isolated rejected writes (gate subset)',
      dependsOn: ['db:sql-assertions'], groups: ['db', 'gate'], retries: 0,
    });

    this.step('api:gate', async (ctx) => {
      await this.cooldown(ctx);
      await this.tests.apiSuite(ctx, true);
    }, {
      description: 'black-box API suite without [DEF-xxx] reproductions',
      dependsOn: ['smoke', 'unit:api', 'api:e2e-existing', 'db:sql-assertions', 'db:sql-finance', 'finance:oracle'],
      groups: ['api', 'gate'], beforeRetry: this.resetBeforeRetry, timeoutMs: 20 * MIN,
    });

    // ── known defects (report-only while the defects are open) ─────────────
    this.step('db:reset:defects', (ctx) => this.db.reset(ctx).then(() => undefined), {
      description: 'fresh DB for the known-defect API run', dependsOn: ['api:gate'], groups: ['db', 'known-defects'], retries: 2,
    });
    this.step('api:known-defects', async (ctx) => {
      await this.cooldown(ctx);
      await this.tests.apiSuite(ctx, false);
    }, {
      description: 'full API suite incl. [DEF-xxx] reproductions', dependsOn: ['db:reset:defects'],
      groups: ['api', 'known-defects'], failsBuild: false, retries: 0, timeoutMs: 20 * MIN,
    });

    this.step('db:sql-known-defects', (ctx) => this.tests.sqlChecks(ctx, false), {
      description: 'SQL-01..26 incl. [DEF-xxx] checks, after the known-defect API run (SQL-14 rounding, SQL-25 NaN, SQL-26 orphans)',
      dependsOn: ['db:reset:defects'], groups: ['db', 'known-defects'], failsBuild: false, retries: 0,
    });

    // ── UI (Playwright, page-object model) ─────────────────────────────────
    this.step('web:start', (ctx) => (cfg.mode === 'local' ? this.apps.startWeb(ctx) : this.apps.waitForWeb(ctx)), {
      description: 'host the web app and wait for /login', dependsOn: ['api:start'], groups: ['infra', 'ui'],
      retries: 2, retryDelayMs: 5_000, timeoutMs: 10 * MIN,
    });
    this.step('db:reset:ui', (ctx) => this.db.reset(ctx).then(() => undefined), {
      description: 'fresh DB for the UI run', dependsOn: ['api:start'], groups: ['db', 'ui'], retries: 2,
    });
    this.step('ui:gate', (ctx) => this.tests.uiSuite(ctx, false), {
      description: 'Playwright E2E without [DEF-xxx] (retries re-run only failed tests)',
      dependsOn: ['web:start', 'db:reset:ui'], groups: ['ui', 'gate'], retries: 1, timeoutMs: 20 * MIN,
    });
    this.step('ui:known-defects', (ctx) => this.tests.uiSuite(ctx, true), {
      description: 'Playwright [DEF-xxx] reproductions', dependsOn: ['ui:gate'], groups: ['ui', 'known-defects'],
      failsBuild: false, retries: 0, timeoutMs: 20 * MIN,
    });

    // ── performance (laptop numbers: report-only, never an SLA) ────────────
    this.step('perf:steady', async (ctx) => {
      await this.cooldown(ctx);
      await this.tests.perfSteady(ctx);
    }, {
      description: `steady read mix ${cfg.perf.durationSec}s @ ${cfg.perf.rps} rps`, dependsOn: ['smoke'],
      groups: ['perf'], failsBuild: false, retries: 0, timeoutMs: cfg.perf.durationSec * 1000 + 5 * MIN,
    });

    // ── always: collect evidence ───────────────────────────────────────────
    this.step('diagnostics:collect', async (ctx) => {
      if (cfg.mode === 'docker') await this.docker.saveLogs(path.join(ctx.reportsDir, 'logs', 'docker-compose.log'));
      ctx.log.info(`reports in ${ctx.reportsDir} (step logs in ${path.join(ctx.reportsDir, 'logs')})`);
    }, { description: 'save service logs', groups: ['setup'], alwaysRun: true, retries: 0, failsBuild: false });
  }

  /** local mode convenience: if Docker exists, start only the postgres container. */
  private async tryStartLocalPostgres(ctx: StepContext): Promise<boolean> {
    const tb = ctx.state.get(TOOLBOX_KEY) as { docker: boolean } | undefined;
    if (!tb?.docker || process.env.QA_LOCAL_PG === 'host') return false;
    await this.docker.up(ctx, ['postgres'], false);
    return true;
  }
}
