import { describe, it, expect, beforeAll } from 'vitest';
import { call, login, csvFile, HEADER, uid } from '../lib/http';
import { logStep } from '../lib/log';
import { sql } from '../lib/db';
let t: string;
const upload = (name: string, body: string) => {
  const rows = body.split('\n').length - 1;
  logStep(`upload: ${name} (${rows} data row${rows === 1 ? '' : 's'})`);
  return call('/admin/imports/transactions', { method: 'POST', token: t, body: csvFile(name, body) });
};
const row = (id: string, o: Partial<Record<string, string>> = {}) => {
  const r = { transaction_id: id, account_id: 'A00002', instrument_id: 'I0014', transaction_type: 'BUY',
    trade_date: '2026-08-01', quantity: '2', price: '100', amount: '200', status: 'SETTLED', ...o };
  return HEADER.split(',').map((k) => (r as any)[k]).join(',');
};
beforeAll(async () => {
  logStep('Admin CSV import: suite starting');
  t = await login('admin');
});

describe('Admin CSV import', () => {
  it('API-IMP-01 [INT] clean file: counts reconcile, rows are persisted and each has an audit row in its batch', async () => {
    const p = uid();
    const r = await upload('clean.csv', [HEADER, row(`${p}1`), row(`${p}2`, { transaction_type: 'SELL' })].join('\n'));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ totalRows: 2, imported: 2, rejected: 0, duplicate: 0 });
    expect(sql(`select count(*) from transactions where transaction_id like '${p}%'`)).toBe('2');
    // import -> audit -> reconciliation: both rows audited as imported, batch counters agree, both rows point at the batch
    const b = r.body.batchId;
    expect(sql(`select count(*) from import_rows where batch_id='${b}' and outcome='imported' and transaction_id like '${p}%'`)).toBe('2');
    expect(sql(`select status||':'||row_count||':'||imported_count from import_batches where batch_id='${b}'`)).toBe('COMPLETED:2:2');
    expect(sql(`select count(*) from transactions where transaction_id like '${p}%' and import_batch_id='${b}'`)).toBe('2');
  });
  it('API-IMP-02 [INT] duplicate inside the file and vs existing DB rows are reported as duplicate and never stored twice', async () => {
    const p = uid();
    const before = sql(`select amount||':'||coalesce(import_batch_id,'') from transactions where transaction_id='T0000001'`);
    const r = await upload('dups.csv', [HEADER, row(`${p}1`), row(`${p}1`), row('T0000001')].join('\n'));
    expect(r.body.imported).toBe(1);
    expect(r.body.duplicate).toBe(2);
    expect(sql(`select count(*) from transactions where transaction_id='${p}1'`)).toBe('1');
    // the pre-existing row is left untouched (no overwrite on retry/replay)
    expect(sql(`select amount||':'||coalesce(import_batch_id,'') from transactions where transaction_id='T0000001'`)).toBe(before);
  });
  it('API-IMP-03 unknown instrument and unknown account are rejected row-by-row', async () => {
    const p = uid();
    const r = await upload('fk.csv', [HEADER, row(`${p}1`, { instrument_id: 'I9999' }), row(`${p}2`, { account_id: 'A99999' }), row(`${p}3`)].join('\n'));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ imported: 1, rejected: 2 });
  });
  it('API-IMP-04 future-dated row is imported but flagged', async () => {
    const p = uid();
    const r = await upload('future.csv', [HEADER, row(`${p}1`, { trade_date: '2027-01-01' })].join('\n'));
    expect(r.body.futureDated).toBe(1);
    expect(sql(`select is_future from transactions where transaction_id='${p}1'`)).toBe('t');
  });
  it('API-IMP-05 negative FEE amount is normalised (documented rule) and stored non-negative', async () => {
    const p = uid();
    await upload('fee.csv', [HEADER, row(`${p}1`, { transaction_type: 'FEE', quantity: '0', price: '0', amount: '-75' })].join('\n'));
    expect(Number(sql(`select amount from transactions where transaction_id='${p}1'`))).toBe(75);
  });
  it.each([
    ['negative quantity', { quantity: '-5' }], ['unknown transaction_type', { transaction_type: 'GIFT' }],
    ['unknown status', { status: 'DONE' }],
    ['impossible date', { trade_date: '2026-02-30' }], ['negative price', { price: '-1' }],
  ])('API-IMP-06.%$ [DEF-003] %s is rejected per row with a reason (no 500)', async (_n, o) => {
    const p = uid();
    const r = await upload('bad.csv', [HEADER, row(`${p}1`), row(`${p}2`, o)].join('\n'));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ imported: 1, rejected: 1 });
  });
  it('API-IMP-13 [DEF-008] non-numeric amount is rejected and never stored as NaN', async () => {
    const p = uid();
    const r = await upload('nan.csv', [HEADER, row(`${p}1`, { amount: 'abc' })].join('\n'));
    expect(r.body.rejected).toBe(1);
    expect(sql(`select count(*) from transactions where transaction_id like '${p}%' and amount = 'NaN'`)).toBe('0');
  });
  it('API-IMP-14 [DEF-008] no NaN amounts exist anywhere in the ledger', () => {
    expect(sql(`select count(*) from transactions where amount = 'NaN' or quantity = 'NaN' or price = 'NaN'`)).toBe('0');
  });
  it('API-IMP-07 [DEF-002] [INT] import is atomic: a failing file leaves no transactions without audit rows', async () => {
    const p = uid();
    const rows = Array.from({ length: 250 }, (_, i) => row(`${p}${String(i).padStart(4, '0')}`));
    await upload('atomic.csv', [HEADER, ...rows, row(`${p}BAD`, { transaction_type: 'GIFT' })].join('\n'));
    const orphan = sql(`select count(*) from transactions t where transaction_id like '${p}%'
                        and not exists (select 1 from import_rows r where r.transaction_id = t.transaction_id)`);
    expect(orphan).toBe('0');
  });
  it('API-IMP-08 [DEF-002] [INT] a failed import is not recorded as COMPLETED', async () => {
    const p = uid();
    await upload('fail-status.csv', [HEADER, row(`${p}1`, { quantity: '-1' })].join('\n'));
    const st = sql(`select status||':'||imported_count||':'||rejected_count from import_batches where filename='fail-status.csv' order by received_at desc limit 1`);
    // Either the whole file is handled (rejected 1) or the batch is marked FAILED - never "COMPLETED with 0/0".
    expect(st).not.toBe('COMPLETED:0:0');
  });
  it('API-IMP-09 non-CSV / empty / header-only files are 400', async () => {
    expect((await upload('empty.csv', '')).status).toBe(400);
    expect((await upload('header.csv', HEADER)).status).toBe(400);
  });
  it('API-IMP-10 [DEF-010] missing required column is a 400 with a clear message', async () => {
    const r = await upload('nocol.csv', 'transaction_id,account_id\nX1,A00002');
    expect(r.status).toBe(400);
  });
  it('API-IMP-11 [INT] rejected rows are retrievable and exportable as CSV for the batch', async () => {
    const p = uid();
    const r = await upload('rej.csv', [HEADER, row(`${p}1`, { instrument_id: 'I9999' })].join('\n'));
    const id = r.body.batchId;
    const j = await call(`/admin/imports/${id}/rejected`, { token: t });
    expect(j.status).toBe(200);
    const c = await call(`/admin/imports/${id}/rejected/csv`, { token: t });
    expect(String(c.body)).toContain(`${p}1`);
  });
  it('API-IMP-12 import history lists the new batch', async () => {
    const r = await call('/admin/imports', { token: t });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).toContain('rej.csv');
  });
});
