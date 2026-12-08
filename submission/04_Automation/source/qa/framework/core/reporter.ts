// Machine-readable suite reports: summary.json and junit.xml (one <testcase> per step).
import fs from 'node:fs';
import path from 'node:path';
import type { SuiteResult } from './types.ts';

const xml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
    // strip ANSI colour codes and characters that are illegal in XML 1.0
    .replace(/\u001b\[[0-9;]*m/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function toJUnit(r: SuiteResult): string {
  const cases = r.steps.map((s) => {
    const attrs = `name="${xml(s.name)}" classname="${xml(r.suite)}" time="${(s.durationMs / 1000).toFixed(3)}"`;
    const props = `<properties><property name="attempts" value="${s.attempts.length}"/>` +
      `<property name="groups" value="${xml(s.groups.join(','))}"/>` +
      `<property name="failsBuild" value="${s.failsBuild}"/></properties>`;
    if (s.status === 'PASSED') return `    <testcase ${attrs}>${props}</testcase>`;
    if (s.status === 'SKIPPED') return `    <testcase ${attrs}>${props}<skipped message="${xml(s.skipReason ?? '')}"/></testcase>`;
    const history = s.attempts.map((a) => `attempt ${a.attempt}: ${a.status} (${a.durationMs} ms)${a.error ? `\n${a.error}` : ''}`).join('\n\n');
    return `    <testcase ${attrs}>${props}<failure message="${xml((s.error ?? '').split('\n')[0])}">${xml(history)}</failure></testcase>`;
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<testsuites name="${xml(r.suite)}" tests="${r.steps.length}" failures="${r.failed}" skipped="${r.skipped}" time="${(r.durationMs / 1000).toFixed(3)}">\n` +
    `  <testsuite name="${xml(r.suite)}" tests="${r.steps.length}" failures="${r.failed}" skipped="${r.skipped}" ` +
    `timestamp="${r.startedAt}" time="${(r.durationMs / 1000).toFixed(3)}">\n${cases.join('\n')}\n  </testsuite>\n</testsuites>\n`;
}

export function writeReports(r: SuiteResult, dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(r, null, 2));
  fs.writeFileSync(path.join(dir, 'junit.xml'), toJUnit(r));
}
