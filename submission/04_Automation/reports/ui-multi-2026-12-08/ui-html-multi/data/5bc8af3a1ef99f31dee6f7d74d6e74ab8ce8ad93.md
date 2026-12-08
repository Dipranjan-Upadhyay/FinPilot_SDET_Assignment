# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: a11y.spec.ts >> UI-A11Y-09 [DEF-020] text colour contrast meets WCAG 1.4.3 (4.5:1) on all eight core routes
- Location: ui\specs\a11y.spec.ts:85:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  -  1
+ Received  + 10

- Array []
+ Array [
+   "/login: 3 elements",
+   "/customers: 23 elements",
+   "/customers/C0002: 9 elements",
+   "/customers/C0002/positions: 17 elements",
+   "/customers/C0002/transactions: 18 elements",
+   "/customers/C0002/goals: 1 elements",
+   "/admin/imports: 7 elements",
+   "/admin/data-quality: 7 elements",
+ ]
```

# Page snapshot

```yaml
- generic [active] [ref=f14e1]:
  - generic [ref=f14e2]:
    - complementary [ref=f14e3]:
      - link "FinPilot" [ref=f14e4] [cursor=pointer]:
        - /url: /customers
      - generic [ref=f14e9]: Workspace
      - link "Customers" [ref=f14e10] [cursor=pointer]:
        - /url: /customers
      - generic [ref=f14e17]: Operations
      - link "Import CSV" [ref=f14e18] [cursor=pointer]:
        - /url: /admin/imports
      - link "Data Quality" [ref=f14e23] [cursor=pointer]:
        - /url: /admin/data-quality
      - generic [ref=f14e28]:
        - generic [ref=f14e29]:
          - generic [ref=f14e30]:
            - text: Demo Admin
            - generic [ref=f14e31]: admin@finpilot.test
          - generic [ref=f14e32]: ADMIN
        - generic [ref=f14e33]:
          - generic [ref=f14e34]: API healthy
          - button "Sign out" [ref=f14e37] [cursor=pointer]
    - main [ref=f14e43]:
      - generic [ref=f14e44]:
        - generic [ref=f14e45]:
          - heading "Data Quality" [level=1] [ref=f14e46]
          - paragraph [ref=f14e47]: Anomaly metrics, validation rules, and system reconciliation status across all customer holdings and transactions.
        - button "Refresh status" [ref=f14e48] [cursor=pointer]
      - generic [ref=f14e54]:
        - generic [ref=f14e55]:
          - generic [ref=f14e56]:
            - generic [ref=f14e57]: 1,186
            - text: total anomalies
          - generic [ref=f14e58]:
            - generic [ref=f14e59]: "1"
            - text: future dated
          - generic [ref=f14e60]:
            - generic [ref=f14e61]: 1,183
            - text: out-of-bounds dates
          - generic [ref=f14e62]:
            - generic [ref=f14e63]: "2"
            - text: quarantined / duplicate
        - region [ref=f14e64]:
          - generic [ref=f14e66]:
            - heading "Data quality exceptions" [level=2] [ref=f14e67]
            - paragraph [ref=f14e68]: Checked live against the current ledger. Raw source data files are never overwritten.
          - table [ref=f14e70]:
            - rowgroup [ref=f14e71]:
              - row [ref=f14e72]:
                - columnheader "Check" [ref=f14e73]
                - columnheader "Rows" [ref=f14e74]
                - columnheader "How it is handled" [ref=f14e75]
            - rowgroup [ref=f14e76]:
              - row [ref=f14e77]:
                - cell "Future-dated transactions Transactions with trade dates after snapshot reference date." [ref=f14e78]:
                  - text: Future-dated transactions
                  - generic [ref=f14e79]: Transactions with trade dates after snapshot reference date.
                - cell "1" [ref=f14e80]
                - cell "Preserved in main transactions ledger with is_future=true; excluded from trailing 12-month net cash flow aggregation." [ref=f14e82]
              - row [ref=f14e83]:
                - cell "Transactions before account opened_at Transactions executed prior to the associated account opened_at date." [ref=f14e84]:
                  - text: Transactions before account opened_at
                  - generic [ref=f14e85]: Transactions executed prior to the associated account opened_at date.
                - cell "1,069" [ref=f14e86]
                - cell "Flagged with before_open_flag=true for operations inspection; retained in portfolio calculations." [ref=f14e88]
              - row [ref=f14e89]:
                - cell "Transactions on closed accounts Transactions executed against accounts currently marked as CLOSED." [ref=f14e90]:
                  - text: Transactions on closed accounts
                  - generic [ref=f14e91]: Transactions executed against accounts currently marked as CLOSED.
                - cell "114" [ref=f14e92]
                - cell "Flagged with on_closed_flag=true for compliance auditing; retained for historical ledger integrity." [ref=f14e94]
              - row [ref=f14e95]:
                - cell "Duplicate transaction IDs Transaction rows sharing duplicate transaction identifiers." [ref=f14e96]:
                  - text: Duplicate transaction IDs
                  - generic [ref=f14e97]: Transaction rows sharing duplicate transaction identifiers.
                - cell "1" [ref=f14e98]
                - cell "First occurrence accepted; subsequent duplicates rejected and quarantined in import_rows audit table." [ref=f14e100]
              - row [ref=f14e101]:
                - cell "Invalid account or instrument foreign keys Transactions referencing non-existent instruments or accounts." [ref=f14e102]:
                  - text: Invalid account or instrument foreign keys
                  - generic [ref=f14e103]: Transactions referencing non-existent instruments or accounts.
                - cell "1" [ref=f14e104]
                - cell "Rejected prior to database insertion; quarantined in import_rows with INVALID_INSTRUMENT_FK or INVALID_ACCOUNT_FK." [ref=f14e106]
        - generic [ref=f14e107]:
          - region [ref=f14e108]:
            - heading "Reconciliation Architecture" [level=2] [ref=f14e114]
            - generic [ref=f14e115]:
              - paragraph [ref=f14e116]: FinPilot maintains an immutable ledger. Raw source data files and historical records are never silently altered or deleted.
              - paragraph [ref=f14e117]:
                - text: When anomalous rows are encountered during CSV ingestion, they are either isolated into the
                - code [ref=f14e118]: import_rows
                - text: audit quarantine table or flagged directly in the transaction row (such as
                - code [ref=f14e119]: is_future=true
                - text: or
                - code [ref=f14e120]: before_open_flag=true
                - text: ).
              - paragraph [ref=f14e121]: Calculated portfolio valuations and cash flow aggregates dynamically respect these flags to safeguard reporting integrity.
          - region [ref=f14e122]:
            - heading "Audit Verification Status" [level=2] [ref=f14e128]
            - generic [ref=f14e129]:
              - generic [ref=f14e130]:
                - generic [ref=f14e131]: Engine status
                - generic [ref=f14e132]: Operational
              - generic [ref=f14e133]:
                - generic [ref=f14e134]: Last generated
                - generic [ref=f14e135]: 8 Dec 2026
              - generic [ref=f14e136]:
                - generic [ref=f14e137]: Holdings deduping
                - generic [ref=f14e138]: Collapsed on unique key
              - generic [ref=f14e139]:
                - generic [ref=f14e140]: Zero-balance cashflows
                - generic [ref=f14e141]: Excluded from active IRR
  - region "Notifications alt+T"
  - generic [ref=f14e146] [cursor=pointer]:
    - button "Open Next.js Dev Tools" [ref=f14e147]
    - generic [ref=f14e151]:
      - button "Open issues overlay" [ref=f14e152]:
        - generic [ref=f14e153]:
          - generic [aria-hidden] [ref=f14e154]: "0"
          - generic [ref=f14e155]: "1"
        - generic [ref=f14e156]: Insight
      - button "Collapse issues badge" [ref=f14e157]
  - alert [ref=f14e160]
```

# Test source

```ts
  1   | // FP-07 / brief §6: basic automated accessibility scan (axe-core, WCAG 2.0/2.1 A + AA rules) of the
  2   | // core routes. Every scan writes its full violation list to reports/a11y/<id>-<project>.json and
  3   | // attaches it to the HTML report.
  4   | //
  5   | //   UI-A11Y-01..08  one per route: no serious/critical violation of any rule OTHER than the two open
  6   | //                   findings below (gate: catches new accessibility regressions while those are open).
  7   | //   UI-A11Y-09      [DEF-020] colour contrast (WCAG 1.4.3) passes on all eight routes.
  8   | //   UI-A11Y-10      [DEF-021] accessible name contains the visible text (WCAG 2.5.3) on /customers.
  9   | //
  10  | // axe covers roughly a third of WCAG. Keyboard operation is covered by UI-UX-01; manual checks and
  11  | // limits are in the package (evidence/a11y/README.md).
  12  | import fs from 'node:fs';
  13  | import path from 'node:path';
  14  | import AxeBuilder from '@axe-core/playwright';
  15  | import type { Page, TestInfo } from '@playwright/test';
  16  | import { test, expect } from '../fixtures/test.ts';
  17  | import type { Pages } from '../fixtures/test.ts';
  18  | import type { Role } from '../data/users.ts';
  19  | 
  20  | const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
  21  | const BLOCKING = new Set(['serious', 'critical']);
  22  | /** Open findings, tracked by UI-A11Y-09/10 and excluded from the per-route gate checks. */
  23  | const KNOWN_OPEN: Record<string, string> = { 'color-contrast': 'DEF-020', 'label-content-name-mismatch': 'DEF-021' };
  24  | 
  25  | interface Target { id: string; route: string; as: Role | null; ready: (page: Page) => Promise<void> }
  26  | 
  27  | const h1 = (text: string | RegExp) => async (page: Page) => {
  28  |   await expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible();
  29  | };
  30  | 
  31  | const TARGETS: Target[] = [
  32  |   { id: 'UI-A11Y-01', route: '/login', as: null, ready: async (p) => { await expect(p.getByLabel('Email')).toBeVisible(); } },
  33  |   { id: 'UI-A11Y-02', route: '/customers', as: 'viewer', ready: h1('Customers') },
  34  |   { id: 'UI-A11Y-03', route: '/customers/C0002', as: 'viewer', ready: h1('Kabir Singh') },
  35  |   { id: 'UI-A11Y-04', route: '/customers/C0002/positions', as: 'viewer', ready: h1(/./) },
  36  |   { id: 'UI-A11Y-05', route: '/customers/C0002/transactions', as: 'viewer', ready: h1(/./) },
  37  |   { id: 'UI-A11Y-06', route: '/customers/C0002/goals', as: 'viewer', ready: h1(/./) },
  38  |   { id: 'UI-A11Y-07', route: '/admin/imports', as: 'admin', ready: h1(/./) },
  39  |   { id: 'UI-A11Y-08', route: '/admin/data-quality', as: 'admin', ready: h1('Data Quality') },
  40  | ];
  41  | 
  42  | interface Violation { rule: string; impact: string; help: string; nodes: number }
  43  | 
  44  | /** Open the route as the given role and run axe; writes the JSON report and returns the violations. */
  45  | async function scanRoute(page: Page, signIn: Pages['signIn'], info: TestInfo, t: Target, reportId = t.id): Promise<Violation[]> {
  46  |   if (t.as) await signIn(t.as);
  47  |   await page.goto(t.route);
  48  |   await t.ready(page);
  49  |   // Let client-side data fetching finish so the scan sees the rendered data, not a skeleton.
  50  |   await page.waitForLoadState('networkidle');
  51  |   const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  52  |   const violations = result.violations.map((v) => ({
  53  |     rule: v.id, impact: String(v.impact), help: v.help, helpUrl: v.helpUrl, wcag: v.tags.filter((x) => x.startsWith('wcag')),
  54  |     nodes: v.nodes.length,
  55  |     sample: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), detail: (n.any[0] ?? n.all[0] ?? n.none[0])?.message ?? '' })),
  56  |   }));
  57  |   const report = {
  58  |     id: reportId, route: t.route, role: t.as ?? 'signed-out', project: info.project.name,
  59  |     url: page.url(), axe: result.testEngine.version, tags: WCAG_TAGS,
  60  |     passes: result.passes.length, incomplete: result.incomplete.length, violations,
  61  |   };
  62  |   const dir = path.resolve(import.meta.dirname, '../../reports/a11y');
  63  |   fs.mkdirSync(dir, { recursive: true });
  64  |   const name = reportId === t.id ? t.id : `${reportId}-${t.id}`;
  65  |   fs.writeFileSync(path.join(dir, `${name}-${info.project.name}.json`), JSON.stringify(report, null, 2));
  66  |   await info.attach(`${name}-axe.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  67  |   return violations;
  68  | }
  69  | 
  70  | const describe = (v: Violation) => `${v.impact} ${v.rule} (${v.nodes} nodes): ${v.help}`;
  71  | 
  72  | for (const t of TARGETS) {
  73  |   test(`${t.id} axe scan of ${t.route} (${t.as ?? 'signed out'}): no new serious or critical WCAG A/AA violations`,
  74  |     { tag: ['@a11y'] },
  75  |     async ({ page, signIn }, info) => {
  76  |       const violations = await scanRoute(page, signIn, info, t);
  77  |       for (const v of violations.filter((x) => KNOWN_OPEN[x.rule])) {
  78  |         info.annotations.push({ type: 'known-open', description: `${KNOWN_OPEN[v.rule]}: ${describe(v)}` });
  79  |       }
  80  |       const blocking = violations.filter((v) => BLOCKING.has(v.impact) && !KNOWN_OPEN[v.rule]);
  81  |       expect(blocking.map(describe)).toEqual([]);
  82  |     });
  83  | }
  84  | 
  85  | test('UI-A11Y-09 [DEF-020] text colour contrast meets WCAG 1.4.3 (4.5:1) on all eight core routes', { tag: ['@a11y'] },
  86  |   async ({ page, signIn, context }, info) => {
  87  |     const failing: string[] = [];
  88  |     for (const t of TARGETS) {
  89  |       await context.clearCookies();
  90  |       const v = (await scanRoute(page, signIn, info, t, 'UI-A11Y-09')).find((x) => x.rule === 'color-contrast');
  91  |       if (v) failing.push(`${t.route}: ${v.nodes} elements`);
  92  |     }
> 93  |     expect(failing).toEqual([]);
      |                     ^ Error: expect(received).toEqual(expected) // deep equality
  94  |   });
  95  | 
  96  | test('UI-A11Y-10 [DEF-021] customer rows: accessible name contains the visible text (WCAG 2.5.3)', { tag: ['@a11y'] },
  97  |   async ({ page, signIn }, info) => {
  98  |     const v = (await scanRoute(page, signIn, info, TARGETS[1], 'UI-A11Y-10')).find((x) => x.rule === 'label-content-name-mismatch');
  99  |     expect(v ? describe(v) : null).toBeNull();
  100 |   });
  101 | 
```