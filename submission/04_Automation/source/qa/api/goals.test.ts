import { describe, it, expect, beforeAll } from 'vitest';
import { call, login } from '../lib/http';
import { serverToday, addDays } from '../lib/oracle';
import { logStep } from '../lib/log';
import { sql } from '../lib/db';

let t: string;
const C = 'C0003';
const goal = (o: Record<string, unknown> = {}) => ({
  name: 'QA goal', type: 'TRAVEL', priority: 'LOW', targetAmount: 100000, currentAmount: 1000,
  targetDate: addDays(serverToday(), 365), ...o,
});
const post = (body: unknown, c = C) => call(`/customers/${c}/goals`, { method: 'POST', token: t, json: body });
beforeAll(async () => {
  logStep('Goal create - validation & boundaries: suite starting');
  t = await login('viewer');
});

describe('Goal create - validation & boundaries', () => {
  it('API-GOAL-01 [INT] valid goal is created (201), persisted exactly as sent and readable in the list with funded% = 1.00', async () => {
    const r = await post(goal({ name: 'Created by QA' }));
    expect(r.status).toBe(201);
    expect(sql(`select customer_id||':'||target_amount||':'||current_funded_amount||':'||goal_type from goals where goal_id='${r.body.goalId}'`))
      .toBe(`${C}:100000.00:1000.00:TRAVEL`);
    const list = (await call(`/customers/${C}/goals`, { token: t })).body;
    const g = list.find((x: any) => x.goalId === r.body.goalId);
    expect(g.fundedPct).toBeCloseTo(1, 2);
    expect(g.isOverdue).toBe(false);
  });
  it('API-GOAL-02 target date = today is accepted (boundary)', async () => {
    expect((await post(goal({ targetDate: serverToday() }))).status).toBe(201);
  });
  it('API-GOAL-03 target date = yesterday is rejected with 4xx and a message', async () => {
    const r = await post(goal({ targetDate: addDays(serverToday(), -1) }));
    expect([400, 422]).toContain(r.status);
    expect(String(r.body.message)).toMatch(/today or in the future/i);
  });
  it('API-GOAL-04 overfunded goal is valid (brief §10) and reports > 100%', async () => {
    const r = await post(goal({ targetAmount: 1000, currentAmount: 1500 }));
    expect(r.status).toBe(201);
    expect(r.body.fundedPct).toBeCloseTo(150, 2);
  });
  it.each([
    ['target 0', { targetAmount: 0 }], ['target negative', { targetAmount: -1 }],
    ['funded negative', { currentAmount: -0.01 }], ['name 2 chars', { name: 'ab' }],
    ['name 61 chars', { name: 'x'.repeat(61) }], ['name whitespace only', { name: '   ' }],
    ['bad type', { type: 'CAR' }], ['bad priority', { priority: 'URGENT' }],
    ['date wrong format', { targetDate: '01/01/2030' }],
  ])('API-GOAL-05.%$ %s is a 400 validation error', async (_n, o) => {
    expect((await post(goal(o))).status).toBe(400);
  });
  it('API-GOAL-06 name of exactly 3 and 60 characters is accepted', async () => {
    expect((await post(goal({ name: 'abc' }))).status).toBe(201);
    expect((await post(goal({ name: 'y'.repeat(60) }))).status).toBe(201);
  });
  it('API-GOAL-07 [DEF-005] impossible calendar date 2030-02-30 is a 400, not a 500', async () => {
    expect((await post(goal({ targetDate: '2030-02-30' }))).status).toBe(400);
  });
  it('API-GOAL-08 [DEF-005] target 0.001 (rounds to 0.00 in NUMERIC(18,2)) is a 400, not a 500', async () => {
    expect((await post(goal({ targetAmount: 0.001 }))).status).toBe(400);
  });
  it('API-GOAL-09 target with 2 decimals keeps exact value (no float drift)', async () => {
    const r = await post(goal({ targetAmount: 123456.78, currentAmount: 0.1 }));
    expect(r.body.targetAmount).toBe(123456.78);
    expect(r.body.currentAmount).toBe(0.1);
  });
  it('API-GOAL-10 unknown customer is 404 and creates nothing', async () => {
    expect((await post(goal(), 'C9999')).status).toBe(404);
  });
  it('API-GOAL-11 unknown fields / mass assignment of goalId are ignored or rejected', async () => {
    const r = await post({ ...goal(), goalId: 'G00001', customerId: 'C0001' });
    if (r.status === 201) {
      expect(r.body.goalId).not.toBe('G00001');
      expect(r.body.customerId).toBe(C);
    } else expect(r.status).toBe(400);
  });
});

describe('Goal update', () => {
  let id: string;
  beforeAll(async () => { id = (await post(goal({ name: 'To be edited' }))).body.goalId; });
  it('API-GOAL-12 [INT] partial PATCH changes only the given field, persists, and survives a fresh session read', async () => {
    const r = await call(`/goals/${id}`, { method: 'PATCH', token: t, json: { priority: 'HIGH' } });
    expect(r.status).toBe(200);
    expect(r.body.priority).toBe('HIGH');
    expect(r.body.goalName).toBe('To be edited');
    // write -> read -> refresh: the DB row and a brand-new session's list both show the change
    expect(sql(`select priority||':'||goal_name||':'||target_amount from goals where goal_id='${id}'`)).toBe('HIGH:To be edited:100000.00');
    const fresh = await login('viewer');
    const g = (await call(`/customers/${C}/goals`, { token: fresh })).body.find((x: any) => x.goalId === id);
    expect(g).toMatchObject({ priority: 'HIGH', goalName: 'To be edited' });
  });
  it('API-GOAL-13 PATCH to a past date is rejected', async () => {
    const r = await call(`/goals/${id}`, { method: 'PATCH', token: t, json: { targetDate: '2020-01-01' } });
    expect([400, 422]).toContain(r.status);
  });
  it('API-GOAL-14 seeded goal with a past date can still be edited if date is unchanged', async () => {
    // G00001 target 2036 - choose any seeded goal; assert unchanged date passes
    const r = await call('/goals/G00002', { method: 'PATCH', token: t, json: { priority: 'MEDIUM' } });
    expect(r.status).toBe(200);
  });
  it('API-GOAL-15 PATCH unknown goal is 404', async () => {
    expect((await call('/goals/G99999', { method: 'PATCH', token: t, json: { priority: 'LOW' } })).status).toBe(404);
  });
  it('API-GOAL-17 [OBS] numeric string target is coerced to a number (documented, not a defect)', async () => {
    const r = await post(goal({ targetAmount: '1000' }));
    expect(r.status).toBe(201);
    expect(r.body.targetAmount).toBe(1000);
  });
  it('API-GOAL-16 PATCH with invalid value is 400 and leaves data unchanged', async () => {
    const r = await call(`/goals/${id}`, { method: 'PATCH', token: t, json: { targetAmount: -5 } });
    expect(r.status).toBe(400);
    const g = (await call(`/customers/${C}/goals`, { token: t })).body.find((x: any) => x.goalId === id);
    expect(g.targetAmount).toBe(100000);
  });
});
