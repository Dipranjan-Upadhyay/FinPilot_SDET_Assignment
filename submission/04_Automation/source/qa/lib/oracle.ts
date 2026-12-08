// Runs the independent Python oracle (CSV-only, Decimal) and returns its JSON.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { logStep } from './log';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORACLE = process.env.QA_ORACLE ?? path.resolve(here, '../oracle/oracle.py');
export const CSV_DIR = path.resolve(here, '../../db/seed/data');
// On Windows `python3` is usually only the Microsoft Store stub ("Python was not found"); use `python`.
export const PYTHON = process.env.QA_PYTHON ?? process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

export function oracleCustomers(asOf: string): Record<string, any> {
  logStep(`oracle: computing all-customer snapshot from seed CSVs (as of ${asOf})`);
  const out = JSON.parse(execFileSync(PYTHON, [ORACLE, 'customers', CSV_DIR, asOf], { maxBuffer: 64e6 }).toString());
  logStep(`oracle: got expected values for ${Object.keys(out).length} customers`);
  return out;
}
export function oracleFixture(): any {
  logStep('oracle: computing the brief\'s standalone fixture (as of 2026-06-30)');
  return JSON.parse(execFileSync(PYTHON, [ORACLE, 'fixture']).toString());
}
export const serverToday = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, d: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
