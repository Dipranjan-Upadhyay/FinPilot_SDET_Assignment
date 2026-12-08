// FP-05 Goals: funded % of seeded goals, overfunded goals, past target dates.
import { test, expect } from '../fixtures/test.ts';
import { goals } from '../data/goals.ts';

test('UI-E2E-07 C0002 goals page lists both seeded goals with funded %', { tag: '@xb' }, async ({ signIn, goalsPage }) => {
  await signIn('viewer');
  await goalsPage.openFor('C0002');
  await expect(goalsPage.main).toContainText('19.5');   // G00003 410065.01/2106208.80 = 19.47%
  await expect(goalsPage.main).toContainText('35.7');   // G00002 = 35.66%
});

test('UI-E2E-08 [DEF-012] overfunded goal can be created from the UI (brief §10)', async ({ signIn, goalsPage }) => {
  await signIn('viewer');
  await goalsPage.openFor('C0005');
  await goalsPage.createGoal(goals.overfunded());
  await expect(goalsPage.message(goalsPage.messages.overfunded)).toHaveCount(0);
});

test('UI-E2E-09 [DEF-013] a date the API rejects (yesterday) is blocked in the form, not after submit', async ({ signIn, goalsPage }) => {
  await signIn('viewer');
  await goalsPage.openFor('C0005');
  await goalsPage.createGoal(goals.pastDated());
  await expect(goalsPage.message(goalsPage.messages.pastDate)).toBeVisible();
});
