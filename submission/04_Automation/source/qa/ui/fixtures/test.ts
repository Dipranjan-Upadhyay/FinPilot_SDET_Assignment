// Extended Playwright `test` that injects page objects and a sign-in helper into every spec:
//
//   test('...', async ({ signIn, goalsPage }) => { await signIn('viewer'); await goalsPage.openFor('C0005'); });
import { test as base } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage.ts';
import { CustomersPage } from '../pages/CustomersPage.ts';
import { CustomerOverviewPage } from '../pages/CustomerOverviewPage.ts';
import { GoalsPage } from '../pages/GoalsPage.ts';
import { AdminImportsPage } from '../pages/AdminImportsPage.ts';
import type { Role } from '../data/users.ts';

export interface Pages {
  loginPage: LoginPage;
  customersPage: CustomersPage;
  overviewPage: CustomerOverviewPage;
  goalsPage: GoalsPage;
  importsPage: AdminImportsPage;
  /** Sign in through the login form as a demo user; resolves on the Customers page. */
  signIn: (role: Role) => Promise<CustomersPage>;
}

export const test = base.extend<Pages>({
  loginPage: async ({ page }, use) => { await use(new LoginPage(page)); },
  customersPage: async ({ page }, use) => { await use(new CustomersPage(page)); },
  overviewPage: async ({ page }, use) => { await use(new CustomerOverviewPage(page)); },
  goalsPage: async ({ page }, use) => { await use(new GoalsPage(page)); },
  importsPage: async ({ page }, use) => { await use(new AdminImportsPage(page)); },
  signIn: async ({ loginPage }, use) => { await use((role) => loginPage.loginAs(role)); },
});

export { expect } from '@playwright/test';
