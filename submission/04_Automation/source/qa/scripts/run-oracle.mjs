// Runs the oracle fixture with a working Python on any OS (python3 on Linux/macOS, python on Windows,
// or $PYTHON). Exit status is the oracle's own.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const py = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
const r = spawnSync(py, [path.resolve(here, '../oracle/oracle.py'), ...process.argv.slice(2)], { stdio: 'inherit' });
if (r.error) { console.error(`cannot run ${py}: ${r.error.message} (set PYTHON=<interpreter>)`); process.exit(2); }
process.exit(r.status ?? 1);
