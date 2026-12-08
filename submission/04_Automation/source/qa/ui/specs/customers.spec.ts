// FP-02 Customer list: search by customer id.
import { test, expect } from '../fixtures/test.ts';

test('UI-E2E-05 search by customer id filters the list', { tag: '@xb' }, async ({ signIn }) => {
  const customers = await signIn('viewer');
  await customers.search('C0047');
  await expect(customers.customer('Aditi Iyer').first()).toBeVisible();
  await expect(customers.customer('Aarav Bose')).toHaveCount(0);   // other customers filtered out
});
