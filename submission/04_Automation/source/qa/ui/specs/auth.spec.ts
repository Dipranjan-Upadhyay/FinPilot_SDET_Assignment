// FP-01 Login & access: sign-in, failed sign-in, route protection, session storage, sign-out.
import { test, expect } from '../fixtures/test.ts';
import { USERS } from '../data/users.ts';

test('UI-E2E-01 viewer logs in and lands on Customers', { tag: '@xb' }, async ({ signIn, page }) => {
  await signIn('viewer');
  await expect(page).toHaveURL(/\/customers/);
});

test('UI-E2E-02 wrong password shows an error and stays on login', { tag: '@xb' }, async ({ loginPage, page }) => {
  await loginPage.open();
  await loginPage.submitCredentials(USERS.viewer.email, 'wrong-password');
  await expect(loginPage.invalidCredentialsError).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('UI-E2E-03 protected page redirects to login when signed out', { tag: '@xb' }, async ({ overviewPage }) => {
  await overviewPage.openFor('C0002');
  await overviewPage.expectRedirectedToLogin();
});

test('UI-E2E-04 session token is an httpOnly cookie and never in web storage', { tag: '@xb' }, async ({ signIn, page, context }) => {
  await signIn('viewer');
  const c = (await context.cookies()).find((x) => x.name === 'finpilot_token');
  expect(c?.httpOnly).toBe(true);
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(storage).not.toMatch(/eyJ[\w-]+\.[\w-]+/);
});

test('UI-E2E-12 sign out ends the session', { tag: '@xb-desktop' }, async ({ signIn, customersPage }) => {
  await signIn('viewer');
  await customersPage.signOut();
  // Wait for sign-out to finish (the app lands on /login) before navigating: in Firefox an immediate
  // goto cancelled the in-flight logout request, so the session was never ended (harness race).
  await customersPage.expectRedirectedToLogin();
  await customersPage.open();
  await customersPage.expectRedirectedToLogin();
});
