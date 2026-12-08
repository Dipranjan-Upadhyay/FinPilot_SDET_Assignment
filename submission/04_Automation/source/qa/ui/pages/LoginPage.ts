import type { Locator } from '@playwright/test';
import { BasePage } from './BasePage.ts';
import { CustomersPage } from './CustomersPage.ts';
import { USERS, type Role } from '../data/users.ts';
import { logStep } from '../../lib/log.ts';

export class LoginPage extends BasePage {
  get path(): string { return '/login'; }

  get email(): Locator { return this.page.getByLabel('Email'); }
  get password(): Locator { return this.page.getByLabel('Password'); }
  get submit(): Locator { return this.page.locator('button[type="submit"]'); }
  get invalidCredentialsError(): Locator { return this.page.getByText(/invalid email or password/i); }

  /** Fill and submit the form without asserting the outcome (for negative cases). */
  async submitCredentials(email: string, password: string): Promise<void> {
    await this.email.fill(email);
    await this.password.fill(password);
    await this.submit.click();
  }

  /** Sign in as a demo user and wait until the Customers landing page has rendered. */
  async loginAs(role: Role): Promise<CustomersPage> {
    logStep(`UI: logging in as ${role}`);
    await this.open();
    await this.submitCredentials(USERS[role].email, USERS[role].password);
    const customers = new CustomersPage(this.page);
    await customers.expectLoaded();
    logStep(`UI: ${role} is signed in and on the Customers page`);
    return customers;
  }
}
