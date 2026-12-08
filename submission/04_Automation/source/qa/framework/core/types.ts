// Shared types of the QA orchestration framework.
// Written as "erasable" TypeScript (no enums, no parameter properties) so it runs directly
// on Node >= 22.18 / 23.6 with built-in type stripping: `node qa/framework/run.ts`.

export type StepStatus = 'PASSED' | 'FAILED' | 'SKIPPED';

/** Options of one suite step. Mirrors the TestNG @Test attributes it is modelled on. */
export interface StepOptions {
  /** Human-readable purpose, shown in --list and the reports. */
  description?: string;
  /** TestNG dependsOnMethods: the step runs only if every listed step PASSED; otherwise it is SKIPPED. */
  dependsOn?: string[];
  /** TestNG groups: select with --group. A step with no group belongs to "default". */
  groups?: string[];
  /** Extra attempts after the first failure (0 = run once). Overrides the suite default. */
  retries?: number;
  /** Delay before the first retry; doubles on every further retry (exponential backoff). */
  retryDelayMs?: number;
  /** Hard time limit of one attempt. The attempt is aborted (process tree killed) and counts as failed. */
  timeoutMs?: number;
  /**
   * TestNG alwaysRun: run even if a dependency failed or was skipped (e.g. collecting logs).
   * An alwaysRun step without dependencies is part of every run, whatever --only/--group selects.
   */
  alwaysRun?: boolean;
  /**
   * false = the step is report-only: its failure is recorded but does not fail the suite exit code.
   * Used for known-defect reproductions, which are expected to fail while the defects are open.
   */
  failsBuild?: boolean;
  /** false = step is defined but disabled (TestNG enabled=false). */
  enabled?: boolean;
  /** Called before every retry, e.g. to reset the database so the retry starts from a clean state. */
  beforeRetry?: (ctx: StepContext, error: unknown) => Promise<void> | void;
}

/** A step body. Its return value is ignored; a throw/rejection fails the attempt. */
export type StepFn = (ctx: StepContext) => unknown;

export interface StepDefinition extends StepOptions {
  name: string;
  fn: StepFn;
  /** Registration order, used as the tie-breaker of the dependency sort so runs are deterministic. */
  order: number;
}

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

/** What every step receives. `state` carries values between dependent steps (like a TestNG ITestContext). */
export interface StepContext {
  suiteName: string;
  stepName: string;
  /** 1-based attempt number of the current step. */
  attempt: number;
  /** Aborted when the attempt times out or the run is interrupted; pass it to long-running work. */
  signal: AbortSignal;
  log: Logger;
  /** Per-step log file (reports/orchestrator/logs/<step>.log); pass it to shell helpers. */
  logFile: string;
  /** Root report directory of the run. */
  reportsDir: string;
  state: Map<string, unknown>;
  /** Register clean-up work (stop a server, docker compose down); runs in reverse order after the suite. */
  onTeardown(name: string, fn: () => Promise<void> | void): void;
}

export interface AttemptResult {
  attempt: number;
  status: 'PASSED' | 'FAILED';
  durationMs: number;
  error?: string;
}

export interface StepResult {
  name: string;
  description?: string;
  groups: string[];
  status: StepStatus;
  failsBuild: boolean;
  durationMs: number;
  attempts: AttemptResult[];
  /** Why the step was skipped (failed/skipped dependency, filtered out). */
  skipReason?: string;
  error?: string;
  startedAt?: string;
}

export interface SuiteResult {
  suite: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  steps: StepResult[];
  passed: number;
  failed: number;
  skipped: number;
  /** Failed steps that were report-only (failsBuild: false). */
  failedReportOnly: number;
  /** true when no build-failing step failed. Decides the process exit code. */
  success: boolean;
  teardownErrors: string[];
}

export interface RunFilter {
  /** Run only these steps (their dependencies are pulled in automatically). */
  only?: string[];
  /** Never run these steps (dependants are skipped). */
  skip?: string[];
  /** Run only steps in at least one of these groups (dependencies are pulled in automatically). */
  groups?: string[];
  /** Override every step's retry count. */
  retries?: number;
}
