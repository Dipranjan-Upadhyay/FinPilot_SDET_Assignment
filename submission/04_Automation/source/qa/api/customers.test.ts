import { describe, it, expect, beforeAll } from 'vitest';
import { call, login } from '../lib/http';
import { logStep } from '../lib/log';

let t: string;
beforeAll(async () => {
  logStep('Customers, search & pagination: suite starting');
  t = await login('viewer');
});

describe('Customers, search & pagination', () => {
  it('API-CUS-01 default page returns 20 rows and total 120 (customers.csv row count)', async () => {
    const r = await call('/customers', { token: t });
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBe(120);
    expect(r.body.data).toHaveLength(20);
    expect(r.body.meta.totalPages).toBe(6);
  });
  it('API-CUS-02 walking every page yields 120 unique ids (no overlap/gap)', async () => {
    const ids = new Set<string>();
    for (let p = 1; p <= 2; p++) {
      const r = await call(`/customers?page=${p}&limit=100`, { token: t });
      r.body.data.forEach((c: any) => ids.add(c.id));
    }
    expect(ids.size).toBe(120);
  });
  it.each([['limit=0'], ['limit=101'], ['page=0'], ['page=-1'], ['limit=abc']])(
    'API-CUS-03.%$ invalid pagination %s is 400', async (q) => {
      expect((await call(`/customers?${q}`, { token: t })).status).toBe(400);
    });
  it('API-CUS-04 limit=100 boundary is accepted', async () => {
    const r = await call('/customers?limit=100', { token: t });
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(100);
  });
  it.each([['C0047', 'id'], ['aditi.iyer47@example.test', 'email']])(
    'API-CUS-05.%$ search by %s finds the customer', async (q) => {
      const r = await call(`/customers?search=${encodeURIComponent(q)}`, { token: t });
      expect(r.body.data.map((c: any) => c.id)).toContain('C0047');
    });
  it('API-CUS-06 search by city returns only that city', async () => {
    const r = await call('/customers?search=Mumbai&limit=100', { token: t });
    expect(r.body.data.length).toBeGreaterThan(0);
    for (const c of r.body.data) expect(JSON.stringify(c).toLowerCase()).toContain('mumbai');
  });
  it("API-CUS-07 SQL-meta search string is treated as data (no rows, no 500)", async () => {
    const r = await call(`/customers?search=${encodeURIComponent("' OR 1=1--")}`, { token: t });
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBe(0);
  });
  it('API-CUS-08 unknown customer is 404 on profile, portfolio, goals, transactions', async () => {
    for (const p of ['', '/portfolio', '/goals', '/transactions']) {
      expect((await call(`/customers/C9999${p}`, { token: t })).status, p).toBe(404);
    }
  });
  it('API-CUS-09 [DEF-011] % and _ in search are literal, not wildcards', async () => {
    for (const q of ['%', '_']) {
      const r = await call(`/customers?search=${encodeURIComponent(q)}`, { token: t });
      expect(r.body.meta.total, q).toBe(0);
    }
  });
});
