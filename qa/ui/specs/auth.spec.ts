// FP-01 Login & access: sign-in, failed sign-in, route protection, session storage, sign-out.
import { test, expect } from '../fixtures/test.ts';
import { USERS } from '../data/users.ts';

test('UI-E2E-01 viewer logs in and lands on Customers', async ({ signIn, page }) => {
  await signIn('viewer');
  await expect(page).toHaveURL(/\/customers/);
});

test('UI-E2E-02 wrong password shows an error and stays on login', async ({ loginPage, page }) => {
  await loginPage.open();
  await loginPage.submitCredentials(USERS.viewer.email, 'wrong-password');
  await expect(loginPage.invalidCredentialsError).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('UI-E2E-03 protected page redirects to login when signed out', async ({ overviewPage }) => {
  await overviewPage.openFor('C0002');
  await overviewPage.expectRedirectedToLogin();
});

test('UI-E2E-04 session token is an httpOnly cookie and never in web storage', async ({ signIn, page, context }) => {
  await signIn('viewer');
  const c = (await context.cookies()).find((x) => x.name === 'finpilot_token');
  expect(c?.httpOnly).toBe(true);
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(storage).not.toMatch(/eyJ[\w-]+\.[\w-]+/);
});

test('UI-E2E-12 sign out ends the session', async ({ signIn, customersPage }) => {
  await signIn('viewer');
  await customersPage.signOut();
  await customersPage.open();
  await customersPage.expectRedirectedToLogin();
});
