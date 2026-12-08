// PostgreSQL access for the suite: run SQL (host psql, or psql inside the postgres container),
// reset + migrate + seed, and evaluate the independent SQL assertions in qa/oracle/assertions.sql.
import fs from 'node:fs';
import path from 'node:path';
import type { QaConfig } from '../config.ts';
import type { StepContext } from '../core/types.ts';
import { run } from '../core/shell.ts';
import { toolbox } from './environment.ts';

export interface AssertionRow { id: string; description: string; violations: number }

export class Database {
  private readonly cfg: QaConfig;
  constructor(cfg: QaConfig) { this.cfg = cfg; }

  /** Run SQL text and return psql's unaligned, '|'-separated, tuples-only output. Stops on the first error. */
  async query(ctx: StepContext, sql: string): Promise<string> {
    const flags = '-v ON_ERROR_STOP=1 -X -q -tA -F "|" -f -';
    // -d instead of a positional URL: Windows psql does not permute arguments, so options placed
    // after a positional URL are ignored ("extra command-line argument ignored").
    const cmd = toolbox(ctx).sqlVia === 'psql'
      ? `psql ${flags} -d "$DATABASE_URL"`
      : `docker compose exec -T postgres psql -U "\${POSTGRES_USER:-finpilot}" -d "\${POSTGRES_DB:-finpilot}" ${flags}`;
    const r = await run(cmd, {
      cwd: this.cfg.repoRoot, env: this.cfg.childEnv, logFile: ctx.logFile, signal: ctx.signal, input: sql, echo: false,
    });
    return r.stdout;
  }

  /** Wait until the database accepts queries (retried by the caller's step options). */
  async ping(ctx: StepContext): Promise<void> {
    const out = (await this.query(ctx, 'select 1;')).trim();
    if (out !== '1') throw new Error(`unexpected ping result: ${out}`);
  }

  /** Drop and rebuild the schema, then migrate and seed (same as qa/scripts/reset-db.sh). Destroys local data. */
  async reset(ctx: StepContext): Promise<Record<string, number>> {
    await this.query(ctx, 'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;');
    const opts = { cwd: this.cfg.repoRoot, env: this.cfg.childEnv, logFile: ctx.logFile, signal: ctx.signal, echo: false };
    await run('pnpm db:migrate', opts);
    await run('pnpm db:seed', opts);
    const counts = await this.counts(ctx);
    ctx.log.info(`seeded: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    if (!counts.customers || !counts.transactions) throw new Error('seed produced no customers/transactions');
    return counts;
  }

  async counts(ctx: StepContext): Promise<Record<string, number>> {
    const tables = ['customers', 'accounts', 'holdings_snapshot', 'transactions', 'goals'];
    const out = await this.query(ctx, tables.map((t) => `select '${t}', count(*) from ${t};`).join('\n'));
    return Object.fromEntries(out.trim().split(/\r?\n/).map((l) => l.split('|')).map(([k, v]) => [k, Number(v)]));
  }

  /**
   * Run qa/oracle/assertions.sql. Every row is `id | description | violations` and must report 0.
   * Parses the first and last field, so descriptions may contain commas (the previous awk check
   * with -F, silently skipped such rows, e.g. SQL-01).
   */
  async assertions(ctx: StepContext): Promise<AssertionRow[]> {
    const file = path.join(this.cfg.qaDir, 'oracle', 'assertions.sql');
    return parseAssertionRows(await this.query(ctx, fs.readFileSync(file, 'utf8')));
  }
}

/** Parse psql `-tA -F "|"` output of assertions.sql. A non-numeric violation count is an error, not a pass. */
export function parseAssertionRows(out: string): AssertionRow[] {
  const rows = out.trim().split(/\r?\n/).filter((l) => /^SQL-\d+\|/.test(l)).map((l) => {
    const parts = l.split('|');
    const violations = Number(parts[parts.length - 1]);
    if (parts.length < 3 || !Number.isInteger(violations)) throw new Error(`unparseable assertion row: ${l}`);
    return { id: parts[0], description: parts.slice(1, -1).join('|'), violations };
  });
  if (rows.length === 0) throw new Error(`assertions.sql returned no SQL-xx rows:\n${out}`);
  return rows;
}
