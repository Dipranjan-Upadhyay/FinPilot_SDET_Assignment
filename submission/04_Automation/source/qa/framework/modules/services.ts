// Hosting the system under test locally: build + start the NestJS API and the Next.js web app
// as background processes, wait for readiness, and register their shutdown as suite teardown.
// If the port is already taken the step fails with a clear message: another application is never
// mistaken for FinPilot, and a FinPilot server the suite did not start is reused only with
// QA_REUSE_RUNNING=1 (it may run different code than this checkout).
import path from 'node:path';
import type { QaConfig } from '../config.ts';
import type { StepContext } from '../core/types.ts';
import { describePage, run, startService, waitForHttp } from '../core/shell.ts';

/** FinPilot web pages carry `<title>FinPilot — ...</title>` (apps/web/src/app/layout.tsx). */
const isFinPilotPage = (body: string) => /<title>[^<]*FinPilot/i.test(body);
/** FinPilot API health: {"status":"ok", ...} (apps/api health controller). */
const isFinPilotHealth = (body: string) => /"status"\s*:\s*"ok"/.test(body);

type Probe = { state: 'free' } | { state: 'finpilot' } | { state: 'other'; what: string };

export class AppServices {
  private readonly cfg: QaConfig;
  constructor(cfg: QaConfig) { this.cfg = cfg; }

  get apiHealthUrl(): string { return `${this.cfg.apiUrl}/health`; }
  get webLoginUrl(): string { return `${this.cfg.webUrl}/login`; }

  /** What answers on a URL: nothing, FinPilot, or some other application. */
  private async probe(url: string, isOurs: (body: string) => boolean): Promise<Probe> {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      const body = await r.text();
      if (r.ok && isOurs(body)) return { state: 'finpilot' };
      return { state: 'other', what: `HTTP ${r.status}, ${describePage(body)}` };
    } catch {
      return { state: 'free' };
    }
  }

  /**
   * A FinPilot server this suite did not start: reuse only when explicitly allowed. It could be a
   * stale build, another checkout or a mutation experiment, and the results would then describe
   * code other than the commit under test.
   */
  private reuseOrRefuse(ctx: StepContext, name: string, url: string): void {
    if (this.cfg.reuseRunning) {
      ctx.log.warn(`FinPilot ${name} already answers on ${url} - reusing it (QA_REUSE_RUNNING=1; not started or stopped by the suite)`);
      return;
    }
    throw new Error(
      `A FinPilot ${name} is already running on ${new URL(url).host}, but this suite did not start it, so it may run\n` +
      `  different code than this checkout (another clone, an old build or a mutation experiment).\n` +
      `  Stop it so the suite can start its own, or set QA_REUSE_RUNNING=1 to test it anyway (or use --mode external).`);
  }

  private portTaken(name: string, url: string, what: string, envVar: string, alt: string): Error {
    return new Error(
      `${new URL(url).host} is already used by a different application (${what}), not the FinPilot ${name}.\n` +
      `  Stop that application, or run FinPilot on another port: ${envVar}=${alt} node qa/framework/run.ts ...`);
  }

  /** Wait for an API started elsewhere (docker / external modes) and check it is FinPilot. */
  async waitForApi(ctx: StepContext, timeoutMs = 180_000): Promise<void> {
    await waitForHttp(this.apiHealthUrl, { timeoutMs, signal: ctx.signal, acceptBody: isFinPilotHealth });
  }

  async waitForWeb(ctx: StepContext, timeoutMs = 240_000): Promise<void> {
    await waitForHttp(this.webLoginUrl, { timeoutMs, signal: ctx.signal, acceptBody: isFinPilotPage });
  }

  /** local mode: `nest build`, then `node dist/main` in the background. */
  async startApi(ctx: StepContext): Promise<void> {
    const found = await this.probe(this.apiHealthUrl, isFinPilotHealth);
    if (found.state === 'finpilot') return this.reuseOrRefuse(ctx, 'API', this.cfg.apiUrl);
    if (found.state === 'other') {
      throw this.portTaken('API', this.cfg.apiUrl, found.what, 'QA_API_URL', 'http://localhost:3101/api/v1');
    }
    const apiDir = path.join(this.cfg.repoRoot, 'apps', 'api');
    await run('pnpm build', { cwd: apiDir, env: this.cfg.childEnv, logFile: ctx.logFile, signal: ctx.signal, echo: false });
    const port = new URL(this.cfg.apiUrl).port || '3001';
    const svc = startService('api', 'node dist/main', {
      cwd: apiDir,
      env: { ...this.cfg.childEnv, PORT: port, NODE_ENV: this.cfg.childEnv.NODE_ENV ?? 'development' },
      logFile: path.join(ctx.reportsDir, 'logs', 'api-server.log'),
    });
    ctx.onTeardown('stop api', () => (this.cfg.keepUp ? undefined : svc.stop()));
    try {
      await waitForHttp(this.apiHealthUrl, { timeoutMs: 120_000, signal: ctx.signal, service: svc, acceptBody: isFinPilotHealth });
    } catch (e) {
      await svc.stop(); // do not leave a half-started server behind before a retry
      throw e;
    }
  }

  /** local mode: start the web app (default `next dev`; override with QA_WEB_CMD). */
  async startWeb(ctx: StepContext): Promise<void> {
    const found = await this.probe(this.webLoginUrl, isFinPilotPage);
    if (found.state === 'finpilot') return this.reuseOrRefuse(ctx, 'web app', this.cfg.webUrl);
    if (found.state === 'other') {
      throw this.portTaken('web app', this.cfg.webUrl, found.what, 'QA_WEB_URL', 'http://localhost:3100');
    }
    const port = new URL(this.cfg.webUrl).port || '3000';
    const svc = startService('web', this.cfg.webCommand, {
      cwd: this.cfg.repoRoot,
      env: { ...this.cfg.childEnv, PORT: port },
      logFile: path.join(ctx.reportsDir, 'logs', 'web-server.log'),
    });
    ctx.onTeardown('stop web', () => (this.cfg.keepUp ? undefined : svc.stop()));
    try {
      await waitForHttp(this.webLoginUrl, { timeoutMs: 240_000, signal: ctx.signal, service: svc, acceptBody: isFinPilotPage });
    } catch (e) {
      await svc.stop();
      throw e;
    }
  }
}
