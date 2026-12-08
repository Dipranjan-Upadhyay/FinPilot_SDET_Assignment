import { execFileSync } from 'node:child_process';

// Direct, read-only SQL checks used by integration ([INT]) tests to verify persisted state.
// psql options MUST come before the connection URL: Windows psql stops parsing options at the first
// non-option argument and silently ignores the rest (it would then return nothing).
export const DB_URL = process.env.DATABASE_URL ?? 'postgresql://finpilot:finpilot@localhost:5432/finpilot';

export const sql = (q: string): string =>
  execFileSync('psql', ['-X', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', q, DB_URL], { stdio: ['ignore', 'pipe', 'pipe'] })
    .toString()
    .trim();
