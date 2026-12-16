import { nextChargeDate } from '../../shared/constants.js';
import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { refillStats } from '../../shared/gas.js';
import { renderNotification } from '../../shared/notifCopy.js';
import { formatUsd, policyStatus } from '../../shared/policy.js';
import type { Caregiver, MedicalRecord } from '../../shared/types.js';
import { getVaccinationStatus } from '../../shared/vaccines.js';
import { unpaidBill } from '../../shared/water.js';
import { COPY, EXPENSE_COLUMNS, expenseFromRow, type Lang, money, type Pref, usd } from './botCommon.js';
import { briefLines, loadBriefExtras, worthSaying } from './briefExtras.js';
import { monthSpending } from './budget.js';
import type { Db } from './db.js';
import { attentionLines, loadAttention } from './familyAttention.js';
import { loadUpcoming } from './familyDates.js';
import { healthBrief } from './healthBrief.js';
import { pdfCaption, reportMaker } from './monthlyPdf.js';
import { loadPolicies } from './policies.js';
import { buildReport, reportButtons } from './report.js';
import { reportFileName } from './reportPdf.js';
import { sendDocument, sendMessage, telegramConfigured } from './telegram.js';

/**
 * The bot's own morning messages, sent by the daily cron (08:00 in Phnom Penh): a digest of the day for chats that
 * keep it on, and on the 1st last month's report. Each is recorded in the chat log first, so a second cron run that
 * day sends nothing.
 */

/** True the first time `key` is claimed for this chat (the log is kept 30 days, longer than any key is reused). */
/** Whether `key` has already been claimed for this chat (without claiming it). */
const claimed = async (db: Db, chatId: number, key: string) =>
  (await db.query(`SELECT 1 FROM telegram_log WHERE chat_id = $1::bigint AND role = 'sent' AND text = $2::text LIMIT 1`, [chatId, key])).length > 0;

const claim = async (db: Db, chatId: number, key: string) =>
  (
    await db.query(
      `INSERT INTO telegram_log (chat_id, role, text) SELECT $1::bigint, 'sent', $2::text
       WHERE NOT EXISTS (SELECT 1 FROM telegram_log WHERE chat_id = $1::bigint AND role = 'sent' AND text = $2::text) RETURNING id`,
      [chatId, key],
    )
  ).length > 0;

/** What the day holds, in each language. Null when there is nothing to say beyond the spending numbers. */
const digest = async (db: Db, now: Date) => {
  const today = phnomPenhDate(now);
  const todayS = toISODate(today);
  const yesterday = addDays(todayS, -1);
  const [visits, trips, subs, care, vaccines, gas, spent] = await db.batch([
    { text: `SELECT title, time FROM health_records WHERE status = 'Scheduled' AND date = $1 ORDER BY time NULLS FIRST, title`, params: [todayS] },
    { text: `SELECT title FROM trips WHERE status IN ('Upcoming','Planning') AND startdate = $1`, params: [todayS] },
    { text: `SELECT title, amount, date, frequency, currency, riel, trial_ends FROM expenses WHERE issubscription = TRUE AND status = 'Active'` },
    { text: `SELECT id, name, dateofbirth FROM caregivers WHERE role = 'Child'` },
    { text: `SELECT id, type, title, date, status, memberid FROM health_records WHERE type = 'Vaccine'` },
    { text: `SELECT ${EXPENSE_COLUMNS} FROM expenses WHERE category = 'Gas'` },
    { text: `SELECT coalesce(sum(amount), 0)::float AS total FROM expenses WHERE date = $1 AND issubscription IS NOT TRUE`, params: [yesterday] },
  ]);
  const renewals = subs.filter((s) => toISODate(nextChargeDate({ date: s.date, frequency: s.frequency, trialEnds: s.trial_ends }, today)) === todayS);
  const children = care.map(
    (c): Caregiver => ({
      id: c.id,
      name: c.name,
      role: 'Child',
      phone: '',
      email: '',
      accessLevel: 'ViewOnly',
      lastActive: '',
      dateOfBirth: c.dateofbirth || undefined,
    }),
  );
  const records = vaccines.map(
    (h): MedicalRecord => ({ id: h.id, type: h.type, title: h.title, date: h.date, status: h.status, memberId: h.memberid || undefined }),
  );
  // Due today or already overdue; the weekly vaccine reminder covers what is coming up.
  const due = children.flatMap((child) => {
    const status = getVaccinationStatus(child, records, children.length, today, 0);
    return status?.overdue.length
      ? [{ name: child.name.replace(/\s*\(.*\)$/, ''), codes: status.overdue.map((v) => v.name), late: status.overdue.some((v) => v.dueDate < todayS) }]
      : [];
  });
  const refill = refillStats(gas.map(expenseFromRow), todayS).nextRefill;
  const gasDue = refill && refill <= todayS ? refill : null;
  // Insurance premiums (Family Board → Plan) due within a week, or late.
  const premiums = (await loadPolicies(db)).flatMap((p) => {
    const status = policyStatus(p, p.payments, todayS);
    return p.remind && status.focusDays !== null && status.focusDays <= 7
      ? [{ title: p.title, amount: formatUsd(p.premium * Math.max(1, status.overdue.length)), days: status.focusDays }]
      : [];
  });
  // Water bills marked unpaid that are due within a week, or late.
  const bills = (
    await db.query(`SELECT title, date, amount, currency, riel, bill FROM expenses WHERE category = 'Water' AND bill @> '{"paid": false}'::jsonb`)
  ).flatMap((b) => {
    const unpaid = unpaidBill({ date: String(b.date), bill: b.bill }, todayS);
    return unpaid && unpaid.days <= 7
      ? [{ title: b.title, amount: money(Number(b.amount), b.currency, b.riel == null ? null : Number(b.riel)), days: unpaid.days }]
      : [];
  });
  // Birthdays and anniversaries today or tomorrow.
  const specials = await loadUpcoming(db, todayS, 1);
  // School, loans, documents and goals: what is late, due today or due tomorrow.
  const attention = (await loadAttention(db, todayS)).filter((a) => a.severity !== 'soon' || a.days <= 1);
  // The family's own events today and tomorrow, pocket money requests waiting, and the shopping list.
  const extras = await loadBriefExtras(db, todayS, now);
  // Who is ill and how they are, and who is due to be weighed.
  const health = await healthBrief(db, now);
  if (
    !health.count &&
    !visits.length &&
    !trips.length &&
    !renewals.length &&
    !due.length &&
    !gasDue &&
    !premiums.length &&
    !bills.length &&
    !specials.length &&
    !attention.length &&
    !worthSaying(extras)
  )
    return null;

  const { total, budget } = await monthSpending(db, now);
  return (lang: Lang) => {
    const t = COPY[lang];
    return [
      t.digestTitle(todayS),
      ...specials.map((o) => {
        const params = { title: o.title, name: o.title, days: o.days, years: o.years, dateKind: o.kind };
        return `${o.kind === 'birthday' ? '🎂' : '💞'} ${renderNotification(lang, o.kind === 'birthday' ? 'birthday' : 'familyDate', params).body}`;
      }),
      ...health.lines(lang),
      ...visits.map((v) => `🩺 ${v.time ? `${v.time} ` : ''}${v.title}`),
      ...trips.map((tr) => `🧳 ${tr.title}`),
      ...renewals.map((r) => t.renewsToday(r.title, money(Number(r.amount), r.currency, r.riel == null ? null : Number(r.riel)))),
      ...premiums.map((p) => t.policyDue(p.title, p.amount, p.days)),
      ...bills.map((b) => t.billDue(b.title, b.amount, b.days)),
      ...due.map((v) => `💉 ${v.name}: ${v.codes.join(', ')}${v.late ? ` (${t.overdue})` : ''}`),
      ...(gasDue ? [t.gasDue(gasDue)] : []),
      ...attentionLines(attention, lang),
      ...briefLines(extras, lang),
      '',
      t.spentYesterday(usd(Number(spent[0]?.total ?? 0))),
      t.monthSoFar(usd(total), budget > 0 ? usd(budget) : undefined, budget > 0 ? Math.round((total / budget) * 100) : undefined),
    ].join('\n');
  };
};

/** Run by the daily cron (parents' chats only: the digest has bills, spending and health). Returns how many messages went out. */
export const sendMorningMessages = async (db: Db, now = new Date()) => {
  if (!telegramConfigured()) return 0;
  const chats = (
    await db.query<{ chat_id: string; prefs: Record<string, unknown> | null; language: string | null }>(
      `SELECT t.chat_id, t.prefs, a.language FROM telegram_chats t JOIN users u ON u.username = t.username
       LEFT JOIN app_settings a ON a.user_id = t.username WHERE u.role IN ('Admin', 'User')`,
    )
  ).map((c) => ({ id: Number(c.chat_id), lang: (c.language === 'en' ? 'en' : 'km') as Lang, prefs: c.prefs ?? {} }));
  const wants = (key: Pref) => chats.filter((c) => c.prefs[key] !== false);
  const today = phnomPenhDate(now);
  let sent = 0;

  const digestChats = wants('digest');
  const text = digestChats.length ? await digest(db, now) : null;
  for (const chat of text ? digestChats : []) {
    if (!text || !(await claim(db, chat.id, `digest:${toISODate(today)}`))) continue;
    await sendMessage(chat.id, text(chat.lang)).catch((e) => console.error('Telegram digest failed', e));
    sent++;
  }

  if (today.getDate() === 1) {
    const month = toISODate(new Date(today.getFullYear(), today.getMonth() - 1, 1)).slice(0, 7);
    // The same chats also get the month as a PDF, made once for each language.
    const pdfFor = reportMaker(db, month, now);
    for (const chat of wants('monthly')) {
      if (await claim(db, chat.id, `monthly:${month}`)) {
        await sendMessage(chat.id, await buildReport(db, chat.lang, 'lastMonth', now), reportButtons(chat.lang, 'lastMonth')).catch((e) =>
          console.error('Telegram monthly report failed', e),
        );
        sent++;
      }
      const pdfKey = `monthlyPdf:${month}`;
      if (await claimed(db, chat.id, pdfKey)) continue;
      // Made before it is claimed, so a report that could not be made is tried again on the next run instead of being lost.
      const file = await pdfFor(chat.lang).catch((e) => {
        console.error('The monthly PDF report could not be made', e);
        return null;
      });
      if (!file || !(await claim(db, chat.id, pdfKey))) continue;
      await sendDocument(chat.id, reportFileName(month), file, pdfCaption(month, chat.lang), 'application/pdf').catch((e) =>
        console.error('Telegram monthly PDF failed', e),
      );
      sent++;
    }
  }
  return sent;
};
