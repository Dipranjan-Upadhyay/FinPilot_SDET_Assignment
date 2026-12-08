// Run configuration: defaults <- repo .env <- process environment <- CLI flags.
// Kept apart from the steps so suites contain flow and assertions, not URLs and ports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * docker   - framework starts postgres + api + web with `docker compose up` and stops them afterwards.
 * local    - framework uses a running PostgreSQL (or starts only the postgres container if Docker exists),
 *            builds and starts the API and the Next.js dev server itself.
 * external - everything already runs (e.g. inside the QA container or a shared dev box); only waits for it.
 */
export type Mode = 'docker' | 'local' | 'external';

export interface QaConfig {
  mode: Mode;
  repoRoot: string;
  /** Root of the QA package (qa/). */
  qaDir: string;
  reportsDir: string;
  apiUrl: string;
  webUrl: string;
  databaseUrl: string;
  /** Python 3 executable for the oracle (python3 on Linux/macOS; often `python` or `py -3` on Windows). */
  python: string;
  /** Run `pnpm install --frozen-lockfile` as the first step. */
  install: boolean;
  /** Leave containers / servers running after the suite (docker and local modes). */
  keepUp: boolean;
  /**
   * local mode: reuse a FinPilot API/web already running on the port instead of failing.
   * Off by default - a server this suite did not start may run different code than this checkout.
   */
  reuseRunning: boolean;
  /** Seconds to wait for the API's global rate-limit window (100 req/min) to reset before a big API suite. */
  throttleCooldownSec: number;
  /** Vitest/Playwright title filter that excludes the [DEF-xxx] known-defect reproductions. */
  gatePattern: string;
  /** Command that starts the web app in local mode. */
  webCommand: string;
  /** Environment passed to every child process (repo .env + overrides). */
  childEnv: Record<string, string>;
  perf: { durationSec: number; rps: number; maxErrorRatePct: number; maxP95Ms: number };
  demo: { viewer: { email: string; password: string }; admin: { email: string; password: string } };
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const QA_DIR = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(QA_DIR, '..');

/** Minimal KEY=VALUE parser for the repo's .env (comments and blank lines ignored, quotes stripped). */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[line.slice(0, eq).trim()] = v;
  }
  return out;
}

export interface ConfigOverrides {
  mode?: Mode;
  install?: boolean;
  keepUp?: boolean;
  perfDurationSec?: number;
}

export function loadConfig(over: ConfigOverrides = {}): QaConfig {
  const envFile = path.join(REPO_ROOT, '.env');
  const dotenv = fs.existsSync(envFile) ? parseDotEnv(fs.readFileSync(envFile, 'utf8')) : {};
  const env: Record<string, string | undefined> = { ...dotenv, ...process.env };
  const num = (k: string, d: number) => (env[k] !== undefined && env[k] !== '' ? Number(env[k]) : d);

  const mode = (over.mode ?? env.QA_MODE ?? 'docker') as Mode;
  if (!['docker', 'local', 'external'].includes(mode)) throw new Error(`invalid mode "${mode}" (docker | local | external)`);
  const apiUrl = env.QA_API_URL ?? 'http://localhost:3001/api/v1';
  const databaseUrl = env.DATABASE_URL ?? 'postgresql://finpilot:finpilot@localhost:5432/finpilot';

  const childEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...dotenv, ...process.env })) if (v !== undefined) childEnv[k] = v;
  Object.assign(childEnv, {
    DATABASE_URL: databaseUrl,
    QA_API_URL: apiUrl,
    QA_WEB_URL: env.QA_WEB_URL ?? 'http://localhost:3000',
    API_URL: env.API_URL ?? apiUrl.replace(/\/api\/v1\/?$/, ''),
    // Without JWT_SECRET the API silently falls back to a hard-coded secret (DEF-016): always pass one.
    JWT_SECRET: env.JWT_SECRET ?? 'qa-local-only-secret-not-for-production-0123456789',
    // Follows the web URL, so running the web app on another port (QA_WEB_URL) keeps CORS consistent.
    CORS_ORIGIN: env.QA_WEB_URL ?? env.CORS_ORIGIN ?? 'http://localhost:3000',
    NEXT_TELEMETRY_DISABLED: '1',
  });

  return {
    mode,
    repoRoot: REPO_ROOT,
    qaDir: QA_DIR,
    reportsDir: path.resolve(QA_DIR, env.QA_REPORTS_DIR ?? 'reports/orchestrator'),
    apiUrl,
    webUrl: env.QA_WEB_URL ?? 'http://localhost:3000',
    databaseUrl,
    python: env.QA_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3'),
    install: over.install ?? env.QA_INSTALL !== '0',
    keepUp: over.keepUp ?? env.QA_KEEP_UP === '1',
    reuseRunning: env.QA_REUSE_RUNNING === '1',
    throttleCooldownSec: num('QA_THROTTLE_COOLDOWN', 61),
    gatePattern: env.GATE_PATTERN ?? '^(?!.*\\[DEF).*$',
    webCommand: env.QA_WEB_CMD ?? 'pnpm --filter @finpilot/web dev',
    childEnv,
    perf: {
      durationSec: over.perfDurationSec ?? num('QA_PERF_DURATION', 60),
      rps: num('QA_PERF_RPS', 1.5),
      maxErrorRatePct: num('QA_PERF_MAX_ERROR_PCT', 1),
      maxP95Ms: num('QA_PERF_MAX_P95_MS', 500),
    },
    demo: {
      viewer: { email: env.QA_VIEWER_EMAIL ?? 'viewer@finpilot.test', password: env.QA_VIEWER_PASSWORD ?? 'Viewer#2026' },
      admin: { email: env.QA_ADMIN_EMAIL ?? 'admin@finpilot.test', password: env.QA_ADMIN_PASSWORD ?? 'Admin#2026' },
    },
  };
}
