/**
 * QA/SDET unit tests for goal derivations (fundedPct, isOverdue) with a frozen clock.
 * mapGoal is private; it is exercised directly because it is the unit under test
 * and the DB boundary is irrelevant to it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GoalsService } from './goals.service.js';

const svc = new GoalsService({} as any);
const map = (o: Partial<Record<string, any>>) => (svc as any).mapGoal({
  goalId: 'G1', customerId: 'C1', goalName: 'Test goal', goalType: 'TRAVEL', priority: 'LOW',
  targetAmount: '1000.00', currentFundedAmount: '250.00', targetDate: '2030-01-01',
  createdAt: new Date(), updatedAt: new Date(), ...o,
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-30T10:00:00Z')); });
afterEach(() => vi.useRealTimers());

describe('GoalsService.mapGoal - brief §10 rules (as of 2026-06-30)', () => {
  it.each([
    ['Education fixture: 2026-06-29, 25k/100k', '100000', '25000', '2026-06-29', 25, true],
    ['Retirement fixture: 2035-01-01, 300k/400k', '400000', '300000', '2035-01-01', 75, false],
    ['Emergency fixture: equal date, overfunded 60k/50k', '50000', '60000', '2026-06-30', 120, false],
    ['past date but exactly fully funded', '1000', '1000', '2026-06-29', 100, false],
    ['equal date and underfunded (boundary)', '1000', '10', '2026-06-30', 1, false],
  ])('UNIT-GOAL-01.%$ %s', (_n, t, f, d, pct, overdue) => {
    const g = map({ targetAmount: t, currentFundedAmount: f, targetDate: d });
    expect(g.fundedPct).toBeCloseTo(pct as number, 2);
    expect(g.isOverdue).toBe(overdue);
  });
  it('UNIT-GOAL-02 fundedPct rounds half-up to 2 dp (1/3 -> 33.33, 2/3 -> 66.67)', () => {
    expect(map({ targetAmount: '3', currentFundedAmount: '1' }).fundedPct).toBe(33.33);
    expect(map({ targetAmount: '3', currentFundedAmount: '2' }).fundedPct).toBe(66.67);
  });
  it('UNIT-GOAL-03 zero target never yields NaN/Infinity', () => {
    const g = map({ targetAmount: '0', currentFundedAmount: '10' });
    expect(Number.isFinite(g.fundedPct)).toBe(true);
  });
  it('UNIT-GOAL-04 overdue flips exactly at midnight UTC of the day after target date', () => {
    vi.setSystemTime(new Date('2026-07-01T00:00:00Z'));
    expect(map({ targetDate: '2026-06-30', currentFundedAmount: '10' }).isOverdue).toBe(true);
    vi.setSystemTime(new Date('2026-06-30T23:59:59Z'));
    expect(map({ targetDate: '2026-06-30', currentFundedAmount: '10' }).isOverdue).toBe(false);
  });
  it('UNIT-GOAL-05 amounts are numbers (not strings) in the API model', () => {
    const g = map({});
    expect(typeof g.targetAmount).toBe('number');
    expect(typeof g.currentFundedAmount).toBe('number');
  });
});
