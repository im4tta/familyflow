import { randomUUID } from 'node:crypto';
import { rielToUsd } from '../../shared/constants.js';
import { addDays, monthsBetween, parseISODate, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { similarExpenses, similarGrowth, similarHealthRecords } from '../../shared/duplicates.js';
import { vaccineLabel } from '../../shared/notifCopy.js';
import { RESOURCE_SCHEMAS } from '../../shared/schemas.js';
import { type Caregiver, EXPENSE_CATEGORIES, type Expense, type GrowthRecord, type MedicalRecord } from '../../shared/types.js';
import { getVaccinationStatus, readableTitle } from '../../shared/vaccines.js';
import { announceAdded } from './announce.js';
import { type Chat, COPY, categoryLabel, describeExpense, EXPENSE_COLUMNS, entryButtons, expenseFromRow, type Lang, log } from './botCommon.js';
import { checkBudget } from './budget.js';
import type { Db } from './db.js';
import { upsert } from './models.js';
import { parseAmount, parseNumber, type QuickExpense, westernDigits } from './quickEntry.js';
import { type Buttons, clipText } from './telegram.js';

/**
 * Guided entry: the bot asks one question at a time (category, amount, title, date, …) and remembers the answers in
 * telegram_state until the record is saved. A question's buttons send "f:<step>:<answer>", so a tap on an older message
 * is recognised and ignored; typed answers go to whatever is being asked now. Cancel ("x") works at any step.
 */

type Flow = 'expense' | 'growth' | 'health' | 'quick' | 'medicine' | 'illness';
type HealthType = 'Visit' | 'Vaccine' | 'Medication' | 'Illness' | 'Grooming';
const HEALTH_TYPES: HealthType[] = ['Visit', 'Vaccine', 'Medication', 'Illness', 'Grooming'];

/** A choice offered as a button: the button sends its index, so long titles never hit Telegram's 64-byte limit. */
interface Option {
  label: string;
  value: string;
}

interface FlowData {
  /** The question being asked ("date.k3x9"): its buttons carry this, so a tap on an older question is told apart. */
  ask?: string;
  options?: Option[];
  category?: string;
  /** In US dollars, plus how it was typed (riel or dollars). */
  amount?: number;
  typed?: number;
  currency?: 'USD' | 'KHR';
  title?: string;
  date?: string;
  childId?: string;
  childName?: string;
  dob?: string;
  heightCm?: number;
  weightKg?: number;
  type?: HealthType;
  memberId?: string;
  memberName?: string;
  /** The finished record, waiting for "Save anyway". */
  pending?: Record<string, any>;
  /** What the medicine screens are in the middle of (api/_lib/botMedicineState.ts). */
  med?: Record<string, any>;
  /** What an illness question is waiting for (api/_lib/botIllness.ts). */
  illness?: Record<string, any>;
}

interface FlowState {
  flow: Flow;
  step: string;
  data: FlowData;
}

type Input = { text?: string; button?: string };

const STATE_SQL = `updated_at > now() - interval '30 minutes'`;

/** The question this chat is in the middle of answering, if it was asked in the last 30 minutes. */
export const loadState = async (db: Db, chatId: number): Promise<FlowState | null> => {
  const [row] = await db.query(`SELECT flow, step, data FROM telegram_state WHERE chat_id = $1 AND ${STATE_SQL}`, [chatId]);
  return row ? { flow: row.flow, step: row.step, data: row.data ?? {} } : null;
};

export const saveState = (db: Db, chatId: number, s: FlowState) =>
  db.query(
    `INSERT INTO telegram_state (chat_id, flow, step, data, updated_at) VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (chat_id) DO UPDATE SET flow = EXCLUDED.flow, step = EXCLUDED.step, data = EXCLUDED.data, updated_at = now()`,
    [chatId, s.flow, s.step, JSON.stringify(s.data)],
  );

/** Forgets the current question. True when one was still open. */
export const clearState = async (db: Db, chatId: number) => {
  const rows = await db.query<{ open: boolean }>(`DELETE FROM telegram_state WHERE chat_id = $1 RETURNING (${STATE_SQL}) AS open`, [chatId]);
  return rows.some((r) => r.open);
};

const newId = () => `tg-${randomUUID().slice(0, 18)}`;
const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '');
const norm = (s: string | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
const today = () => toISODate(phnomPenhDate());

const cancelRow = (lang: Lang) => [{ text: COPY[lang].cancelButton, data: 'x' }];

/** A fresh id when the step changes; asking the same step again (after an answer that could not be used) keeps its buttons valid. */
const askId = (s: FlowState) => {
  if (!s.data.ask?.startsWith(`${s.step}.`)) s.data.ask = `${s.step}.${randomUUID().slice(0, 4)}`;
  return s.data.ask;
};

const optionRows = (ask: string, options: Option[], perRow: number): Buttons => {
  const rows: Buttons = [];
  options.forEach((o, i) => {
    if (i % perRow === 0) rows.push([]);
    rows[rows.length - 1].push({ text: clipText(o.label, 40), data: `f:${ask}:${i}` });
  });
  return rows;
};

/** Asks the current step's question (or `note` instead, when the last answer could not be used) and remembers the state. */
const prompt = async (chat: Chat, s: FlowState, note?: string) => {
  const t = COPY[chat.user.lang];
  const d = s.data;
  const options = d.options ?? [];
  const ask = askId(s);
  const skip = [{ text: t.skipButton, data: `f:${ask}:skip` }];
  const [question, buttons]: [string, Buttons] =
    s.step === 'cat'
      ? [t.pickCategory, optionRows(ask, options, 3)]
      : s.step === 'amount'
        ? [t.askAmount(categoryLabel(d.category ?? '', chat.user.lang)), []]
        : s.step === 'title' && s.flow === 'expense'
          ? [t.askTitle, [...optionRows(ask, options, 2), skip]]
          : s.step === 'title'
            ? [options.length ? t.askVaccine : t.askHealthTitle, optionRows(ask, options, 3)]
            : s.step === 'date'
              ? [t.askDate, optionRows(ask, options, 2)]
              : s.step === 'liters'
                ? [t.askLiters, [skip]]
                : s.step === 'child'
                  ? [t.pickChild, optionRows(ask, options, 2)]
                  : s.step === 'height'
                    ? [t.askHeight(d.childName ?? ''), []]
                    : s.step === 'weight'
                      ? [t.askWeight, []]
                      : s.step === 'head'
                        ? [t.askHead, [skip]]
                        : s.step === 'type'
                          ? [t.pickHealthType, optionRows(ask, options, 3)]
                          : [t.pickMember, optionRows(ask, options, 2)];
  await saveState(chat.db, chat.chatId, s);
  try {
    await chat.reply(note ?? question, [...buttons, cancelRow(chat.user.lang)]);
  } catch (e) {
    // Telegram refused the buttons (an odd character in a saved title, say). The question still has to arrive, with the
    // choices written out: typing one of them answers it just like a tap.
    console.error('Could not send a question with its buttons', e);
    const choices = options.map((o) => `• ${clipText(o.label, 60)}`).join('\n');
    await chat.reply([note ?? question, choices, t.typeAnswer].filter(Boolean).join('\n\n'));
  }
};

/** "Save anyway?" about the finished record waiting in `pending`. */
const askToConfirm = async (chat: Chat, s: FlowState, step: 'confirm' | 'sanity', text: string) => {
  s.step = step;
  s.data.options = [];
  const ask = askId(s);
  await saveState(chat.db, chat.chatId, s);
  await chat.reply(text, [[{ text: COPY[chat.user.lang].saveAnyway, data: `f:${ask}:yes` }, ...cancelRow(chat.user.lang)]]);
};

const next = (chat: Chat, s: FlowState, step: string, options: Option[] = []) => {
  s.step = step;
  s.data.options = options;
  return prompt(chat, s);
};

/** The option a tap or a typed word picked (typing "Food" or "អាហារ" works as well as the button). */
const picked = (options: Option[] | undefined, input: Input) => {
  if (input.button !== undefined) return options?.[Number(input.button)]?.value;
  const typed = norm(input.text);
  return typed ? options?.find((o) => norm(o.label) === typed || norm(o.value) === typed)?.value : undefined;
};

/** YYYY-MM-DD or DD/MM (this year), DD/MM/YYYY; Khmer digits too. */
const parseDay = (raw: string, todayS: string): string | null => {
  const text = westernDigits(raw);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const dmy = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/.exec(text);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [dmy[3] ? Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]) : Number(todayS.slice(0, 4)), Number(dmy[2]), Number(dmy[1])]
      : [0, 0, 0];
  const date = new Date(y, m - 1, d);
  return y >= 2000 && y <= 2100 && date.getMonth() === m - 1 && date.getDate() === d ? toISODate(date) : null;
};

const dateOptions = (lang: Lang, ahead: boolean): Option[] => {
  const t = COPY[lang];
  const day = today();
  return [{ label: t.today, value: day }, ahead ? { label: t.tomorrow, value: addDays(day, 1) } : { label: t.yesterday, value: addDays(day, -1) }];
};

// ---------- starting ----------

export const startFlow = async (chat: Chat, flow: 'expense' | 'growth' | 'health') => {
  const { db, user } = chat;
  await clearState(db, chat.chatId);
  if (flow === 'expense')
    return prompt(chat, {
      flow,
      step: 'cat',
      data: { options: EXPENSE_CATEGORIES.map((c) => ({ label: categoryLabel(c, user.lang), value: c })) },
    });
  if (flow === 'health')
    return prompt(chat, { flow, step: 'type', data: { options: HEALTH_TYPES.map((type) => ({ label: COPY[user.lang].healthTypes[type], value: type })) } });
  const children = await db.query<{ id: string; name: string }>(
    `SELECT id, name FROM caregivers WHERE role = 'Child' AND coalesce(dateofbirth, '') <> '' ORDER BY name`,
  );
  if (!children.length) return chat.reply(COPY[user.lang].noChild);
  const s: FlowState = { flow, step: 'child', data: { options: children.map((c) => ({ label: shortName(c.name), value: c.id })) } };
  return children.length === 1 ? chooseChild(chat, s, children[0].id) : prompt(chat, s);
};

// ---------- answering ----------

/** A typed answer to the question being asked. */
export const answerFlow = (chat: Chat, s: FlowState, text: string) => answer(chat, s, { text });

/**
 * What a tap on a guided-entry button should say right away, before any work is done: nothing when the question is still
 * open, otherwise why the tap does nothing. Lets the button stop spinning at once.
 */
export const flowTapNotice = async (chat: Chat, data: string): Promise<string | undefined> => {
  const t = COPY[chat.user.lang];
  const s = await loadState(chat.db, chat.chatId);
  if (!s) return t.expired;
  if (data === 'x') return undefined;
  const ask = /^f:([\w.-]+):/.exec(data)?.[1];
  return !ask || s.data.ask !== ask ? t.stale : undefined;
};

/** A tap on a guided-entry button ("f:<question>:<answer>", or "x" to cancel). Returns a short notice for the tap, if any. */
export const flowButton = async (chat: Chat, data: string): Promise<string | undefined> => {
  const t = COPY[chat.user.lang];
  if (data === 'x') {
    if (await clearState(chat.db, chat.chatId)) await chat.reply(t.cancelled);
    else return t.expired;
    return;
  }
  const [, ask, value] = /^f:([\w.-]+):(.+)$/.exec(data) ?? [];
  const s = await loadState(chat.db, chat.chatId);
  if (!s) return t.expired;
  if (!ask || s.data.ask !== ask) return t.stale;
  await answer(chat, s, { button: value });
};

const answer = async (chat: Chat, s: FlowState, input: Input) => {
  const { db, user } = chat;
  const t = COPY[user.lang];
  const d = s.data;
  const text = input.text?.trim() ?? '';
  const skipped = input.button === 'skip';

  switch (s.step) {
    case 'confirm':
    case 'sanity': {
      if (input.button !== 'yes' || !d.pending) return chat.reply(t.tapAnswer);
      if (s.step === 'sanity') return checkGrowth(chat, s, d.pending as GrowthRecord);
      if (s.flow === 'growth') return saveGrowth(chat, d.pending as GrowthRecord, d.childName ?? '');
      if (s.flow === 'health') return saveHealth(chat, d.pending as MedicalRecord, d.memberName);
      return saveExpense(chat, d.pending as Expense);
    }

    // expense: category → amount → title → date → (litres, for gas)
    case 'cat': {
      const category = picked(d.options, input);
      if (!category) return prompt(chat, s, t.tapAnswer);
      d.category = category;
      return next(chat, s, 'amount');
    }
    case 'amount': {
      const amount = parseAmount(text);
      if (!amount) return prompt(chat, s, t.badAmount);
      Object.assign(d, { amount: amount.amountUsd, typed: amount.amount, currency: amount.currency });
      const recent = await db.query<{ title: string }>(
        `SELECT title FROM expenses WHERE category = $1 AND coalesce(title, '') <> '' GROUP BY title ORDER BY max(date) DESC, title LIMIT 6`,
        [d.category],
      );
      return next(
        chat,
        s,
        'title',
        recent.map((r) => ({ label: r.title, value: r.title })),
      );
    }
    case 'title': {
      const title = skipped ? categoryLabel(d.category ?? '', user.lang) : (picked(d.options, input) ?? (input.text ? text : undefined));
      if (!title || title.length > 200) return prompt(chat, s, t.badTitle);
      d.title = title;
      return next(chat, s, 'date', dateOptions(user.lang, s.flow === 'health'));
    }
    case 'date': {
      const date = picked(d.options, input) ?? parseDay(text, today());
      if (!date) return prompt(chat, s, t.badDate);
      d.date = date;
      if (s.flow === 'health') return finishHealth(chat, s);
      return d.category === 'Gas' ? next(chat, s, 'liters') : finishExpense(chat, s);
    }
    case 'liters': {
      const liters = skipped ? undefined : parseNumber(text);
      if (!skipped && !(liters && liters > 0 && liters <= 1000)) return prompt(chat, s, t.badNumber(1, 1000, 'L'));
      return finishExpense(chat, s, liters ?? undefined);
    }

    // growth: child → height → weight → head
    case 'child': {
      const id = picked(d.options, input);
      return id ? chooseChild(chat, s, id) : prompt(chat, s, t.tapAnswer);
    }
    case 'height': {
      const cm = parseNumber(text);
      if (!cm || cm < 30 || cm > 200) return prompt(chat, s, t.badNumber(30, 200, 'cm'));
      d.heightCm = cm;
      return next(chat, s, 'weight');
    }
    case 'weight': {
      const kg = parseNumber(text);
      if (!kg || kg < 1 || kg > 150) return prompt(chat, s, t.badNumber(1, 150, 'kg'));
      d.weightKg = kg;
      return next(chat, s, 'head');
    }
    case 'head': {
      const cm = skipped ? 0 : parseNumber(text);
      if (!skipped && !(cm && cm >= 25 && cm <= 65)) return prompt(chat, s, t.badNumber(25, 65, 'cm'));
      return finishGrowth(chat, s, cm ?? 0);
    }

    // health: type → who → title → date
    case 'type': {
      const type = picked(d.options, input) as HealthType | undefined;
      if (!type) return prompt(chat, s, t.tapAnswer);
      d.type = type;
      const members = await db.query<{ id: string; name: string }>(
        `SELECT id, name FROM caregivers WHERE ($1::boolean OR role = 'Child') ORDER BY (role = 'Child') DESC, name`,
        [type !== 'Vaccine'],
      );
      if (members.length > 1)
        return next(
          chat,
          s,
          'who',
          members.map((m) => ({ label: shortName(m.name), value: m.id })),
        );
      return chooseMember(chat, s, members[0]?.id);
    }
    case 'who': {
      const id = picked(d.options, input);
      return id ? chooseMember(chat, s, id) : prompt(chat, s, t.tapAnswer);
    }
  }
};

// ---------- expenses ----------

/** Expenses within a few days of `date`: all a duplicate check can match (bank copies are at most two days apart). */
const nearbyExpenses = async (db: Db, date: string) =>
  (await db.query(`SELECT ${EXPENSE_COLUMNS} FROM expenses WHERE date >= $1 AND date <= $2`, [addDays(date, -3), addDays(date, 3)])).map(expenseFromRow);

const finishExpense = (chat: Chat, s: FlowState, liters?: number) => {
  const d = s.data;
  const amount = d.amount ?? 0;
  const expense: Expense = {
    id: newId(),
    title: d.title ?? '',
    amount,
    category: d.category as Expense['category'],
    date: d.date ?? today(),
    isSubscription: false,
    currency: d.currency,
    riel: d.currency === 'KHR' ? d.typed : undefined,
    source: 'telegram',
    ...(liters
      ? {
          liters,
          // In dollars like every amount; a riel price is converted from the riel per litre, as the app's form does.
          pricePerLiter: d.currency === 'KHR' ? rielToUsd((d.typed ?? 0) / liters) : Math.round((amount / liters) * 100) / 100,
        }
      : {}),
  };
  return checkExpense(chat, 'expense', expense);
};

/** Saves the expense, unless it looks like one already saved: then it waits for "Save anyway". */
const checkExpense = async (chat: Chat, flow: 'expense' | 'quick', expense: Expense) => {
  const similar = similarExpenses(expense, await nearbyExpenses(chat.db, expense.date));
  if (!similar.length) return saveExpense(chat, expense);
  const t = COPY[chat.user.lang];
  await askToConfirm(
    chat,
    { flow, step: 'confirm', data: { pending: expense } },
    'confirm',
    [t.similar, ...similar.slice(0, 5).map((e) => `• ${describeExpense(e, chat.user.lang)}`), '', t.saveItAnyway].join('\n'),
  );
};

/** A quick entry ("coffee 2.50"), dated today. */
export const quickExpense = (chat: Chat, q: QuickExpense) =>
  checkExpense(chat, 'quick', {
    id: newId(),
    title: q.title,
    amount: q.amountUsd,
    category: q.category,
    date: today(),
    isSubscription: false,
    currency: q.currency,
    riel: q.currency === 'KHR' ? q.amount : undefined,
    location: q.location,
    source: 'telegram',
  });

/** Saves and remembers it in the chat log, so ↩️ Undo, 🏷️ Category and /undo work on it. */
const saveExpense = async (chat: Chat, value: Expense) => {
  const { db, user } = chat;
  const expense = RESOURCE_SCHEMAS.expenses.parse(value);
  await clearState(db, chat.chatId);
  await upsert(db, 'expenses', expense);
  await log(db, chat.chatId, 'saved', expense.id);
  await announceAdded(db, user, 'expenses', expense, expense.id);
  await checkBudget(db);
  await chat.reply(COPY[user.lang].quickSaved(describeExpense(expense, user.lang)), entryButtons(user.lang, expense.id));
};

// ---------- growth ----------

const chooseChild = async (chat: Chat, s: FlowState, id: string) => {
  const [child] = await chat.db.query<{ name: string; dateofbirth: string | null }>(`SELECT name, dateofbirth FROM caregivers WHERE id = $1`, [id]);
  if (!child?.dateofbirth) return chat.reply(COPY[chat.user.lang].noChild);
  Object.assign(s.data, { childId: id, childName: shortName(child.name), dob: child.dateofbirth });
  return next(chat, s, 'height');
};

const finishGrowth = async (chat: Chat, s: FlowState, headCm: number) => {
  const d = s.data;
  const date = today();
  const record: GrowthRecord = {
    id: newId(),
    date,
    ageMonths: monthsBetween(parseISODate(d.dob ?? date), parseISODate(date)),
    heightCm: d.heightCm ?? 0,
    weightKg: d.weightKg ?? 0,
    headCircumferenceCm: headCm,
    childId: d.childId,
  };
  // A child does not shrink, and a fifth of their weight rarely changes between measurements: likely a typo.
  // the last measurement of this child (older ones from before children were recorded count for everyone)
  const [last] = await chat.db.query(
    `SELECT date, heightcm, weightkg FROM growth_records WHERE date <= $1 AND ($2::text IS NULL OR child_id IS NULL OR child_id = $2) ORDER BY date DESC LIMIT 1`,
    [date, d.childId ?? null],
  );
  const height = Number(last?.heightcm);
  const weight = Number(last?.weightkg);
  if (last && (record.heightCm < height - 1 || (weight > 0 && Math.abs(record.weightKg - weight) / weight > 0.2))) {
    d.pending = record;
    return askToConfirm(chat, s, 'sanity', COPY[chat.user.lang].growthOdd(`${height} cm · ${weight} kg · ${last.date}`));
  }
  return checkGrowth(chat, s, record);
};

/** One measurement a day: asks before adding a second. */
const checkGrowth = async (chat: Chat, s: FlowState, record: GrowthRecord) => {
  const sameDay = (
    await chat.db.query(
      `SELECT id, date, agemonths, heightcm, weightkg, headcircumferencecm FROM growth_records WHERE date = $1 AND ($2::text IS NULL OR child_id IS NULL OR child_id = $2)`,
      [record.date, record.childId ?? null],
    )
  ).map(
    (r): GrowthRecord => ({
      id: r.id,
      date: r.date,
      ageMonths: Number(r.agemonths),
      heightCm: Number(r.heightcm),
      weightKg: Number(r.weightkg),
      headCircumferenceCm: Number(r.headcircumferencecm ?? 0),
    }),
  );
  const similar = similarGrowth(record, sameDay);
  if (!similar.length) return saveGrowth(chat, record, s.data.childName ?? '');
  const t = COPY[chat.user.lang];
  s.data.pending = record;
  await askToConfirm(
    chat,
    s,
    'confirm',
    [t.similar, ...similar.map((g) => `• ${g.date} · ${g.heightCm} cm · ${g.weightKg} kg`), '', t.saveItAnyway].join('\n'),
  );
};

/** Saves a measurement (from the guided entry or a quick "Vichea 88cm 12.4kg") with ↩️ Undo under it. */
export const saveGrowth = async (chat: Chat, value: GrowthRecord, name: string) => {
  const { db, user } = chat;
  const record = RESOURCE_SCHEMAS.growth.parse(value);
  await clearState(db, chat.chatId);
  await upsert(db, 'growth', record);
  await log(db, chat.chatId, 'saved', `growth:${record.id}`);
  await announceAdded(db, user, 'growth', { title: `${name} ${record.heightCm} cm · ${record.weightKg} kg` }, record.id);
  await chat.reply(
    COPY[user.lang].growthSaved(name, record.heightCm, record.weightKg, record.ageMonths, record.headCircumferenceCm || undefined),
    entryButtons(user.lang, `growth:${record.id}`, false),
  );
};

// ---------- health ----------

/** Then the title; for a vaccine, the child's due and overdue shots are offered as buttons. */
const chooseMember = async (chat: Chat, s: FlowState, id: string | undefined) => {
  const { db } = chat;
  const d = s.data;
  const [member] = id ? await db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [id]) : [];
  Object.assign(d, { memberId: id, memberName: member ? shortName(member.name) : undefined });
  if (d.type !== 'Vaccine' || !id) return next(chat, s, 'title');
  const [care, health] = await db.batch([
    { text: `SELECT id, name, role, dateofbirth FROM caregivers WHERE role = 'Child'` },
    { text: `SELECT id, type, title, date, status, memberid FROM health_records WHERE type = 'Vaccine'` },
  ]);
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
  const records = health.map(
    (h): MedicalRecord => ({ id: h.id, type: h.type, title: h.title, date: h.date, status: h.status, memberId: h.memberid || undefined }),
  );
  const child = children.find((c) => c.id === id);
  const status = child ? getVaccinationStatus(child, records, children.length, phnomPenhDate(), 45) : null;
  const due = status ? [...status.overdue, ...status.upcoming].slice(0, 9) : [];
  return next(
    chat,
    s,
    'title',
    // The button reads the vaccine's name; the saved title keeps the schedule code, which is how the app ticks it off.
    due.map((v) => ({ label: `${v.overdue ? '⚠️ ' : ''}${vaccineLabel(chat.user.lang, v.name)}`, value: v.name })),
  );
};

const finishHealth = async (chat: Chat, s: FlowState) => {
  const d = s.data;
  const date = d.date ?? today();
  const type = d.type ?? 'Visit';
  const past = date <= today();
  // A vaccine or visit in the past happened; one ahead is booked. Illness and medication are ongoing until marked otherwise.
  const status: MedicalRecord['status'] = type === 'Illness' || type === 'Medication' ? 'Active' : past ? 'Completed' : 'Scheduled';
  const record: MedicalRecord = { id: newId(), type, title: d.title ?? '', date, status, memberId: d.memberId, medications: [] };
  const sameDay = (await chat.db.query(`SELECT id, type, title, date, status, memberid FROM health_records WHERE date = $1`, [date])).map(
    (h): MedicalRecord => ({ id: h.id, type: h.type, title: h.title, date: h.date, status: h.status, memberId: h.memberid || undefined }),
  );
  const similar = similarHealthRecords(record, sameDay);
  if (!similar.length) return saveHealth(chat, record, d.memberName);
  const t = COPY[chat.user.lang];
  d.pending = record;
  await askToConfirm(
    chat,
    s,
    'confirm',
    [t.similar, ...similar.map((h) => `• ${describeHealth(h, chat.user.lang, d.memberName)}`), '', t.saveItAnyway].join('\n'),
  );
};

const describeHealth = (h: MedicalRecord, lang: Lang, member?: string) => {
  const t = COPY[lang];
  return [
    t.healthTypes[h.type as HealthType] ?? h.type,
    readableTitle(h.title, (c) => vaccineLabel(lang, c)),
    member,
    h.date,
    (t.statuses as Record<string, string>)[h.status] ?? h.status,
  ]
    .filter(Boolean)
    .join(' · ');
};

const saveHealth = async (chat: Chat, value: MedicalRecord, member?: string) => {
  const { db, user } = chat;
  const record = RESOURCE_SCHEMAS.health.parse(value);
  await clearState(db, chat.chatId);
  await upsert(db, 'health', record);
  await announceAdded(db, user, 'health', record, record.id);
  await chat.reply(COPY[user.lang].healthSaved(describeHealth(value, user.lang, member)));
};
