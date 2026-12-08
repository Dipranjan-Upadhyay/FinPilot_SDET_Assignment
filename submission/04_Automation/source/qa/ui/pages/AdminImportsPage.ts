import type { Locator } from '@playwright/test';
import { BasePage } from './BasePage.ts';

/** Admin CSV ingestion (/admin/imports): file picker, run button, reconciliation result. */
export class AdminImportsPage extends BasePage {
  get path(): string { return '/admin/imports'; }

  get heading(): Locator { return this.page.getByRole('heading', { name: 'Data import' }); }
  get fileInput(): Locator { return this.page.getByLabel('CSV file'); }
  get runImportButton(): Locator { return this.page.locator('[data-action="run-import"]'); }

  async uploadCsv(fileName: string, content: string): Promise<void> {
    await this.fileInput.setInputFiles({ name: fileName, mimeType: 'text/csv', buffer: Buffer.from(content) });
  }

  async runImport(): Promise<void> {
    await this.runImportButton.click();
  }
}
