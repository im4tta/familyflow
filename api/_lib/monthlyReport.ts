import { getNextBillingDate } from '../../shared/constants.js';
import { addDays, parseISODate, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { occurrencesIn } from '../../shared/events.js';
import { monthlyShare } from '../../shared/frequency.js';
import { loanState } from '../../shared/loans.js';
import { type ReportMoney, reportMoney } from '../../shared/monthlyReport.js';
import type { FamilyEvent } from '../../shared/records.js';
import { getVaccinationStatus } from '../../shared/vaccines.js';
import type { Db } from './db.js';
import { loadUpcoming } from './familyDates.js';
import { loadLoans } from './loans.js';
import { loadBootstrap } from './models.js';

/** How far ahead the report looks for what is coming up. */
const COMING_DAYS = 30;

/**
 * The family's month, ready to be written out (api/_lib/reportPdf.ts) or tested: the month's money, the subscriptions, health
 * and what is coming up in the next 30 days. Plain data with no wording, so the same report can be made in either language.
 */
export interface MonthlyReport {
  /** "2026-10" */
  month: string;
  /** The day it was made (Phnom Penh), which is also where "coming up" starts. */
  generatedOn: string;
  /** The month is not over yet: the numbers are so far. */
  partial: boolean;
  money: ReportMoney;
  subscriptions: {
    /** What the subscriptions cost in a month. */
    monthlyCost: number;
    count: number;
    /** Charges in the next 30 days, soonest first. */
    coming: { title: string; date: string; amount: number }[];
  };
  health: {
    vaccines: { child: string; code: string; dueDate: string; overdue: boolean }[];
    appointments: { date: string; time?: string; title: string }[];
  };
  coming: {
    events: { date: string; title: string; time?: string; place?: string }[];
    dates: { date: string; title: string; kind: string; years?: number }[];
    trips: { date: string; title: string; location: string }[];
    loans: { loan: string; date: string; amount: number; currency: 'USD' | 'KHR'; late: boolean }[];
  };
}

const inWindow = (date: string, from: string, to: string) => date >= from && date <= to;

export const loadMonthlyReport = async (db: Db, month: string, now: Date = new Date()): Promise<MonthlyReport> => {
  const today = toISODate(phnomPenhDate(now));
  const until = addDays(today, COMING_DAYS);
  const todayDate = parseISODate(today);
  const [boot, events, dates, loanData] = await Promise.all([
    loadBootstrap(db, ''),
    db.query<{ data: FamilyEvent }>(`SELECT data FROM family_records WHERE collection = 'familyEvent'`),
    loadUpcoming(db, today, COMING_DAYS),
    loadLoans(db),
  ]);
  const { expenses, health, trips, caregivers } = boot.data;
  const children = caregivers.filter((c) => c.role === 'Child');

  const subs = expenses.filter((e) => e.isSubscription && e.status === 'Active');
  return {
    month,
    generatedOn: today,
    partial: today.startsWith(month),
    money: reportMoney(expenses, month, today, boot.settings?.monthlyBudget ?? 0, boot.settings?.monthlyIncome ?? 0),
    subscriptions: {
      monthlyCost: subs.reduce((sum, s) => sum + s.amount * monthlyShare(s.frequency), 0),
      count: subs.length,
      coming: subs
        .map((s) => ({ title: s.title, date: toISODate(getNextBillingDate(s.date, s.frequency, todayDate)), amount: s.amount }))
        .filter((s) => inWindow(s.date, today, until))
        .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)),
    },
    health: {
      vaccines: children.flatMap((child) => {
        const status = getVaccinationStatus(child, health, children.length, todayDate, COMING_DAYS);
        return status ? [...status.overdue, ...status.upcoming].map((v) => ({ child: child.name, code: v.name, dueDate: v.dueDate, overdue: v.overdue })) : [];
      }),
      appointments: health
        .filter((h) => h.status === 'Scheduled' && inWindow(h.date, today, until))
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
        .map((h) => ({ date: h.date, time: h.time, title: h.title })),
    },
    coming: {
      events: events
        .flatMap(({ data: e }) =>
          occurrencesIn(e, today, until).map((o) => ({
            date: o.date < today ? today : o.date,
            title: e.title,
            time: e.time || undefined,
            place: e.place || undefined,
          })),
        )
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title)),
      dates: dates.map((d) => ({ date: d.date, title: d.title, kind: d.kind, years: d.years })),
      trips: trips
        .filter((t) => (t.status === 'Upcoming' || t.status === 'Planning') && inWindow(t.startDate, today, until))
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .map((t) => ({ date: t.startDate, title: t.title, location: t.location })),
      loans: loanData.loans.flatMap((loan) => {
        const next = loanState(loan, loanData.payments, today).next;
        return next && next.date <= until ? [{ loan: loan.name, date: next.date, amount: next.payment, currency: loan.currency, late: next.days < 0 }] : [];
      }),
    },
  };
};
