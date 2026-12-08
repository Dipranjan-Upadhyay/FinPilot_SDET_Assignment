// Self-tests of the orchestration engine. No stack needed: `node --test qa/framework/__tests__/`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BaseSuite, type SuiteSettings } from '../core/BaseSuite.ts';
import { toJUnit } from '../core/reporter.ts';
import { exec, run, startService, CommandError } from '../core/shell.ts';
import { parseDotEnv } from '../config.ts';
import { parseAssertionRows } from '../modules/database.ts';
import type { StepFn, StepOptions } from '../core/types.ts';

type Def = [name: string, fn: StepFn, opts?: StepOptions];

/** A suite built from a list of step definitions, recording the order steps actually ran in. */
class TestSuite extends BaseSuite {
  readonly name = 'self-test';
  readonly ran: string[] = [];
  private readonly defs: Def[];
  constructor(defs: Def[], settings: Partial<SuiteSettings> = {}) {
    super({ reportsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'qa-suite-')), defaultRetryDelayMs: 1, ...settings });
    this.defs = defs;
  }
  protected define() {
    for (const [name, fn, opts] of this.defs) {
      this.step(name, async (ctx) => { this.ran.push(name); await fn(ctx); }, opts);
    }
  }
}

const ok: StepFn = () => {};
const boom: StepFn = () => { throw new Error('boom'); };
const quiet = () => { const l = console.log, w = console.warn, e = console.error;
  console.log = console.warn = console.error = () => {}; return () => { console.log = l; console.warn = w; console.error = e; }; };
async function runQuiet(s: TestSuite, filter = {}) { const restore = quiet(); try { return await s.run(filter); } finally { restore(); } }
const status = (r: Awaited<ReturnType<TestSuite['run']>>) => Object.fromEntries(r.steps.map((s) => [s.name, s.status]));

test('runs steps in dependency order; ties keep registration order', async () => {
  const s = new TestSuite([
    ['c', ok, { dependsOn: ['b'] }],
    ['a', ok],
    ['b', ok, { dependsOn: ['a'] }],
    ['d', ok],
  ]);
  const r = await runQuiet(s);
  assert.deepEqual(s.ran, ['a', 'b', 'c', 'd']);
  assert.equal(r.success, true);
  assert.equal(r.passed, 4);
});

test('a failed dependency skips its dependants (transitively); independent steps still run', async () => {
  const s = new TestSuite([
    ['setup', boom, { retries: 0 }],
    ['needs-setup', ok, { dependsOn: ['setup'] }],
    ['needs-needs-setup', ok, { dependsOn: ['needs-setup'] }],
    ['independent', ok],
  ]);
  const r = await runQuiet(s);
  assert.deepEqual(status(r), { setup: 'FAILED', 'needs-setup': 'SKIPPED', 'needs-needs-setup': 'SKIPPED', independent: 'PASSED' });
  assert.match(r.steps[1].skipReason!, /dependency "setup" FAILED/);
  assert.match(r.steps[2].skipReason!, /dependency "needs-setup" SKIPPED/);
  assert.deepEqual(s.ran, ['setup', 'independent']);
  assert.equal(r.success, false);
});

test('retries a failing step with beforeRetry until it passes, and records every attempt', async () => {
  let calls = 0;
  const restored: number[] = [];
  const s = new TestSuite([
    ['flaky', () => { calls++; if (calls < 3) throw new Error(`fail ${calls}`); },
      { retries: 2, beforeRetry: (ctx) => { restored.push(ctx.attempt); } }],
  ]);
  const r = await runQuiet(s);
  assert.equal(r.steps[0].status, 'PASSED');
  assert.deepEqual(r.steps[0].attempts.map((a) => a.status), ['FAILED', 'FAILED', 'PASSED']);
  assert.deepEqual(restored, [2, 3]);  // state restored before attempts 2 and 3
});

test('exhausted retries fail the step; --retries overrides the step setting', async () => {
  let calls = 0;
  const s = new TestSuite([['always-fails', () => { calls++; throw new Error('nope'); }, { retries: 5 }]]);
  const r = await runQuiet(s, { retries: 1 });
  assert.equal(calls, 2);
  assert.equal(r.steps[0].status, 'FAILED');
  assert.equal(r.steps[0].error, 'nope');
});

test('an attempt that exceeds its timeout fails even if the step ignores the abort signal', async () => {
  const s = new TestSuite([['hangs', () => new Promise<void>(() => {}), { timeoutMs: 50, retries: 0 }]]);
  const t0 = Date.now();
  const r = await runQuiet(s);
  assert.equal(r.steps[0].status, 'FAILED');
  assert.match(r.steps[0].error!, /timed out after 50 ms/);
  assert.ok(Date.now() - t0 < 2_000);
});

test('report-only failures (failsBuild: false) do not fail the suite', async () => {
  const s = new TestSuite([['known-defect', boom, { failsBuild: false, retries: 0 }], ['gate', ok]]);
  const r = await runQuiet(s);
  assert.equal(r.success, true);
  assert.equal(r.failed, 1);
  assert.equal(r.failedReportOnly, 1);
});

test('alwaysRun steps run after failed dependencies; teardown runs in reverse order', async () => {
  const order: string[] = [];
  const s = new TestSuite([
    ['start', (ctx) => { ctx.onTeardown('first', () => { order.push('first'); }); ctx.onTeardown('second', () => { order.push('second'); }); }],
    ['broken', boom, { dependsOn: ['start'], retries: 0 }],
    ['collect-logs', ok, { dependsOn: ['broken'], alwaysRun: true }],
  ]);
  const r = await runQuiet(s);
  assert.deepEqual(status(r), { start: 'PASSED', broken: 'FAILED', 'collect-logs': 'PASSED' });
  assert.deepEqual(order, ['second', 'first']);
});

test('fail-fast skips remaining steps after a build-failing failure, but not alwaysRun ones', async () => {
  const s = new TestSuite([
    ['report-only', boom, { failsBuild: false, retries: 0 }],
    ['gate', boom, { retries: 0 }],
    ['later', ok],
    ['cleanup', ok, { alwaysRun: true }],
  ], { failFast: true });
  const r = await runQuiet(s);
  assert.deepEqual(status(r), { 'report-only': 'FAILED', gate: 'FAILED', later: 'SKIPPED', cleanup: 'PASSED' });
});

test('plan: --only pulls in dependencies, --group filters, dependency-free alwaysRun is always included', () => {
  const s = new TestSuite([
    ['infra', ok, { groups: ['infra'] }],
    ['db', ok, { dependsOn: ['infra'], groups: ['db'] }],
    ['ui', ok, { dependsOn: ['db'], groups: ['ui'] }],
    ['perf', ok, { dependsOn: ['infra'], groups: ['perf'] }],
    ['logs', ok, { alwaysRun: true }],
  ]);
  assert.deepEqual(s.plan({ only: ['ui'] }).map((x) => x.name), ['infra', 'db', 'ui', 'logs']);
  assert.deepEqual(s.plan({ groups: ['perf'] }).map((x) => x.name), ['infra', 'perf', 'logs']);
  assert.throws(() => s.plan({ only: ['nope'] }), /unknown step "nope"/);
});

test('--skip marks the step SKIPPED and its dependants are skipped too', async () => {
  const s = new TestSuite([['a', ok], ['b', ok, { dependsOn: ['a'] }], ['c', ok]]);
  const r = await runQuiet(s, { skip: ['a'] });
  assert.deepEqual(status(r), { a: 'SKIPPED', b: 'SKIPPED', c: 'PASSED' });
  assert.equal(r.success, true);
});

test('invalid graphs are rejected: unknown dependency, cycle, duplicate name', () => {
  assert.throws(() => new TestSuite([['a', ok, { dependsOn: ['ghost'] }]]).plan(), /unknown step "ghost"/);
  assert.throws(() => new TestSuite([['a', ok, { dependsOn: ['b'] }], ['b', ok, { dependsOn: ['a'] }]]).plan(), /cycle/);
  assert.throws(() => new TestSuite([['a', ok], ['a', ok]]).plan(), /duplicate step name/);
});

test('a disabled step required by a selected step is an error, not a silent skip', () => {
  const s = new TestSuite([['install', ok, { enabled: false }], ['build', ok, { dependsOn: ['install'] }]]);
  assert.throws(() => s.plan(), /disabled/);
});

test('writes summary.json and a JUnit report with escaped failure text', async () => {
  const s = new TestSuite([['x<&>', () => { throw new Error('bad "quote" <tag>'); }, { retries: 0 }], ['y', ok, { dependsOn: ['x<&>'] }]]);
  const r = await runQuiet(s);
  const xml = toJUnit(r);
  assert.match(xml, /tests="2" failures="1" skipped="1"/);
  assert.match(xml, /name="x&lt;&amp;&gt;"/);
  assert.match(xml, /bad &quot;quote&quot; &lt;tag&gt;/);
  const dir = (s as unknown as { settings: SuiteSettings }).settings.reportsDir;
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')).failed, 1);
  assert.ok(fs.existsSync(path.join(dir, 'junit.xml')));
});

test('shell: non-zero exit throws CommandError with output; abort kills the process', async () => {
  await assert.rejects(run('echo out; echo err >&2; exit 3', { echo: false }),
    (e: unknown) => e instanceof CommandError && e.result.code === 3 && /err/.test(e.message));
  const ac = new AbortController();
  const t0 = Date.now();
  setTimeout(() => ac.abort(new Error('stop')), 200);
  await assert.rejects(exec('sleep 30', { signal: ac.signal, echo: false }), /stop/);
  assert.ok(Date.now() - t0 < 10_000, 'process was not killed promptly');
});

test('startService writes output straight to its log file and stop() ends the process', async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-svc-')), 'svc.log');
  // The output (ready-42) differs from the command text, so the header line cannot satisfy the wait.
  const svc = startService('demo', 'echo ready-$((40+2)); sleep 30', { logFile: log });
  const t0 = Date.now();
  while (!fs.readFileSync(log, 'utf8').includes('ready-42') && Date.now() - t0 < 10_000) {
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert.match(fs.readFileSync(log, 'utf8'), /\$ echo ready-\$\(\(40\+2\)\); sleep 30\r?\nready-42/);
  await svc.stop();
  assert.notEqual(svc.child.exitCode ?? svc.child.signalCode, null, 'service still running after stop()');
  assert.ok(Date.now() - t0 < 10_000);
  // A retry starts the service again on the same log: the earlier attempt's output must survive.
  const again = startService('demo', 'echo second-$((1+1))', { logFile: log });
  const t1 = Date.now();
  while (!fs.readFileSync(log, 'utf8').includes('second-2') && Date.now() - t1 < 10_000) {
    await new Promise((ok) => setTimeout(ok, 50));
  }
  await again.stop();
  const text = fs.readFileSync(log, 'utf8');
  assert.ok(text.includes('ready-42') && text.includes('second-2'), `log lost output: ${JSON.stringify(text)}`);
});

test('SQL assertion rows: descriptions with commas are still checked; garbage is an error', () => {
  const rows = parseAssertionRows(
    'SQL-01|Holdings: one row per (account, instrument, snapshot) — duplicates removed|2\nSQL-02|Holdings reference existing account and instrument|0\n');
  assert.deepEqual(rows.map((r) => [r.id, r.violations]), [['SQL-01', 2], ['SQL-02', 0]]);
  assert.equal(rows[0].description, 'Holdings: one row per (account, instrument, snapshot) — duplicates removed');
  assert.throws(() => parseAssertionRows('SQL-03|desc|ERROR'), /unparseable/);
  assert.throws(() => parseAssertionRows(''), /no SQL-xx rows/);
});

test('parseDotEnv handles comments, blanks, quotes and "=" inside values', () => {
  assert.deepEqual(parseDotEnv('# c\n\nA=1\nB="two words"\nC=x=y\n  D = \'q\'  \nbad line'),
    { A: '1', B: 'two words', C: 'x=y', D: 'q' });
});
