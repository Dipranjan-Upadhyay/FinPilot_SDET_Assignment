import { BasePage } from './BasePage.ts';

/** Customer portfolio overview (/customers/:id): AUM, P&L, allocation and cash-flow cards. */
export class CustomerOverviewPage extends BasePage {
  private customerId = '';

  get path(): string { return `/customers/${this.customerId}`; }

  async openFor(customerId: string): Promise<this> {
    this.customerId = customerId;
    return this.open();
  }
}
