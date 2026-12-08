// Shared logger for the QA suites. Every line goes to the console and is appended to
// reports/logs/qa-run.log (override with QA_LOG_FILE), so a run can be reviewed afterwards.
// Timestamps are relative to process start so a slow beforeAll (e.g. walking 120 customers
// against the oracle) is easy to spot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const LOG_FILE = process.env.QA_LOG_FILE ?? path.resolve(here, '../reports/logs/qa-run.log');
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });

const startedAt = Date.now();
const elapsed = () => `+${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

function write(level: 'INFO' | 'WARN', message: string): string {
  const line = `[qa ${elapsed()}] ${level === 'WARN' ? 'WARN ' : ''}${message}`;
  fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${level} ${message}\n`);
  return line;
}

export function logStep(message: string): void {
  console.log(write('INFO', message));
}

export function logWarn(message: string): void {
  console.warn(write('WARN', message));
}
