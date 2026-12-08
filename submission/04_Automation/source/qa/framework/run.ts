// CLI for the QA orchestrator.
//
//   node qa/framework/run.ts [options]          (Node >= 22.18 runs TypeScript directly)
//   pnpm --filter @finpilot/qa suite [options]
//
// Options:
//   --mode docker|local|external   how the stack is hosted (default docker, or $QA_MODE)
//   --group gate,ui                run only steps in these groups (+ their dependencies)
//   --only api:gate,ui:gate        run only these steps (+ their dependencies)
//   --skip perf:steady             never run these steps (dependants are skipped)
//   --retries N                    override every step's retry count
//   --fail-fast                    stop scheduling steps after the first build-failing failure
//   --keep-up                      leave containers/servers running afterwards
//   --no-install                   skip `pnpm install --frozen-lockfile`
//   --perf-duration SEC            duration of perf:steady
//   --headed                       show the browser during the Playwright steps
//   --slowmo MS                    pause MS milliseconds after every browser action (use with --headed)
//   --list                         print the execution plan and exit
//
// Exit code: 0 when every build-failing step passed, 1 otherwise, 2 on usage errors.
import { parseArgs } from 'node:util';
import { loadConfig, type Mode } from './config.ts';
import { FinPilotSuite } from './suites/FinPilotSuite.ts';

const csv = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string' },
      group: { type: 'string' },
      only: { type: 'string' },
      skip: { type: 'string' },
      retries: { type: 'string' },
      'fail-fast': { type: 'boolean' },
      'keep-up': { type: 'boolean' },
      'no-install': { type: 'boolean' },
      'perf-duration': { type: 'string' },
      headed: { type: 'boolean' },
      slowmo: { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  if (values.help) {
    console.log('usage: node qa/framework/run.ts [--mode docker|local|external] [--group g1,g2] [--only s1,s2] ' +
      '[--skip s1] [--retries N] [--fail-fast] [--keep-up] [--no-install] [--perf-duration SEC] ' +
      '[--headed] [--slowmo MS] [--list]');
    return 0;
  }
  // Read by playwright.config.ts through the environment every child process inherits.
  if (values.headed) process.env.QA_HEADED = '1';
  if (values.slowmo) process.env.QA_SLOWMO = values.slowmo;

  const cfg = loadConfig({
    mode: values.mode as Mode | undefined,
    install: values['no-install'] ? false : undefined,
    keepUp: values['keep-up'] ? true : undefined,
    perfDurationSec: values['perf-duration'] ? Number(values['perf-duration']) : undefined,
  });
  const suite = new FinPilotSuite(cfg, { failFast: Boolean(values['fail-fast']) });
  const filter = {
    groups: csv(values.group),
    only: csv(values.only),
    skip: csv(values.skip),
    retries: values.retries !== undefined ? Number(values.retries) : undefined,
  };

  if (values.list) {
    const plan = suite.plan(filter);
    console.log(`${suite.name} (mode=${cfg.mode}) - ${plan.length} steps:\n`);
    plan.forEach((s, i) => {
      const deps = s.dependsOn?.length ? ` <- ${s.dependsOn.join(', ')}` : '';
      const flags = [s.failsBuild === false && 'report-only', s.alwaysRun && 'alwaysRun',
        filter.skip?.includes(s.name) && 'SKIP'].filter(Boolean).join(', ');
      console.log(`${String(i + 1).padStart(3)}. ${s.name.padEnd(20)} [${(s.groups ?? ['default']).join(',')}]` +
        `${flags ? ` (${flags})` : ''}${deps}\n       ${s.description ?? ''}`);
    });
    return 0;
  }

  const result = await suite.run(filter);
  return result.success ? 0 : 1;
}

main().then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 2; },
);
