import { describe, expect, it } from 'vitest';
import { type SetupFacts, setupProgress, setupSteps } from '../shared/onboarding';

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({ caregivers: [], schools: 0, subjects: 0, loans: [], documents: 0, goals: 0, ...over });
const done = (f: SetupFacts) =>
  setupSteps(f)
    .filter((s) => s.done)
    .map((s) => s.id);

describe('the first steps of setting the family up', () => {
  it('starts with everything to do', () => {
    expect(done(facts())).toEqual([]);
    expect(setupProgress(setupSteps(facts())).percent).toBe(0);
  });

  it('ticks each step off when the thing exists', () => {
    expect(done(facts({ caregivers: [{ role: 'Child' }] }))).toEqual(['child']);
    expect(done(facts({ caregivers: [{ role: 'Child', dateOfBirth: '2023-05-14' }] }))).toEqual(['child', 'birthday']);
    expect(done(facts({ schools: 1, subjects: 3, documents: 2, goals: 1 }))).toEqual(['school', 'subjects', 'documents', 'goal']);
  });

  it('wants every child to have a birthday, and ignores parents', () => {
    const two = [{ role: 'Child' as const, dateOfBirth: '2023-05-14' }, { role: 'Child' as const }, { role: 'Parent' as const, dateOfBirth: '1990-01-01' }];
    expect(done(facts({ caregivers: two }))).toEqual(['child']);
  });

  it('counts a car loan, not the house loan', () => {
    expect(done(facts({ loans: [{ id: 'house-loan' }] }))).toEqual([]);
    expect(done(facts({ loans: [{ id: 'car' }] }))).toEqual(['carLoan']);
  });

  it('reports what is left and how far along the family is', () => {
    const steps = setupSteps(facts({ caregivers: [{ role: 'Child', dateOfBirth: '2023-05-14' }], schools: 1 }));
    const p = setupProgress(steps);
    expect(p.todo.map((s) => s.id)).toEqual(['subjects', 'carLoan', 'documents', 'goal']);
    expect(p.percent).toBe(43);
    expect(setupProgress([]).percent).toBe(100);
  });
});
