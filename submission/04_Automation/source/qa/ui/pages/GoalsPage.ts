import type { Locator } from '@playwright/test';
import { BasePage } from './BasePage.ts';
import type { GoalInput } from '../data/goals.ts';

/** Customer goals (/customers/:id/goals) and the "New goal" dialog. */
export class GoalsPage extends BasePage {
  private customerId = '';

  get path(): string { return `/customers/${this.customerId}/goals`; }

  get newGoalButton(): Locator { return this.page.locator('[data-action="new-goal"]').first(); }
  get nameInput(): Locator { return this.page.getByLabel('Goal name'); }
  get typeSelect(): Locator { return this.page.getByLabel('Type'); }
  get targetAmountInput(): Locator { return this.page.getByLabel('Target amount (₹)'); }
  get fundedInput(): Locator { return this.page.getByLabel('Funded so far (₹)'); }
  get targetDateInput(): Locator { return this.page.getByLabel('Target date'); }
  get createButton(): Locator { return this.page.getByRole('button', { name: 'Create goal' }); }

  /** Exact validation messages of the goal form. */
  readonly messages = {
    overfunded: "Funded amount can't be more than the target.",
    pastDate: "The target date can't be in the past. Pick today or later.",
  } as const;

  message(text: string): Locator { return this.page.getByText(text); }

  async openFor(customerId: string): Promise<this> {
    this.customerId = customerId;
    return this.open();
  }

  /** Open the dialog, fill the fields that are given, and submit. */
  async createGoal(goal: GoalInput): Promise<void> {
    await this.newGoalButton.click();
    await this.nameInput.fill(goal.name);
    await this.typeSelect.selectOption(goal.type);
    await this.targetAmountInput.fill(goal.targetAmount);
    if (goal.funded !== undefined) await this.fundedInput.fill(goal.funded);
    await this.targetDateInput.fill(goal.targetDate);
    await this.createButton.click();
  }
}
