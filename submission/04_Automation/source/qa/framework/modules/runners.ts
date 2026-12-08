// Wrappers around the test tools the suite drives: pnpm scripts, Vitest, Playwright, the Python
// oracle, the load generator, and an in-process smoke check. Each throws on failure so the step fails.
import fs from 'node:fs';
import path from 'node:path';
import type { QaConfig } from '../config.ts';
import type { StepContext } from '../core/types.ts';
import { run, shq } from '../core/shell.ts';

export class Runners {
  private readonly cfg: QaConfig;
  constructor(cfg: QaConfig) { this.cfg = cfg; }

  private opts(ctx: StepContext, cwd = this.cfg.repoRoot) {
    return { cwd, env: this.cfg.childEnv, logFile: ctx.logFile, signal: ctx.signal };
  }

  /** `pnpm <args>` from the repo root. */
  pnpm(ctx: StepContext, args: string) {
    return run(`pnpm ${args}`, this.opts(ctx));
  }

  /** Vitest in a workspace package, gate subset (no [DEF-xxx] tests), with a JUnit report. */
  unitGate(ctx: StepContext, pkg: 'api' | '@finpilot/web', junitName: string) {
    const junit = `../../qa/reports/${junitName}`;
    return this.pnpm(ctx, `--fail-if-no-match --filter ${pkg} exec vitest run -t ${shq(this.cfg.gatePattern)} ` +
      `--reporter=default --reporter=junit --outputFile.junit=${junit}`);
  }

  /** Live black-box API suite in qa/ (vitest.config.ts writes reports/api-junit.xml + api-results.json). */
  apiSuite(ctx: StepContext, gateOnly: boolean) {
    const filter = gateOnly ? ` -t ${shq(this.cfg.gatePattern)}` : '';
    // Own report files per run, so the known-defect run does not overwrite the gate run's evidence.
    const name = gateOnly ? 'api-gate' : 'api-known-defects';
    return this.pnpm(ctx, `--fail-if-no-match --filter @finpilot/qa exec vitest run${filter} ` +
      `--outputFile.junit=reports/${name}-junit.xml --outputFile.json=reports/${name}-results.json`);
  }

  /**
   * Playwright UI suite. `known` = only [DEF-xxx] reproductions, otherwise everything else.
   * On a retry (attempt > 1) only the tests that failed last time are re-run (--last-failed).
   */
  uiSuite(ctx: StepContext, known: boolean) {
    const grep = known ? `--grep ${shq('\\[DEF-')}` : `--grep-invert ${shq('\\[DEF-')}`;
    const lastFailed = ctx.attempt > 1 ? ' --last-failed' : '';
    // Separate JUnit/HTML/artifact folders per run (see playwright.config.ts). A retry keeps the same
    // folder, which is where --last-failed finds the previous attempt's results.
    const suffix = known ? '-known-defects' : '-gate';
    return run(`pnpm --fail-if-no-match --filter @finpilot/qa exec playwright test ${grep}${lastFailed}`, {
      ...this.opts(ctx), env: { ...this.cfg.childEnv, QA_UI_REPORT_SUFFIX: suffix },
    });
  }

  /** Post-start smoke: health, viewer login returns a JWT + role, an authenticated read, and a rejected bad login. */
  async smoke(ctx: StepContext): Promise<void> {
    const api = this.cfg.apiUrl;
    const health = await fetch(`${api}/health`, { signal: ctx.signal });
    if (health.status !== 200) throw new Error(`GET /health -> ${health.status}`);

    const login = await fetch(`${api}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctx.signal,
      body: JSON.stringify(this.cfg.demo.viewer),
    });
    const lb = (await login.json()) as { accessToken?: string; user?: { role?: string } };
    if (login.status !== 200) throw new Error(`viewer login -> ${login.status}`);
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(lb.accessToken ?? '')) throw new Error('login response has no JWT accessToken');
    if (lb.user?.role !== 'VIEWER') throw new Error(`expected role VIEWER, got ${lb.user?.role}`);

    const list = await fetch(`${api}/customers?limit=1`, { headers: { Authorization: `Bearer ${lb.accessToken}` }, signal: ctx.signal });
    const body = (await list.json()) as { data?: unknown[]; meta?: { total?: number } };
    if (list.status !== 200 || !Array.isArray(body.data) || !(Number(body.meta?.total) > 0)) {
      throw new Error(`GET /customers -> ${list.status}, data/meta missing or empty`);
    }

    const bad = await fetch(`${api}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctx.signal,
      body: JSON.stringify({ email: this.cfg.demo.viewer.email, password: 'definitely-wrong' }),
    });
    await bad.arrayBuffer();
    if (bad.status !== 401) throw new Error(`wrong password -> ${bad.status}, expected 401`);
    ctx.log.info(`smoke ok: ${body.meta?.total} customers visible to VIEWER`);
  }

  /**
   * Run the independent oracle on the brief's §10 fixture and check it against values worked out by hand
   * from the brief (so a broken oracle cannot silently "pass" everything that is compared with it).
   */
  async oracleFixture(ctx: StepContext): Promise<void> {
    const r = await run(`${this.cfg.python} qa/oracle/oracle.py fixture`, { ...this.opts(ctx), echo: false });
    const out = JSON.parse(r.stdout);
    fs.mkdirSync(path.join(this.cfg.qaDir, 'reports'), { recursive: true });
    fs.writeFileSync(path.join(this.cfg.qaDir, 'reports', 'oracle-fixture.json'), r.stdout);
    const near = (a: string, b: number, tol: number) => Math.abs(Number(a) - b) <= tol;
    const checks: [string, boolean][] = [
      ['AUM 3300 (10x120 + 20x45 + 5x220 + 100x1)', near(out.portfolio.total_mv, 3300, 0.01)],
      ['cost basis 3100', near(out.portfolio.total_cost, 3100, 0.01)],
      ['unrealised P&L 200', near(out.portfolio.total_pnl, 200, 0.01)],
      ['A1 = 2100, A2 = 1200', near(out.portfolio.accounts.A1.mv, 2100, 0.01) && near(out.portfolio.accounts.A2.mv, 1200, 0.01)],
      ['Equity 69.70 %', near(out.portfolio.allocation_pct.Equity, 2300 / 33, 0.01)],
      ['Debt 27.27 %', near(out.portfolio.allocation_pct.Debt, 900 / 33, 0.01)],
      ['Cash 3.03 %', near(out.portfolio.allocation_pct.Cash, 100 / 33, 0.01)],
      ['goal aggregate = ratio of sums 70 %', near(out.goal_aggregate_ratio_of_sums_pct, 70, 0.01)],
      ['Education overdue (29 Jun < 30 Jun, 25 % funded)', out.goals.Education.overdue === true],
      ['Emergency not overdue (equal date, overfunded 120 %)', out.goals.Emergency.overdue === false && near(out.goals.Emergency.funded_pct, 120, 0.01)],
      ['zero AUM gives no NaN/Infinity', !/NaN|Infinity/.test(JSON.stringify(out.edge.zero_aum_allocation))],
      ['target <= 0 rejected', out.edge.invalid_target_zero.valid === false && out.edge.invalid_target_negative.valid === false],
    ];
    const failed = checks.filter(([, ok]) => !ok).map(([n]) => n);
    if (failed.length) throw new Error(`oracle fixture mismatches: ${failed.join('; ')}`);
    ctx.log.info(`oracle fixture: ${checks.length}/${checks.length} hand-computed checks match`);
  }

  /**
   * SQL-01..26 through qa/scripts/run-sql.sh: seed integrity (assertions.sql) plus the source-CSV
   * reconciliation in assertions_finance.sql (AUM, allocation, risk profile, goal state, cash flow,
   * isolated rejected writes, rollback/audit orphans). `gate` excludes the [DEF-xxx] checks.
   * Needs psql on the host, because \copy reads the seed CSVs from db/seed/data.
   */
  sqlChecks(ctx: StepContext, gate: boolean) {
    return run(`bash qa/scripts/run-sql.sh${gate ? ' --gate' : ''}`, this.opts(ctx));
  }

  /** Constant-rate read mix (qa/perf/load.mjs steady); asserts error rate and p95 against configured thresholds. */
  async perfSteady(ctx: StepContext): Promise<void> {
    const { durationSec, rps, maxErrorRatePct, maxP95Ms } = this.cfg.perf;
    const r = await run(`node perf/load.mjs steady ${durationSec} ${rps}`, { ...this.opts(ctx, this.cfg.qaDir), echo: false });
    const raw = /raw: (\S+)/.exec(r.stdout)?.[1];
    if (!raw) throw new Error('load.mjs did not report its raw result file');
    const { summary } = JSON.parse(fs.readFileSync(path.join(this.cfg.qaDir, raw), 'utf8'));
    const total = Number(summary.total);
    const ok = Number(summary.statusCounts?.['200'] ?? 0);
    const errPct = total ? ((total - ok) / total) * 100 : 100;
    const p95 = Number(summary.latencyMs200?.p95);
    ctx.log.info(`perf steady: n=${total}, non-200=${(errPct).toFixed(2)} %, p50=${summary.latencyMs200?.p50} ms, p95=${p95} ms (raw ${raw})`);
    const problems: string[] = [];
    if (total === 0) problems.push('no requests completed');
    if (errPct > maxErrorRatePct) problems.push(`error rate ${errPct.toFixed(2)} % > ${maxErrorRatePct} %`);
    if (!(p95 <= maxP95Ms)) problems.push(`p95 ${p95} ms > ${maxP95Ms} ms`);
    if (problems.length) throw new Error(`perf thresholds breached: ${problems.join('; ')}`);
  }
}
