// Runs the independent Python oracle (CSV-only, Decimal) and returns its JSON.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORACLE = process.env.QA_ORACLE ?? path.resolve(here, '../oracle/oracle.py');
export const CSV_DIR = path.resolve(here, '../../db/seed/data');

export function oracleCustomers(asOf: string): Record<string, any> {
  return JSON.parse(execFileSync('python3', [ORACLE, 'customers', CSV_DIR, asOf], { maxBuffer: 64e6 }).toString());
}
export function oracleFixture(): any {
  return JSON.parse(execFileSync('python3', [ORACLE, 'fixture']).toString());
}
export const serverToday = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, d: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
