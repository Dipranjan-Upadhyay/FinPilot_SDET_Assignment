// FP-04 Transactions: GET /customers/:id/transactions - pagination, stable sort, filters, date
// boundaries, scope, validation. Expected values are computed here from the unmodified seed CSVs
// (db/seed/data), applying the documented seed rules (first occurrence of a duplicate id kept,
// unknown instrument rejected, trade_date > 2026-09-18 flagged future), never from API output.
// Customer C0020 is used because no other suite writes transactions for its accounts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import { call, login } from '../lib/http.ts';
import { CSV_DIR } from '../lib/oracle.ts';
import { logStep } from '../lib/log.ts';

const SNAPSHOT = '2026-09-18';
const C = 'C0020';

type Row = Record<string, string>;
const readCsv = (name: string): Row[] => {
  const [head, ...lines] = fs.readFileSync(path.join(CSV_DIR, name), 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])));
};

// Independent expected ledger for C0020
const accounts = readCsv('accounts.csv');
const instruments = new Set(readCsv('instruments.csv').map((r) => r.instrument_id));
const owner = new Map(accounts.map((a) => [a.account_id, a.customer_id]));
const seen = new Set<string>();
const ledger = readCsv('transactions.csv').filter((r) => {
  if (seen.has(r.transaction_id)) return false;
  seen.add(r.transaction_id);
  return owner.has(r.account_id) && (!r.instrument_id || instruments.has(r.instrument_id));
});
const mine = ledger.filter((r) => owner.get(r.account_id) === C);
const myAccounts = [...new Set(mine.map((r) => r.account_id))].sort();
const otherAccount = accounts.find((a) => a.customer_id !== C)!.account_id;

let t: string;
const get = (q: string, id = C) => call(`/customers/${id}/transactions?${q}`, { token: t });
/** Every row over all pages for a query (pageSize 100). */
async function all(q: string): Promise<any[]> {
  const out: any[] = [];
  for (let p = 1; ; p++) {
    const r = await get(`${q}&pageSize=100&page=${p}`);
    expect(r.status).toBe(200);
    out.push(...r.body.data);
    if (p >= r.body.meta.totalPages) return out;
  }
}

beforeAll(async () => {
  logStep(`Transactions: suite starting (${C}: ${mine.length} rows in ${myAccounts.length} accounts per seed CSVs)`);
  t = await login('viewer');
});

describe('Transactions (FP-04)', () => {
  it('API-TX-01 [INT] total equals the seed-CSV ledger for the customer and every row belongs to its accounts', async () => {
    const r = await get('pageSize=100');
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBe(mine.length);
    const rows = await all('x=1');
    expect(new Set(rows.map((x) => x.transactionId))).toEqual(new Set(mine.map((x) => x.transaction_id)));
    for (const x of rows) expect(myAccounts).toContain(x.accountId);
  });

  it('API-TX-02 pagination: pageSize 7 walks every row exactly once and meta is consistent', async () => {
    const ids: string[] = [];
    const first = await get('pageSize=7&page=1');
    const pages = first.body.meta.totalPages;
    expect(pages).toBe(Math.ceil(mine.length / 7));
    expect(first.body.meta).toMatchObject({ page: 1, pageSize: 7, total: mine.length });
    for (let p = 1; p <= pages; p++) ids.push(...(await get(`pageSize=7&page=${p}`)).body.data.map((x: any) => x.transactionId));
    expect(ids).toHaveLength(mine.length);
    expect(new Set(ids).size).toBe(mine.length);                       // no overlap, no gap
    const past = await get(`pageSize=7&page=${pages + 1}`);
    expect(past.status).toBe(200);
    expect(past.body.data).toEqual([]);
  });

  it('API-TX-03 default order is tradeDate desc with a stable transactionId desc tie-break', async () => {
    const rows = await all('x=1');
    const expected = [...mine].sort((a, b) => b.trade_date.localeCompare(a.trade_date) || b.transaction_id.localeCompare(a.transaction_id));
    expect(rows.map((x) => x.transactionId)).toEqual(expected.map((x) => x.transaction_id));
  });

  it('API-TX-04 sortBy=amount asc is monotonic and is the same set of rows', async () => {
    const rows = await all('sortBy=amount&sortDir=asc');
    const amounts = rows.map((x) => x.amount);
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
    expect(rows).toHaveLength(mine.length);
  });

  it.each([
    ['type=BUY', (r: Row) => r.transaction_type === 'BUY'],
    ['transactionType=DIVIDEND', (r: Row) => r.transaction_type === 'DIVIDEND'],
    ['status=PENDING', (r: Row) => r.status === 'PENDING'],
    ['status=REVERSED', (r: Row) => r.status === 'REVERSED'],
  ])('API-TX-05.%$ filter %s returns exactly the matching seed rows', async (q, pred) => {
    const rows = await all(q);
    expect(rows.map((x) => x.transactionId).sort()).toEqual(mine.filter(pred).map((x) => x.transaction_id).sort());
  });

  it('API-TX-06 accountId filter: each of the customer\'s accounts returns only its rows; counts add up', async () => {
    let sum = 0;
    for (const a of myAccounts) {
      const rows = await all(`accountId=${a}`);
      expect(rows.every((x) => x.accountId === a)).toBe(true);
      expect(rows).toHaveLength(mine.filter((r) => r.account_id === a).length);
      sum += rows.length;
    }
    expect(sum).toBe(mine.length);
  });

  it('API-TX-07 combined filters (account + type + date range) match the seed rows', async () => {
    const a = myAccounts[0];
    const rows = await all(`accountId=${a}&type=SELL&startDate=2025-06-01&endDate=2026-06-30`);
    const exp = mine.filter((r) => r.account_id === a && r.transaction_type === 'SELL' && r.trade_date >= '2025-06-01' && r.trade_date <= '2026-06-30');
    expect(rows.map((x) => x.transactionId).sort()).toEqual(exp.map((x) => x.transaction_id).sort());
  });

  it('API-TX-08 date boundaries are inclusive: startDate = endDate = a trade date returns that day\'s rows', async () => {
    const counts = new Map<string, number>();
    for (const r of mine) counts.set(r.trade_date, (counts.get(r.trade_date) ?? 0) + 1);
    const day = [...counts.entries()].find(([, n]) => n > 1)![0];        // a date with several trades
    const rows = await all(`startDate=${day}&endDate=${day}`);
    expect(rows).toHaveLength(counts.get(day)!);
    expect(rows.every((x) => x.tradeDate === day)).toBe(true);
    // dateFrom/dateTo are documented aliases
    expect((await all(`dateFrom=${day}&dateTo=${day}`)).length).toBe(counts.get(day));
  });

  it('API-TX-09 isFuture=true returns only the future-dated seed row (other customer C0003)', async () => {
    const fut = ledger.filter((r) => r.trade_date > SNAPSHOT);
    expect(fut).toHaveLength(1);
    const r = await get('isFuture=true', owner.get(fut[0].account_id));
    expect(r.body.data.map((x: any) => x.transactionId)).toEqual([fut[0].transaction_id]);
    expect(r.body.data[0].isFuture).toBe(true);
    expect((await get('isFuture=true')).body.meta.total).toBe(0);        // C0020 has none
  });

  it('API-TX-10 scope: another customer\'s account id returns no rows (no cross-customer leak)', async () => {
    const r = await get(`accountId=${otherAccount}`);
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBe(0);
    expect(r.body.data).toEqual([]);
  });

  it('API-TX-11 amounts are non-negative and BUY/SELL amount = quantity x price (INR 0.01), as in the seed', async () => {
    const rows = await all('x=1');
    const seed = new Map(mine.map((r) => [r.transaction_id, r]));
    for (const x of rows) {
      expect(x.amount).toBeGreaterThanOrEqual(0);
      expect(x.amount).toBeCloseTo(Number(seed.get(x.transactionId)!.amount), 2);
      if (x.type === 'BUY' || x.type === 'SELL') expect(Math.abs(x.quantity * x.price - x.amount)).toBeLessThanOrEqual(0.01 + 1e-9);
    }
  });

  it('API-TX-12 customer id is case-insensitive; unknown customer is 404', async () => {
    expect((await get('pageSize=1', 'c0020')).body.meta.total).toBe(mine.length);
    const r = await get('pageSize=1', 'C9999');
    expect(r.status).toBe(404);
    expect(String(r.body.message)).toMatch(/C9999/);
  });

  it.each([['pageSize=0'], ['pageSize=101'], ['page=0'], ['sortBy=price'], ['sortDir=up'], ['type=GIFT'], ['status=DONE']])(
    'API-TX-13.%$ invalid query %s is a 400 with a message', async (q) => {
      const r = await get(q);
      expect(r.status).toBe(400);
      expect(r.body.message).toBeTruthy();
    });

  it.each([['startDate=2026-02-30'], ['endDate=2026-13-01'], ['startDate=abc']])(
    'API-TX-14.%$ [DEF-022] malformed date filter %s is a 400, not a 500', async (q) => {
      expect((await get(q)).status).toBe(400);
    });

  it('API-TX-15 no token is 401', async () => {
    expect((await call(`/customers/${C}/transactions`)).status).toBe(401);
  });
});
