import {
  answeringSlot,
  type Block,
  clockOf,
  clockText,
  type DoseLog,
  type Drug,
  dayOf,
  dosesByDay,
  doseWarnings,
  giveBlocks,
  instantAt,
  type MedCourse,
  okFrom,
  tidyAmount,
  usualAmount,
} from '../../shared/medicine.js';
import { parseWhen } from '../../shared/medicineParse.js';
import type { Chat, Lang } from './botCommon.js';
import { COPY, dayHeading, dayText, firstName, reasonText, whenText } from './botMedicineCopy.js';
import { askMed, forgetMed, type MedState, moveMed } from './botMedicineState.js';
import { backTo, cancelRow, cb, patientOf, show, view } from './botMedicineView.js';
import { giveDose, loadAllDoses, loadCourses, loadDose, loadDoses, removeDose, saveDose } from './medicine.js';
import type { Buttons } from './telegram.js';

/**
 * Every dose that was written down, day by day, and what can be done to one: change its time, amount or note, or remove it. Also
 * writing down a dose that was given earlier (the person forgot to tap). The spacing rules are told, never enforced, for a dose that
 * really was given.
 */

/** A dose with the plan and the medicine it belongs to. */
interface Entry {
  log: DoseLog;
  course: MedCourse;
  drug: Drug;
  /** The spacing rules this dose broke when it was given. */
  warn: Block[];
}

const entries = async (db: Chat['db']): Promise<Entry[]> => {
  const courses = await loadCourses(db);
  const logs = await loadAllDoses(db);
  const warnings = doseWarnings(courses, logs);
  return logs.flatMap((log) => {
    const course = courses.find((c) => c.id === log.courseId);
    const drug = course?.drugs.find((d) => d.id === log.drugId);
    return course && drug ? [{ log, course, drug, warn: warnings.get(log.id) ?? [] }] : [];
  });
};

/** "12:40 PM · Pediacetamol · As directed · Vichea · by Dad": one dose on one line. */
const line = (lang: Lang, e: Entry, who: string): string => {
  const t = COPY[lang];
  const amount = e.log.dose || e.drug.dose;
  const bits = [e.log.skipped ? t.skippedWord : amount, who, e.log.by ? t.byWord(e.log.by) : ''].filter(Boolean).join(' · ');
  const early = e.warn.length
    ? `\n   ⚠️ ${t.earlyNote} ${e.warn.map((b) => reasonText(lang, b, e.drug, e.course.drugs, new Date(e.log.givenAt))).join(' ')}`
    : '';
  return `${t.doseLine(clockText(clockOf(new Date(e.log.givenAt)), lang), e.drug.name, bits)}${e.log.note ? ` — ${e.log.note}` : ''}${early}`;
};

const whoOf = async (chat: Chat, entry: Entry[], showWho: boolean): Promise<Map<string, string>> => {
  const out = new Map<string, string>();
  if (!showWho) return out;
  for (const e of entry) if (!out.has(e.course.memberId)) out.set(e.course.memberId, await patientOf(chat.db, e.course.memberId));
  return out;
};

const MORE_DAYS = 10;
const TEXT_DAYS = 3;

/** m:h: the last few days with every dose, and a button for each day that has any (to change them). */
export const showHistory = async (chat: Chat, messageId: number | null, now = new Date()) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const all = await entries(chat.db);
  const days = dosesByDay(all.map((e) => e.log));
  if (!days.length) return show(chat, messageId, `${t.historyTitle}\n\n${t.historyNone}`, [backTo(lang, 'm:o')]);
  const byId = new Map(all.map((e) => [e.log.id, e]));
  const people = new Set(all.map((e) => e.course.memberId));
  const who = await whoOf(chat, all, people.size > 1);
  // The last few days in full, as many as fit in one message.
  const sections = days
    .slice(0, TEXT_DAYS)
    .map(({ day, doses }) =>
      [
        `${dayHeading(lang, day, now)} · ${t.count(doses.length)}`,
        ...doses.flatMap((d) => byId.get(d.id) ?? []).map((e) => line(lang, e, who.get(e.course.memberId) ?? '')),
      ].join('\n'),
    );
  const fitting: string[] = [];
  for (const section of sections) if (fitting.join('\n\n').length + section.length < 3200 || !fitting.length) fitting.push(section);
  const text = fitting.join('\n\n');
  const buttons: Buttons = [];
  const dayButtons = days.slice(0, MORE_DAYS).flatMap(({ day, doses }) => {
    const data = cb(`m:d:${day}`);
    return data ? [{ text: `${dayText(lang, day, now)} (${doses.length})`, data }] : [];
  });
  for (let i = 0; i < dayButtons.length; i += 2) buttons.push(dayButtons.slice(i, i + 2));
  buttons.push(backTo(lang, 'm:o'));
  return show(chat, messageId, `${t.historyTitle}\n\n${text}\n\n${t.historyDays}`, buttons);
};

/** m:d:<day>: all the doses of one day, each a button that opens it. */
export const showDay = async (chat: Chat, messageId: number | null, day: string, now = new Date()) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const all = (await entries(chat.db))
    .filter((e) => e.log.day === day)
    .sort((a, b) => Date.parse(a.log.givenAt) - Date.parse(b.log.givenAt) || a.log.id.localeCompare(b.log.id));
  if (!all.length) return show(chat, messageId, `${dayHeading(lang, day, now)}\n\n${t.dayNone}`, [backTo(lang, 'm:h')]);
  const people = new Set(all.map((e) => e.course.memberId));
  const who = await whoOf(chat, all, people.size > 1);
  const buttons: Buttons = all.flatMap((e) => {
    const data = cb(`m:v:${e.log.id}`);
    return data ? [[{ text: `${clockText(clockOf(new Date(e.log.givenAt)), lang)} · ${e.drug.name}`, data }]] : [];
  });
  buttons.push(backTo(lang, 'm:h'));
  const text = [`${dayHeading(lang, day, now)} · ${t.count(all.length)}`, ...all.map((e) => line(lang, e, who.get(e.course.memberId) ?? ''))].join('\n');
  return show(chat, messageId, text, buttons);
};

/** m:v:<dose>: one dose in full, with what can be done to it. */
export const showDose = async (chat: Chat, messageId: number | null, id: string, now = new Date(), note = '') => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const e = (await entries(chat.db)).find((x) => x.log.id === id);
  if (!e) return show(chat, messageId, t.doseGone, [backTo(lang, 'm:h')]);
  const text = [
    ...(note ? [note, ''] : []),
    t.doseTitle(e.drug.name),
    t.doseWhen(`${dayHeading(lang, e.log.day, now)} · ${clockText(clockOf(new Date(e.log.givenAt)), lang)}`),
    t.doseFor(await patientOf(chat.db, e.course.memberId)),
    ...(e.log.skipped ? [t.doseSkipped] : [t.doseAmount(e.log.dose || e.drug.dose)]),
    ...(e.log.by ? [t.doseBy(e.log.by)] : []),
    ...(e.log.note ? [t.doseNote(e.log.note)] : []),
  ].join('\n');
  const row = (items: [string, string][]) => items.flatMap(([label, what]) => (cb(`m:${what}:${id}`) ? [{ text: label, data: `m:${what}:${id}` }] : []));
  const buttons: Buttons = [
    row([[t.btnTime, 'xt'], ...(e.log.skipped ? [] : ([[t.btnAmount, 'xa']] as [string, string][]))]),
    row([
      [t.btnNote, 'xn'],
      [t.btnRemoveDose, 'xr'],
    ]),
    backTo(lang, `m:d:${e.log.day}`),
  ].filter((r) => r.length);
  return show(chat, messageId, text, buttons);
};

// ---------- changing one dose ----------

const FIELD = {
  xt: { step: 'dose-time', ask: 'askTime' },
  xa: { step: 'dose-amount', ask: 'askAmount' },
  xn: { step: 'dose-note', ask: 'askNote' },
} as const;

/** m:xt: / m:xa: / m:xn: : asks for the new time, amount or note, to be typed. */
export const startDoseEdit = async (chat: Chat, what: keyof typeof FIELD, id: string) => {
  const lang = chat.user.lang;
  if (!(await loadDose(chat.db, id))) return chat.reply(COPY[lang].doseGone);
  const med = await askMed(chat, { step: FIELD[what].step, dose: id });
  await chat.reply(COPY[lang][FIELD[what].ask], [cancelRow(lang, med.ask)]);
};

/** The typed answer to a time, amount or note question. */
export const answerDoseEdit = async (chat: Chat, med: MedState, text: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const now = new Date();
  const log = med.dose ? await loadDose(chat.db, med.dose) : null;
  const course = log ? (await loadCourses(chat.db)).find((c) => c.id === log.courseId) : undefined;
  const drug = course?.drugs.find((d) => d.id === log?.drugId);
  if (!log || !course || !drug) {
    await forgetMed(chat);
    return chat.reply(t.doseGone);
  }
  const clear = /^\s*[-–—]\s*$/.test(text);
  let updated: DoseLog = log;
  let warning = '';

  if (med.step === 'dose-time') {
    const when = parseWhen(text, { now, day: log.day });
    if (!when) return chat.reply(t.badTime, [cancelRow(lang, med.ask)]);
    const at = instantAt(when.day, when.time);
    if (at.getTime() > now.getTime() + 5 * 60_000) return chat.reply(t.futureTime, [cancelRow(lang, med.ask)]);
    const others = (await loadDoses(chat.db, [course.id])).filter((l) => l.id !== log.id);
    updated = { ...log, givenAt: at.toISOString(), day: dayOf(at), slot: log.skipped ? log.slot : answeringSlot(course, drug, others, at) };
    const blocks = log.skipped ? [] : giveBlocks(course, drug, others, at);
    warning = blocks.map((b) => reasonText(lang, b, drug, course.drugs, at)).join(' ');
  } else if (med.step === 'dose-amount') {
    updated = { ...log, dose: clear ? null : tidyAmount(text).slice(0, 160) || null };
  } else {
    updated = { ...log, note: clear ? null : text.trim().slice(0, 300) || null };
  }
  await saveDose(chat.db, updated, firstName(chat.user.name), { quiet: true });
  await forgetMed(chat);
  await showDose(chat, null, updated.id, now, [t.saved, ...(warning ? [t.warnDose(warning)] : [])].join('\n'));
};

/** m:xr: asks first; m:xR: removes it. */
export const askRemoveDose = async (chat: Chat, messageId: number, id: string, now = new Date()) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const e = (await entries(chat.db)).find((x) => x.log.id === id);
  if (!e) return show(chat, messageId, t.doseGone, [backTo(lang, 'm:h')]);
  const when = whenText(lang, new Date(e.log.givenAt), now);
  const yes = cb(`m:xR:${id}`);
  return show(chat, messageId, t.removeAsk(e.drug.name, when), [
    ...(yes ? [[{ text: t.btnRemoveYes, data: yes }]] : []),
    [{ text: t.btnKeep, data: `m:v:${id}` }],
  ]);
};

export const removeDoseTap = async (chat: Chat, messageId: number, id: string, now = new Date()) => {
  const lang = chat.user.lang;
  const log = await loadDose(chat.db, id);
  if (!log) return show(chat, messageId, COPY[lang].doseGone, [backTo(lang, 'm:h')]);
  await removeDose(chat.db, id, chat.user.username);
  return showDay(chat, messageId, log.day, now).then(() => chat.reply(COPY[lang].removed));
};

// ---------- a dose given earlier ----------

/** m:l:<plan>:<medicine>: the person forgot to tap; asks when it was given, then how much. */
export const startEarlier = async (chat: Chat, courseId: string, idx: number) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = (await loadCourses(chat.db)).find((c) => c.id === courseId);
  const drug = course?.drugs[idx];
  if (!course || !drug) return chat.reply(t.gone);
  const med = await askMed(chat, { step: 'earlier-when', course: courseId, idx });
  await chat.reply(t.askWhen(drug.name), [[{ text: t.btnNow, data: `m:k:${med.ask}:now` }], cancelRow(lang, med.ask)]);
};

/** The amount the "usual" button stands for: the plan's own, or else the one given the last time ("as directed by weight" has none). */
const usualFor = async (chat: Chat, courseId: string, drug: Drug) => usualAmount(drug, await loadDoses(chat.db, [courseId]));

const askHowMuch = async (chat: Chat, med: MedState, drug: Drug) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const usual = med.course ? await usualFor(chat, med.course, drug) : '';
  await chat.reply(t.askHowMuch(drug.name, usual), [
    ...(usual ? [[{ text: t.btnUsual(usual), data: `m:k:${med.ask}:usual` }]] : []),
    [{ text: t.btnNoAmount, data: `m:k:${med.ask}:none` }],
    cancelRow(lang, med.ask),
  ]);
};

const planAndDrug = async (chat: Chat, med: MedState) => {
  const course = (await loadCourses(chat.db)).find((c) => c.id === med.course);
  const drug = course?.drugs[med.idx ?? -1];
  return course && drug ? { course, drug } : null;
};

/** Writes the dose down. If the rules say it is too soon it says so first, and writes it only when the person insists. */
const finishEarlier = async (chat: Chat, med: MedState, force: boolean) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const found = await planAndDrug(chat, med);
  if (!found || !med.at) {
    await forgetMed(chat);
    return chat.reply(t.gone);
  }
  const { course, drug } = found;
  const at = new Date(med.at);
  const result = await giveDose(chat.db, {
    courseId: course.id,
    drugId: drug.id,
    by: firstName(chat.user.name),
    actor: chat.user.username,
    at,
    force,
    dose: med.amount || null,
  });
  if (result.status === 'unknown') {
    await forgetMed(chat);
    return chat.reply(t.gone);
  }
  if (result.status === 'blocked') {
    const why = result.blocks.map((b) => reasonText(lang, b, drug, course.drugs, at)).join(' ');
    const next = await moveMed(chat, med, 'earlier-confirm');
    return chat.reply(`${t.tooSoon(drug.name)}\n${why}`, [[{ text: t.saveAnyway, data: `m:k:${next.ask}:force` }], cancelRow(lang, next.ask)]);
  }
  await forgetMed(chat);
  const now = new Date();
  const next = drug.kind === 'asNeeded' ? okFrom(course, drug, await loadDoses(chat.db, [course.id]), now) : null;
  await chat.reply(
    [
      t.loggedEarlier(drug.name, `${dayText(lang, result.log.day, now)}, ${clockText(clockOf(at), lang)}`, result.log.dose ?? ''),
      next ? t.nextDose(drug.name, whenText(lang, next, now)) : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  const refreshed = await view(chat.db, lang, now);
  await chat.reply(refreshed.text, refreshed.buttons);
};

/** The typed answer to "when was it given?" or "how much?". */
export const answerEarlier = async (chat: Chat, med: MedState, text: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const found = await planAndDrug(chat, med);
  if (!found) {
    await forgetMed(chat);
    return chat.reply(t.gone);
  }
  if (med.step === 'earlier-when') {
    const now = new Date();
    const when = parseWhen(text, { now });
    if (!when) return chat.reply(t.badTime, [[{ text: t.btnNow, data: `m:k:${med.ask}:now` }], cancelRow(lang, med.ask)]);
    const at = instantAt(when.day, when.time);
    if (at.getTime() > now.getTime() + 5 * 60_000) return chat.reply(t.futureTime, [cancelRow(lang, med.ask)]);
    const next = await moveMed(chat, med, 'earlier-amount', { at: at.toISOString() });
    return askHowMuch(chat, next, found.drug);
  }
  const amount = text.trim().slice(0, 160);
  const next = await moveMed(chat, med, 'earlier-amount', { amount: /^[-–—]$/.test(amount) ? null : amount });
  return finishEarlier(chat, next, false);
};

/** A tap on one of the earlier-dose questions' buttons: Just now, the usual amount, no amount, or write it anyway. */
export const earlierChoice = async (chat: Chat, med: MedState, choice: string) => {
  const found = await planAndDrug(chat, med);
  if (!found) {
    await forgetMed(chat);
    return chat.reply(COPY[chat.user.lang].gone);
  }
  if (med.step === 'earlier-when' && choice === 'now') {
    const next = await moveMed(chat, med, 'earlier-amount', { at: new Date().toISOString() });
    return askHowMuch(chat, next, found.drug);
  }
  if (med.step === 'earlier-amount' && (choice === 'usual' || choice === 'none')) {
    const next = await moveMed(chat, med, 'earlier-amount', { amount: choice === 'usual' ? await usualFor(chat, found.course.id, found.drug) : null });
    return finishEarlier(chat, next, false);
  }
  if (med.step === 'earlier-confirm' && choice === 'force') return finishEarlier(chat, med, true);
};
