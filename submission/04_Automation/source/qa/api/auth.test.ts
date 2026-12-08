import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { call, login, CREDS, ROOT, csvFile, HEADER, uid } from '../lib/http';
import { logStep } from '../lib/log';
import { sql } from '../lib/db';

describe('Auth & authorization', () => {
  beforeAll(() => logStep('Auth & authorization: suite starting'));
  afterAll(() => logStep('Auth & authorization: suite done'));

  it('API-AUTH-01 valid viewer login returns JWT and role VIEWER', async () => {
    const r = await call('/auth/login', { method: 'POST', json: CREDS.viewer });
    expect(r.status).toBe(200);
    expect(r.body.accessToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(r.body.user.role).toBe('VIEWER');
    expect(JSON.stringify(r.body)).not.toContain('password');
  });
  it('API-AUTH-02 wrong password and unknown user give the same 401 (no user enumeration)', async () => {
    const a = await call('/auth/login', { method: 'POST', json: { ...CREDS.viewer, password: 'nope' } }, false);
    const b = await call('/auth/login', { method: 'POST', json: { email: 'ghost@finpilot.test', password: 'nope' } }, false);
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.message).toBe(b.body.message);
  });
  it('API-AUTH-03 empty body is a 400 validation error', async () => {
    expect((await call('/auth/login', { method: 'POST', json: {} })).status).toBe(400);
  });
  it('API-AUTH-04 protected route without token is 401', async () => {
    expect((await call('/customers')).status).toBe(401);
  });
  it('API-AUTH-05 tampered signature is 401', async () => {
    const t = await login('viewer');
    expect((await call('/customers', { token: t.slice(0, -2) + 'xx' })).status).toBe(401);
  });
  it('API-AUTH-06 token signed with a different secret is 401', async () => {
    // header.payload of a well-formed token with role ADMIN, signature from another key
    const forged = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIyIiwiZW1haWwiOiJhZG1pbkBmaW5waWxvdC50ZXN0Iiwicm9sZSI6IkFETUlOIiwiZXhwIjo0MTAyNDQ0ODAwfQ.c2lnbmF0dXJlLWZyb20tYW5vdGhlci1rZXk';
    expect((await call('/admin/imports', { token: forged })).status).toBe(401);
  });
  it('API-AUTH-07 alg=none token is rejected', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '2', email: 'admin@finpilot.test', role: 'ADMIN', exp: 4102444800 })}.`;
    expect((await call('/admin/imports', { token: none })).status).toBe(401);
  });
  it.each(['/admin/imports', '/admin/data-quality', '/admin/imports/BATCH-INITIAL-SEED'])(
    'API-AUTH-08.%$ VIEWER is forbidden from %s (403)', async (p) => {
      expect((await call(p, { token: await login('viewer') })).status).toBe(403);
    });
  it('API-AUTH-09 [INT] VIEWER cannot upload an import (403) and nothing is written', async () => {
    // A well-formed file that an ADMIN could import, so a missing guard would really write rows.
    const id = `V${uid()}`;
    const batches = sql('select count(*) from import_batches');
    const audit = sql('select count(*) from import_rows');
    const r = await call('/admin/imports/transactions', {
      method: 'POST', token: await login('viewer'),
      body: csvFile('viewer.csv', `${HEADER}\n${id},A00002,I0014,BUY,2026-08-01,1,10,10,SETTLED`),
    });
    expect(r.status).toBe(403);
    expect(sql(`select count(*) from transactions where transaction_id='${id}'`)).toBe('0');
    expect(sql('select count(*) from import_batches')).toBe(batches);
    expect(sql('select count(*) from import_rows')).toBe(audit);
  });
  it('API-AUTH-10 ADMIN can read data-quality summary', async () => {
    const r = await call('/admin/data-quality', { token: await login('admin') });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.items)).toBe(true);
  });
  it('API-AUTH-11 /auth/me returns the caller identity', async () => {
    const r = await call('/auth/me', { token: await login('admin') });
    expect(r.body.user.email).toBe(CREDS.admin.email);
  });
  it('API-AUTH-12 [RISK-OBS] token keeps working after logout (stateless JWT, no revocation)', async () => {
    const r0 = await call('/auth/login', { method: 'POST', json: CREDS.viewer });
    const t = r0.body.accessToken;
    expect((await call('/auth/logout', { method: 'POST', token: t })).status).toBe(200);
    // Documents current behaviour; brief does not mandate server-side revocation.
    expect((await call('/auth/me', { token: t })).status).toBe(200);
  });
  it('API-AUTH-13 [DEF-009] liveness is served at GET /health as the developer brief specifies', async () => {
    expect((await call(`${ROOT}/health`)).status).toBe(200);
  });
  it('API-AUTH-14 [DEF-015] login brute force is throttled after 10 failures (stricter login limit)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await call('/auth/login', { method: 'POST', json: { email: 'admin@finpilot.test', password: `bad-${i}` } }, false);
      codes.push(r.status);
    }
    expect(codes).toContain(429);
  });
});
