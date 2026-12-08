// Preflight: check the tools this mode needs and write an environment manifest
// (git SHA, branch, OS, tool versions, URLs, time zone) - the baseline manifest the brief asks for.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QaConfig } from '../config.ts';
import type { StepContext } from '../core/types.ts';
import { exec, hasTool } from '../core/shell.ts';

export interface Toolbox {
  docker: boolean;
  psql: boolean;
  /** How SQL is executed: host psql, or psql inside the postgres container. */
  sqlVia: 'psql' | 'docker';
}

export const TOOLBOX_KEY = 'toolbox';

async function version(cmd: string, cwd: string): Promise<string | null> {
  const r = await exec(cmd, { cwd, echo: false });
  return r.code === 0 ? (r.stdout || r.stderr).trim().split('\n')[0] : null;
}

export async function preflight(cfg: QaConfig, ctx: StepContext): Promise<Toolbox> {
  const pythonBin = cfg.python.split(' ')[0];
  const [docker, psql, pnpm, python] = await Promise.all([
    hasTool('docker'), hasTool('psql'), hasTool('pnpm'), hasTool(pythonBin),
  ]);
  const missing: string[] = [];
  if (!pnpm) missing.push('pnpm (run `corepack enable` with Node >= 22, or `npm i -g pnpm@11.10.0`)');
  if (!python) missing.push(`${cfg.python} (Python 3, for the oracle; set QA_PYTHON to override)`);
  if (cfg.mode === 'docker' && !docker) missing.push('docker (mode=docker needs Docker Desktop / Engine with Compose v2)');
  if (!psql && !docker) missing.push('psql or docker (SQL steps need host psql, or docker to run psql inside the postgres container)');
  if (missing.length) throw new Error(`missing tools:\n  - ${missing.join('\n  - ')}`);

  const sqlVia: Toolbox['sqlVia'] = psql ? 'psql' : 'docker';
  const tb: Toolbox = { docker, psql, sqlVia };

  const cwd = cfg.repoRoot;
  const manifest = {
    generatedAt: new Date().toISOString(),
    mode: cfg.mode,
    git: {
      sha: await version('git rev-parse HEAD', cwd),
      branch: await version('git branch --show-current', cwd),
      dirty: (await exec('git status --porcelain', { cwd, echo: false })).stdout.trim().length > 0,
    },
    os: { platform: process.platform, release: os.release(), arch: process.arch, cpus: os.cpus().length,
      memGb: +(os.totalmem() / 2 ** 30).toFixed(1) },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    tools: {
      node: process.version,
      pnpm: await version('pnpm -v', cwd),
      python: await version(`${cfg.python} --version`, cwd),
      psql: psql ? await version('psql --version', cwd) : null,
      docker: docker ? await version('docker --version', cwd) : null,
      compose: docker ? await version('docker compose version', cwd) : null,
      playwright: await version('pnpm --filter @finpilot/qa exec playwright --version', cwd),
    },
    urls: { api: cfg.apiUrl, web: cfg.webUrl, database: cfg.databaseUrl.replace(/:\/\/([^:]+):[^@]+@/, '://$1:***@') },
    sqlVia,
  };
  fs.mkdirSync(ctx.reportsDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.reportsDir, 'environment.json'), JSON.stringify(manifest, null, 2));
  ctx.log.info(`git ${manifest.git.sha?.slice(0, 8)} (${manifest.git.branch}${manifest.git.dirty ? ', dirty' : ''}), ` +
    `node ${manifest.tools.node}, pnpm ${manifest.tools.pnpm}, SQL via ${sqlVia}`);
  return tb;
}

export function toolbox(ctx: StepContext): Toolbox {
  const tb = ctx.state.get(TOOLBOX_KEY) as Toolbox | undefined;
  if (!tb) throw new Error('toolbox not initialised - the env:preflight step must run first');
  return tb;
}
