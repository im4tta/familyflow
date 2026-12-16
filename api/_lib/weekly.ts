import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import type { Caregiver, MedicalRecord } from '../../shared/types.js';
import { getVaccinationStatus } from '../../shared/vaccines.js';
import { categoryLabel, type Lang, usd } from './botCommon.js';
import { monthSpending } from './budget.js';
import type { Db } from './db.js';
import { attentionLines, loadAttention } from './familyAttention.js';
import { loadUpcoming } from './familyDates.js';
import { healthBrief } from './healthBrief.js';
import { sendMessage, telegramConfigured } from './telegram.js';

/**
 * The family's week, on Monday morning in the parents' Telegram chats (those with the weekly message on): money last week and this
 * month, how everyone is (illness, doses given last week, who is due to be weighed), vaccines due, what is coming this week
 * (appointments, trips, birthdays), and what is late. One message, sent with the Monday money summary.
 */

const WORDS: Record<
  Lang,
  {
    title: (from: string) => string;
    money: (week: string, top: string | null, month: string, budget: string | null) => string;
    health: string;
    doses: (n: number, temps: number) => string;
    allWell: string;
    vaccines: (who: string, n: number) => string;
    coming: string;
    late: string;
    nothing: string;
  }
> = {
  en: {
    title: (from) => `🗓 The family's week (from ${from})`,
    money: (week, top, month, budget) => `💵 Last week ${week}${top ? `, most on ${top}` : ''} · this month ${month}${budget ? ` of ${budget}` : ''}`,
    health: '🩺 Health',
    doses: (n, temps) => `💊 ${n} dose${n === 1 ? '' : 's'} given, 🌡 ${temps} temperature${temps === 1 ? '' : 's'} taken last week`,
    allWell: '💚 Everyone is well.',
    vaccines: (who, n) => `💉 ${who}: ${n} vaccine${n === 1 ? '' : 's'} due`,
    coming: '📅 This week',
    late: '⚠️ Late',
    nothing: 'Nothing planned.',
  },
  km: {
    title: (from) => `🗓 សប្តាហ៍របស់គ្រួសារ (ពី ${from})`,
    money: (week, top, month, budget) => `💵 សប្តាហ៍មុន ${week}${top ? ` ច្រើនជាងគេលើ ${top}` : ''} · ខែនេះ ${month}${budget ? ` នៃ ${budget}` : ''}`,
    health: '🩺 សុខភាព',
    doses: (n, temps) => `💊 បានឲ្យថ្នាំ ${n} ដង 🌡 វាស់សីតុណ្ហភាព ${temps} ដង សប្តាហ៍មុន`,
    allWell: '💚 គ្រប់គ្នាសុខសប្បាយ។',
    vaccines: (who, n) => `💉 ${who}៖ ថ្នាំបង្ការត្រូវចាក់ ${n}`,
    coming: '📅 សប្តាហ៍នេះ',
    late: '⚠️ យឺត',
    nothing: 'មិនមានគម្រោងទេ។',
  },
};

/** The week's message in each language, or null when there is nothing to say at all. */
const weeklyFamily = async (db: Db, now: Date) => {
  const today = toISODate(phnomPenhDate(now));
  const from = addDays(today, -7);
  const to = addDays(today, -1);
  const weekEnd = addDays(today, 6);
  const [spending, doses, temps, visits, trips, kids, vaccines] = await db.batch([
    {
      text: `SELECT category, sum(amount)::float AS total FROM expenses WHERE date >= $1 AND date <= $2 AND issubscription IS NOT TRUE GROUP BY category ORDER BY total DESC`,
      params: [from, to],
    },
    {
      text: `SELECT count(*)::int AS n FROM family_records WHERE collection = 'doseLog' AND date >= $1 AND date <= $2 AND coalesce((data->>'skipped')::boolean, false) = false`,
      params: [from, to],
    },
    {
      text: `SELECT count(*)::int AS n FROM family_records WHERE collection = 'symptomLog' AND date >= $1 AND date <= $2 AND data->>'celsius' IS NOT NULL`,
      params: [from, to],
    },
    {
      text: `SELECT title, date, time FROM health_records WHERE status = 'Scheduled' AND date >= $1 AND date <= $2 ORDER BY date, time NULLS FIRST`,
      params: [today, weekEnd],
    },
    {
      text: `SELECT title, startdate AS date FROM trips WHERE status IN ('Upcoming','Planning') AND startdate >= $1 AND startdate <= $2`,
      params: [today, weekEnd],
    },
    { text: `SELECT id, name, dateofbirth FROM caregivers WHERE role = 'Child'` },
    { text: `SELECT id, type, title, date, status, memberid FROM health_records WHERE type = 'Vaccine'` },
  ]);
  const week = spending.reduce((s, r) => s + Number(r.total), 0);
  const { total, budget } = await monthSpending(db, now);
  const health = await healthBrief(db, now);
  const dates = await loadUpcoming(db, today, 6);
  const late = (await loadAttention(db, today)).filter((a) => a.severity === 'late');
  const children = kids.map(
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
  const due = children.flatMap((child) => {
    const status = getVaccinationStatus(child, records, children.length, phnomPenhDate(now), 14);
    const n = (status?.overdue.length ?? 0) + (status?.upcoming.length ?? 0);
    return n ? [{ who: child.name.replace(/\s*\(.*\)$/, ''), n }] : [];
  });
  const dosesGiven = Number(doses[0]?.n ?? 0);
  const tempsTaken = Number(temps[0]?.n ?? 0);
  if (!week && !health.count && !dosesGiven && !visits.length && !trips.length && !dates.length && !late.length && !due.length) return null;

  return (lang: Lang): string => {
    const w = WORDS[lang];
    const short = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;
    const coming = [
      ...visits.map((v) => `🩺 ${short(String(v.date))}${v.time ? ` ${v.time}` : ''} ${v.title}`),
      ...trips.map((tr) => `🧳 ${short(String(tr.date))} ${tr.title}`),
      ...dates.map((d) => `${d.kind === 'birthday' ? '🎂' : '💞'} ${short(d.date)} ${d.title}${d.years ? ` (${d.years})` : ''}`),
    ];
    return [
      w.title(short(from)),
      '',
      w.money(usd(week), spending[0]?.category ? categoryLabel(String(spending[0].category), lang) : null, usd(total), budget > 0 ? usd(budget) : null),
      '',
      w.health,
      ...(health.count ? health.lines(lang) : [w.allWell]),
      ...(dosesGiven || tempsTaken ? [w.doses(dosesGiven, tempsTaken)] : []),
      ...due.map((d) => w.vaccines(d.who, d.n)),
      '',
      w.coming,
      ...(coming.length ? coming : [w.nothing]),
      ...(late.length ? ['', w.late, ...attentionLines(late, lang)] : []),
    ].join('\n');
  };
};

/** Sends the week to each parent's chat that has the weekly message on, once per chat (`key`). Returns how many were sent. */
export const sendWeeklyFamily = async (db: Db, now: Date, key: string): Promise<number> => {
  if (!telegramConfigured()) return 0;
  const text = await weeklyFamily(db, now);
  if (!text) return 0;
  const chats = await db.query<{ chat_id: string; language: string | null }>(
    `SELECT t.chat_id, a.language FROM telegram_chats t JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
     WHERE u.role IN ('Admin', 'User') AND coalesce((t.prefs->>'weekly')::boolean, true)`,
  );
  let sent = 0;
  for (const c of chats) {
    // Once per chat and week, however often the reminder job runs (the chat log keeps what was sent).
    const first = await db.query(
      `INSERT INTO telegram_log (chat_id, role, text) SELECT $1::bigint, 'sent', $2::text
       WHERE NOT EXISTS (SELECT 1 FROM telegram_log WHERE chat_id = $1::bigint AND role = 'sent' AND text = $2::text) RETURNING id`,
      [c.chat_id, key],
    );
    if (!first.length) continue;
    await sendMessage(Number(c.chat_id), text(c.language === 'en' ? 'en' : 'km'))
      .then(() => sent++)
      .catch((e) => console.error('Weekly message failed', e));
  }
  return sent;
};
