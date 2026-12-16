import { addDays, phnomPenhMinutes } from '../../shared/dates.js';
import { doctorReasons } from '../../shared/doctorAlert.js';
import { illnessNudges, type Nudge, nudgeHours } from '../../shared/illnessNudges.js';
import { clockOf, clockText, dayOf, planSlots } from '../../shared/medicine.js';
import { monthsOld } from '../../shared/medicineGuide.js';
import { missedDoseQuestions } from '../../shared/missedDoses.js';
import { renderNotification } from '../../shared/notifCopy.js';
import { getVaccinationStatus } from '../../shared/vaccines.js';
import type { Lang } from './botCommon.js';
import type { Db } from './db.js';
import { currentIllnesses, loadSymptoms } from './illness.js';
import { loadAllDoses, loadCourses } from './medicine.js';
import { notify } from './push.js';
import { type Buttons, sendMessage, telegramConfigured } from './telegram.js';

const firstName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim();

const BUTTON: Record<
  Lang,
  { give: (name: string) => string; temp: string; better: string; yes: (what: string) => string; other: string; no: string; allRight: string; addDose: string }
> = {
  en: {
    give: (name) => `💊 Give ${name}`,
    temp: '🌡 Temperature',
    better: '✅ Better now',
    yes: (what) => `💊 Yes: ${what}`,
    other: '🕐 Yes, at another time',
    no: '✖️ No medicine',
    allRight: '✅ All correct',
    addDose: '💊 Add a dose',
  },
  km: {
    give: (name) => `💊 ឲ្យ ${name}`,
    temp: '🌡 សីតុណ្ហភាព',
    better: '✅ ធូរស្បើយហើយ',
    yes: (what) => `💊 បាទ/ចាស៖ ${what}`,
    other: '🕐 បាន តែពេលផ្សេង',
    no: '✖️ មិនបានឲ្យថ្នាំ',
    allRight: '✅ ត្រឹមត្រូវទាំងអស់',
    addDose: '💊 បន្ថែមដូស',
  },
};

const MISSED: Record<Lang, (drug: string, time: string) => string> = {
  en: (drug, time) => `Not given: ${drug} at ${time}`,
  km: (drug, time) => `មិនទាន់ឲ្យ៖ ${drug} ម៉ោង ${time}`,
};
const HIGHEST: Record<Lang, (c: string, time: string) => string> = {
  en: (c, time) => `Highest today: ${c} °C at ${time}`,
  km: (c, time) => `ខ្ពស់បំផុតថ្ងៃនេះ៖ ${c} °C ម៉ោង ${time}`,
};

const kindOf = (n: Nudge) =>
  (n.kind === 'doseOk' ? 'illDoseOk' : n.kind === 'tempCheck' ? 'illTempCheck' : 'illBetter') as 'illDoseOk' | 'illTempCheck' | 'illBetter';
const paramsOf = (n: Nudge, name: string) =>
  n.kind === 'doseOk'
    ? { title: n.drug.name, name, module: 'Medicine' as const }
    : n.kind === 'tempCheck'
      ? { title: (n.last.celsius as number).toFixed(1), name, time: clockOf(new Date(n.last.at)), module: 'Medicine' as const }
      : { title: n.illness.title, name, module: 'Medicine' as const };
const buttonsOf = (n: Nudge, lang: Lang): Buttons =>
  n.kind === 'doseOk'
    ? [[{ text: BUTTON[lang].give(n.drug.name), data: `i:g:${n.course.id}:${n.index}` }]]
    : n.kind === 'tempCheck'
      ? [[{ text: BUTTON[lang].temp, data: `i:t:${n.illness.memberId}` }]]
      : [[{ text: BUTTON[lang].better, data: `i:b:${n.illness.id}` }]];

/**
 * The illness nudges (shared/illnessNudges.ts): a fever medicine that may be given again, a temperature to take again, and "better
 * now?". Each once (its key), never at night, to the inbox and push, and to the parents' Telegram chats with the button that does it.
 * Safe to run as often as the reminder job runs.
 */
export const remindIllness = async (db: Db, now: Date = new Date()): Promise<string[]> => {
  const illnesses = await currentIllnesses(db);
  if (!illnesses.length) return [];
  const [courses, logs, checks] = await Promise.all([loadCourses(db), loadAllDoses(db), loadSymptoms(db)]);
  const careRows = await db.query<{ id: string; name: string; dob: string | null }>(`SELECT id, name, dateofbirth AS dob FROM caregivers`);
  const people = new Map(careRows.map((m) => [m.id, firstName(m.name)]));
  const born = new Map(careRows.map((m) => [m.id, m.dob]));
  const minutes = phnomPenhMinutes(now);
  const sent: string[] = [];
  const chats = telegramConfigured()
    ? await db.query<{ chat_id: string; language: string | null }>(
        `SELECT t.chat_id, a.language FROM telegram_chats t JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
         WHERE u.role IN ('Admin', 'User') AND coalesce((t.prefs->>'medicine')::boolean, true)`,
      )
    : [];

  /** Once (its key) to the inbox and push, and to each parent's Telegram chat with its buttons and any lines under it. */
  const send = async (
    key: string,
    kind: Parameters<typeof renderNotification>[1],
    params: Parameters<typeof renderNotification>[2],
    icon: string,
    buttons: (lang: Lang) => Buttons,
    more: (lang: Lang) => string[] = () => [],
    give?: Parameters<typeof notify>[1]['give'],
  ) => {
    // Home has the illness card, with every medicine and Give.
    const id = await notify(db, { kind, params, url: '/', dedupeKey: key, telegram: false, give });
    if (id === null) return;
    sent.push(key);
    for (const c of chats) {
      const lang: Lang = c.language === 'en' ? 'en' : 'km';
      const text = renderNotification(lang, kind, params).body;
      const body = [text.startsWith(icon) ? text : `${icon} ${text}`, ...more(lang)].join('\n');
      await sendMessage(Number(c.chat_id), body, buttons(lang)).catch((e) => console.error('Telegram illness nudge failed', e));
    }
  };

  for (const n of illnessNudges({ illnesses, courses, logs, checks, now })) {
    if (!nudgeHours(minutes, n.kind)) continue;
    const icon = n.kind === 'tempCheck' ? '🌡' : n.kind === 'better' ? '💚' : '💊';
    await send(
      n.key,
      kindOf(n),
      paramsOf(n, people.get(n.illness.memberId ?? '') ?? ''),
      icon,
      (lang) => buttonsOf(n, lang),
      undefined,
      n.kind === 'doseOk' ? { courseId: n.course.id, drugId: n.drug.id, slot: null } : undefined,
    );
  }

  // Call the doctor: a temperature a doctor should see now (at any hour), or a fever on 3 different days (once a day, in the day).
  for (const illness of illnesses) {
    const name = people.get(illness.memberId ?? '') ?? '';
    for (const r of doctorReasons({ illness, checks, ageMonths: monthsOld(born.get(illness.memberId ?? ''), dayOf(now)), now })) {
      if (r.kind === 'veryHigh')
        await send(
          `ill:doctor:high:${illness.id}:${r.at}`,
          'illDoctorNow',
          { title: r.celsius.toFixed(1), name, time: clockOf(new Date(r.at)), module: 'Medicine' },
          '🚨',
          (lang) => [[{ text: BUTTON[lang].temp, data: `i:t:${illness.memberId}` }]],
        );
      else if (nudgeHours(minutes, 'tempCheck'))
        await send(`ill:doctor:days:${illness.id}:${r.days}`, 'illDoctorDays', { days: r.days, name, module: 'Medicine' }, '🚨', () => []);
    }
  }

  // A fever reading with no medicine written down near it: was it given? (Not at night: a reading at 1:30 is asked about at 6:30.)
  if (nudgeHours(minutes, 'tempCheck'))
    for (const q of missedDoseQuestions({ illnesses, courses, logs, checks, now })) {
      const what = q.suggestion ? `${q.suggestion.drug.name} ${q.suggestion.amount}`.trim() : '';
      await send(
        q.key,
        'illMissingDose',
        {
          title: (q.check.celsius as number).toFixed(1),
          name: people.get(q.illness.memberId ?? '') ?? '',
          time: clockOf(new Date(q.check.at)),
          module: 'Medicine',
        },
        '❓',
        (lang) => [
          ...(what ? [[{ text: BUTTON[lang].yes(what), data: `i:y:${q.check.id}` }]] : []),
          [{ text: BUTTON[lang].other, data: `i:o:${q.check.id}` }],
          [{ text: BUTTON[lang].no, data: `i:n:${q.check.id}` }],
        ],
      );
    }

  // The evening check: what was written down today, to catch what was not.
  if (minutes >= 20 * 60 && minutes <= 21 * 60 + 30) {
    const today = dayOf(now);
    for (const illness of illnesses) {
      const linked = courses.filter((c) => c.illnessId === illness.id);
      const doses = logs.filter((l) => l.day === today && !l.skipped && linked.some((c) => c.id === l.courseId));
      const temps = checks.filter((c) => c.illnessId === illness.id && c.day === today && c.celsius != null);
      const drugName = (l: (typeof doses)[number]) => linked.find((c) => c.id === l.courseId)?.drugs.find((d) => d.id === l.drugId)?.name ?? '';
      // Planned doses of today whose time has come and that are not given (nor skipped): what the review is for.
      const missed = linked
        .filter((c) => !c.stopped)
        .flatMap((c) =>
          c.drugs.flatMap((d) =>
            planSlots(c, d, logs, now, today)
              .filter((x) => x.day === today && (x.state === 'due' || x.state === 'late' || x.state === 'missed'))
              .map((x) => ({ name: d.name, slot: x.slot })),
          ),
        );
      const top = temps.reduce<(typeof temps)[number] | null>((a, b) => (!a || (b.celsius as number) > (a.celsius as number) ? b : a), null);
      await send(
        `ill:review:${illness.id}:${today}`,
        'illDayReview',
        { title: illness.title, name: people.get(illness.memberId ?? '') ?? '', module: 'Medicine' },
        '📝',
        (lang) => [
          [{ text: BUTTON[lang].allRight, data: `i:r:${illness.id}` }],
          [
            { text: BUTTON[lang].addDose, data: `i:a:${illness.memberId}` },
            { text: BUTTON[lang].temp, data: `i:t:${illness.memberId}` },
          ],
        ],
        (lang) => [
          ...missed.map((m) => `⚠️ ${MISSED[lang](m.name, clockText(m.slot, lang))}`),
          ...(top ? [`🌡 ${HIGHEST[lang]((top.celsius as number).toFixed(1), clockText(clockOf(new Date(top.at)), lang))}`] : []),
          ...(missed.length || top ? [''] : []),
          ...doses
            .sort((a, b) => a.givenAt.localeCompare(b.givenAt))
            .map((l) => `💊 ${clockText(clockOf(new Date(l.givenAt)), lang)} ${drugName(l)} ${l.dose ?? ''}`.trimEnd()),
          ...temps.sort((a, b) => a.at.localeCompare(b.at)).map((c) => `🌡 ${clockText(clockOf(new Date(c.at)), lang)} ${(c.celsius as number).toFixed(1)} °C`),
        ],
      );
    }
  }
  return sent;
};

/** Weighed this long ago or more, a child is asked to be weighed again once an illness is over (the dose guide goes by weight). */
const WEIGHT_STALE_DAYS = 30;

/**
 * After an illness: once the child is better (an illness over in the last 2 days), if the newest weight is a month old or more, a
 * reminder to weigh them again so the medicine dose guide stays right, with any vaccines that are overdue (often put off while ill).
 * Once per illness, in the day.
 */
export const remindAfterIllness = async (db: Db, now: Date = new Date()): Promise<string[]> => {
  const today = dayOf(now);
  if (!nudgeHours(phnomPenhMinutes(now), 'better')) return [];
  const over = await db.query<{ id: string; memberid: string; enddate: string }>(
    `SELECT id, memberid, enddate FROM health_records
     WHERE type = 'Illness' AND status NOT IN ('Active', 'Recovering') AND memberid IS NOT NULL AND enddate >= $1 AND enddate <= $2`,
    [addDays(today, -2), today],
  );
  if (!over.length) return [];
  const [kids, weights, records] = await Promise.all([
    db.query<{ id: string; name: string; dob: string | null }>(`SELECT id, name, dateofbirth AS dob FROM caregivers WHERE role = 'Child'`),
    db.query<{ date: string; weightkg: number; child_id: string | null }>(`SELECT date, weightkg, child_id FROM growth_records WHERE weightkg > 0`),
    db.query<{ id: string; type: string; title: string; date: string; status: string; memberid: string | null }>(
      `SELECT id, type, title, date, status, memberid FROM health_records`,
    ),
  ]);
  const sent: string[] = [];
  const stillIll = new Set((await currentIllnesses(db)).map((i) => i.memberId));
  for (const illness of over) {
    const kid = kids.find((k) => k.id === illness.memberid);
    // Another illness going on: not "better" yet.
    if (!kid || stillIll.has(kid.id)) continue;
    const mine = weights
      .filter((w) => (w.child_id ? w.child_id === kid.id : kids.length === 1))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    const age = mine ? Math.round((Date.parse(today) - Date.parse(String(mine.date).slice(0, 10))) / 86_400_000) : null;
    if (age != null && age < WEIGHT_STALE_DAYS) continue;
    const child = {
      id: kid.id,
      name: kid.name,
      role: 'Child' as const,
      phone: '',
      email: '',
      accessLevel: 'ViewOnly' as const,
      lastActive: '',
      dateOfBirth: kid.dob ?? undefined,
    };
    const status = getVaccinationStatus(
      child,
      records.map((h) => ({ id: h.id, type: h.type as never, title: h.title, date: h.date, status: h.status as never, memberId: h.memberid ?? undefined })),
      kids.length,
      now,
      0,
    );
    const key = `ill:weigh:${illness.id}`;
    const id = await notify(db, {
      kind: 'weighAgain',
      params: {
        name: firstName(kid.name),
        amount: mine ? `${Number(mine.weightkg)} kg` : '',
        days: age ?? 0,
        codes: [...new Set((status?.overdue ?? []).map((v) => v.name))],
        module: 'Health',
      },
      url: '/children',
      dedupeKey: key,
    });
    if (id !== null) sent.push(key);
  }
  return sent;
};
