// FP-03 Portfolio: displayed AUM against the independent oracle.
import { test, expect } from '../fixtures/test.ts';
import { inrText, oracleCustomers } from '../data/oracle.ts';

test('UI-E2E-06 [DEF-001] C0002 overview shows AUM equal to oracle (rounded once, for display)', async ({ signIn, overviewPage }) => {
  await signIn('viewer');
  await overviewPage.openFor('C0002');
  const expected = inrText(oracleCustomers().C0002.portfolio.total_mv);   // 2,63,088.48
  await expect(overviewPage.main).toContainText(expected);
});
