import { ageOn } from './age.js';
import { addDays, parseISODate, toISODate } from './dates.js';

/**
 * The Italy trip plan: when to go (the year the son turns 6, 9 or 10), what it will cost, which visas and passports are
 * needed and in what order to do things. Pure functions; every number the family can see is an assumption stored in the
 * plan, with a default here that they can change (see ASSUMPTION_DEFAULTS and RULES for where each default comes from).
 */

export interface City {
  id: string;
  name: string;
  nights: number;
  /** Family room per night, in euros, at today's prices. */
  nightlyEur: number;
}

export interface Traveller {
  id: string;
  name: string;
  /** The family profile this traveller is (their date of birth is read from there). */
  memberId?: string;
  /** Used when the traveller is not in the family profile. */
  dob?: string;
  nationality: string;
  /** Whether a Schengen visa is needed (a Cambodian passport needs one). */
  visaNeeded: boolean;
}

export interface Assumptions {
  usdPerEur: number;
  /** Yearly price rise applied to every euro cost until the trip. */
  inflationPct: number;
  /** Extra on top for things that were not planned. */
  contingencyPct: number;
  flightAdultEur: number;
  /** A child's fare as a share of an adult's (children under 12). */
  flightChildPct: number;
  foodAdultEur: number;
  foodChildEur: number;
  sightsAdultEur: number;
  sightsChildEur: number;
  /** Metro, buses and taxis inside the cities, per person per day. */
  localAdultEur: number;
  localChildEur: number;
  /** One high-speed train journey between two cities, per adult. */
  trainLegAdultEur: number;
  trainChildPct: number;
  /** Rome → Florence → Venice is 2 journeys. */
  trainLegs: number;
  /** Tourist tax per adult per night (children are usually exempt). */
  cityTaxAdultEur: number;
  insuranceAdultEur: number;
  insuranceChildEur: number;
  /** The visa application centre's own charge per applicant, on top of the consular fee. */
  vfsFeeEur: number;
  passportAdultUsd: number;
  passportChildUsd: number;
  passportPhotosUsd: number;
  /** Airport transfers, SIM cards and the like, for the whole trip. */
  transfersEur: number;
  /** How long before departure the family plans to apply for visas. */
  visaApplyDaysBefore: number;
}

export interface Task {
  id: string;
  /** Set for the built-in tasks so they show in the app's language; cleared once the family edits the title. */
  key?: string;
  title: string;
  /** Due this many days before departure. */
  offsetDays: number;
  done: boolean;
  owner?: string;
  note?: string;
}

export type DocKind = 'passport' | 'visa' | 'insurance' | 'other';
export type DocStatus = 'todo' | 'working' | 'done';

/** A document and where it stands. Only the status and an expiry date are kept: never passport numbers or scans. */
export interface PlanDoc {
  id: string;
  key?: string;
  kind: DocKind;
  label: string;
  travellerId?: string;
  status: DocStatus;
  expiry?: string;
  note?: string;
}

export interface Extra {
  id: string;
  label: string;
  amountUsd: number;
}

export interface TripPlan {
  id: string;
  /** Empty means the default name in the app's language. */
  title: string;
  /** The child whose age picks the year. */
  childId?: string;
  /** Go in the year the child turns this age. */
  scenarioAge: number;
  /** 1–12. */
  startMonth: number;
  cities: City[];
  travellers: Traveller[];
  assumptions: Assumptions;
  tasks: Task[];
  docs: PlanDoc[];
  extras: Extra[];
  /** The savings goal that pays for the trip (Family board → Plan → Savings). */
  savingsGoalId?: string;
  note?: string;
}

/** Ages the family is weighing. */
export const SCENARIO_AGES = [6, 9, 10] as const;

/**
 * Where each default comes from. These are estimates, not quotes: the family changes any of them in the plan.
 * Checked 2026-10 against the sources listed in RULES.
 */
export const ASSUMPTION_DEFAULTS: Assumptions = {
  usdPerEur: 1.1,
  inflationPct: 3,
  contingencyPct: 10,
  flightAdultEur: 900,
  flightChildPct: 75,
  foodAdultEur: 40,
  foodChildEur: 22,
  sightsAdultEur: 25,
  sightsChildEur: 10,
  localAdultEur: 8,
  localChildEur: 4,
  trainLegAdultEur: 45,
  trainChildPct: 50,
  trainLegs: 2,
  cityTaxAdultEur: 4,
  insuranceAdultEur: 60,
  insuranceChildEur: 40,
  vfsFeeEur: 25,
  passportAdultUsd: 100,
  passportChildUsd: 80,
  passportPhotosUsd: 5,
  transfersEur: 80,
  visaApplyDaysBefore: 90,
};

/** The rules of the Schengen visa that decide the timeline and the fees. */
export const RULES = {
  /** Consular fee per applicant in euros: under 6 free, 6 to 11 half price, 12 and over full (in force since 11 June 2024). */
  visaFee: (ageAtApplication: number): number => (ageAtApplication < 6 ? 0 : ageAtApplication < 12 ? 45 : 90),
  /** An application may be lodged at most six months before the trip and (to be admissible) at least 15 days before it. */
  applyEarliestMonths: 6,
  applyLatestDays: 15,
  /** The passport must be valid at least three months after the day the trip ends. */
  passportValidMonthsAfter: 3,
  /** Minimum medical cover the Schengen visa asks for, in euros. */
  insuranceMinEur: 30_000,
  /** Fares for children and children's entry prices change at this age. */
  childPricingBelow: 12,
  sources: [
    { label: 'Schengen visa fees (consular fee, children)', url: 'https://www.immihelp.com/schengen-visa-application-fees' },
    { label: 'Italian Embassy in Bangkok: visas for Cambodia go through VFS Global (Phnom Penh centre)', url: 'https://ambbangkok.esteri.it/en/?p=4645' },
    { label: 'Italy trip costs 2026 (daily budgets, tourist tax)', url: 'https://www.theworldwasherefirst.com/italy-trip-cost/' },
  ],
} as const;

// ---------- dates and ages ----------

/** Middle of the month: far enough from its ends that "the month he is N" is unambiguous. */
const DEPARTURE_DAY = 15;

const pad = (n: number) => String(n).padStart(2, '0');

/** The departure date in the year the child turns `age`, in `month` (1–12): the one 15th of that month on which the child is exactly that age. */
export const departureFor = (dob: string, age: number, month: number): string | null => {
  const born = ageOn(dob, '9999-12-31');
  if (!born) return null;
  const birthYear = Number(dob.slice(0, 4));
  for (let year = birthYear + age - 1; year <= birthYear + age + 1; year++) {
    const day = `${year}-${pad(month)}-${pad(DEPARTURE_DAY)}`;
    if (ageOn(dob, day)?.years === age) return day;
  }
  return null;
};

/** Whole trip length in days (nights + 1). */
export const tripDays = (cities: readonly City[]): number => cities.reduce((n, c) => n + Math.max(0, c.nights), 0) + 1;
const tripNights = (cities: readonly City[]): number => cities.reduce((n, c) => n + Math.max(0, c.nights), 0);

/** `months` calendar months before an ISO date (clamped to the month's end). */
export const monthsBefore = (iso: string, months: number): string => {
  const d = parseISODate(iso);
  const out = new Date(d.getFullYear(), d.getMonth() - months, d.getDate());
  if (out.getDate() !== d.getDate()) out.setDate(0);
  return toISODate(out);
};

const monthsAfter = (iso: string, months: number): string => monthsBefore(iso, -months);

export interface VisaWindow {
  /** The first day an application can be lodged. */
  earliest: string;
  /** The day the family plans to apply. */
  planned: string;
  /** The last day an application is accepted at all. */
  latest: string;
}

export const visaWindow = (departure: string, applyDaysBefore: number): VisaWindow => ({
  earliest: monthsBefore(departure, RULES.applyEarliestMonths),
  planned: addDays(departure, -applyDaysBefore),
  latest: addDays(departure, -RULES.applyLatestDays),
});

/** A problem with a passport's expiry date for this trip, or null when it is fine (or not entered). */
export const passportProblem = (expiry: string | undefined, tripEnd: string): 'expired' | 'tooSoon' | null => {
  if (!expiry) return null;
  if (expiry < tripEnd) return 'expired';
  return expiry < monthsAfter(tripEnd, RULES.passportValidMonthsAfter) ? 'tooSoon' : null;
};

// ---------- the estimate ----------

export interface ResolvedTraveller extends Traveller {
  /** Date of birth, from the family profile when linked. */
  birth?: string;
  ageAtDeparture: number | null;
  child: boolean;
}

export interface BudgetLine {
  key: string;
  /** Translation key for the line's name. */
  label: string;
  /** Total in euros at the prices of the trip (after inflation), for lines paid in euros. */
  eur: number;
  /** Total in US dollars for lines paid in dollars (passports). */
  usd: number;
  /** The same line in US dollars, whichever currency it is paid in. */
  totalUsd: number;
  /** Which assumptions the line comes from (for the edit sheet). */
  fields: (keyof Assumptions)[];
}

export interface Estimate {
  departure: string;
  returnDate: string;
  days: number;
  nights: number;
  yearsAway: number;
  /** Price rise between today and the trip (1.00 means none). */
  inflation: number;
  travellers: ResolvedTraveller[];
  lines: BudgetLine[];
  extras: Extra[];
  subtotalUsd: number;
  contingencyUsd: number;
  totalUsd: number;
  /** Months from today to the departure, at least 1. */
  monthsLeft: number;
  /** What to put aside each month to have it all by the departure. */
  perMonthUsd: number;
  /** True when no date of birth is known for the child, so the year could not be worked out. */
  needsChildBirth: boolean;
  visa: VisaWindow;
  /** Visa fees (euros, consular fee only), by traveller. */
  visaFees: { travellerId: string; ageAtApplication: number | null; eur: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Joins each traveller with their date of birth (from the profile when linked) and works out their age on a date. */
const resolveTravellers = (travellers: readonly Traveller[], birthOf: (memberId: string) => string | undefined, on: string): ResolvedTraveller[] =>
  travellers.map((t) => {
    const birth = (t.memberId ? birthOf(t.memberId) : undefined) || t.dob || undefined;
    const age = ageOn(birth, on);
    return { ...t, birth, ageAtDeparture: age ? age.years : null, child: age ? age.years < RULES.childPricingBelow : false };
  });

/**
 * What the trip costs. `birthOf` finds a family member's date of birth; `today` is the day the estimate is made. The
 * departure is the 15th of the chosen month in the year the child turns the scenario's age; without a child's date of birth
 * it is the next such month at least six months away.
 */
export const estimate = (plan: TripPlan, today: string, birthOf: (memberId: string) => string | undefined): Estimate => {
  const a = plan.assumptions;
  const birthOfTraveller = (t: Traveller) => (t.memberId ? birthOf(t.memberId) : undefined) || t.dob || undefined;
  const isYoung = (t: Traveller) => {
    const age = ageOn(birthOfTraveller(t), today);
    return !!age && age.years < RULES.childPricingBelow;
  };
  const child = plan.travellers.find((t) => t.id === plan.childId) ?? plan.travellers.find(isYoung);
  const childBirth = child ? birthOfTraveller(child) : undefined;
  let departure = childBirth ? departureFor(childBirth, plan.scenarioAge, plan.startMonth) : null;
  const needsChildBirth = !departure;
  if (!departure) {
    const year = Number(today.slice(0, 4));
    const thisYear = `${year}-${pad(plan.startMonth)}-${pad(DEPARTURE_DAY)}`;
    departure = thisYear >= monthsAfter(today, 6) ? thisYear : `${year + 1}-${pad(plan.startMonth)}-${pad(DEPARTURE_DAY)}`;
  }
  const days = tripDays(plan.cities);
  const nights = tripNights(plan.cities);
  const returnDate = addDays(departure, days - 1);
  const yearsAway = Math.max(0, (parseISODate(departure).getTime() - parseISODate(today).getTime()) / (365.25 * 86_400_000));
  const inflation = (1 + a.inflationPct / 100) ** yearsAway;
  const travellers = resolveTravellers(plan.travellers, birthOf, departure);
  const adults = travellers.filter((t) => !t.child);
  const kids = travellers.filter((t) => t.child);

  const eurLine = (key: string, label: string, eur: number, fields: (keyof Assumptions)[]): BudgetLine => {
    const total = round2(eur * inflation);
    return { key, label, eur: total, usd: 0, totalUsd: round2(total * a.usdPerEur), fields };
  };

  const flights = adults.length * a.flightAdultEur + kids.length * a.flightAdultEur * (a.flightChildPct / 100);
  const stay = plan.cities.reduce((sum, c) => sum + Math.max(0, c.nights) * c.nightlyEur, 0);
  const food = days * (adults.length * a.foodAdultEur + kids.length * a.foodChildEur);
  const sights = days * (adults.length * a.sightsAdultEur + kids.length * a.sightsChildEur);
  const local = days * (adults.length * a.localAdultEur + kids.length * a.localChildEur);
  const trains = a.trainLegs * (adults.length * a.trainLegAdultEur + kids.length * a.trainLegAdultEur * (a.trainChildPct / 100));
  const cityTax = nights * adults.length * a.cityTaxAdultEur;
  const insurance = adults.length * a.insuranceAdultEur + kids.length * a.insuranceChildEur;

  // Consular fee by age on the day of the application, which is not subject to the yearly price rise.
  const applyOn = addDays(departure, -a.visaApplyDaysBefore);
  const visaFees = travellers.map((t) => {
    const age = ageOn(t.birth, applyOn);
    return { travellerId: t.id, ageAtApplication: age ? age.years : null, eur: t.visaNeeded ? RULES.visaFee(age ? age.years : 99) : 0 };
  });
  const applicants = travellers.filter((t) => t.visaNeeded).length;
  const consular = visaFees.reduce((n, f) => n + f.eur, 0);
  const visaLine: BudgetLine = {
    key: 'visa',
    label: 'tripLineVisa',
    eur: round2(consular + applicants * a.vfsFeeEur * inflation),
    usd: 0,
    totalUsd: round2((consular + applicants * a.vfsFeeEur * inflation) * a.usdPerEur),
    fields: ['vfsFeeEur', 'visaApplyDaysBefore'],
  };

  // A passport still to be done costs its fee (a child's is cheaper), plus photos.
  const passportOpen = (t: ResolvedTraveller) => plan.docs.some((d) => d.kind === 'passport' && d.travellerId === t.id && d.status !== 'done');
  const passports = travellers.filter(passportOpen);
  const passportUsd = passports.reduce((n, t) => n + (t.child ? a.passportChildUsd : a.passportAdultUsd) + a.passportPhotosUsd, 0);

  const lines: BudgetLine[] = [
    eurLine('flights', 'tripLineFlights', flights, ['flightAdultEur', 'flightChildPct']),
    eurLine('stay', 'tripLineStay', stay, []),
    eurLine('food', 'tripLineFood', food, ['foodAdultEur', 'foodChildEur']),
    eurLine('sights', 'tripLineSights', sights, ['sightsAdultEur', 'sightsChildEur']),
    eurLine('trains', 'tripLineTrains', trains, ['trainLegAdultEur', 'trainChildPct', 'trainLegs']),
    eurLine('local', 'tripLineLocal', local, ['localAdultEur', 'localChildEur']),
    eurLine('cityTax', 'tripLineCityTax', cityTax, ['cityTaxAdultEur']),
    eurLine('insurance', 'tripLineInsurance', insurance, ['insuranceAdultEur', 'insuranceChildEur']),
    eurLine('transfers', 'tripLineTransfers', a.transfersEur, ['transfersEur']),
    visaLine,
    {
      key: 'passports',
      label: 'tripLinePassports',
      eur: 0,
      usd: round2(passportUsd),
      totalUsd: round2(passportUsd),
      fields: ['passportAdultUsd', 'passportChildUsd', 'passportPhotosUsd'] as (keyof Assumptions)[],
    },
  ].filter((l) => l.totalUsd > 0);

  const extrasUsd = plan.extras.reduce((n, e) => n + e.amountUsd, 0);
  const subtotalUsd = round2(lines.reduce((n, l) => n + l.totalUsd, 0) + extrasUsd);
  const contingencyUsd = round2(subtotalUsd * (a.contingencyPct / 100));
  const totalUsd = round2(subtotalUsd + contingencyUsd);
  const monthsLeft = Math.max(1, Math.round(yearsAway * 12));
  return {
    departure,
    returnDate,
    days,
    nights,
    yearsAway,
    inflation,
    travellers,
    lines,
    extras: plan.extras,
    subtotalUsd,
    contingencyUsd,
    totalUsd,
    monthsLeft,
    perMonthUsd: Math.ceil(totalUsd / monthsLeft),
    needsChildBirth,
    visa: visaWindow(departure, a.visaApplyDaysBefore),
    visaFees,
  };
};

/** The same plan for each age being weighed, side by side. */
export const compareScenarios = (plan: TripPlan, today: string, birthOf: (memberId: string) => string | undefined, ages: readonly number[] = SCENARIO_AGES) =>
  ages.map((age) => ({ age, estimate: estimate({ ...plan, scenarioAge: age }, today, birthOf) }));

// ---------- tasks and documents ----------

export const taskDue = (task: Pick<Task, 'offsetDays'>, departure: string): string => addDays(departure, -task.offsetDays);

type TaskState = 'done' | 'overdue' | 'soon' | 'later';

/** Where a task stands: done, overdue, due within two weeks, or later. */
export const taskState = (task: Task, departure: string, today: string): TaskState => {
  if (task.done) return 'done';
  const due = taskDue(task, departure);
  return due < today ? 'overdue' : due <= addDays(today, 14) ? 'soon' : 'later';
};

/** The built-in tasks in the order to do them. Titles are translation keys (shown in the app's language until edited). */
const DEFAULT_TASKS: { key: string; offsetDays: number }[] = [
  { key: 'tripTaskBudget', offsetDays: 540 },
  { key: 'tripTaskPassportCheck', offsetDays: 300 },
  { key: 'tripTaskChildPassport', offsetDays: 270 },
  { key: 'tripTaskFlights', offsetDays: 150 },
  { key: 'tripTaskStay', offsetDays: 120 },
  { key: 'tripTaskDocuments', offsetDays: 100 },
  { key: 'tripTaskVfsBooking', offsetDays: 95 },
  { key: 'tripTaskSubmitVisas', offsetDays: 90 },
  { key: 'tripTaskTickets', offsetDays: 75 },
  { key: 'tripTaskCollectVisas', offsetDays: 55 },
  { key: 'tripTaskInsurance', offsetDays: 45 },
  { key: 'tripTaskBank', offsetDays: 14 },
  { key: 'tripTaskOffline', offsetDays: 7 },
  { key: 'tripTaskCheckIn', offsetDays: 2 },
];

// ---------- the starting plan ----------

interface PersonLike {
  id: string;
  name: string;
  role: string;
  dateOfBirth?: string;
}

const strip = (name: string) => name.replace(/\s*\(.*\)$/, '');

/** The first age in SCENARIO_AGES the child has not reached yet (the last one when they are past all of them). */
export const nextScenarioAge = (dob: string | undefined, today: string): number => {
  const age = ageOn(dob, today)?.years;
  if (age === undefined) return SCENARIO_AGES[0];
  return SCENARIO_AGES.find((a) => a > age) ?? SCENARIO_AGES[SCENARIO_AGES.length - 1];
};

/**
 * The plan a family starts from: the two parents and the child from the family profile, Rome, Florence and Venice in April
 * for 14 days, passports done for the adults and still to do for the child, and Schengen visas needed by everyone (Cambodian
 * passports). Everything here is a starting point the family edits.
 */
export const defaultPlan = (input: { people: readonly PersonLike[]; today: string; newId: () => string }): TripPlan => {
  const { people, today, newId } = input;
  const parents = people.filter((p) => p.role === 'Parent').slice(0, 2);
  const kid = people.find((p) => p.role === 'Child');
  const traveller = (p: PersonLike): Traveller => ({ id: newId(), name: strip(p.name), memberId: p.id, nationality: 'Cambodian', visaNeeded: true });
  const travellers = [
    ...(parents.length
      ? parents.map(traveller)
      : [1, 2].map((n): Traveller => ({ id: newId(), name: `Adult ${n}`, nationality: 'Cambodian', visaNeeded: true }))),
    ...(kid ? [traveller(kid)] : [{ id: newId(), name: 'Child', nationality: 'Cambodian', visaNeeded: true }]),
  ];
  const child = travellers[travellers.length - 1];
  const doc = (d: Omit<PlanDoc, 'id'>): PlanDoc => ({ id: newId(), ...d });
  const docs: PlanDoc[] = [
    ...travellers.map((t) =>
      doc({ kind: 'passport', key: 'tripDocPassport', label: 'Passport', travellerId: t.id, status: t.id === child.id ? 'todo' : 'done' }),
    ),
    ...travellers.map((t) => doc({ kind: 'visa', key: 'tripDocVisa', label: 'Schengen visa', travellerId: t.id, status: 'todo' })),
    doc({ kind: 'insurance', key: 'tripDocInsurance', label: 'Travel insurance', status: 'todo' }),
    doc({ kind: 'other', key: 'tripDocBirthCert', label: 'Birth certificate', travellerId: child.id, status: 'todo' }),
    doc({ kind: 'other', key: 'tripDocMarriage', label: 'Marriage certificate', status: 'todo' }),
    doc({ kind: 'other', key: 'tripDocBank', label: 'Bank statements', status: 'todo' }),
    doc({ kind: 'other', key: 'tripDocEmployment', label: 'Employment letters', status: 'todo' }),
    doc({ kind: 'other', key: 'tripDocBookings', label: 'Flight and hotel reservations', status: 'todo' }),
  ];
  return {
    id: 'italy',
    title: '',
    childId: child.id,
    scenarioAge: nextScenarioAge(kid?.dateOfBirth, today),
    startMonth: 4,
    cities: [
      { id: newId(), name: 'Rome', nights: 5, nightlyEur: 170 },
      { id: newId(), name: 'Florence', nights: 4, nightlyEur: 160 },
      { id: newId(), name: 'Venice', nights: 4, nightlyEur: 220 },
    ],
    travellers,
    assumptions: { ...ASSUMPTION_DEFAULTS },
    tasks: DEFAULT_TASKS.map((t) => ({ id: newId(), key: t.key, title: '', offsetDays: t.offsetDays, done: false })),
    docs,
    extras: [],
  };
};
