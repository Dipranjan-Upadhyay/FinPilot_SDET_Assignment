// Goal form inputs used by the UI specs. Amounts are strings because they are typed into inputs.
export interface GoalInput {
  name: string;
  /** Goal type option value as rendered in the form's <select>, e.g. TRAVEL or EDUCATION. */
  type: string;
  targetAmount: string;
  funded?: string;
  targetDate: string;
}

/** ISO date (yyyy-mm-dd) `days` from now on the real clock - the clock the API validates against. */
export const isoDateFromToday = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

export const goals = {
  /** Funded (1500) above target (1000): valid per brief §10 and accepted by the API. */
  overfunded: (): GoalInput => ({ name: 'UI overfunded', type: 'TRAVEL', targetAmount: '1000', funded: '1500', targetDate: '2030-01-01' }),
  /** Target date yesterday: the API rejects it with 422. */
  pastDated: (): GoalInput => ({ name: 'UI past date', type: 'TRAVEL', targetAmount: '1000', targetDate: isoDateFromToday(-1) }),
};
