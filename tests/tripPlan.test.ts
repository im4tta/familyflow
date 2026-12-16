import { describe, expect, it } from 'vitest';
import { tripPlanSchema } from '../shared/schemas';
import {
  ASSUMPTION_DEFAULTS,
  compareScenarios,
  defaultPlan,
  departureFor,
  estimate,
  monthsBefore,
  nextScenarioAge,
  passportProblem,
  RULES,
  type TripPlan,
  taskDue,
  taskState,
  tripDays,
  visaWindow,
} from '../shared/tripPlan';

const SON = '2024-04-10';
const birthOf = (id: string) => ({ son: SON, dad: '1988-01-01', mom: '1990-05-05' })[id];
const TODAY = '2026-10-13';

/** Round numbers so every figure can be checked by hand: no price rise, one euro is one dollar. */
const plan = (over: Partial<TripPlan> = {}): TripPlan => ({
  id: 'italy',
  title: '',
  childId: 'son',
  scenarioAge: 6,
  startMonth: 4,
  cities: [
    { id: 'rome', name: 'Rome', nights: 5, nightlyEur: 170 },
    { id: 'flo', name: 'Florence', nights: 4, nightlyEur: 160 },
    { id: 'ven', name: 'Venice', nights: 4, nightlyEur: 220 },
  ],
  travellers: [
    { id: 'dad', name: 'Dad', memberId: 'dad', nationality: 'Cambodian', visaNeeded: true },
    { id: 'mom', name: 'Mom', memberId: 'mom', nationality: 'Cambodian', visaNeeded: true },
    { id: 'son', name: 'Son', memberId: 'son', nationality: 'Cambodian', visaNeeded: true },
  ],
  assumptions: { ...ASSUMPTION_DEFAULTS, inflationPct: 0, usdPerEur: 1 },
  tasks: [],
  docs: [
    { id: 'p1', kind: 'passport', label: 'Passport', travellerId: 'dad', status: 'done' },
    { id: 'p2', kind: 'passport', label: 'Passport', travellerId: 'mom', status: 'done' },
    { id: 'p3', kind: 'passport', label: 'Passport', travellerId: 'son', status: 'todo' },
  ],
  extras: [],
  ...over,
});

describe('the year the son is 6, 9 or 10', () => {
  it('finds the 15th of the month on which he is exactly that age', () => {
    expect(departureFor(SON, 6, 4)).toBe('2030-04-15'); // his birthday is 10 April: by the 15th he has turned 6
    expect(departureFor(SON, 9, 4)).toBe('2033-04-15');
    expect(departureFor(SON, 10, 4)).toBe('2034-04-15');
    // In March he has not had this year's birthday yet, so he is 6 in March 2031 (he turned 6 in April 2030, 7 in April 2031).
    expect(departureFor(SON, 6, 3)).toBe('2031-03-15');
    expect(departureFor(SON, 6, 12)).toBe('2030-12-15');
    expect(departureFor('not a date', 6, 4)).toBeNull();
  });

  it('counts trip days from the nights in each city', () => {
    expect(tripDays(plan().cities)).toBe(14);
    expect(tripDays([])).toBe(1);
  });
});

describe('visa rules and the timeline', () => {
  it('charges nothing under 6, half from 6 to 11 and full from 12', () => {
    expect([0, 5, 6, 11, 12, 40].map(RULES.visaFee)).toEqual([0, 0, 45, 45, 90, 90]);
  });

  it('works out when to apply: at most six months before, at least 15 days before, and the family’s own date between', () => {
    expect(visaWindow('2030-04-15', 90)).toEqual({ earliest: '2029-10-15', planned: '2030-01-15', latest: '2030-03-31' });
    expect(monthsBefore('2030-03-31', 1)).toBe('2030-02-28');
  });

  it('flags a passport that has expired or does not last three months beyond the trip', () => {
    expect(passportProblem('2030-04-01', '2030-04-28')).toBe('expired');
    expect(passportProblem('2030-06-01', '2030-04-28')).toBe('tooSoon');
    expect(passportProblem('2030-07-28', '2030-04-28')).toBeNull();
    expect(passportProblem('2030-08-01', '2030-04-28')).toBeNull();
    expect(passportProblem(undefined, '2030-04-28')).toBeNull();
  });
});

describe('the estimate', () => {
  const e = estimate(plan(), TODAY, birthOf);
  const line = (key: string) => e.lines.find((l) => l.key === key)?.totalUsd;

  it('puts the trip in April 2030, 14 days', () => {
    expect(e).toMatchObject({ departure: '2030-04-15', returnDate: '2030-04-28', days: 14, nights: 13, needsChildBirth: false });
    expect(e.travellers.map((t) => [t.id, t.ageAtDeparture, t.child])).toEqual([
      ['dad', 42, false],
      ['mom', 39, false],
      ['son', 6, true],
    ]);
  });

  it('adds up each line from the assumptions, with children at their own prices', () => {
    expect(line('flights')).toBe(2 * 900 + 900 * 0.75); // 2,475
    expect(line('stay')).toBe(5 * 170 + 4 * 160 + 4 * 220); // 2,370
    expect(line('food')).toBe(14 * (2 * 40 + 22)); // 1,428
    expect(line('sights')).toBe(14 * (2 * 25 + 10)); // 840
    expect(line('local')).toBe(14 * (2 * 8 + 4)); // 280
    expect(line('trains')).toBe(2 * (2 * 45 + 45 * 0.5)); // 225
    expect(line('cityTax')).toBe(13 * 2 * 4); // 104, adults only
    expect(line('insurance')).toBe(2 * 60 + 40); // 160
    expect(line('transfers')).toBe(80);
  });

  it('charges visa fees by age on the day of the application (he is still 5 then, so his is free) plus the centre’s charge for all three', () => {
    expect(e.visaFees).toEqual([
      { travellerId: 'dad', ageAtApplication: 42, eur: 90 },
      { travellerId: 'mom', ageAtApplication: 39, eur: 90 },
      { travellerId: 'son', ageAtApplication: 5, eur: 0 },
    ]);
    expect(line('visa')).toBe(180 + 3 * 25);
  });

  it('includes only the passports still to be done: the son’s, at the child price, with photos', () => {
    expect(line('passports')).toBe(80 + 5);
  });

  it('adds the contingency and says what to save each month', () => {
    expect(e.subtotalUsd).toBe(8302);
    expect(e.contingencyUsd).toBe(830.2);
    expect(e.totalUsd).toBe(9132.2);
    expect(e.monthsLeft).toBe(42);
    expect(e.perMonthUsd).toBe(Math.ceil(9132.2 / 42));
  });

  it('applies the yearly price rise to the euro costs but not to the consular fee, and converts at the chosen rate', () => {
    const p = plan({ assumptions: { ...ASSUMPTION_DEFAULTS, inflationPct: 3, usdPerEur: 1.2 } });
    const x = estimate(p, TODAY, birthOf);
    expect(x.inflation).toBeCloseTo(1.03 ** x.yearsAway, 10);
    expect(x.inflation).toBeGreaterThan(1.1);
    const flights = x.lines.find((l) => l.key === 'flights');
    expect(flights?.eur).toBeCloseTo(2475 * x.inflation, 1);
    expect(flights?.totalUsd).toBeCloseTo(2475 * x.inflation * 1.2, 1);
    // consular fee stays 180 euros; only the centre's charge rises
    expect(x.lines.find((l) => l.key === 'visa')?.eur).toBeCloseTo(180 + 75 * x.inflation, 1);
  });

  it('costs more with extras, and drops a passport line once the passport is done', () => {
    const done = plan({ docs: plan().docs.map((d) => ({ ...d, status: 'done' as const })), extras: [{ id: 'x', label: 'Gift', amountUsd: 100 }] });
    const x = estimate(done, TODAY, birthOf);
    expect(x.lines.find((l) => l.key === 'passports')).toBeUndefined();
    expect(x.subtotalUsd).toBe(8302 - 85 + 100);
  });

  it('leaves out visa costs for someone who does not need one', () => {
    const x = estimate(plan({ travellers: plan().travellers.map((t) => (t.id === 'son' ? { ...t, visaNeeded: false } : t)) }), TODAY, birthOf);
    expect(x.lines.find((l) => l.key === 'visa')?.totalUsd).toBe(180 + 2 * 25);
  });
});

describe('comparing 6, 9 and 10', () => {
  const by = Object.fromEntries(compareScenarios(plan(), TODAY, birthOf).map((s) => [s.age, s.estimate]));

  it('gives each age its own year', () => {
    expect([6, 9, 10].map((a) => by[a].departure)).toEqual(['2030-04-15', '2033-04-15', '2034-04-15']);
    expect([6, 9, 10].map((a) => by[a].travellers[2].ageAtDeparture)).toEqual([6, 9, 10]);
  });

  it('charges the child’s visa from 6 on: still 5 at the application for age 6 (free), 8 for age 9 (45), 9 for age 10 (45)', () => {
    expect([6, 9, 10].map((a) => by[a].visaFees[2].eur)).toEqual([0, 45, 45]);
  });

  it('is the same cost in euros each time at no price rise, and dearer the further away the trip is with one', () => {
    const rising = Object.fromEntries(
      compareScenarios(plan({ assumptions: { ...ASSUMPTION_DEFAULTS, usdPerEur: 1 } }), TODAY, birthOf).map((s) => [s.age, s.estimate]),
    );
    expect(rising[9].totalUsd).toBeGreaterThan(rising[6].totalUsd);
    expect(rising[10].totalUsd).toBeGreaterThan(rising[9].totalUsd);
    expect(rising[10].perMonthUsd).toBeLessThan(rising[6].perMonthUsd * 2); // more months to save, so a smaller monthly amount per euro
  });
});

describe('without the child’s date of birth', () => {
  it('still gives a trip date (the next such month at least six months away) and says the birth is missing', () => {
    const x = estimate(plan(), TODAY, () => undefined);
    expect(x.needsChildBirth).toBe(true);
    expect(x.departure).toBe('2027-04-15');
  });
});

describe('tasks', () => {
  it('are due so many days before departure, and show where they stand', () => {
    expect(taskDue({ offsetDays: 90 }, '2030-04-15')).toBe('2030-01-15');
    const task = (over = {}) => ({ id: 't', title: 'x', offsetDays: 90, done: false, ...over });
    expect(taskState(task(), '2030-04-15', '2030-01-01')).toBe('soon');
    expect(taskState(task(), '2030-04-15', '2029-06-01')).toBe('later');
    expect(taskState(task(), '2030-04-15', '2030-02-01')).toBe('overdue');
    expect(taskState(task({ done: true }), '2030-04-15', '2030-02-01')).toBe('done');
  });
});

describe('the starting plan', () => {
  const people = [
    { id: 'c2', name: 'Chanthy (Mom)', role: 'Parent', dateOfBirth: '1990-05-05' },
    { id: 'c1', name: 'Kosal (Dad)', role: 'Parent', dateOfBirth: '1988-01-01' },
    { id: 'c3', name: 'Vichea (Son)', role: 'Child', dateOfBirth: SON },
    { id: 'c4', name: 'Grandma', role: 'Grandparent' },
  ];
  let n = 0;
  const start = () => defaultPlan({ people, today: TODAY, newId: () => `id${++n}` });

  it('takes the parents and the child from the family profile, with passports done for the adults and still to do for the child', () => {
    const p = start();
    expect(p.travellers.map((t) => [t.name, t.memberId, t.visaNeeded])).toEqual([
      ['Chanthy', 'c2', true],
      ['Kosal', 'c1', true],
      ['Vichea', 'c3', true],
    ]);
    expect(p.childId).toBe(p.travellers[2].id);
    const passport = (i: number) => p.docs.find((d) => d.kind === 'passport' && d.travellerId === p.travellers[i].id)?.status;
    expect([passport(0), passport(1), passport(2)]).toEqual(['done', 'done', 'todo']);
    expect(p.docs.filter((d) => d.kind === 'visa')).toHaveLength(3);
  });

  it('starts at Rome, Florence and Venice in April for 14 days, and at age 6 for a child who is 2', () => {
    const p = start();
    expect(p.cities.map((c) => [c.name, c.nights])).toEqual([
      ['Rome', 5],
      ['Florence', 4],
      ['Venice', 4],
    ]);
    expect(tripDays(p.cities)).toBe(14);
    expect(p.startMonth).toBe(4);
    expect(p.scenarioAge).toBe(6);
    expect(p.assumptions).toEqual(ASSUMPTION_DEFAULTS);
    expect(p.tasks).toHaveLength(14);
    expect(new Set(p.tasks.map((t) => t.id)).size).toBe(14);
  });

  it('is a valid plan for the server to store, and every default is a number the family can change', () => {
    const p = start();
    expect(tripPlanSchema.safeParse(p).success).toBe(true);
    expect(tripPlanSchema.safeParse({ ...p, assumptions: { ...p.assumptions, usdPerEur: -1 } }).success).toBe(false);
    expect(tripPlanSchema.safeParse({ ...p, startMonth: 13 }).success).toBe(false);
    expect(tripPlanSchema.safeParse({ ...p, cities: [] }).success).toBe(false);
  });

  it('moves on to the next age once the child has passed one', () => {
    expect([2, 6, 7, 9, 10, 12].map((years) => nextScenarioAge(`${2026 - years}-01-01`, TODAY))).toEqual([6, 9, 9, 10, 10, 10]);
    expect(nextScenarioAge(undefined, TODAY)).toBe(6);
  });

  it('works with no family profile at all', () => {
    const p = defaultPlan({ people: [], today: TODAY, newId: () => `x${++n}` });
    expect(p.travellers.map((t) => t.name)).toEqual(['Adult 1', 'Adult 2', 'Child']);
    expect(tripPlanSchema.safeParse(p).success).toBe(true);
  });
});
