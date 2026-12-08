/**
 * QA/SDET assessment - UI logic & contract tests.
 * Expected behaviour comes from the SDET brief §10 and the API contract, never from UI output.
 * Tests tagged [DEF-xxx] reproduce open defects and are expected to FAIL until fixed.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { validateGoalForm, type GoalFormData } from '@/components/goals/goal-dialog';
import { relFuture, daysFromToday, pct, inr } from '@/lib/formatters';
import { GET } from '@/app/api/[...path]/route';

const realToday = () => new Date().toISOString().slice(0, 10);
const plusDays = (iso: string, d: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
const form = (o: Partial<GoalFormData> = {}): GoalFormData => ({
  name: 'QA Goal', type: 'EDUCATION', priority: 'HIGH',
  targetAmount: '100000', currentFundedAmount: '1000', targetDate: plusDays(realToday(), 400), ...o,
});

describe('UI-GOAL goal form validation vs brief and API contract', () => {
  it('UI-GOAL-01 valid input passes', () => {
    expect(validateGoalForm(form(), false).isValid).toBe(true);
  });
  it.each([
    ['name 2 chars', { name: 'ab' }], ['name 61 chars', { name: 'x'.repeat(61) }],
    ['target 0', { targetAmount: '0' }], ['target text', { targetAmount: 'abc' }],
    ['funded negative', { currentFundedAmount: '-1' }], ['bad date', { targetDate: '2030/01/01' }],
  ])('UI-GOAL-02.%$ rejects %s', (_n, o) => {
    expect(validateGoalForm(form(o), false).isValid).toBe(false);
  });
  it('UI-GOAL-03 accepts 3 and 60 character names (boundaries)', () => {
    expect(validateGoalForm(form({ name: 'abc' }), false).isValid).toBe(true);
    expect(validateGoalForm(form({ name: 'y'.repeat(60) }), false).isValid).toBe(true);
  });
  it('UI-GOAL-04 [DEF-012] overfunded goal is valid (brief §10; API accepts it with 201)', () => {
    expect(validateGoalForm(form({ targetAmount: '1000', currentFundedAmount: '1500' }), false).isValid).toBe(true);
  });
  it('UI-GOAL-05 [DEF-012] editing a seeded overfunded goal is not blocked when funded is unchanged', () => {
    const r = validateGoalForm(form({ targetAmount: '50000', currentFundedAmount: '60000' }), true, plusDays(realToday(), 400));
    expect(r.errors.currentFundedAmount).toBeUndefined();
  });
  it('UI-GOAL-06 [DEF-013] a date in the past (yesterday, real clock) is rejected - API rejects it with 422', () => {
    expect(validateGoalForm(form({ targetDate: plusDays(realToday(), -1) }), false).isValid).toBe(false);
  });
  it('UI-GOAL-07 today is accepted (boundary, API accepts today)', () => {
    expect(validateGoalForm(form({ targetDate: realToday() }), false).isValid).toBe(true);
  });
  it('UI-GOAL-08 amounts with thousands separators are parsed', () => {
    expect(validateGoalForm(form({ targetAmount: '1,00,000' }), false).isValid).toBe(true);
  });
});

describe('UI-DATE overdue / relative dates use the same "today" as the API', () => {
  it('UI-DATE-01 [DEF-013] daysFromToday(today) is 0 on the real clock', () => {
    expect(daysFromToday(realToday())).toBe(0);
  });
  it('UI-DATE-02 [DEF-013] yesterday is shown as overdue', () => {
    expect(relFuture(plusDays(realToday(), -1)).late).toBe(true);
  });
  it('UI-DATE-03 far-future date is not late', () => {
    expect(relFuture('2045-01-01').late).toBe(false);
  });
});

describe('UI-FMT formatting never shows NaN/Infinity', () => {
  it.each([[null], [undefined], [Number.NaN], [Infinity]])('UI-FMT-01.%$ inr(%s) is a safe placeholder', (v) => {
    expect(inr(v as number | null | undefined)).not.toMatch(/NaN|Infinity/);
  });
  it.each([[null], [Number.NaN]])('UI-FMT-02.%$ pct(%s) is a safe placeholder', (v) => {
    expect(pct(v as number | null)).not.toMatch(/NaN|Infinity/);
  });
  it('UI-FMT-03 INR uses Indian grouping and 2 decimals', () => {
    expect(inr(1234567.891)).toMatch(/12,34,567\.89/);
  });
  it('UI-FMT-04 negative P&L keeps its sign', () => {
    expect(inr(-2221.18)).toMatch(/-|−/);
  });
});

describe('UI-PROXY gateway error contract', () => {
  const orig = global.fetch;
  afterEach(() => { global.fetch = orig; });
  it('UI-PROXY-01 [DEF-014] backend unreachable gives 502 with a user-meaningful message', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
    const req = new NextRequest('http://localhost:3000/api/v1/customers', { headers: { cookie: 'finpilot_token=x' } });
    const res = await GET(req, { params: Promise.resolve({ path: ['v1', 'customers'] }) } as unknown as Parameters<typeof GET>[1]);
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.message).not.toBe('test');
    expect(String(body.message).length).toBeGreaterThan(10);
  });
});
