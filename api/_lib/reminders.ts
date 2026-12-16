import { weekStart } from '../../shared/board.js';
import { nextChargeDate, usdToRiel } from '../../shared/constants.js';
import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { daysBetween, formatUsd, payoutDateOf, payoutStage, policyStatus, reminderStage } from '../../shared/policy.js';
import { monthStatus, savingsReminderStage } from '../../shared/savings.js';
import type { Caregiver, MedicalRecord } from '../../shared/types.js';
import { getVaccinationStatus } from '../../shared/vaccines.js';
import { billReminderStage, unpaidBill } from '../../shared/water.js';
import { runMonthlyBackup } from './backup.js';
import { readBoardState } from './board.js';
import { checkBudget, weeklySummary } from './budget.js';
import { runChoreTick } from './choreTick.js';
import type { Db } from './db.js';
import { sendMorningMessages } from './digest.js';
import { remindFamilyDates } from './familyDates.js';
import { morningPush } from './healthBrief.js';
import { remindAfterIllness, remindIllness } from './illnessReminders.js';
import { remindLoans } from './loans.js';
import { remindMedicine } from './medicineReminders.js';
import { creditAllowances } from './pocket.js';
import { loadPolicies } from './policies.js';
import { notify } from './push.js';
import { remindRecords } from './recordReminders.js';
import { generateRecurringExpenses } from './recurring.js';
import { loadSavings } from './savings.js';
import { remindSchool } from './schoolReminders.js';
import { remindSupplies } from './shopping.js';
import { remindSubscriptions } from './subscriptionReminders.js';
import { remindTripTasks } from './tripPlan.js';
import { remindUsualBills } from './usualBills.js';

const isoWeek = (d: Date): string => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)}`;
};

// Amounts are stored in USD; riel payments also keep the exact riel, which is what the family sees.
const money = (usd: number, currency?: string, riel?: number | null) =>
  currency === 'KHR' ? `${(riel ?? usdToRiel(usd)).toLocaleString('en-US')}៛` : `$${usd.toFixed(2)}`;

/**
 * Daily job (Vercel Cron). Creates the day's reminders: appointments, trips, vaccines that are due, subscription
 * renewals and loan payments. Every reminder has a dedupe key, so running it twice never notifies twice.
 */
export const runReminders = async (db: Db, now: Date = new Date()) => {
  const today = phnomPenhDate(now);
  const todayS = toISODate(today);
  const tomorrowS = addDays(todayS, 1);
  const sent: string[] = [];
  const send = async (input: Parameters<typeof notify>[1]) => {
    if (await notify(db, input)) sent.push(input.dedupeKey ?? input.kind);
  };

  const generated = await generateRecurringExpenses(db, today);

  const [healthRows, tripRows, careRows, subRows] = await db.batch([
    { text: `SELECT id, type, title, date, reminderdate, status, memberid FROM health_records` },
    { text: `SELECT id, title, startdate, status FROM trips WHERE status IN ('Upcoming','Planning') AND startdate IN ($1,$2)`, params: [todayS, tomorrowS] },
    { text: `SELECT id, name, role, dateofbirth FROM caregivers` },
    { text: `SELECT id, title, amount, date, frequency, currency, riel, trial_ends FROM expenses WHERE issubscription = TRUE AND status = 'Active'` },
  ]);

  // Appointments and explicit reminders
  for (const h of healthRows) {
    const open = h.status === 'Scheduled' || h.status === 'Active';
    if (open && h.status === 'Scheduled' && h.date === todayS)
      await send({ kind: 'visitToday', params: { title: h.title, module: 'Health' }, url: `/health?open=${h.id}`, dedupeKey: `visit:${h.id}:${todayS}` });
    if (open && h.status === 'Scheduled' && h.date === tomorrowS)
      await send({
        kind: 'visitTomorrow',
        params: { title: h.title, module: 'Health' },
        url: `/health?open=${h.id}`,
        dedupeKey: `visit1:${h.id}:${tomorrowS}`,
      });
    if (open && h.reminderdate === todayS)
      await send({ kind: 'healthReminder', params: { title: h.title, module: 'Health' }, url: `/health?open=${h.id}`, dedupeKey: `rem:${h.id}:${todayS}` });
  }

  // Trips
  for (const t of tripRows) {
    const isToday = t.startdate === todayS;
    await send({
      kind: isToday ? 'tripToday' : 'tripTomorrow',
      params: { title: t.title, module: 'Planning' },
      url: '/planning',
      dedupeKey: `trip:${t.id}:${t.startdate}`,
    });
  }

  // Vaccines: one digest per child per week instead of one push per shot
  const children: Caregiver[] = careRows
    .filter((c) => c.role === 'Child')
    .map((c) => ({
      id: c.id,
      name: c.name,
      role: 'Child',
      phone: '',
      email: '',
      accessLevel: 'ViewOnly',
      lastActive: '',
      dateOfBirth: c.dateofbirth || undefined,
    }));
  const records = healthRows.map(
    (h): MedicalRecord => ({ id: h.id, type: h.type, title: h.title, date: h.date, status: h.status, memberId: h.memberid || undefined }),
  );
  for (const child of children) {
    const status = getVaccinationStatus(child, records, children.length, today, 14);
    const due = status ? [...status.overdue, ...status.upcoming] : [];
    if (!status || due.length === 0) continue;
    const name = child.name.replace(/\s*\(.*\)$/, '');
    await send({
      kind: 'vaccinesDue',
      params: { name, codes: [...new Set(due.map((v) => v.name))], module: 'Health' },
      url: `/health?open=vaccines&member=${child.id}`,
      dedupeKey: `vax:${child.id}:${isoWeek(today)}`,
    });
  }

  // Subscription renewals (tomorrow)
  for (const s of subRows) {
    const next = toISODate(nextChargeDate({ date: s.date, frequency: s.frequency, trialEnds: s.trial_ends }, today));
    // The day before a free trial ends has its own reminder (it says to cancel), so it is not also a renewal.
    if (next === tomorrowS && s.trial_ends !== next)
      await send({
        kind: 'renewalTomorrow',
        params: { title: s.title, amount: money(Number(s.amount), s.currency, s.riel == null ? null : Number(s.riel)), module: 'Finance' },
        url: `/finance?open=${s.id}&type=Expense`,
        dedupeKey: `renew:${s.id}:${next}`,
      });
  }

  // Loan instalments (the house and any other loan): at each lead time, on the day, and while one is late
  sent.push(...(await remindLoans(db, todayS)));

  // Insurance premiums (Family Board → Plan): a reminder 30, 14, 7, 3 and 1 days before, on the day, and again while it is
  // overdue, until the payment is recorded; and the payout, when the child reaches the payout age.
  // With a payer set, the reminders go to them first and to everyone once a premium is late enough (the safety net).
  for (const policy of await loadPolicies(db)) {
    if (!policy.remind || policy.completedOn) continue;
    const status = policyStatus(policy, policy.payments, todayS);
    const stage = status.focusDays === null ? null : reminderStage(status.focusDays);
    if (status.focus && status.focusDays !== null && stage) {
      const late = status.focusDays < 0;
      const escalated = late && Math.abs(status.focusDays) >= (policy.backupAfterDays ?? 3);
      const payer = policy.payerUsername;
      await send({
        kind: late ? 'policyOverdue' : 'policyDue',
        params: {
          title: policy.title,
          amount: formatUsd(policy.premium * (late ? status.overdue.length : 1)),
          days: Math.abs(status.focusDays),
          module: 'Board',
        },
        url: '/board?tab=plan',
        audience: payer && !escalated ? payer : null,
        dedupeKey: `policy:${policy.id}:${status.focus}:${stage}${payer ? (escalated ? ':all' : ':payer') : ''}`,
      });
    }
    const child = careRows.find((c) => c.id === policy.childId);
    const payout = payoutDateOf(policy, child?.dateofbirth);
    const payoutIn = payout ? daysBetween(todayS, payout) : null;
    const payoutKey = payoutIn === null ? null : payoutStage(payoutIn);
    if (payout && payoutIn !== null && payoutKey)
      await send({
        kind: 'policyPayout',
        params: {
          title: policy.title,
          name: (child?.name ?? '').replace(/\s*\(.*\)$/, ''),
          amount: policy.payoutAmount ? formatUsd(policy.payoutAmount) : '',
          days: payoutIn,
          module: 'Board',
        },
        url: '/board?tab=plan',
        dedupeKey: `policy:${policy.id}:${payout}:${payoutKey}`,
      });
  }

  // Water bills marked unpaid: a reminder 7, 3 and 1 days before the pay-by date, on the day, and again while it is late,
  // until it is marked paid. (A bill typed in after paying is not tracked.)
  for (const bill of await db.query(
    `SELECT id, title, date, amount, currency, riel, bill FROM expenses WHERE category = 'Water' AND bill @> '{"paid": false}'::jsonb`,
  )) {
    const unpaid = unpaidBill({ date: String(bill.date), bill: bill.bill }, todayS);
    const stage = unpaid ? billReminderStage(unpaid.days) : null;
    if (!unpaid || !stage) continue;
    await send({
      kind: unpaid.days < 0 ? 'billOverdue' : 'billDue',
      params: {
        title: bill.title,
        amount: money(Number(bill.amount), bill.currency, bill.riel == null ? null : Number(bill.riel)),
        days: Math.abs(unpaid.days),
        module: 'Finance',
      },
      url: '/finance',
      dedupeKey: `bill:${bill.id}:${unpaid.due}:${stage}`,
    });
  }

  // Savings (Family Board → Plan → Savings): on payday, and again three and seven days later, while the month's saving is not made.
  for (const goal of await loadSavings(db)) {
    if (!goal.remind || goal.completedOn) continue;
    const status = monthStatus(goal, goal.entries, todayS);
    const stage = savingsReminderStage(status, todayS);
    if (!stage) continue;
    await send({
      kind: stage.late >= 3 ? 'savingsLate' : 'savingsDue',
      params: { title: goal.title, amount: formatUsd(Math.max(0, status.planned - status.saved)), days: stage.late, module: 'Board' },
      url: '/board?tab=plan&view=savings',
      dedupeKey: `savings:${goal.id}:${stage.key}`,
    });
  }

  // Sunday: the weekly family meeting, unless this week's was already held.
  if (today.getDay() === 0 && children.length) {
    const week = weekStart(todayS);
    const held = (await readBoardState(db)).meetings?.some((m) => m.week === week);
    if (!held) await send({ kind: 'familyMeeting', params: { module: 'Board' }, url: '/board?tab=ledger', dedupeKey: `meeting:${week}` });
  }

  // Birthdays, the wedding anniversary and other yearly dates, at the lead times the family chose.
  sent.push(...(await remindFamilyDates(db, todayS)));
  sent.push(...(await remindTripTasks(db, todayS)));

  // Bills paid every month at about the same day: told when one is near its usual day, or looks forgotten.
  sent.push(...(await remindUsualBills(db, todayS)));
  // Each child's weekly pocket money, on its weekday.
  sent.push(...(await creditAllowances(db, todayS)));
  // Home supplies that are probably running out go on the shopping list.
  sent.push(...(await remindSupplies(db, todayS)));
  sent.push(...(await remindSchool(db, todayS)));
  sent.push(...(await remindRecords(db, todayS)));
  sent.push(...(await remindSubscriptions(db, todayS)));

  // Recurring tasks falling due today (the same job can also be run every few minutes: see choreTick.ts).
  sent.push(...(await runChoreTick(db, now)).created.map((id) => `chore:${id}`));
  sent.push(...(await remindMedicine(db, now)));
  sent.push(...(await remindIllness(db, now)));
  sent.push(...(await remindAfterIllness(db, now)));
  // Good morning on every parent's phone: who is ill and for how long, so the day's health gets written down.
  const brief = await morningPush(db, now);
  if (brief) sent.push(brief);

  // Spending: the budget warning (if this month passed 80% / 100%) and, on Mondays, last week's summary.
  if (await checkBudget(db, now)) sent.push('budget');
  if (await weeklySummary(db, now)) sent.push('weekly');

  // Telegram only: the morning digest, and last month's report on the 1st (each chat chooses which it gets).
  const telegram = await sendMorningMessages(db, now);

  // A backup of the family's data to each admin's Telegram, once a month (a failure is told to them in the chat, not lost).
  const backups = await runMonthlyBackup(db, now).catch((e) => {
    console.error('Monthly backup failed', e);
    return 0;
  });

  return { date: todayS, generatedExpenses: generated, notifications: sent.length, keys: sent, telegram, backups };
};
