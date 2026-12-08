// BaseSuite: a TestNG-style sequential suite runner.
//
//   class MySuite extends BaseSuite {
//     readonly name = 'my-suite';
//     protected define() {
//       this.step('db:reset', async (ctx) => { ... }, { retries: 2 });
//       this.step('api:tests', async (ctx) => { ... }, { dependsOn: ['db:reset'] });
//     }
//   }
//   const result = await new MySuite().run();
//
// Semantics (modelled on TestNG <suite> + @Test(dependsOnMethods, alwaysRun, groups, enabled)):
//   - Steps run one at a time, in dependency order; ties keep registration order (deterministic).
//   - A step whose dependency did not PASS is SKIPPED (not run, not failed), unless alwaysRun.
//   - Independent steps keep running after a failure, unless failFast is set.
//   - A failed attempt is retried `retries` times with exponential backoff; `beforeRetry`
//     can restore state (e.g. reset the DB) before the next attempt.
//   - Every attempt has a timeout; on timeout/interrupt the step's process tree is killed.
//   - Teardown callbacks registered by steps always run, in reverse order, even on Ctrl-C.
//   - The suite succeeds when no step with failsBuild !== false failed.
import path from 'node:path';
import { sleep } from './shell.ts';
import { writeReports } from './reporter.ts';
import type {
  AttemptResult, Logger, RunFilter, StepContext, StepDefinition, StepFn, StepOptions, StepResult, SuiteResult,
} from './types.ts';

export interface SuiteSettings {
  /** Default retries for steps that do not set their own. */
  defaultRetries: number;
  defaultRetryDelayMs: number;
  /** Default per-attempt timeout. */
  defaultTimeoutMs: number;
  /** Stop scheduling new steps after the first build-failing failure (alwaysRun steps still run). */
  failFast: boolean;
  /** Where summary.json, junit.xml and step logs go. */
  reportsDir: string;
}

const DEFAULTS: SuiteSettings = {
  defaultRetries: 0,
  defaultRetryDelayMs: 2_000,
  defaultTimeoutMs: 30 * 60_000,
  failFast: false,
  reportsDir: 'reports/orchestrator',
};

class TimeoutError extends Error {
  constructor(ms: number) { super(`timed out after ${ms} ms`); this.name = 'TimeoutError'; }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ts = () => new Date().toISOString().slice(11, 19);

export abstract class BaseSuite {
  /** Suite name, used in logs and reports. */
  abstract readonly name: string;

  protected readonly settings: SuiteSettings;
  /** Values shared between steps (e.g. tokens, started services, generated file paths). */
  protected readonly state = new Map<string, unknown>();

  private readonly steps = new Map<string, StepDefinition>();
  private readonly teardowns: { name: string; fn: () => Promise<void> | void }[] = [];
  private defined = false;
  private readonly interrupt = new AbortController();

  constructor(settings: Partial<SuiteSettings> = {}) {
    this.settings = { ...DEFAULTS, ...settings };
  }

  /** Register the suite's steps with `this.step(...)`. Called once, lazily. */
  protected abstract define(): void;

  /** Runs before the first step. Throwing here skips every step and fails the suite. */
  protected async beforeSuite(_ctx: { log: Logger; state: Map<string, unknown> }): Promise<void> {}

  /** Runs after teardown with the final result (e.g. print extra summaries). */
  protected async afterSuite(_result: SuiteResult): Promise<void> {}

  /** Register a step. Call from `define()`. */
  protected step(name: string, fn: StepFn, options: StepOptions = {}): this {
    if (this.steps.has(name)) throw new Error(`duplicate step name: ${name}`);
    this.steps.set(name, { ...options, name, fn, order: this.steps.size });
    return this;
  }

  // ── planning ───────────────────────────────────────────────────────────────

  private ensureDefined(): void {
    if (this.defined) return;
    this.define();
    this.defined = true;
    for (const s of this.steps.values()) {
      for (const d of s.dependsOn ?? []) {
        if (!this.steps.has(d)) throw new Error(`step "${s.name}" depends on unknown step "${d}"`);
      }
    }
    this.topoSort([...this.steps.values()]); // throws on cycles
  }

  /** Stable topological sort (Kahn); ties resolved by registration order. */
  private topoSort(list: StepDefinition[]): StepDefinition[] {
    const names = new Set(list.map((s) => s.name));
    const indeg = new Map(list.map((s) => [s.name, (s.dependsOn ?? []).filter((d) => names.has(d)).length]));
    const out: StepDefinition[] = [];
    const ready = list.filter((s) => indeg.get(s.name) === 0);
    while (ready.length) {
      ready.sort((a, b) => a.order - b.order);
      const s = ready.shift()!;
      out.push(s);
      for (const t of list) {
        if ((t.dependsOn ?? []).includes(s.name)) {
          indeg.set(t.name, indeg.get(t.name)! - 1);
          if (indeg.get(t.name) === 0) ready.push(t);
        }
      }
    }
    if (out.length !== list.length) {
      const stuck = list.filter((s) => !out.includes(s)).map((s) => s.name);
      throw new Error(`dependency cycle between steps: ${stuck.join(', ')}`);
    }
    return out;
  }

  /** The ordered steps a run with this filter would execute. Selected steps pull in their dependencies. */
  plan(filter: RunFilter = {}): StepDefinition[] {
    this.ensureDefined();
    for (const n of [...(filter.only ?? []), ...(filter.skip ?? [])]) {
      if (!this.steps.has(n)) throw new Error(`unknown step "${n}". Known: ${[...this.steps.keys()].join(', ')}`);
    }
    const all = [...this.steps.values()].filter((s) => s.enabled !== false);
    let seeds = all;
    if (filter.only?.length) seeds = seeds.filter((s) => filter.only!.includes(s.name));
    if (filter.groups?.length) {
      seeds = seeds.filter((s) => (s.groups ?? ['default']).some((g) => filter.groups!.includes(g)));
    }
    const selected = new Set<string>();
    const visit = (n: string) => {
      if (selected.has(n)) return;
      const s = this.steps.get(n)!;
      if (s.enabled === false) throw new Error(`step "${n}" is required by a selected step but is disabled`);
      selected.add(n);
      (s.dependsOn ?? []).forEach(visit);
    };
    seeds.forEach((s) => visit(s.name));
    // Dependency-free alwaysRun steps (evidence collection, clean-up) belong to every run.
    all.filter((s) => s.alwaysRun && !(s.dependsOn ?? []).length).forEach((s) => visit(s.name));
    return this.topoSort([...this.steps.values()].filter((s) => selected.has(s.name)));
  }

  // ── execution ──────────────────────────────────────────────────────────────

  private logger(prefix: string): Logger {
    const line = (lvl: string, m: string) => `${ts()} ${lvl} [${this.name}${prefix}] ${m}`;
    return {
      info: (m) => console.log(line('INFO ', m)),
      warn: (m) => console.warn(line('WARN ', m)),
      error: (m) => console.error(line('ERROR', m)),
    };
  }

  /** Abort the running step and skip the rest (teardown still runs). Wired to SIGINT/SIGTERM by run(). */
  abort(reason = 'interrupted'): void {
    if (!this.interrupt.signal.aborted) this.interrupt.abort(new Error(reason));
  }

  async run(filter: RunFilter = {}): Promise<SuiteResult> {
    const plan = this.plan(filter);
    const skipSet = new Set(filter.skip ?? []);
    const startedAt = new Date();
    const results = new Map<string, StepResult>();
    const log = this.logger('');
    const onSignal = () => { log.warn('interrupt received - aborting current step, then teardown'); this.abort(); };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);

    log.info(`plan: ${plan.map((s) => s.name).join(' -> ') || '(empty)'}`);
    let suiteBlocked: string | undefined;
    try {
      await this.beforeSuite({ log, state: this.state });
    } catch (e) {
      suiteBlocked = `beforeSuite failed: ${errText(e)}`;
      log.error(suiteBlocked);
    }

    let stopReason = suiteBlocked;
    for (const s of plan) {
      const base: StepResult = {
        name: s.name, description: s.description, groups: s.groups ?? ['default'], status: 'SKIPPED',
        failsBuild: s.failsBuild !== false, durationMs: 0, attempts: [],
      };
      if (this.interrupt.signal.aborted) stopReason ??= 'run interrupted';
      if (skipSet.has(s.name)) { results.set(s.name, { ...base, skipReason: 'excluded with --skip' }); continue; }
      const badDep = (s.dependsOn ?? []).find((d) => results.get(d)?.status !== 'PASSED');
      if (!s.alwaysRun) {
        if (stopReason) { results.set(s.name, { ...base, skipReason: stopReason }); log.warn(`SKIP ${s.name}: ${stopReason}`); continue; }
        if (badDep) {
          const reason = `dependency "${badDep}" ${results.get(badDep)?.status ?? 'NOT RUN'}`;
          results.set(s.name, { ...base, skipReason: reason });
          log.warn(`SKIP ${s.name}: ${reason}`);
          continue;
        }
      }
      const r = await this.runStep(s, filter);
      results.set(s.name, r);
      if (r.status === 'FAILED' && r.failsBuild && this.settings.failFast) stopReason = `fail-fast after "${s.name}" failed`;
    }

    const teardownErrors = await this.runTeardown(log);
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);

    const steps = plan.map((s) => results.get(s.name)!);
    const finishedAt = new Date();
    const failed = steps.filter((r) => r.status === 'FAILED');
    const result: SuiteResult = {
      suite: this.name,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      steps,
      passed: steps.filter((r) => r.status === 'PASSED').length,
      failed: failed.length,
      skipped: steps.filter((r) => r.status === 'SKIPPED').length,
      failedReportOnly: failed.filter((r) => !r.failsBuild).length,
      success: !suiteBlocked && !this.interrupt.signal.aborted && failed.every((r) => !r.failsBuild),
      teardownErrors,
    };
    writeReports(result, this.settings.reportsDir);
    this.printSummary(result);
    await this.afterSuite(result);
    return result;
  }

  private async runStep(s: StepDefinition, filter: RunFilter): Promise<StepResult> {
    const retries = filter.retries ?? s.retries ?? this.settings.defaultRetries;
    const maxAttempts = Math.max(1, retries + 1);
    const delay = s.retryDelayMs ?? this.settings.defaultRetryDelayMs;
    const timeoutMs = s.timeoutMs ?? this.settings.defaultTimeoutMs;
    const attempts: AttemptResult[] = [];
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const log = this.logger(` > ${s.name}${maxAttempts > 1 ? ` #${attempt}/${maxAttempts}` : ''}`);
      const ac = new AbortController();
      const onInterrupt = () => ac.abort(this.interrupt.signal.reason);
      this.interrupt.signal.addEventListener('abort', onInterrupt, { once: true });
      const timer = setTimeout(() => ac.abort(new TimeoutError(timeoutMs)), timeoutMs);
      const ctx: StepContext = {
        suiteName: this.name, stepName: s.name, attempt, signal: ac.signal, log,
        logFile: path.join(this.settings.reportsDir, 'logs', `${s.name.replace(/[^\w.-]+/g, '_')}.log`),
        reportsDir: this.settings.reportsDir,
        state: this.state,
        onTeardown: (name, fn) => this.teardowns.push({ name, fn }),
      };
      const a0 = Date.now();
      log.info(attempt === 1 ? `START ${s.description ?? ''}`.trim() : 'RETRY');
      try {
        // Race the step against its abort signal, so a step that ignores ctx.signal still times out.
        await Promise.race([
          Promise.resolve().then(() => s.fn(ctx)),
          new Promise<never>((_, reject) => {
            if (ac.signal.aborted) reject(ac.signal.reason);
            ac.signal.addEventListener('abort', () => reject(ac.signal.reason), { once: true });
          }),
        ]);
        attempts.push({ attempt, status: 'PASSED', durationMs: Date.now() - a0 });
        log.info(`PASS (${((Date.now() - a0) / 1000).toFixed(1)}s)`);
        return { name: s.name, description: s.description, groups: s.groups ?? ['default'], status: 'PASSED',
          failsBuild: s.failsBuild !== false, durationMs: Date.now() - t0, attempts, startedAt };
      } catch (e) {
        lastError = e;
        attempts.push({ attempt, status: 'FAILED', durationMs: Date.now() - a0, error: errText(e) });
        log.error(`FAIL: ${errText(e).split('\n')[0]}`);
      } finally {
        clearTimeout(timer);
        this.interrupt.signal.removeEventListener('abort', onInterrupt);
        if (!ac.signal.aborted) ac.abort(new Error('attempt finished')); // release listeners of this attempt
      }

      if (attempt < maxAttempts && !this.interrupt.signal.aborted) {
        const wait = delay * 2 ** (attempt - 1);
        log.warn(`retrying in ${wait} ms`);
        try {
          await sleep(wait, this.interrupt.signal);
          if (s.beforeRetry) await s.beforeRetry({ ...ctx, attempt: attempt + 1, signal: this.interrupt.signal }, lastError);
        } catch (e) {
          log.error(`beforeRetry failed: ${errText(e)}`);
          if (this.interrupt.signal.aborted) break;
        }
      }
    }
    return { name: s.name, description: s.description, groups: s.groups ?? ['default'], status: 'FAILED',
      failsBuild: s.failsBuild !== false, durationMs: Date.now() - t0, attempts, startedAt, error: errText(lastError) };
  }

  private async runTeardown(log: Logger): Promise<string[]> {
    const errors: string[] = [];
    while (this.teardowns.length) {
      const t = this.teardowns.pop()!;
      try {
        log.info(`teardown: ${t.name}`);
        await t.fn();
      } catch (e) {
        errors.push(`${t.name}: ${errText(e)}`);
        log.error(`teardown "${t.name}" failed: ${errText(e)}`);
      }
    }
    return errors;
  }

  private printSummary(r: SuiteResult): void {
    const w = Math.max(10, ...r.steps.map((s) => s.name.length));
    const lines = r.steps.map((s) => {
      const tries = s.attempts.length > 1 ? ` (${s.attempts.length} attempts)` : '';
      const note = s.status === 'SKIPPED' ? ` - ${s.skipReason}` : s.status === 'FAILED' && !s.failsBuild ? ' - report-only' : '';
      return `  ${s.status.padEnd(7)} ${s.name.padEnd(w)} ${(s.durationMs / 1000).toFixed(1).padStart(7)}s${tries}${note}`;
    });
    console.log(`\n=== ${r.suite}: ${r.success ? 'SUCCESS' : 'FAILURE'} - ${r.passed} passed, ${r.failed} failed` +
      `${r.failedReportOnly ? ` (${r.failedReportOnly} report-only)` : ''}, ${r.skipped} skipped in ${(r.durationMs / 1000).toFixed(1)}s`);
    console.log(lines.join('\n'));
    if (r.teardownErrors.length) console.log(`  teardown errors: ${r.teardownErrors.join('; ')}`);
    console.log(`  reports: ${path.join(this.settings.reportsDir, 'summary.json')}, ${path.join(this.settings.reportsDir, 'junit.xml')}\n`);
  }
}
