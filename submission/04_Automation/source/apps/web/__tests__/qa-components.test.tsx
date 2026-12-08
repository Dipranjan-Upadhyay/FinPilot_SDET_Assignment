// QA component tests (brief §7 "frontend components"): real FinPilot components rendered to HTML with
// react-dom/server, then inspected. No DOM library is added (the product's devDependencies have
// none, and adding jsdom would change the product's package.json), so these cover what a component
// renders for a given state: loading / empty / error / data, table output, role-dependent controls.
// Only external boundaries are mocked: next/navigation and next/link (framework router) and the
// auth hook (session context). The components and their formatting logic are never mocked.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AllocationBucket, CashFlowMonth, Goal, Transaction } from '@finpilot/shared';

const nav = vi.hoisted(() => ({ pathname: '/customers', replace: vi.fn() }));
const auth = vi.hoisted(() => ({
  value: { user: null as null | { role: 'VIEWER' | 'ADMIN'; name: string; email: string }, isAuthenticated: false, isLoading: false, logout: () => {} },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement('a', { href, ...rest }, children),
}));
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => auth.value }));

import { GoalsPreviewCard } from '@/components/portfolio/goals-preview-card';
import { AssetAllocationCard } from '@/components/portfolio/asset-allocation-card';
import { RecentTransactionsCard } from '@/components/portfolio/recent-transactions-card';
import { CashFlowChart } from '@/components/portfolio/cash-flow-chart';
import { AppShell } from '@/components/layout/app-shell';
import { ProtectedRoute } from '@/components/auth/protected-route';

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
/** Visible text only (tags stripped, whitespace collapsed), to assert on what a user reads. */
const text = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const goal = (o: Partial<Goal>): Goal => ({
  id: 'G1', goalId: 'G1', customerId: 'C0001', name: 'Goal', goalName: 'Goal', type: 'TRAVEL', goalType: 'TRAVEL',
  priority: 'MEDIUM', targetAmount: 1000, currentAmount: 100, currentFundedAmount: 100, fundedPct: 10,
  targetDate: '2030-01-01', isOverdue: false, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...o,
});
const tx = (o: Partial<Transaction>): Transaction => ({
  id: 'T1', transactionId: 'T1', accountId: 'A00002', instrumentId: 'I0014', symbol: 'EQ014', type: 'BUY', transactionType: 'BUY',
  status: 'SETTLED', quantity: 2, price: 100, amount: 200, tradeDate: '2026-08-01', isFuture: false, beforeOpenFlag: false, onClosedFlag: false, ...o,
});

beforeEach(() => {
  nav.pathname = '/customers';
  nav.replace.mockReset();
  auth.value = { user: null, isAuthenticated: false, isLoading: false, logout: () => {} };
});

describe('UI-CMP-01 GoalsPreviewCard: loading, empty and ordered data states', () => {
  it('UI-CMP-01.1 loading renders an accessible status skeleton and no goal rows', () => {
    const out = html(<GoalsPreviewCard customerId="C0001" goals={[goal({ name: 'Hidden', goalName: 'Hidden' })]} isLoading />);
    expect(out).toContain('role="status"');
    expect(out).toContain('aria-label="Loading goals"');
    expect(out).not.toContain('Hidden');
  });
  it('UI-CMP-01.2 empty list renders "No goals yet." and keeps the Manage goals link', () => {
    const out = html(<GoalsPreviewCard customerId="C0007" goals={[]} />);
    expect(text(out)).toContain('No goals yet.');
    expect(out).toContain('href="/customers/C0007/goals"');
  });
  it('UI-CMP-01.3 HIGH priority first; overfunded 120 % shows 120 % but the progressbar is capped at 100', () => {
    const out = html(<GoalsPreviewCard customerId="C0001" goals={[
      goal({ goalId: 'G1', goalName: 'Low one', name: 'Low one', priority: 'LOW', fundedPct: 50 }),
      goal({ goalId: 'G2', goalName: 'High one', name: 'High one', priority: 'HIGH', fundedPct: 120 }),
    ]} />);
    expect(out.indexOf('High one')).toBeLessThan(out.indexOf('Low one'));
    expect(text(out)).toMatch(/High one\s*120\s*%/);
    expect(out).toMatch(/aria-valuenow="100"[^>]*aria-label="High one funded"/);
  });
});

describe('UI-CMP-02 AssetAllocationCard: empty state and table output', () => {
  it('UI-CMP-02.1 no buckets renders the empty state, not an empty table', () => {
    const out = html(<AssetAllocationCard allocation={[]} />);
    expect(text(out)).toContain('No holdings to chart');
    expect(out).not.toContain('<table');
  });
  it('UI-CMP-02.2 one row per asset class with positions, value and weight (brief §10 fixture weights)', () => {
    const buckets: AllocationBucket[] = [
      { assetClass: 'EQUITY', marketValue: 2300, weightPct: 69.6969, positionCount: 2 },
      { assetClass: 'BOND', marketValue: 900, weightPct: 27.2727, positionCount: 1 },
      { assetClass: 'CASH', marketValue: 100, weightPct: 3.0303, positionCount: 1 },
    ] as AllocationBucket[];
    const out = html(<AssetAllocationCard allocation={buckets} />);
    expect(out.match(/<tr/g)?.length).toBe(1 + buckets.length);          // header + one per class
    const t = text(out);
    expect(t).toMatch(/69\.7\s*%/);
    expect(t).toMatch(/27\.3\s*%/);
    expect(t).toMatch(/3\.0\s*%/);
    expect(t).toContain('₹2,300');
  });
});

describe('UI-CMP-03 RecentTransactionsCard: cash-sign convention and states', () => {
  it('UI-CMP-03.1 BUY and FEE are outflows (-), SELL and DIVIDEND inflows (+); non-settled rows carry a status badge', () => {
    const out = html(<RecentTransactionsCard customerId="C0002" totalTransactions={17} transactions={[
      tx({ id: 'b', type: 'BUY', amount: 200 }),
      tx({ id: 's', type: 'SELL', transactionType: 'SELL', amount: 300 }),
      tx({ id: 'd', type: 'DIVIDEND', transactionType: 'DIVIDEND', amount: 50 }),
      tx({ id: 'f', type: 'FEE', transactionType: 'FEE', amount: 75, status: 'PENDING' }),
    ]} />);
    const t = text(out);
    expect(t).toContain('-₹200');
    expect(t).toContain('+₹300');
    expect(t).toContain('+₹50');
    expect(t).toContain('-₹75');
    expect(t).toMatch(/Pending/);
    expect(out).toContain('href="/customers/C0002/transactions"');
    expect(t).toContain('See all 17');
  });
  it('UI-CMP-03.2 no transactions: empty message and no "See all" link', () => {
    const out = html(<RecentTransactionsCard customerId="C0002" totalTransactions={0} transactions={[]} />);
    expect(text(out)).toContain('No transactions recorded for this customer.');
    expect(out).not.toContain('See all');
  });
});

describe('UI-CMP-04 CashFlowChart: table output and empty state', () => {
  it('UI-CMP-04.1 table rows match the months given, with signed net flow', () => {
    const months: CashFlowMonth[] = [
      { month: '2026-05', buyAmount: 0, sellAmount: 25683, netFlow: 25683 },
      { month: '2026-08', buyAmount: 10, sellAmount: 0, netFlow: -10 },
    ];
    const t = text(html(<CashFlowChart months={months} />));
    expect(t).toMatch(/2026-05 ₹0 ₹25,683 \+₹25,683/);
    expect(t).toMatch(/2026-08 ₹10 ₹0 -₹10/);
  });
  it('UI-CMP-04.2 no months renders the empty message', () => {
    expect(text(html(<CashFlowChart months={[]} />))).toContain('No settled buys or sells in the last 12 months.');
  });
  it('UI-CMP-04.3 [DEF-008] a month whose net flow is null (NaN in the DB) is shown as unknown, not as ₹0', () => {
    // The API turns a NaN aggregate into null (INV-2). inr0(null) already renders "-", but the Net
    // column computes Math.abs(null) = 0 and shows "₹0": a plausible but wrong number.
    const months = [{ month: '2026-08', buyAmount: null, sellAmount: 200, netFlow: null }] as unknown as CashFlowMonth[];
    const row = text(html(<CashFlowChart months={months} />)).match(/2026-08 .*?(?=$)/)?.[0] ?? '';
    expect(row).not.toMatch(/₹0\b/);
  });
});

describe('UI-CMP-05 AppShell: role-dependent navigation', () => {
  it('UI-CMP-05.1 VIEWER sees no admin links', () => {
    auth.value = { ...auth.value, user: { role: 'VIEWER', name: 'Viewer', email: 'viewer@finpilot.test' }, isAuthenticated: true };
    const out = html(<AppShell><p>child</p></AppShell>);
    expect(out).toContain('child');
    expect(out).not.toContain('href="/admin/imports"');
    expect(out).not.toContain('href="/admin/data-quality"');
  });
  it('UI-CMP-05.2 ADMIN sees Data import and Data quality links', () => {
    auth.value = { ...auth.value, user: { role: 'ADMIN', name: 'Admin', email: 'admin@finpilot.test' }, isAuthenticated: true };
    const out = html(<AppShell><p>child</p></AppShell>);
    expect(out).toContain('href="/admin/imports"');
    expect(out).toContain('href="/admin/data-quality"');
  });
  it('UI-CMP-05.3 the current customer section links to that customer and marks the active page', () => {
    auth.value = { ...auth.value, user: { role: 'VIEWER', name: 'Viewer', email: 'viewer@finpilot.test' }, isAuthenticated: true };
    nav.pathname = '/customers/C0020/goals';
    const out = html(<AppShell customerContext={{ id: 'C0020', name: 'Vivaan Gupta' }}><p>x</p></AppShell>);
    expect(out).toContain('href="/customers/C0020/transactions"');
    expect(out).toMatch(/href="\/customers\/C0020\/goals"[^>]*aria-current="page"/);
  });
});

describe('UI-CMP-06 ProtectedRoute: auth-state gating', () => {
  it('UI-CMP-06.1 while the session is loading, children are not rendered', () => {
    auth.value = { ...auth.value, isLoading: true };
    const out = html(<ProtectedRoute><p>secret data</p></ProtectedRoute>);
    expect(text(out)).toContain('Authenticating...');
    expect(out).not.toContain('secret data');
  });
  it('UI-CMP-06.2 signed out: renders nothing (no stale data)', () => {
    expect(html(<ProtectedRoute><p>secret data</p></ProtectedRoute>)).toBe('');
  });
  it('UI-CMP-06.3 VIEWER on an ADMIN-only route renders nothing; ADMIN renders the children', () => {
    auth.value = { ...auth.value, user: { role: 'VIEWER', name: 'V', email: 'v@x' }, isAuthenticated: true };
    expect(html(<ProtectedRoute requiredRole="ADMIN"><p>admin data</p></ProtectedRoute>)).toBe('');
    auth.value = { ...auth.value, user: { role: 'ADMIN', name: 'A', email: 'a@x' }, isAuthenticated: true };
    expect(html(<ProtectedRoute requiredRole="ADMIN"><p>admin data</p></ProtectedRoute>)).toContain('admin data');
  });
});
