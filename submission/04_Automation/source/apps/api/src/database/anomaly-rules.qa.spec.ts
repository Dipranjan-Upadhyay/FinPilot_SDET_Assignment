/**
 * QA/SDET unit tests for reconcileTransactionRow (import validator).
 * Deterministic: explicit referenceDate, fresh Sets per test, no DB.
 * [DEF-xxx] tests reproduce open defects and fail until fixed.
 */
import { describe, it, expect } from 'vitest';
import { reconcileTransactionRow } from './anomaly-rules.js';

const REF = '2026-09-18';
const instruments = () => new Set(['I0001', 'I0014']);
const acct = (o: Partial<{ opened_at: string; status: string }> = {}) => ({ opened_at: '2025-01-01', status: 'ACTIVE', ...o });
const raw = (o: Record<string, string> = {}) => ({
  transaction_id: 'TX1', account_id: 'A00002', instrument_id: 'I0014', transaction_type: 'BUY',
  trade_date: '2026-08-01', quantity: '2', price: '100', amount: '200', status: 'SETTLED', ...o,
});
const run = (r = raw(), seen = new Set<string>(), a: any = acct()) =>
  reconcileTransactionRow(r as any, seen, instruments(), a, REF);

describe('reconcileTransactionRow - accepted paths', () => {
  it('UNIT-IMP-01 valid row is imported with all flags false', () => {
    const r = run();
    expect(r).toMatchObject({ accepted: true, outcome: 'imported' });
    expect(r.transaction).toMatchObject({ amount: '200.00', isFuture: false, beforeOpenFlag: false, onClosedFlag: false });
  });
  it.each([
    ['trade date = reference date (boundary) is NOT future', REF, false],
    ['trade date = reference + 1 day IS future', '2026-09-19', true],
  ])('UNIT-IMP-02.%$ %s', (_n, d, fut) => {
    const r = run(raw({ trade_date: d as string }));
    expect(r.transaction?.isFuture).toBe(fut);
    expect(r.outcome).toBe(fut ? 'future_dated' : 'imported');
  });
  it.each([
    ['trade one day before open', '2024-12-31', true],
    ['trade on open date (boundary)', '2025-01-01', false],
  ])('UNIT-IMP-03.%$ %s -> beforeOpenFlag=%s', (_n, d, flag) => {
    expect(run(raw({ trade_date: d as string })).transaction?.beforeOpenFlag).toBe(flag);
  });
  it('UNIT-IMP-04 trade on CLOSED account is accepted but flagged', () => {
    expect(run(raw(), new Set(), acct({ status: 'CLOSED' })).transaction?.onClosedFlag).toBe(true);
  });
  it('UNIT-IMP-05 negative FEE is normalised to absolute value with 2 decimals', () => {
    expect(run(raw({ transaction_type: 'FEE', amount: '-75' })).transaction?.amount).toBe('75.00');
  });
  it('UNIT-IMP-06 DIVIDEND/FEE without instrument is allowed (null instrument)', () => {
    const r = run(raw({ transaction_type: 'DIVIDEND', instrument_id: '' }));
    expect(r.accepted).toBe(true);
    expect(r.transaction?.instrumentId).toBeNull();
  });
  it('UNIT-IMP-07 instrument id is trimmed before FK check', () => {
    expect(run(raw({ instrument_id: ' I0014 ' })).accepted).toBe(true);
  });
});

describe('reconcileTransactionRow - rejections', () => {
  it('UNIT-IMP-08 second occurrence of an id in the same file is a duplicate (seen-set is updated)', () => {
    const seen = new Set<string>();
    expect(run(raw(), seen).accepted).toBe(true);
    expect(run(raw(), seen)).toMatchObject({ accepted: false, outcome: 'duplicate', errorCode: 'DUPLICATE_TRANSACTION_ID' });
  });
  it('UNIT-IMP-09 rejected rows do not poison the seen-set (a later valid row with same id is accepted)', () => {
    const seen = new Set<string>();
    run(raw({ instrument_id: 'I9999' }), seen);
    expect(run(raw(), seen).accepted).toBe(true);
  });
  it('UNIT-IMP-10 unknown instrument -> INVALID_INSTRUMENT_FK', () => {
    expect(run(raw({ instrument_id: 'I9999' })).errorCode).toBe('INVALID_INSTRUMENT_FK');
  });
  it('UNIT-IMP-11 unknown account -> INVALID_ACCOUNT_FK', () => {
    expect(run(raw(), new Set(), null).errorCode).toBe('INVALID_ACCOUNT_FK');
  });
  it.each([
    ['non-numeric amount (DEF-008)', { amount: 'abc' }],
    ['negative quantity (DEF-003)', { quantity: '-5' }],
    ['negative price (DEF-003)', { price: '-1' }],
    ['unknown transaction_type (DEF-003)', { transaction_type: 'GIFT' }],
    ['unknown status (DEF-003)', { status: 'DONE' }],
    ['impossible calendar date (DEF-003)', { trade_date: '2026-02-30' }],
    ['non-ISO date (DEF-003)', { trade_date: '01/08/2026' }],
    ['empty transaction id (DEF-003)', { transaction_id: '' }],
  ])('UNIT-IMP-12.%$ [DEF] %s is rejected with an error code', (_n, o) => {
    const r = run(raw(o as Record<string, string>));
    expect(r.accepted).toBe(false);
    expect(r.errorCode).toBeTruthy();
  });
  it('UNIT-IMP-13 [DEF-008] accepted amount is never the string "NaN"', () => {
    const r = run(raw({ amount: 'abc' }));
    expect(r.transaction?.amount).not.toBe('NaN');
  });
});
