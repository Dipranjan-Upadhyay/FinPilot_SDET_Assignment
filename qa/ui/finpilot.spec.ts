import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logStep } from '../lib/log';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ORACLE = path.resolve(__dirname, '../oracle/oracle.py');
const CSV = path.resolve(__dirname, '../../db/seed/data');
logStep('UI E2E: computing oracle snapshot once for the whole run');
const oracle = JSON.parse(execFileSync('python3', [ORACLE, 'customers', CSV, new Date().toISOString().slice(0, 10)]).toString());
const inrText = (v: string) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  .format(Math.round(Number(v) * 100) / 100);

async function login(page: Page, who: 'viewer' | 'admin') {
  logStep(`UI: logging in as ${who}`);
  const pw = who === 'viewer' ? 'Viewer#2026' : 'Admin#2026';
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${who}@finpilot.test`);
  await page.getByLabel('Password').fill(pw);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
  logStep(`UI: ${who} is signed in and on the Customers page`);
}

test('UI-E2E-01 viewer logs in and lands on Customers', async ({ page }) => {
  await login(page, 'viewer');
  await expect(page).toHaveURL(/\/customers/);
});

test('UI-E2E-02 wrong password shows an error and stays on login', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('viewer@finpilot.test');
  await page.getByLabel('Password').fill('wrong-password');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('UI-E2E-03 protected page redirects to login when signed out', async ({ page }) => {
  await page.goto('/customers/C0002');
  await expect(page).toHaveURL(/\/login/);
});

test('UI-E2E-04 session token is an httpOnly cookie and never in web storage', async ({ page, context }) => {
  await login(page, 'viewer');
  const c = (await context.cookies()).find((x) => x.name === 'finpilot_token');
  expect(c?.httpOnly).toBe(true);
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(storage).not.toMatch(/eyJ[\w-]+\.[\w-]+/);
});

test('UI-E2E-05 search by customer id filters the list', async ({ page }) => {
  await login(page, 'viewer');
  await page.getByPlaceholder(/C0042/).fill('C0047');
  await expect(page.getByText('Aditi Iyer').first()).toBeVisible();
  await expect(page.getByText('Aarav Bose')).toHaveCount(0);   // other customers filtered out
});

test('UI-E2E-06 [DEF-001] C0002 overview shows AUM equal to oracle (rounded once, for display)', async ({ page }) => {
  await login(page, 'viewer');
  await page.goto('/customers/C0002');
  const expected = inrText(oracle.C0002.portfolio.total_mv);       // 2,63,088.48
  await expect(page.locator('main')).toContainText(expected);
});

test('UI-E2E-07 C0002 goals page lists both seeded goals with funded %', async ({ page }) => {
  await login(page, 'viewer');
  await page.goto('/customers/C0002/goals');
  await expect(page.locator('main')).toContainText('19.5');   // G00003 410065.01/2106208.80 = 19.47%
  await expect(page.locator('main')).toContainText('35.7');   // G00002 = 35.66%
});

test('UI-E2E-08 [DEF-012] overfunded goal can be created from the UI (brief §10)', async ({ page }) => {
  await login(page, 'viewer');
  await page.goto('/customers/C0005/goals');
  await page.locator('[data-action="new-goal"]').first().click();
  await page.getByLabel('Goal name').fill('UI overfunded');
  await page.getByLabel('Type').selectOption('TRAVEL');
  await page.getByLabel('Target amount (₹)').fill('1000');
  await page.getByLabel('Funded so far (₹)').fill('1500');
  await page.getByLabel('Target date').fill('2030-01-01');
  await page.getByRole('button', { name: 'Create goal' }).click();
  await expect(page.getByText("Funded amount can't be more than the target.")).toHaveCount(0);
});

test('UI-E2E-09 [DEF-013] a date the API rejects (yesterday) is blocked in the form, not after submit', async ({ page }) => {
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await login(page, 'viewer');
  await page.goto('/customers/C0005/goals');
  await page.locator('[data-action="new-goal"]').first().click();
  await page.getByLabel('Goal name').fill('UI past date');
  await page.getByLabel('Type').selectOption('TRAVEL');
  await page.getByLabel('Target amount (₹)').fill('1000');
  await page.getByLabel('Target date').fill(y);
  await page.getByRole('button', { name: 'Create goal' }).click();
  await expect(page.getByText("The target date can't be in the past. Pick today or later.")).toBeVisible();
});

test('UI-E2E-10 viewer sees no admin navigation and admin pages do not render data', async ({ page }) => {
  await login(page, 'viewer');
  await expect(page.locator('a[href="/admin/imports"]')).toHaveCount(0);
  await page.goto('/admin/imports');
  await expect(page.getByRole('heading', { name: 'Data import' })).toHaveCount(0);
});

test('UI-E2E-11 admin uploads a CSV and sees reconciled counts', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/imports');
  const id = `UIE${Date.now()}`;
  const csv = 'transaction_id,account_id,instrument_id,transaction_type,trade_date,quantity,price,amount,status\n'
    + `${id}A,A00002,I0014,BUY,2026-08-01,1,10,10,SETTLED\n${id}B,A00002,I9999,BUY,2026-08-01,1,10,10,SETTLED\n`;
  logStep(`UI-E2E-11: uploading a 2-row CSV (1 clean row, 1 bad instrument FK as ${id}B)`);
  await page.getByLabel('CSV file').setInputFiles({ name: 'ui-e2e.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.locator('[data-action="run-import"]').click();
  logStep('UI-E2E-11: import submitted, checking the reconciled summary');
  await expect(page.locator('main')).toContainText(/imported/i);
  await expect(page.locator('main')).toContainText(`${id}B`);
});

test('UI-E2E-12 sign out ends the session', async ({ page }) => {
  await login(page, 'viewer');
  await page.getByTitle('Sign out of FinPilot').click();
  await page.goto('/customers');
  await expect(page).toHaveURL(/\/login/);
});
