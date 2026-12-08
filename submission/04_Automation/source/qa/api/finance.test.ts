import { describe, it, expect, beforeAll } from 'vitest';
import { call, login } from '../lib/http';
import { oracleCustomers, oracleFixture, serverToday } from '../lib/oracle';
import { logStep } from '../lib/log';

// Expected values come ONLY from the independent CSV oracle (qa/oracle/oracle.py).
const INR = 0.01;   // brief: INR 0.01
const PP = 0.01;    // brief: 0.01 percentage points
let t: string;
let O: Record<string, any>;
const portfolios: Record<string, any> = {};
const goals: Record<string, any[]> = {};

beforeAll(async () => {
  logStep('Finance (oracle vs API): suite starting, pulling portfolio + goals for every seeded customer');
  t = await login('viewer');
  O = oracleCustomers(serverToday());           // API derives "today" from server clock
  const ids = Object.keys(O);
  for (const [i, c] of ids.entries()) {
    portfolios[c] = (await call(`/customers/${c}/portfolio`, { token: t })).body;
    goals[c] = (await call(`/customers/${c}/goals`, { token: t })).body;
    if ((i + 1) % 30 === 0 || i + 1 === ids.length) logStep(`fetched ${i + 1}/${ids.length} customers`);
  }
  logStep('Finance: setup done, oracle and API responses cached for comparison');
});

const off = (exp: string, act: number | null) => (act === null ? Infinity : Math.abs(Number(exp) - act));
const worst = (pick: (c: string) => [string, number | null]) =>
  Object.keys(O).map((c) => ({ c, d: off(...pick(c)) })).filter((x) => x.d > INR + 1e-9);

describe('Standalone fixture (brief §10, as of 2026-06-30)', () => {
  const f = oracleFixture();
  it('FIN-FX-01 AUM 3300, cost 3100, P&L 200 (6.4516%)', () => {
    expect(f.portfolio.total_mv).toBe('3300');
    expect(f.portfolio.total_cost).toBe('3100');
    expect(Number(f.portfolio.total_pnl_pct)).toBeCloseTo(6.4516, 4);
  });
  it('FIN-FX-02 allocation Equity 69.70 / Debt 27.27 / Cash 3.03 and sums to 100', () => {
    const a = f.portfolio.allocation_pct;
    expect(Number(a.Equity)).toBeCloseTo(69.697, 3);
    expect(Number(a.Debt)).toBeCloseTo(27.273, 3);
    expect(Number(a.Cash)).toBeCloseTo(3.030, 3);
    expect(Object.values<string>(a).reduce((s, v) => s + Number(v), 0)).toBeCloseTo(100, 9);
  });
  it('FIN-FX-03 goals 25% overdue / 75% / 120% equal-date not overdue; aggregate 70% (ratio of sums)', () => {
    expect(f.goals.Education).toMatchObject({ funded_pct: '25.00', overdue: true });
    expect(f.goals.Retirement.overdue).toBe(false);
    expect(f.goals.Emergency).toMatchObject({ funded_pct: '120.0', overdue: false });
    expect(Number(f.goal_aggregate_ratio_of_sums_pct)).toBe(70);
  });
  it('FIN-FX-04 edge: zero AUM gives no NaN/Infinity; duplicates counted once; invalid targets rejected', () => {
    expect(f.edge.zero_aum_allocation.total_pnl_pct).toBe('0');
    expect(f.edge.duplicate_position_counted_once).toBe('3300');
    expect(f.edge.invalid_target_zero.valid).toBe(false);
    expect(f.edge.overdue_equal_date_unfunded.overdue).toBe(false);
    expect(f.edge.overdue_day_before_fully_funded.overdue).toBe(false);
  });
});

describe('Seeded customers: oracle vs API (all 120)', () => {
  it('FIN-API-01 [DEF-001] customer totalAum within INR 0.01 of unrounded oracle', () => {
    expect(worst((c) => [O[c].portfolio.total_mv, portfolios[c].totalAum])).toEqual([]);
  });
  it('FIN-API-02 [DEF-001] customer totalCostBasis within INR 0.01', () => {
    expect(worst((c) => [O[c].portfolio.total_cost, portfolios[c].totalCostBasis])).toEqual([]);
  });
  it('FIN-API-03 [DEF-001] customer totalUnrealisedPnl within INR 0.01', () => {
    expect(worst((c) => [O[c].portfolio.total_pnl, portfolios[c].totalUnrealisedPnl])).toEqual([]);
  });
  it('FIN-API-04 [INT] every position: marketValue = qty x price, P&L = MV - cost (INR 0.01)', () => {
    const bad: string[] = [];
    for (const p of Object.values<any>(portfolios))
      for (const a of p.accounts ?? [])
        for (const x of a.positions) {
          if (Math.abs(x.quantity * x.currentPrice - x.marketValue) > INR) bad.push(`${a.accountId}/${x.instrumentId} MV`);
          if (Math.abs(x.marketValue - x.costBasis - x.unrealisedPnl) > INR + 1e-9) bad.push(`${a.accountId}/${x.instrumentId} PnL`);
        }
    expect(bad).toEqual([]);
  });
  it('FIN-API-05 allocation weights sum to 100 ± 0.05 pp for every nonzero portfolio', () => {
    const bad = Object.entries<any>(portfolios)
      .filter(([, p]) => p.totalAum > 0)
      .map(([c, p]) => [c, p.allocation.reduce((s: number, a: any) => s + a.weightPct, 0)])
      .filter(([, s]) => Math.abs((s as number) - 100) > 0.05);
    expect(bad).toEqual([]);
  });
  it('FIN-API-06 [INT] allocation class weights match oracle within 0.01 pp', () => {
    const bad: string[] = [];
    for (const [c, p] of Object.entries<any>(portfolios))
      for (const a of p.allocation)
        if (Math.abs(Number(O[c].portfolio.allocation_pct[a.assetClass]) - a.weightPct) > PP + 0.005) bad.push(`${c}/${a.assetClass}`);
    expect(bad).toEqual([]);
  });
  it('FIN-API-07 zero-AUM customers: no NaN/Infinity anywhere, AUM = 0', () => {
    const zero = Object.keys(O).filter((c) => Number(O[c].portfolio.total_mv) === 0);
    expect(zero.length).toBeGreaterThan(0);
    for (const c of zero) {
      expect(portfolios[c].totalAum).toBe(0);
      expect(JSON.stringify(portfolios[c])).not.toMatch(/NaN|Infinity/);
    }
  });
  it('FIN-API-08 goal fundedPct = funded/target*100 within 0.01 pp for all goals', () => {
    const bad: string[] = [];
    for (const c of Object.keys(O))
      for (const [gid, e] of Object.entries<any>(O[c].goals)) {
        const g = goals[c].find((x: any) => x.goalId === gid);
        if (!g || Math.abs(Number(e.funded_pct) - g.fundedPct) > PP + 0.005) bad.push(gid);
      }
    expect(bad).toEqual([]);
  });
  it('FIN-API-09 goal isOverdue matches oracle rule at server as-of date', () => {
    const bad: string[] = [];
    for (const c of Object.keys(O))
      for (const [gid, e] of Object.entries<any>(O[c].goals)) {
        const g = goals[c].find((x: any) => x.goalId === gid);
        if (g && g.isOverdue !== e.overdue) bad.push(gid);
      }
    expect(bad).toEqual([]);
  });
});

describe('Cash flow (settled BUY/SELL, future excluded)', () => {
  // Requirement: "last 12 months". Data snapshot is 2026-09-18 -> window 2025-10..2026-09.
  const months = (anchor: string) => {
    const [y, m] = anchor.split('-').map(Number);
    return new Set(Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(y, m - 1 - i, 1)); return d.toISOString().slice(0, 7);
    }));
  };
  const sample = ['C0001', 'C0002', 'C0020', 'C0047', 'C0089'];

  it('FIN-CF-01 monthly buy/sell match oracle inside the window the API applies (wall clock)', () => {
    const win = months(serverToday().slice(0, 7));
    const bad: string[] = [];
    for (const c of sample) {
      const api = new Map(portfolios[c].monthlyCashFlow.map((m: any) => [m.month, m]));
      for (const [mon, e] of Object.entries<any>(O[c].cashflow)) {
        if (!win.has(mon)) continue;
        const a: any = api.get(mon);
        if (!a || Math.abs(a.buyAmount - Number(e.buy)) > INR || Math.abs(a.sellAmount - Number(e.sell)) > INR) bad.push(`${c}/${mon}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('FIN-CF-02 [DEF-006] window is the 12 months up to the data snapshot (2025-10..2026-09), not wall clock', () => {
    const win = months('2026-09');
    const missing: string[] = [];
    for (const c of sample) {
      const api = new Set(portfolios[c].monthlyCashFlow.map((m: any) => m.month));
      for (const mon of Object.keys(O[c].cashflow)) if (win.has(mon) && !api.has(mon)) missing.push(`${c}/${mon}`);
    }
    expect(missing).toEqual([]);
  });
  it('FIN-CF-03 no month in the API response lies after the data snapshot month', () => {
    for (const c of sample) for (const m of portfolios[c].monthlyCashFlow) expect(m.month <= '2026-09').toBe(true);
  });
});
