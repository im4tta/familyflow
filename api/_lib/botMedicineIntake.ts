import { randomUUID } from 'node:crypto';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { clockText, dayOf, illnessFor, type MedCourse, medCourseSchema } from '../../shared/medicine.js';
import { courseFromDraft, extractJson, logsFromDraft, type PrescriptionDraft, parsePrescriptionText } from '../../shared/medicineParse.js';
import type { Chat, Lang } from './botCommon.js';
import { COPY, firstName } from './botMedicineCopy.js';
import { askMed, currentMed, forgetMed, type MedState, moveMed } from './botMedicineState.js';
import { cancelRow, cb, show, view } from './botMedicineView.js';
import { HttpError } from './http.js';
import { addIllness, illnessesOf, loadCourses, type ReadInput, readPrescription, saveCourse, saveDose } from './medicine.js';
import { throttle } from './rateLimit.js';
import { downloadFile, sendTyping } from './telegram.js';

/**
 * Adding a prescription from the chat. The text (or a photo, or a .txt file) is read into a draft, the same way the app reads it; the
 * draft is shown for checking, with a question for anything the prescription does not say (a dose is never guessed), and only the
 * "✅ Save the plan" button writes anything. The plan is linked to the illness in Health written about the same time, or the
 * diagnosis is added to Health as one, as the app does.
 */

const MAX_IMAGE_BYTES = 4_000_000;
const MAX_TEXT_BYTES = 200_000;

type Image = ReadInput['images'][number];

/** What came with a message: photos as images, and a .txt/.json file as text. */
export const attachmentsOf = async (msg: {
  photo?: { file_id: string; file_size?: number }[];
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
}): Promise<{ text: string; images: Image[] }> => {
  const images: Image[] = [];
  let text = '';
  const photo = msg.photo?.filter((p) => (p.file_size ?? 0) <= MAX_IMAGE_BYTES).at(-1);
  const doc = msg.document;
  if (photo) images.push({ mediaType: 'image/jpeg', data: Buffer.from(await downloadFile(photo.file_id)).toString('base64') });
  else if (doc && /^image\/(jpeg|png|webp)$/.test(doc.mime_type ?? '') && (doc.file_size ?? 0) <= MAX_IMAGE_BYTES)
    images.push({ mediaType: doc.mime_type as Image['mediaType'], data: Buffer.from(await downloadFile(doc.file_id)).toString('base64') });
  else if (
    doc &&
    (/\.(txt|json|md)$/i.test(doc.file_name ?? '') || /^(text\/plain|application\/json)$/.test(doc.mime_type ?? '')) &&
    (doc.file_size ?? 0) <= MAX_TEXT_BYTES
  )
    text = Buffer.from(await downloadFile(doc.file_id)).toString('utf8');
  return { text, images };
};

const members = (chat: Chat) => chat.db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers ORDER BY (role = 'Child') DESC, name`);

/** m:a: asks for the prescription. */
export const startIntake = async (chat: Chat, messageId: number | null) => {
  const lang = chat.user.lang;
  const med = await askMed(chat, { step: 'paste' });
  await show(chat, messageId, COPY[lang].askPaste, [cancelRow(lang, med.ask)]);
};

/** The illness a draft will be linked to: one in Health written about the same time, else the diagnosis becomes a new one. */
const illnessPlan = async (chat: Chat, draft: PrescriptionDraft, memberId: string) => {
  const found = illnessFor(await illnessesOf(chat.db, memberId), { memberId, prescribedOn: draft.prescribedOn || dayOf(new Date()) });
  return {
    existing: found ? { id: found.id, title: found.title, date: found.date } : null,
    newTitle: !found && draft.diagnosis.trim() ? draft.diagnosis.trim() : '',
  };
};

const warningText = (lang: Lang, w: PrescriptionDraft['warnings'][number]): string => {
  const t = COPY[lang].warn;
  switch (w.code) {
    case 'noDays':
      return t.noDays(w.drug ?? '');
    case 'noDose':
      return t.noDose(w.drug ?? '');
    case 'noFrequency':
      return t.noFrequency(w.drug ?? '');
    case 'pairGap':
      return t.pairGap(w.drug ?? '', w.other ?? '');
    case 'logDrug':
      return t.logDrug(w.text ?? '');
    case 'noDrugs':
      return t.noDrugs();
  }
};

/** The draft as the person checks it. */
const reviewText = async (chat: Chat, draft: PrescriptionDraft, memberId: string): Promise<string> => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const [who] = await chat.db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [memberId]);
  const plan = await illnessPlan(chat, draft, memberId);
  const name = (id: string) => draft.drugs.find((d) => d.id === id)?.name ?? '';
  const same = (await loadCourses(chat.db)).find(
    (c) =>
      c.memberId === memberId &&
      c.prescribedOn === (draft.prescribedOn || dayOf(new Date())) &&
      c.drugs.map((d) => d.name).join('|') === draft.drugs.map((d) => d.name).join('|'),
  );
  return [
    t.reviewTitle,
    t.reviewFor(firstName(who?.name ?? '')),
    ...(draft.diagnosis ? [t.reviewDiagnosis(draft.diagnosis)] : []),
    plan.existing ? t.reviewLinkExisting(plan.existing.title, plan.existing.date) : plan.newTitle ? t.reviewLinkNew(plan.newTitle) : '',
    t.reviewFirstDay(draft.prescribedOn || dayOf(new Date())),
    '',
    ...draft.drugs.map((d) =>
      t.reviewDrug(d.name, d.dose, d.kind === 'scheduled' ? t.howScheduled(d.times.map((x) => clockText(x, lang)).join(', '), d.days) : t.howAsNeeded(d.days)),
    ),
    ...draft.gaps.map((g) => t.reviewGap(name(g.a), name(g.b), g.hours)),
    ...(draft.doses.length ? ['', t.reviewDoses(draft.doses.length)] : []),
    '',
    ...(draft.warnings.length || same
      ? [t.reviewWarnings, ...draft.warnings.map((w) => `⚠️ ${warningText(lang, w)}`), ...(same ? [`⚠️ ${t.reviewDuplicate(same.prescribedOn)}`] : [])]
      : [t.reviewNothing]),
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
};

/** The next thing the prescription needs from the person: whom it is for, a missing dose, or the final check. */
const proceed = async (chat: Chat, med: MedState, messageId: number | null = null) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const draft = med.draft;
  if (!draft) return chat.reply(t.old);
  if (!med.memberId) {
    const people = await members(chat);
    const options = people.map((m) => ({ label: firstName(m.name), value: m.id }));
    const next = await moveMed(chat, med, 'who', { options });
    return show(chat, messageId, t.pickWho, [...options.map((o, i) => [{ text: o.label, data: `m:k:${next.ask}:${i}` }]), cancelRow(lang, next.ask)]);
  }
  const missing = draft.drugs.findIndex((d) => !d.dose.trim());
  if (missing >= 0) {
    const next = await moveMed(chat, med, 'fill', { fill: missing });
    return chat.reply(t.needDose(draft.drugs[missing].name), [cancelRow(lang, next.ask)]);
  }
  const next = await moveMed(chat, med, 'review');
  const save = cb(`m:as:${next.ask}`);
  await show(chat, messageId, await reviewText(chat, draft, med.memberId), [
    ...(save ? [[{ text: t.btnSavePlan, data: save }]] : []),
    cancelRow(lang, next.ask),
  ]);
};

/** Reads text or photos into a draft and starts the checking. */
const readIntoDraft = async (chat: Chat, input: ReadInput, med: MedState | null) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  await sendTyping(chat.chatId);
  let result: Awaited<ReturnType<typeof readPrescription>>;
  try {
    // A pasted summary is free; words and photos go to the AI, which has a daily cap per person like the app.
    if (!(input.text && parsePrescriptionText(input.text, toISODate(phnomPenhDate()))))
      await throttle(chat.db, `medparse|${chat.user.username}`, { max: 60, windowMinutes: 24 * 60 });
    result = await readPrescription(chat.db, input);
  } catch (e) {
    if (e instanceof HttpError) {
      const text = e.code === 'no_ai' ? t.noAi : e.code === 'busy' ? t.busy : e.code === 'rate_limited' ? t.tooMany : t.readFailed(e.message);
      return chat.reply(text, med ? [cancelRow(lang, med.ask)] : undefined);
    }
    throw e;
  }
  if (!result) return chat.reply(t.nothingFound, med ? [cancelRow(lang, med.ask)] : undefined);
  const children = await chat.db.query<{ id: string }>(`SELECT id FROM caregivers WHERE role = 'Child'`);
  const memberId = result.memberId ?? (children.length === 1 ? children[0].id : null);
  const next = await askMed(chat, { step: 'review', draft: result.draft, memberId });
  return proceed(chat, next);
};

/** A typed message (or photo, or file) while the bot waits for a prescription, a dose it asked for, or one of the other answers. */
export const intakeAnswer = async (chat: Chat, med: MedState, input: ReadInput) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  if (med.step === 'paste') {
    if (!input.text?.trim() && !input.images.length) return chat.reply(t.askPaste, [cancelRow(lang, med.ask)]);
    return readIntoDraft(chat, input, med);
  }
  if (med.step === 'fill' && med.draft && med.fill !== undefined) {
    const dose = (input.text ?? '').trim().slice(0, 160);
    if (!dose) return chat.reply(t.needDose(med.draft.drugs[med.fill]?.name ?? ''), [cancelRow(lang, med.ask)]);
    const name = med.draft.drugs[med.fill]?.name;
    const draft: PrescriptionDraft = {
      ...med.draft,
      drugs: med.draft.drugs.map((d, i) => (i === med.fill ? { ...d, dose } : d)),
      warnings: med.draft.warnings.filter((w) => !(w.code === 'noDose' && w.drug === name)),
    };
    return proceed(chat, { ...med, draft });
  }
  return chat.reply(t.tapChoice, [cancelRow(lang, med.ask)]);
};

/** A tap on "who is it for?". */
export const intakeChoice = async (chat: Chat, messageId: number, med: MedState, choice: string) => {
  const option = med.options?.[Number(choice)];
  if (med.step !== 'who' || !option) return chat.reply(COPY[chat.user.lang].old);
  return proceed(chat, { ...med, memberId: option.value }, messageId);
};

/** m:as:<ask>: the plan is checked; writes it, links the illness, and writes down the doses the text said were given. */
export const savePlan = async (chat: Chat, messageId: number, ask: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const med = await currentMed(chat);
  if (!med || med.ask !== ask || med.step !== 'review' || !med.draft || !med.memberId) return chat.reply(t.old);
  const now = new Date();
  const plan = await illnessPlan(chat, med.draft, med.memberId);
  const illnessId = plan.existing
    ? plan.existing.id
    : plan.newTitle
      ? await addIllness(chat.db, { title: plan.newTitle, date: med.draft.prescribedOn || dayOf(now), memberId: med.memberId })
      : null;
  const course: MedCourse = courseFromDraft(med.draft, { id: randomUUID(), memberId: med.memberId, today: dayOf(now), illnessId });
  const parsed = medCourseSchema.safeParse(course);
  if (!parsed.success) return chat.reply(t.invalid(parsed.error.issues[0]?.message ?? ''));
  const by = firstName(chat.user.name);
  await saveCourse(chat.db, parsed.data, by);
  const doses = logsFromDraft(parsed.data, med.draft.doses, by, () => `dose-${randomUUID()}`);
  for (const dose of doses) await saveDose(chat.db, dose, by, { quiet: true });
  await forgetMed(chat);
  const [who] = await chat.db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [med.memberId]);
  await show(
    chat,
    messageId,
    [
      t.planSaved(firstName(who?.name ?? ''), parsed.data.drugs.length, doses.length),
      plan.existing ? t.illnessLinked(plan.existing.title) : plan.newTitle ? t.illnessAdded(plan.newTitle) : '',
    ]
      .filter(Boolean)
      .join('\n'),
    [],
  );
  const hub = await view(chat.db, lang, now);
  return chat.reply(hub.text, hub.buttons);
};

/**
 * A long message that is a prescription summary (the JSON the app reads) is offered for checking straight away, without the AI. Returns
 * true when the message was taken that way.
 */
export const maybeIntake = async (chat: Chat, text: string): Promise<boolean> => {
  if (text.length < 120 || !extractJson(text)) return false;
  if (!parsePrescriptionText(text, toISODate(phnomPenhDate()))) return false;
  await readIntoDraft(chat, { text, images: [] }, null);
  return true;
};
