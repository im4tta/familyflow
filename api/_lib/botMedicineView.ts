import { courseDay, type Drug, dayOf, drugStatus, type MedCourse } from '../../shared/medicine.js';
import type { Chat, Lang } from './botCommon.js';
import { COPY, firstName, whenText } from './botMedicineCopy.js';
import type { Db } from './db.js';
import { loadCourses, loadDoses } from './medicine.js';
import { type Buttons, editMessage } from './telegram.js';

/** The medicine plan as the bot shows it: the text, and the buttons under it. */

const MAX_DATA = 64;

/** The button's data, or null when it would be longer than Telegram allows (then the message goes without that button). */
export const cb = (data: string): string | null => (Buffer.byteLength(data) <= MAX_DATA ? data : null);

/** "m:<what>:<plan>:<medicine number>:<planned time HHMM, or ->": g give, f give anyway, s skip. */
export const dataFor = (what: 'g' | 'f' | 's', course: MedCourse, drug: Drug, slot?: string | null): string | null => {
  const idx = course.drugs.findIndex((d) => d.id === drug.id);
  return idx >= 0 ? cb(`m:${what}:${course.id}:${idx}:${slot ? slot.replace(':', '') : '-'}`) : null;
};

export const patientOf = async (db: Db, memberId: string): Promise<string> => {
  const [row] = await db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [memberId]);
  return firstName(row?.name ?? '');
};

/** The titles of Health records (illnesses), by id. */
export const titlesOf = async (db: Db, ids: string[]): Promise<Map<string, string>> => {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; title: string }>(`SELECT id, title FROM health_records WHERE id = ANY($1::text[])`, [ids]);
  return new Map(rows.map((r) => [r.id, r.title]));
};

/** Buttons under a screen that has somewhere to go back to. */
export const backTo = (lang: Lang, data: string) => [{ text: COPY[lang].btnBack, data }];

/**
 * What /medicine shows: every current course, each medicine with where it stands and a button to give it (and 🕒 to write down a dose
 * given earlier), then History, Manage and Add. With no current course it says so and offers Add.
 */
export const view = async (db: Db, lang: Lang, now = new Date()): Promise<{ text: string; buttons: Buttons }> => {
  const t = COPY[lang];
  const everyCourse = await loadCourses(db);
  const courses = everyCourse.filter((c) => !c.stopped);
  const logs = await loadDoses(
    db,
    courses.map((c) => c.id),
  );
  const illnesses = await titlesOf(
    db,
    courses.flatMap((c) => (c.illnessId ? [c.illnessId] : [])),
  );
  const blocks: string[] = [];
  const buttons: Buttons = [];
  for (const course of courses) {
    const statuses = course.drugs.map((d) => ({ d, s: drugStatus(course, d, logs, now) }));
    if (statuses.every(({ s }) => s.ended)) continue;
    const lines = [
      t.title(
        await patientOf(db, course.memberId),
        course.diagnosis ?? '',
        Math.max(1, courseDay(course, dayOf(now))),
        illnesses.get(course.illnessId ?? '') ?? '',
      ),
    ];
    for (const { d, s } of statuses) {
      const bits: string[] = [];
      if (s.ended) bits.push(t.allGiven);
      else if (d.kind === 'scheduled') {
        if (s.next?.state === 'due' || s.next?.state === 'late') bits.push(t.dueNow);
        else if (s.next) bits.push(t.next(whenText(lang, s.next.dueAt, now)));
      } else bits.push(s.okFrom && s.okFrom > now ? t.notBefore(whenText(lang, s.okFrom, now)) : t.okNow);
      if (s.lastAt) bits.push(t.last(whenText(lang, s.lastAt, now)));
      lines.push(
        `${d.kind === 'scheduled' ? t.scheduled(d.name, d.dose, s.given, s.total ?? 0) : t.asNeeded(d.name, d.dose)}${bits.length ? ` — ${bits.join(' · ')}` : ''}`,
      );
      const give = s.ended ? null : dataFor('g', course, d);
      const idx = course.drugs.findIndex((x) => x.id === d.id);
      const earlier = s.ended ? null : cb(`m:l:${course.id}:${idx}`);
      const row = [...(give ? [{ text: `💊 ${d.name}`, data: give }] : []), ...(earlier ? [{ text: '🕒', data: earlier }] : [])];
      if (row.length) buttons.push(row);
    }
    blocks.push(lines.join('\n'));
  }
  const tools = [
    ...(everyCourse.length
      ? [
          [
            { text: t.btnHistory, data: 'm:h' },
            { text: t.btnManage, data: 'm:c' },
          ],
        ]
      : []),
    [{ text: t.btnAdd, data: 'm:a' }],
  ];
  if (!blocks.length) return { text: everyCourse.length ? t.noCurrent : t.none, buttons: tools };
  return { text: `${blocks.join('\n\n')}\n\n${t.pick}`, buttons: [...buttons, ...tools] };
};

/** Puts a screen in the message the button sat under, or sends it as a new message when there is none (a typed answer led here). */
export const show = (chat: Chat, messageId: number | null, text: string, buttons?: Buttons) =>
  messageId ? editMessage(chat.chatId, messageId, text, buttons) : chat.reply(text, buttons);

/** A "✖ Cancel" row for a question that waits for a typed answer. */
export const cancelRow = (lang: Lang, ask: string) => [{ text: COPY[lang].btnCancel, data: `m:k:${ask}:x` }];
