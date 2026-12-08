import { expect, type Locator } from '@playwright/test';
import { BasePage } from './BasePage.ts';

/** Customer directory (/customers): search and the customer list. */
export class CustomersPage extends BasePage {
  get path(): string { return '/customers'; }

  get heading(): Locator { return this.page.getByRole('heading', { level: 1, name: 'Customers' }); }
  get searchBox(): Locator { return this.page.getByPlaceholder(/C0042/); }

  /** A customer name anywhere in the list. */
  customer(name: string): Locator { return this.page.getByText(name); }

  async expectLoaded(): Promise<void> {
    await expect(this.heading).toBeVisible();
  }

  async search(text: string): Promise<void> {
    await this.searchBox.fill(text);
  }
}
