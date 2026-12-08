// FP-07 Shared UX/state (+ FP-01 back navigation, FP-05 double submit): keyboard-only sign-in, rapid
// customer switching, refresh, back after sign-out, double click on submit, responsive layout.
// Tags: @xb = also runs in Firefox and on the Pixel 7 viewport; @responsive = also on Pixel 7.
import { test, expect } from '../fixtures/test.ts';
import { USERS } from '../data/users.ts';
import { isoDateFromToday } from '../data/goals.ts';
import { call, login } from '../../lib/http.ts';
import { logStep } from '../../lib/log.ts';

// Seed data (db/seed/data/customers.csv): C0002 Kabir Singh, C0020 Vivaan Gupta.
const KABIR = 'Kabir Singh';
const VIVAAN = 'Vivaan Gupta';

test('UI-UX-01 keyboard-only sign-in: Tab reaches Email then Password, Enter submits', { tag: '@xb' }, async ({ loginPage, page }) => {
  await loginPage.open();
  await expect(loginPage.email).toBeVisible();
  // Tab from the top of the document until the email field has focus (bounded, no fixed sleeps).
  let reached = false;
  for (let i = 0; i < 15 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await loginPage.email.evaluate((el) => el === document.activeElement);
  }
  expect(reached, 'Email field must be reachable with Tab').toBe(true);
  await page.keyboard.type(USERS.viewer.email);
  await page.keyboard.press('Tab');
  await expect(loginPage.password).toBeFocused();
  await page.keyboard.type(USERS.viewer.password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/customers/);
});

test('UI-UX-02 rapid switching between customers shows only the last one (no out-of-order render)', async ({ signIn, overviewPage, page }) => {
  await signIn('viewer');
  // Start loading C0002 and switch to C0020 before its data arrives; then let every request settle.
  await page.goto('/customers/C0002', { waitUntil: 'commit' });
  await overviewPage.openFor('C0020');
  await expect(overviewPage.h1).toHaveText(VIVAAN);
  await page.waitForLoadState('networkidle');
  await expect(overviewPage.h1).toHaveText(VIVAAN);
  await expect(overviewPage.main).not.toContainText(KABIR);
});

test('UI-UX-03 browser refresh keeps the session and re-renders the same customer', { tag: '@xb' }, async ({ signIn, overviewPage, page }) => {
  await signIn('viewer');
  await overviewPage.openFor('C0002');
  await expect(overviewPage.h1).toHaveText(KABIR);
  await page.reload();
  await expect(page).toHaveURL(/\/customers\/C0002$/);
  await expect(overviewPage.h1).toHaveText(KABIR);
});

test('UI-UX-04 Back after sign-out does not show the previous customer data', { tag: '@xb-desktop' }, async ({ signIn, overviewPage, page }) => {
  await signIn('viewer');
  await overviewPage.openFor('C0002');
  await expect(overviewPage.h1).toHaveText(KABIR);
  await overviewPage.signOut();
  await expect(page).toHaveURL(/\/login/);
  await page.goBack();
  await page.waitForLoadState('networkidle');
  // Either the app redirects to /login again, or the restored page must not show customer data.
  if (!/\/login/.test(page.url())) await expect(page.getByText(KABIR)).toHaveCount(0);
});

test('UI-UX-05 double click on "Create goal" creates exactly one goal', async ({ signIn, goalsPage, page }) => {
  const C = 'C0007';
  const name = `UX dbl ${Date.now().toString(36)}`;
  const token = await login('viewer');
  const count = async () => ((await call(`/customers/${C}/goals`, { token })).body as { name: string }[])
    .filter((g) => g.name === name).length;
  expect(await count()).toBe(0);

  await signIn('viewer');
  await goalsPage.openFor(C);
  await goalsPage.newGoalButton.click();
  await goalsPage.nameInput.fill(name);
  await goalsPage.typeSelect.selectOption('TRAVEL');
  await goalsPage.targetAmountInput.fill('1000');
  await goalsPage.fundedInput.fill('100');
  await goalsPage.targetDateInput.fill(isoDateFromToday(365));
  logStep('UI-UX-05: double-clicking Create goal');
  await goalsPage.createButton.dblclick();
  await expect(goalsPage.main).toContainText(name);   // list refreshed after the mutation
  await page.waitForLoadState('networkidle');
  expect(await count(), 'goals with this name persisted').toBe(1);
});

const RESPONSIVE = ['/customers', '/customers/C0002', '/customers/C0002/transactions', '/customers/C0002/goals'];
RESPONSIVE.forEach((route, i) => {
  test(`UI-UX-${String(6 + i).padStart(2, '0')} no horizontal page scroll on ${route} at the current viewport`, { tag: '@responsive' }, async ({ signIn, page }) => {
    await signIn('viewer');
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const { scroll, viewport } = await page.evaluate(() => ({
      scroll: document.scrollingElement!.scrollWidth, viewport: window.innerWidth,
    }));
    expect(scroll, `page is ${scroll}px wide in a ${viewport}px viewport`).toBeLessThanOrEqual(viewport + 1);
  });
});

test('UI-UX-10 [DEF-019] mobile: the navigation menu opens and exposes Sign out', { tag: '@responsive' }, async ({ signIn, customersPage, isMobile }) => {
  test.skip(!isMobile, 'the hamburger menu only exists in the mobile layout (< md breakpoint)');
  await signIn('viewer');
  await customersPage.menuToggle.click();
  // Below 900px globals.css hides .rail with display:none (unlayered), which beats the layered
  // Tailwind `flex` utility the toggle adds, so the drawer never becomes visible.
  await expect(customersPage.signOutButton).toBeVisible();
});
