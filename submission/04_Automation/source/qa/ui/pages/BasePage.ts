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
  /** Hamburger button of the app shell; only rendered below the md breakpoint (mobile layout). */
  get menuToggle(): Locator { return this.page.getByRole('button', { name: 'Toggle navigation menu' }); }
  /** The page's <h1>, e.g. the customer name on the overview. */
  get h1(): Locator { return this.page.getByRole('heading', { level: 1 }); }

  async open(): Promise<this> {
    try {
      await this.page.goto(this.path);
    } catch (e) {
      // Firefox aborts a goto that races the app's own client-side redirect (e.g. router.push after
      // sign-in): NS_BINDING_ABORTED. That is the harness racing the app, not an app failure, so
      // retry the navigation once; any other error, or a second abort, still fails the test.
      if (!/NS_BINDING_ABORTED|interrupted by another navigation/.test(String(e))) throw e;
      await this.page.waitForLoadState('load');
      await this.page.goto(this.path);
    }
    return this;
  }

  /** On a narrow viewport the side rail is collapsed, so open it before using its controls. */
  async openNavIfCollapsed(): Promise<void> {
    if (await this.menuToggle.isVisible()) await this.menuToggle.click();
  }

  async signOut(): Promise<void> {
    await this.openNavIfCollapsed();
    await this.signOutButton.click();
  }

  async expectRedirectedToLogin(): Promise<void> {
    await expect(this.page).toHaveURL(/\/login/);
  }
}
