import { HOUSE_LOAN_ID } from './loans.js';
import type { Caregiver } from './types.js';

/**
 * The first steps of setting the family up, worked out from what exists, so nothing is stored and a step ticks itself off when the
 * thing is added anywhere (the screen or the assistant). A step is shown only when it can be done.
 */

export type SetupStepId = 'child' | 'birthday' | 'school' | 'subjects' | 'carLoan' | 'documents' | 'goal';

interface SetupStep {
  id: SetupStepId;
  done: boolean;
}

export interface SetupFacts {
  caregivers: readonly Pick<Caregiver, 'role' | 'dateOfBirth'>[];
  schools: number;
  subjects: number;
  /** Every loan; the house loan is there from the start, so only another one counts as the family adding theirs. */
  loans: readonly { id: string }[];
  documents: number;
  goals: number;
}

export const setupSteps = (f: SetupFacts): SetupStep[] => {
  const kids = f.caregivers.filter((c) => c.role === 'Child');
  return [
    { id: 'child', done: kids.length > 0 },
    { id: 'birthday', done: kids.length > 0 && kids.every((c) => !!c.dateOfBirth) },
    { id: 'school', done: f.schools > 0 },
    { id: 'subjects', done: f.subjects > 0 },
    { id: 'carLoan', done: f.loans.some((l) => l.id !== HOUSE_LOAN_ID) },
    { id: 'documents', done: f.documents > 0 },
    { id: 'goal', done: f.goals > 0 },
  ];
};

/** The steps still to do, in order, and how far along the family is (0-100). */
export const setupProgress = (steps: readonly SetupStep[]) => ({
  todo: steps.filter((s) => !s.done),
  percent: steps.length ? Math.round((steps.filter((s) => s.done).length / steps.length) * 100) : 100,
});
