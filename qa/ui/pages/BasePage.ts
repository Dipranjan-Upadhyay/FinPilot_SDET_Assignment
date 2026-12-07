import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Common base of every page object: navigation, the <main> content region and the app shell
 * (side rail with admin links and sign-out) that every signed-in page shares.
 * Page objects expose locators and user actions; assertions about behaviour live in the specs.
 */
export abstract class BasePage {
  readonly page: Page;

  /**
   * Path of the page, relative to baseURL. An abstract *getter*, not an abstract property:
   * Playwright's TypeScript transform emits a field for `abstract path: string`, which collides
   * with subclasses that compute the path in a getter ("Cannot set property path ... only a getter").
   */
  abstract get path(): string;

  constructor(page: Page) {
    this.page = page;
  }

  get main(): Locator { return this.page.locator('main'); }
  get signOutButton(): Locator { return this.page.getByTitle('Sign out of FinPilot'); }
  get adminImportsLink(): Locator { return this.page.locator('a[href="/admin/imports"]'); }

  async open(): Promise<this> {
    await this.page.goto(this.path);
    return this;
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
  }

  async expectRedirectedToLogin(): Promise<void> {
    await expect(this.page).toHaveURL(/\/login/);
  }
}
