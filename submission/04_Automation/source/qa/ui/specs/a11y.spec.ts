// FP-07 / brief §6: basic automated accessibility scan (axe-core, WCAG 2.0/2.1 A + AA rules) of the
// core routes. Every scan writes its full violation list to reports/a11y/<id>-<project>.json and
// attaches it to the HTML report.
//
//   UI-A11Y-01..08  one per route: no serious/critical violation of any rule OTHER than the two open
//                   findings below (gate: catches new accessibility regressions while those are open).
//   UI-A11Y-09      [DEF-020] colour contrast (WCAG 1.4.3) passes on all eight routes.
//   UI-A11Y-10      [DEF-021] accessible name contains the visible text (WCAG 2.5.3) on /customers.
//
// axe covers roughly a third of WCAG. Keyboard operation is covered by UI-UX-01; manual checks and
// limits are in the package (evidence/a11y/README.md).
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures/test.ts';
import type { Pages } from '../fixtures/test.ts';
import type { Role } from '../data/users.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BLOCKING = new Set(['serious', 'critical']);
/** Open findings, tracked by UI-A11Y-09/10 and excluded from the per-route gate checks. */
const KNOWN_OPEN: Record<string, string> = { 'color-contrast': 'DEF-020', 'label-content-name-mismatch': 'DEF-021' };

interface Target { id: string; route: string; as: Role | null; ready: (page: Page) => Promise<void> }

const h1 = (text: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible();
};

const TARGETS: Target[] = [
  { id: 'UI-A11Y-01', route: '/login', as: null, ready: async (p) => { await expect(p.getByLabel('Email')).toBeVisible(); } },
  { id: 'UI-A11Y-02', route: '/customers', as: 'viewer', ready: h1('Customers') },
  { id: 'UI-A11Y-03', route: '/customers/C0002', as: 'viewer', ready: h1('Kabir Singh') },
  { id: 'UI-A11Y-04', route: '/customers/C0002/positions', as: 'viewer', ready: h1(/./) },
  { id: 'UI-A11Y-05', route: '/customers/C0002/transactions', as: 'viewer', ready: h1(/./) },
  { id: 'UI-A11Y-06', route: '/customers/C0002/goals', as: 'viewer', ready: h1(/./) },
  { id: 'UI-A11Y-07', route: '/admin/imports', as: 'admin', ready: h1(/./) },
  { id: 'UI-A11Y-08', route: '/admin/data-quality', as: 'admin', ready: h1('Data Quality') },
];

interface Violation { rule: string; impact: string; help: string; nodes: number }

/** Open the route as the given role and run axe; writes the JSON report and returns the violations. */
async function scanRoute(page: Page, signIn: Pages['signIn'], info: TestInfo, t: Target, reportId = t.id): Promise<Violation[]> {
  if (t.as) await signIn(t.as);
  await page.goto(t.route);
  await t.ready(page);
  // Let client-side data fetching finish so the scan sees the rendered data, not a skeleton.
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const violations = result.violations.map((v) => ({
    rule: v.id, impact: String(v.impact), help: v.help, helpUrl: v.helpUrl, wcag: v.tags.filter((x) => x.startsWith('wcag')),
    nodes: v.nodes.length,
    sample: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), detail: (n.any[0] ?? n.all[0] ?? n.none[0])?.message ?? '' })),
  }));
  const report = {
    id: reportId, route: t.route, role: t.as ?? 'signed-out', project: info.project.name,
    url: page.url(), axe: result.testEngine.version, tags: WCAG_TAGS,
    passes: result.passes.length, incomplete: result.incomplete.length, violations,
  };
  const dir = path.resolve(import.meta.dirname, '../../reports/a11y');
  fs.mkdirSync(dir, { recursive: true });
  const name = reportId === t.id ? t.id : `${reportId}-${t.id}`;
  fs.writeFileSync(path.join(dir, `${name}-${info.project.name}.json`), JSON.stringify(report, null, 2));
  await info.attach(`${name}-axe.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  return violations;
}

const describe = (v: Violation) => `${v.impact} ${v.rule} (${v.nodes} nodes): ${v.help}`;

for (const t of TARGETS) {
  test(`${t.id} axe scan of ${t.route} (${t.as ?? 'signed out'}): no new serious or critical WCAG A/AA violations`,
    { tag: ['@a11y'] },
    async ({ page, signIn }, info) => {
      const violations = await scanRoute(page, signIn, info, t);
      for (const v of violations.filter((x) => KNOWN_OPEN[x.rule])) {
        info.annotations.push({ type: 'known-open', description: `${KNOWN_OPEN[v.rule]}: ${describe(v)}` });
      }
      const blocking = violations.filter((v) => BLOCKING.has(v.impact) && !KNOWN_OPEN[v.rule]);
      expect(blocking.map(describe)).toEqual([]);
    });
}

test('UI-A11Y-09 [DEF-020] text colour contrast meets WCAG 1.4.3 (4.5:1) on all eight core routes', { tag: ['@a11y'] },
  async ({ page, signIn, context }, info) => {
    const failing: string[] = [];
    for (const t of TARGETS) {
      await context.clearCookies();
      const v = (await scanRoute(page, signIn, info, t, 'UI-A11Y-09')).find((x) => x.rule === 'color-contrast');
      if (v) failing.push(`${t.route}: ${v.nodes} elements`);
    }
    expect(failing).toEqual([]);
  });

test('UI-A11Y-10 [DEF-021] customer rows: accessible name contains the visible text (WCAG 2.5.3)', { tag: ['@a11y'] },
  async ({ page, signIn }, info) => {
    const v = (await scanRoute(page, signIn, info, TARGETS[1], 'UI-A11Y-10')).find((x) => x.rule === 'label-content-name-mismatch');
    expect(v ? describe(v) : null).toBeNull();
  });
