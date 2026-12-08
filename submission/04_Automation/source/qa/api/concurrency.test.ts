import { describe, it, expect, beforeAll } from 'vitest';
import { call, login, csvFile, HEADER, uid } from '../lib/http';
import { serverToday, addDays } from '../lib/oracle';
import { logStep } from '../lib/log';
import { sql } from '../lib/db';

let v: string, a: string;
beforeAll(async () => {
  logStep('Concurrency: suite starting, logging in as viewer and admin');
  v = await login('viewer');
  a = await login('admin');
});

describe('Concurrency', () => {
  it('API-CON-01 [DEF-004] 10 parallel goal creates all succeed with unique ids', async () => {
    logStep('API-CON-01: firing 10 concurrent goal-create requests at customer C0004');
    const res = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      call('/customers/C0004/goals', { method: 'POST', token: v, json: {
        name: `Parallel ${i}`, type: 'TRAVEL', priority: 'LOW', targetAmount: 1000, currentAmount: 0,
        targetDate: addDays(serverToday(), 30) } })));
    const codes = res.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(10);
    expect(new Set(res.map((r) => r.body.goalId)).size).toBe(10);
  });
  it('API-CON-02 [DEF-007] 5 rounds x 3 parallel imports all succeed with distinct batch ids', async () => {
    // The batch-id race is probabilistic (~1 in 3 requests per round observed); 5 rounds make detection reliable.
    const codes: number[] = []; const ids = new Set<string>();
    for (let round = 0; round < 5; round++) {
      logStep(`API-CON-02: round ${round + 1}/5 - firing 3 concurrent imports`);
      const res = await Promise.all([1, 2, 3].map((i) => {
        const p = uid() + round + i;
        return call('/admin/imports/transactions', { method: 'POST', token: a,
          body: csvFile(`par${round}${i}.csv`, `${HEADER}\n${p},A00002,I0014,BUY,2026-08-01,1,10,10,SETTLED`) });
      }));
      res.forEach((r) => { codes.push(r.status); if (r.body?.batchId) ids.add(r.body.batchId); });
    }
    expect(codes.filter((c) => c !== 201)).toEqual([]);
    expect(ids.size).toBe(15);
  });
  it('API-CON-03 [INT] same transaction id in 2 parallel imports is persisted exactly once', async () => {
    const id = uid();
    const rs = await Promise.all([1, 2].map((i) => call('/admin/imports/transactions', { method: 'POST', token: a,
      body: csvFile(`race${i}.csv`, `${HEADER}\n${id},A00002,I0014,BUY,2026-08-01,1,10,10,SETTLED`) })));
    // Earlier version only asserted GET /admin/imports = 200, which did not check its title.
    expect(sql(`select count(*) from transactions where transaction_id='${id}'`)).toBe('1');
    const claimed = rs.filter((r) => r.status === 201).reduce((s, r) => s + Number(r.body.imported ?? 0), 0);
    expect(claimed).toBe(1);   // exactly one successful response claims the row
  });
});
