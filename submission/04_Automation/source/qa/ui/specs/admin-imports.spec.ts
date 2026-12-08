// FP-06 CSV ingestion: admin restriction and a mixed valid/invalid upload.
import { test, expect } from '../fixtures/test.ts';
import { mixedValidAndInvalidCsv } from '../data/imports.ts';
import { logStep } from '../../lib/log.ts';

test('UI-E2E-10 viewer sees no admin navigation and admin pages do not render data', { tag: '@xb' }, async ({ signIn, importsPage }) => {
  const customers = await signIn('viewer');
  await expect(customers.adminImportsLink).toHaveCount(0);
  await importsPage.open();
  await expect(importsPage.heading).toHaveCount(0);
});

test('UI-E2E-11 admin uploads a CSV and sees reconciled counts', async ({ signIn, importsPage }) => {
  await signIn('admin');
  await importsPage.open();
  const file = mixedValidAndInvalidCsv();
  logStep(`UI-E2E-11: uploading a 2-row CSV (1 clean row, 1 bad instrument FK as ${file.rejectedId})`);
  await importsPage.uploadCsv('ui-e2e.csv', file.csv);
  await importsPage.runImport();
  logStep('UI-E2E-11: import submitted, checking the reconciled summary');
  await expect(importsPage.main).toContainText(/imported/i);
  await expect(importsPage.main).toContainText(file.rejectedId);
});
