import { clockText, type Drug, drugEnded, type MedCourse, medCourseSchema } from '../../shared/medicine.js';
import { parseWhen } from '../../shared/medicineParse.js';
import type { Chat } from './botCommon.js';
import { COPY, firstName } from './botMedicineCopy.js';
import { askMed, forgetMed, type MedState, moveMed } from './botMedicineState.js';
import { backTo, cancelRow, cb, patientOf, show, titlesOf, view } from './botMedicineView.js';
import { addIllness, illnessesOf, loadAllDoses, loadCourses, removeCourse, removeDrugDoses, saveCourse } from './medicine.js';
import type { Buttons } from './telegram.js';

/**
 * Managing a medicine plan from the chat: stopping, resuming or deleting it, linking it to an illness in Health, changing a medicine's
 * dose, times, days or the hours between its doses, taking a medicine off, and the rules about the hours between two different
 * medicines. Everything is saved the way the app saves it, through the same schema, so the app and the bot always agree.
 */

const by = (chat: Chat) => firstName(chat.user.name);

const courseOf = async (chat: Chat, id: string | undefined): Promise<MedCourse | null> => (await loadCourses(chat.db)).find((c) => c.id === id) ?? null;

/** Saves a changed plan; says why when the schema refuses it. */
const save = async (chat: Chat, course: MedCourse): Promise<MedCourse | string> => {
  const parsed = medCourseSchema.safeParse(course);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? 'invalid';
  await saveCourse(chat.db, parsed.data, by(chat));
  return parsed.data;
};

const timesText = (lang: Chat['user']['lang'], times: string[]) => times.map((x) => clockText(x, lang)).join(', ');

// ---------- the plans ----------

/** m:c: every plan, including finished and stopped ones, each a button. With only one it opens straight away. */
export const showPlans = async (chat: Chat, messageId: number | null, now = new Date()) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const courses = await loadCourses(chat.db);
  if (!courses.length) return show(chat, messageId, t.none, [[{ text: t.btnAdd, data: 'm:a' }]]);
  if (courses.length === 1) return showPlan(chat, messageId, courses[0].id, now);
  const logs = await loadAllDoses(chat.db);
  const buttons: Buttons = [];
  for (const c of [...courses].sort((a, b) => b.prescribedOn.localeCompare(a.prescribedOn))) {
    const state = c.stopped ? 'stopped' : c.drugs.every((d) => drugEnded(c, d, logs, now)) ? 'finished' : 'current';
    const data = cb(`m:c:${c.id}`);
    if (data) buttons.push([{ text: t.planLine(await patientOf(chat.db, c.memberId), c.diagnosis ?? '', t.planState[state]), data }]);
  }
  buttons.push(backTo(lang, 'm:o'));
  return show(chat, messageId, t.pickPlan, buttons);
};

/** m:c:<plan>: the plan in full, with every way to change it. */
export const showPlan = async (chat: Chat, messageId: number | null, id: string, now = new Date(), note = '') => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(lang, 'm:o')]);
  const logs = await loadAllDoses(chat.db);
  const state = course.stopped ? 'stopped' : course.drugs.every((d) => drugEnded(course, d, logs, now)) ? 'finished' : 'current';
  const illness = course.illnessId ? (await titlesOf(chat.db, [course.illnessId])).get(course.illnessId) : undefined;
  const name = (drugId: string) => course.drugs.find((d) => d.id === drugId)?.name ?? '';
  const text = [
    ...(note ? [note, ''] : []),
    t.planHeader(await patientOf(chat.db, course.memberId), course.diagnosis ?? '', t.planState[state]),
    t.planPrescribed(course.prescribedOn),
    illness ? t.planIllness(illness) : t.planNoIllness,
    ...course.drugs.map((d) => t.drugLine(d.name, d.dose, d.kind === 'scheduled' ? t.howScheduled(timesText(lang, d.times), d.days) : t.howAsNeeded(d.days))),
    ...course.gaps.map((g) => t.planGap(name(g.a), name(g.b), g.hours)),
  ].join('\n');
  const drugButtons = course.drugs.flatMap((d, i) => {
    const data = cb(`m:e:${course.id}:${i}`);
    return data ? [{ text: `✏️ ${d.name}`, data }] : [];
  });
  const buttons: Buttons = [];
  for (let i = 0; i < drugButtons.length; i += 2) buttons.push(drugButtons.slice(i, i + 2));
  buttons.push([
    { text: t.btnIllness, data: `m:ci:${course.id}` },
    { text: t.btnGaps, data: `m:q:${course.id}` },
  ]);
  if (state !== 'finished') buttons.push([{ text: course.stopped ? t.btnResume : t.btnStop, data: `m:${course.stopped ? 'cr' : 'cs'}:${course.id}` }]);
  buttons.push([{ text: t.btnDeletePlan, data: `m:cd:${course.id}` }]);
  buttons.push(backTo(lang, 'm:o'));
  return show(chat, messageId, text, buttons);
};

/** m:cs: / m:cr: : stop a plan (its reminders stop) or make it current again. Nothing is deleted. */
export const stopPlan = async (chat: Chat, messageId: number, id: string, stopped: boolean) => {
  const t = COPY[chat.user.lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(chat.user.lang, 'm:o')]);
  const saved = await save(chat, { ...course, stopped: stopped ? true : null });
  if (typeof saved === 'string') return chat.reply(t.invalid(saved));
  return showPlan(chat, messageId, id, new Date(), stopped ? t.stoppedNote : t.resumedNote);
};

/** m:cd: asks first (with how many doses go with it); m:cD: deletes. */
export const askDeletePlan = async (chat: Chat, messageId: number, id: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(lang, 'm:o')]);
  const doses = (await loadAllDoses(chat.db)).filter((l) => l.courseId === id).length;
  const yes = cb(`m:cD:${id}`);
  return show(chat, messageId, t.deletePlanAsk(await patientOf(chat.db, course.memberId), doses), [
    ...(yes ? [[{ text: t.btnDeleteYes, data: yes }]] : []),
    [{ text: t.btnKeep, data: `m:c:${id}` }],
  ]);
};

export const deletePlan = async (chat: Chat, messageId: number, id: string) => {
  const lang = chat.user.lang;
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, COPY[lang].planGone, [backTo(lang, 'm:o')]);
  const name = await patientOf(chat.db, course.memberId);
  await removeCourse(chat.db, id, chat.user.username);
  await show(chat, messageId, COPY[lang].planDeleted(name), []);
  const hub = await view(chat.db, lang);
  return chat.reply(hub.text, hub.buttons);
};

// ---------- the illness ----------

/** m:ci:<plan>: which illness in Health this plan is for (or none, or add one from the diagnosis). */
export const showIllnessPicker = async (chat: Chat, messageId: number | null, id: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(lang, 'm:o')]);
  const illnesses = await illnessesOf(chat.db, course.memberId);
  const options = [
    { label: t.illnessNone, value: 'none' },
    ...illnesses.map((r) => ({ label: `${r.title} · ${r.date}${r.id === course.illnessId ? ' ✓' : ''}`, value: r.id })),
    ...(course.diagnosis?.trim() ? [{ label: t.illnessNew(course.diagnosis.trim()), value: 'new' }] : []),
  ];
  const med = await askMed(chat, { step: 'illness', course: id, options });
  return show(chat, messageId, t.pickIllness, [...options.map((o, i) => [{ text: o.label, data: `m:k:${med.ask}:${i}` }]), backTo(lang, `m:c:${id}`)]);
};

const chooseIllness = async (chat: Chat, messageId: number | null, med: MedState, choice: string) => {
  const t = COPY[chat.user.lang];
  const course = await courseOf(chat, med.course);
  const option = med.options?.[Number(choice)];
  if (!course || !option) return chat.reply(t.old);
  let illnessId: string | null = null;
  let note = t.illnessUnlinked;
  if (option.value === 'new') {
    const title = course.diagnosis?.trim() ?? '';
    illnessId = await addIllness(chat.db, { title, date: course.prescribedOn, memberId: course.memberId });
    note = t.illnessAdded(title);
  } else if (option.value !== 'none') {
    illnessId = option.value;
    note = t.illnessLinked((await titlesOf(chat.db, [illnessId])).get(illnessId) ?? '');
  }
  const saved = await save(chat, { ...course, illnessId });
  await forgetMed(chat);
  if (typeof saved === 'string') return chat.reply(t.invalid(saved));
  return showPlan(chat, messageId, course.id, new Date(), note);
};

// ---------- one medicine ----------

/** m:e:<plan>:<n>: one medicine of a plan, with what can be changed. */
export const showDrug = async (chat: Chat, messageId: number | null, id: string, idx: number, note = '') => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  const drug = course?.drugs[idx];
  if (!course || !drug) return show(chat, messageId, t.gone, [backTo(lang, 'm:o')]);
  const text = [
    ...(note ? [note, ''] : []),
    t.drugTitle(drug.name, drug.generic ?? ''),
    t.drugDose(drug.dose),
    ...(drug.strength ? [t.drugStrength(drug.strength)] : []),
    drug.kind === 'scheduled' ? t.drugTimes(timesText(lang, drug.times)) : t.drugAsNeeded,
    t.drugDays(drug.days),
    ...(drug.minGapHours ? [t.drugGap(drug.minGapHours)] : []),
    ...(drug.maxPerDay ? [t.drugMax(drug.maxPerDay)] : []),
    ...(drug.withFood ? [t.drugFood] : []),
    ...(drug.instructions ? [t.drugInstructions(drug.instructions)] : []),
  ].join('\n');
  const at = `${id}:${idx}`;
  const row = (items: [string, string][]) => items.flatMap(([label, what]) => (cb(`m:${what}:${at}`) ? [{ text: label, data: `m:${what}:${at}` }] : []));
  const buttons: Buttons = [
    row([[t.btnDose, 'ed'], ...(drug.kind === 'scheduled' ? ([[t.btnTimes, 'et']] as [string, string][]) : [])]),
    row([
      [t.btnDays, 'ey'],
      [t.btnGapHours, 'eg'],
    ]),
    ...(course.drugs.length > 1 ? [row([[t.btnRemoveDrug, 'er']])] : []),
    backTo(lang, `m:c:${id}`),
  ].filter((r) => r.length);
  return show(chat, messageId, text, buttons);
};

const EDIT = {
  ed: { step: 'drug-dose', ask: 'askDrugDose' },
  et: { step: 'drug-times', ask: 'askDrugTimes' },
  ey: { step: 'drug-days', ask: 'askDrugDays' },
  eg: { step: 'drug-gap', ask: 'askDrugGap' },
} as const;

/** m:ed: / m:et: / m:ey: / m:eg: : asks for the new dose, times, days or hours between doses, to be typed. */
export const startDrugEdit = async (chat: Chat, what: keyof typeof EDIT, id: string, idx: number) => {
  const lang = chat.user.lang;
  const drug = (await courseOf(chat, id))?.drugs[idx];
  if (!drug) return chat.reply(COPY[lang].gone);
  const med = await askMed(chat, { step: EDIT[what].step, course: id, idx });
  await chat.reply(COPY[lang][EDIT[what].ask](drug.name), [cancelRow(lang, med.ask)]);
};

/** "07:30, 19:30" as clock times; null when any of them cannot be read. */
const timesFrom = (text: string): string[] | null => {
  const parts = text
    .split(/[,;\n]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const times = parts.map((p) => parseWhen(p, { now: new Date(), day: '2000-01-01' })?.time);
  return parts.length && parts.length <= 8 && times.every((x): x is string => !!x) ? [...new Set(times)].sort() : null;
};

/** The typed answer to a dose, times, days or hours question. */
export const answerDrugEdit = async (chat: Chat, med: MedState, text: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, med.course);
  const idx = med.idx ?? -1;
  const drug = course?.drugs[idx];
  if (!course || !drug) {
    await forgetMed(chat);
    return chat.reply(t.gone);
  }
  const retry = (message: string) => chat.reply(message, [cancelRow(lang, med.ask)]);
  const changed: Drug = { ...drug };
  const answer = text.trim();
  if (med.step === 'drug-dose') {
    if (!answer) return retry(t.askDrugDose(drug.name));
    changed.dose = answer.slice(0, 160);
  } else if (med.step === 'drug-times') {
    const times = timesFrom(answer);
    if (!times) return retry(t.badTimes);
    changed.times = times;
  } else if (med.step === 'drug-days') {
    const days = /^\d{1,3}$/.test(answer) ? Number(answer) : 0;
    if (days < 1 || days > 365) return retry(t.badNumber);
    changed.days = days;
  } else {
    const hours = /^[-–—]$/.test(answer) ? null : Number(answer.replace(',', '.'));
    if (hours !== null && (!Number.isFinite(hours) || hours < 0.5 || hours > 168)) return retry(t.badHours);
    changed.minGapHours = hours;
  }
  const saved = await save(chat, { ...course, drugs: course.drugs.map((d, i) => (i === idx ? changed : d)) });
  if (typeof saved === 'string') return retry(t.invalid(saved));
  await forgetMed(chat);
  return showDrug(chat, null, course.id, idx, t.drugSaved(drug.name));
};

/** m:er: asks first (with how many doses go with it); m:eR: takes the medicine off the plan. */
export const askRemoveDrug = async (chat: Chat, messageId: number, id: string, idx: number) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  const drug = course?.drugs[idx];
  if (!course || !drug) return show(chat, messageId, t.gone, [backTo(lang, 'm:o')]);
  if (course.drugs.length < 2) return show(chat, messageId, t.lastDrug, [backTo(lang, `m:e:${id}:${idx}`)]);
  const doses = (await loadAllDoses(chat.db)).filter((l) => l.courseId === id && l.drugId === drug.id).length;
  const yes = cb(`m:eR:${id}:${idx}`);
  return show(chat, messageId, t.removeDrugAsk(drug.name, doses), [
    ...(yes ? [[{ text: t.btnDeleteYes, data: yes }]] : []),
    [{ text: t.btnKeep, data: `m:e:${id}:${idx}` }],
  ]);
};

export const removeDrug = async (chat: Chat, messageId: number, id: string, idx: number) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  const drug = course?.drugs[idx];
  if (!course || !drug) return show(chat, messageId, t.gone, [backTo(lang, 'm:o')]);
  if (course.drugs.length < 2) return show(chat, messageId, t.lastDrug, [backTo(lang, `m:e:${id}:${idx}`)]);
  const saved = await save(chat, {
    ...course,
    drugs: course.drugs.filter((d) => d.id !== drug.id),
    gaps: course.gaps.filter((g) => g.a !== drug.id && g.b !== drug.id),
  });
  if (typeof saved === 'string') return chat.reply(t.invalid(saved));
  await removeDrugDoses(chat.db, id, drug.id, chat.user.username);
  return showPlan(chat, messageId, id, new Date(), t.drugRemoved(drug.name));
};

// ---------- the hours between two different medicines ----------

/** m:q:<plan>: the rules, each a button to change or remove, and a button to add one. */
export const showGaps = async (chat: Chat, messageId: number | null, id: string, note = '') => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(lang, 'm:o')]);
  const name = (drugId: string) => course.drugs.find((d) => d.id === drugId)?.name ?? '';
  const buttons: Buttons = course.gaps.flatMap((g, i) => {
    const data = cb(`m:qe:${id}:${i}`);
    return data ? [[{ text: t.gapButton(name(g.a), name(g.b), g.hours), data }]] : [];
  });
  if (course.drugs.length > 1) buttons.push([{ text: t.btnAddGap, data: `m:qa:${id}` }]);
  buttons.push(backTo(lang, `m:c:${id}`));
  return show(chat, messageId, [...(note ? [note, ''] : []), t.gapsTitle, ...(course.gaps.length ? [] : ['', t.gapsNone])].join('\n'), buttons);
};

/** m:qe:<plan>:<n>: asks for the new hours between the two medicines of a rule (0 removes it). */
export const startGapEdit = async (chat: Chat, id: string, n: number) => {
  const lang = chat.user.lang;
  const course = await courseOf(chat, id);
  const gap = course?.gaps[n];
  if (!course || !gap) return chat.reply(COPY[lang].gone);
  const name = (drugId: string) => course.drugs.find((d) => d.id === drugId)?.name ?? '';
  const med = await askMed(chat, { step: 'gap-hours', course: id, a: gap.a, b: gap.b });
  await chat.reply(COPY[lang].askGapHours(name(gap.a), name(gap.b)), [cancelRow(lang, med.ask)]);
};

/** m:qa:<plan>: pick the first medicine, then the second, then type the hours. */
export const startGapAdd = async (chat: Chat, messageId: number | null, id: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, id);
  if (!course) return show(chat, messageId, t.planGone, [backTo(lang, 'm:o')]);
  if (course.drugs.length < 2) return show(chat, messageId, t.needTwo, [backTo(lang, `m:q:${id}`)]);
  const options = course.drugs.map((d) => ({ label: d.name, value: d.id }));
  const med = await askMed(chat, { step: 'gap-a', course: id, options });
  return show(chat, messageId, t.pickFirst, [...options.map((o, i) => [{ text: o.label, data: `m:k:${med.ask}:${i}` }]), cancelRow(lang, med.ask)]);
};

/** The typed hours of a rule: a number, or 0 (or -) to remove it. */
export const answerGapHours = async (chat: Chat, med: MedState, text: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const course = await courseOf(chat, med.course);
  const a = course?.drugs.find((d) => d.id === med.a);
  const b = course?.drugs.find((d) => d.id === med.b);
  if (!course || !a || !b) {
    await forgetMed(chat);
    return chat.reply(t.gone);
  }
  const answer = text.trim();
  const hours = /^[-–—]$/.test(answer) ? 0 : Number(answer.replace(',', '.'));
  if (!Number.isFinite(hours) || hours < 0 || (hours > 0 && (hours < 0.5 || hours > 72))) return chat.reply(t.badHours, [cancelRow(lang, med.ask)]);
  const others = course.gaps.filter((g) => !((g.a === a.id && g.b === b.id) || (g.a === b.id && g.b === a.id)));
  const saved = await save(chat, { ...course, gaps: hours ? [...others, { a: a.id, b: b.id, hours }] : others });
  if (typeof saved === 'string') return chat.reply(t.invalid(saved), [cancelRow(lang, med.ask)]);
  await forgetMed(chat);
  return showGaps(chat, null, course.id, hours ? t.gapSaved(a.name, b.name, hours) : t.gapRemoved(a.name, b.name));
};

// ---------- taps on a question's buttons ----------

/** A choice on one of the managing questions: the illness, or the first or second medicine of a rule. */
export const manageChoice = async (chat: Chat, messageId: number, med: MedState, choice: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  if (med.step === 'illness') return chooseIllness(chat, messageId, med, choice);
  const option = med.options?.[Number(choice)];
  if (!option) return chat.reply(t.old);
  if (med.step === 'gap-a') {
    const course = await courseOf(chat, med.course);
    const rest = (course?.drugs ?? []).filter((d) => d.id !== option.value).map((d) => ({ label: d.name, value: d.id }));
    const next = await moveMed(chat, med, 'gap-b', { a: option.value, options: rest });
    return show(chat, messageId, t.pickSecond, [...rest.map((o, i) => [{ text: o.label, data: `m:k:${next.ask}:${i}` }]), cancelRow(lang, next.ask)]);
  }
  if (med.step === 'gap-b') {
    const course = await courseOf(chat, med.course);
    const name = (drugId?: string) => course?.drugs.find((d) => d.id === drugId)?.name ?? '';
    const next = await moveMed(chat, med, 'gap-hours', { b: option.value });
    return show(chat, messageId, t.askGapHours(name(next.a), name(next.b)), [cancelRow(lang, next.ask)]);
  }
};
