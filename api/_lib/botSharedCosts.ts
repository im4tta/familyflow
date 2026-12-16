import { allSettled, balances, type CostInput, MONEYS, type Money, moneyText, type SettlementInput, settleUp } from '../../shared/sharedCosts.js';
import { type Chat, log } from './botCommon.js';
import type { Db } from './db.js';

/**
 * 💸 /split in the bot (parents only): who owes whom from the family's shared costs, and the fewest payments that settle it. The costs
 * are added in the app (Explore → Shared costs); the sums are the same ones the app shows (shared/sharedCosts.ts).
 */

const COPY = {
  en: {
    title: '💸 Shared costs: who owes whom',
    none: 'No shared costs yet. Add one in the app: Explore → Shared costs.',
    square: 'Everyone is square. Nobody owes anyone.',
    owes: (name: string, amount: string) => `• ${name} owes ${amount}`,
    owed: (name: string, amount: string) => `• ${name} is owed ${amount}`,
    settle: 'To settle up:',
    pays: (from: string, to: string, amount: string) => `${from} pays ${to} ${amount}`,
  },
  km: {
    title: '💸 ការចំណាយរួមគ្នា៖ អ្នកណាជំពាក់អ្នកណា',
    none: 'មិនទាន់មានការចំណាយរួមគ្នាទេ។ បន្ថែមនៅក្នុងកម្មវិធី៖ ស្វែងរក → ចំណាយរួមគ្នា។',
    square: 'គ្រប់គ្នាទូទាត់រួចហើយ។ គ្មានអ្នកណាជំពាក់អ្នកណាទេ។',
    owes: (name: string, amount: string) => `• ${name} ជំពាក់ ${amount}`,
    owed: (name: string, amount: string) => `• ${name} ត្រូវទទួល ${amount}`,
    settle: 'ដើម្បីទូទាត់៖',
    pays: (from: string, to: string, amount: string) => `${from} បង់ឱ្យ ${to} ${amount}`,
  },
} as const;

const load = async (db: Db) => {
  const rows = await db.query<{ collection: string; data: CostInput & SettlementInput }>(
    `SELECT collection, data FROM family_records WHERE collection IN ('sharedCost', 'settlement') ORDER BY date NULLS LAST, created_at, id`,
  );
  return {
    costs: rows.filter((r) => r.collection === 'sharedCost').map((r) => r.data as CostInput),
    settlements: rows.filter((r) => r.collection === 'settlement').map((r) => r.data as SettlementInput),
  };
};

/** The message for the family's balances (separate for dollars and riel; empty lists mean nothing shared yet). */
const owingText = async (db: Db, lang: 'en' | 'km'): Promise<string> => {
  const t = COPY[lang];
  const { costs, settlements } = await load(db);
  if (!costs.length && !settlements.length) return t.none;
  const books = balances(costs, settlements);
  if (allSettled(books)) return `${t.title}\n\n${t.square}`;
  const blocks = MONEYS.flatMap((currency: Money) => {
    const list = (books[currency] ?? []).filter((b) => b.net !== 0);
    if (!list.length) return [];
    const owing = list.filter((b) => b.net < 0).sort((a, b) => a.net - b.net || a.name.localeCompare(b.name));
    const lines = [...owing, ...list.filter((b) => b.net > 0)].map((b) =>
      b.net < 0 ? t.owes(b.name, moneyText(-b.net, currency)) : t.owed(b.name, moneyText(b.net, currency)),
    );
    const steps = settleUp(list, currency).map(
      (s, i) => `${i + 1}. ${t.pays(s.from, s.to, moneyText(Math.round(currency === 'USD' ? s.amount * 100 : s.amount), currency))}`,
    );
    return [`${currency}\n${lines.join('\n')}\n\n${t.settle}\n${steps.join('\n')}`];
  });
  return `${t.title}\n\n${blocks.join('\n\n')}`;
};

export const showOwing = async (chat: Chat) => {
  await chat.reply(await owingText(chat.db, chat.user.lang));
  await log(chat.db, chat.chatId, 'bot', '[shared costs]');
};
