// Docker Compose control for the app stack (postgres, api, web) defined in docker-compose.yml.
import type { QaConfig } from '../config.ts';
import type { StepContext } from '../core/types.ts';
import { exec, run, shq } from '../core/shell.ts';

export class DockerCompose {
  private readonly cfg: QaConfig;
  constructor(cfg: QaConfig) { this.cfg = cfg; }

  private opts(ctx: StepContext) {
    return { cwd: this.cfg.repoRoot, env: this.cfg.childEnv, logFile: ctx.logFile, signal: ctx.signal };
  }

  /** Build and start services, waiting for container health checks (`--wait`). Idempotent, so safe to retry. */
  async up(ctx: StepContext, services: string[], build = true): Promise<void> {
    await run(`docker compose up -d ${build ? '--build ' : ''}--wait ${services.map(shq).join(' ')}`, this.opts(ctx));
  }

  async down(ctx: StepContext, removeVolumes = false): Promise<void> {
    await run(`docker compose down${removeVolumes ? ' -v' : ''}`, { ...this.opts(ctx), signal: undefined });
  }

  /** Save the logs of every service to a file (used by the always-run diagnostics step). */
  async saveLogs(file: string): Promise<void> {
    await exec(`docker compose logs --no-color --timestamps > ${shq(file.replace(/\\/g, '/'))} 2>&1`,
      { cwd: this.cfg.repoRoot, env: this.cfg.childEnv, echo: false });
  }

  async ps(ctx: StepContext): Promise<string> {
    return (await run('docker compose ps', { ...this.opts(ctx), echo: false })).stdout;
  }
}
