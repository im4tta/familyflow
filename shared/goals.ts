import type { Goal } from './records.js';

/**
 * Family goals and how far along they are. The progress of a goal comes from the first source that applies: its steps, the savings
 * goal it follows, the loan it follows, or the percentage entered by hand.
 */

type ProgressSource = 'steps' | 'savings' | 'loan' | 'manual';

interface GoalProgress {
  /** 0-100, whole. */
  percent: number;
  source: ProgressSource;
  /** "2 of 5 steps", for the steps source. */
  done?: number;
  total?: number;
}

/** What the goal can follow, looked up by the caller (null when the goal does not follow it, or it no longer exists). */
export interface GoalLinks {
  /** The savings goal it follows: what is saved and what it aims at. */
  savings?: { balance: number; target: number | null } | null;
  /** The loan it follows: the share repaid, 0-100. */
  loanProgress?: number | null;
}

const whole = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

export const goalProgress = (goal: Pick<Goal, 'steps' | 'progress' | 'savingsGoalId' | 'loanId' | 'status'>, links: GoalLinks = {}): GoalProgress => {
  if (goal.steps?.length) {
    const done = goal.steps.filter((s) => s.done).length;
    return { percent: whole((done / goal.steps.length) * 100), source: 'steps', done, total: goal.steps.length };
  }
  if (goal.savingsGoalId && links.savings?.target) return { percent: whole((links.savings.balance / links.savings.target) * 100), source: 'savings' };
  if (goal.loanId && links.loanProgress !== null && links.loanProgress !== undefined) return { percent: whole(links.loanProgress), source: 'loan' };
  return { percent: whole(goal.progress ?? (goal.status === 'done' ? 100 : 0)), source: 'manual' };
};

/** Whether a goal that is still active has reached 100%, so the app can offer to mark it done. */
export const looksDone = (goal: Pick<Goal, 'status'>, progress: GoalProgress): boolean => goal.status === 'active' && progress.percent >= 100;

/** Active goals first (soonest target date first, goals without a date last), then paused, then done. */
export const sortGoals = <T extends Pick<Goal, 'status' | 'targetDate' | 'title'>>(goals: readonly T[]): T[] => {
  const rank = { active: 0, paused: 1, done: 2 } as const;
  return [...goals].sort(
    (a, b) => rank[a.status] - rank[b.status] || (a.targetDate ?? '9999-12-31').localeCompare(b.targetDate ?? '9999-12-31') || a.title.localeCompare(b.title),
  );
};
