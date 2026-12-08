// Expected financial values for UI checks come from the independent oracle (qa/oracle/oracle.py),
// computed from the seed CSVs - never from the application's own API or UI.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logStep } from '../../lib/log.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const ORACLE = path.resolve(here, '../../oracle/oracle.py');
const SEED_CSV = path.resolve(here, '../../../db/seed/data');
const PYTHON = process.env.QA_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

type OracleCustomers = Record<string, { portfolio: { total_mv: string } }>;
let cached: OracleCustomers | undefined;

/** Per-customer oracle results as of today (computed once per worker, on first use). */
export function oracleCustomers(): OracleCustomers {
  if (!cached) logStep('UI E2E: computing oracle snapshot once for the whole run');
  cached ??= JSON.parse(
    execFileSync(PYTHON, [ORACLE, 'customers', SEED_CSV, new Date().toISOString().slice(0, 10)]).toString(),
  ) as OracleCustomers;
  return cached;
}

/** Display format of an INR amount: Indian grouping, 2 decimals, rounded once (e.g. 2,63,088.48). */
export const inrText = (v: string) =>
  new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(Math.round(Number(v) * 100) / 100);
