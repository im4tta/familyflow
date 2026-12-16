import { isParent } from '../../shared/permissions.js';
import { allowanceText, balanceText, type PocketChild } from '../../shared/pocket.js';
import { type Money, moneyText, toMinor } from '../../shared/sharedCosts.js';
import { type Chat, log } from './botCommon.js';
import { HttpError } from './http.js';
import { createRequest, decideRequest, pocketFor, requestMessage } from './pocket.js';
import { editMessage } from './telegram.js';

/**
 * 💰 Pocket money in the bot. A child sees their balance and asks with "/ask 2 ice cream"; a parent sees every child's balance and
 * gets each request with ✅ Approve / ✖ Decline buttons ("p:a:<id>" and "p:d:<id>"). The rules are the app's (api/_lib/pocket.ts).
 */

const COPY = {
  en: {
    title: '💰 Pocket money',
    balance: (b: string) => `In your pocket: ${b}`,
    noPlan: 'No weekly allowance yet. A parent can set one in the app.',
    waiting: 'Waiting for a parent:',
    latest: 'Latest:',
    ask: 'To ask for something: /ask 2 ice cream',
    nobody: 'No child accounts yet. Add one in the app: Settings → People.',
    kinds: { allowance: 'allowance', bonus: 'bonus', spend: 'spent', deduct: 'taken away' },
    askUsage: 'Say how much and what for, like this: /ask 2 ice cream (or /ask 4000 riel candy)',
    askParent: 'Requests are made by the child. Use /pocket to see and answer them.',
    tooMuch: (b: string) => `That is more than is in your pocket (${b}).`,
    sent: (what: string) => `🙋 Asked: ${what}. I will tell you when a parent answers.`,
    approved: '✅ Approved',
    declined: '✖ Declined',
    done: 'Already answered.',
    gone: 'That request is gone.',
    lacking: 'There is not enough in the pocket for that. Add some in the app first.',
    waitingFor: (n: number) => `${n} waiting for you:`,
    none: 'nothing yet',
  },
  km: {
    title: '💰 ប្រាក់ហោប៉ៅ',
    balance: (b: string) => `ក្នុងហោប៉ៅរបស់អ្នក៖ ${b}`,
    noPlan: 'មិនទាន់មានប្រាក់ហោប៉ៅប្រចាំសប្តាហ៍ទេ។ ឪពុកម្តាយអាចកំណត់ក្នុងកម្មវិធី។',
    waiting: 'កំពុងរង់ចាំឪពុកម្តាយ៖',
    latest: 'ចុងក្រោយ៖',
    ask: 'ដើម្បីសុំអ្វីមួយ៖ /ask 2 ការ៉េម',
    nobody: 'មិនទាន់មានគណនីកូនទេ។ បន្ថែមក្នុងកម្មវិធី៖ ការកំណត់ → មនុស្ស។',
    kinds: { allowance: 'ប្រាក់ហោប៉ៅ', bonus: 'រង្វាន់', spend: 'បានចំណាយ', deduct: 'ដកចេញ' },
    askUsage: 'សូមប្រាប់ចំនួន និងសម្រាប់អ្វី ដូចនេះ៖ /ask 2 ការ៉េម (ឬ /ask 4000 រៀល នំ)',
    askParent: 'សំណើធ្វើឡើងដោយកូន។ ប្រើ /pocket ដើម្បីមើល និងឆ្លើយតប។',
    tooMuch: (b: string) => `នោះច្រើនជាងអ្វីដែលមានក្នុងហោប៉ៅ (${b})។`,
    sent: (what: string) => `🙋 បានសុំ៖ ${what}។ ខ្ញុំនឹងប្រាប់អ្នកពេលឪពុកម្តាយឆ្លើយ។`,
    approved: '✅ បានអនុញ្ញាត',
    declined: '✖ មិនអនុញ្ញាត',
    done: 'បានឆ្លើយរួចហើយ។',
    gone: 'សំណើនោះលែងមានហើយ។',
    lacking: 'ក្នុងហោប៉ៅមិនគ្រប់គ្រាន់ទេ។ សូមបន្ថែមក្នុងកម្មវិធីសិន។',
    waitingFor: (n: number) => `${n} កំពុងរង់ចាំអ្នក៖`,
    none: 'មិនទាន់មាន',
  },
} as const;

const SIGN = { allowance: '+', bonus: '+', spend: '−', deduct: '−' } as const;
const amountOf = (a: { amount: number; currency: Money }) => moneyText(toMinor(a.amount, a.currency), a.currency);

const childText = (c: PocketChild, lang: 'en' | 'km', forParent: boolean): string => {
  const t = COPY[lang];
  const lines = [
    forParent ? `👤 ${c.name}: ${balanceText(c.balances)}${c.plan?.active ? ` · ${allowanceText(c.plan, lang)}` : ''}` : t.balance(balanceText(c.balances)),
  ];
  if (!forParent) lines.push(c.plan?.active ? `📅 ${allowanceText(c.plan, lang)}` : t.noPlan);
  const waiting = c.requests.filter((r) => r.status === 'pending');
  if (!forParent && waiting.length) lines.push('', t.waiting, ...waiting.map((r) => `• ${r.title} ${amountOf(r)}`));
  if (!forParent && c.entries.length)
    lines.push('', t.latest, ...c.entries.slice(0, 5).map((e) => `• ${e.date} ${SIGN[e.kind]}${amountOf(e)} ${e.note ?? t.kinds[e.kind]}`));
  return lines.join('\n');
};

export const showPocket = async (chat: Chat) => {
  const { user } = chat;
  const t = COPY[user.lang];
  const children = await pocketFor(chat.db, user);
  if (isParent(user.role)) {
    if (!children.length) await chat.reply(`${t.title}\n\n${t.nobody}`);
    else await chat.reply(`${t.title}\n\n${children.map((c) => childText(c, user.lang, true)).join('\n')}`);
    const waiting = children.flatMap((c) => c.requests.filter((r) => r.status === 'pending').map((r) => ({ child: c, request: r })));
    if (waiting.length) await chat.reply(t.waitingFor(waiting.length));
    for (const { child, request } of waiting) {
      const { text, buttons } = requestMessage(user.lang, child.name, request);
      await chat.reply(text, buttons);
    }
  } else {
    const me = children[0];
    await chat.reply(me ? `${t.title}\n\n${childText(me, user.lang, false)}\n\n${t.ask}` : `${t.title}\n\n${t.noPlan}`);
  }
  await log(chat.db, chat.chatId, 'bot', '[pocket money]');
};

/** "/ask 2 ice cream", "/ask 2.50$ toy", "/ask 4000 riel candy": an amount, an optional currency, and what it is for. */
const parseAsk = (text: string, fallback: Money): { amount: number; currency: Money; title: string } | null => {
  const m = /^\/ask(?:@\w+)?\s+(\d+(?:[.,]\d+)?)\s*(\$|usd|dollars?|khr|៛|riel|រៀល)?\s+(.{1,80})$/iu.exec(text.trim());
  if (!m) return null;
  const token = (m[2] ?? '').toLowerCase();
  const currency: Money = !token ? fallback : ['$', 'usd', 'dollar', 'dollars'].includes(token) ? 'USD' : 'KHR';
  return { amount: Number(m[1].replace(',', '.')), currency, title: m[3].trim() };
};

/** A child asks to spend some pocket money. */
export const askForMoney = async (chat: Chat, text: string) => {
  const { user } = chat;
  const t = COPY[user.lang];
  if (isParent(user.role)) return void (await chat.reply(t.askParent));
  const me = (await pocketFor(chat.db, user))[0];
  const parsed = parseAsk(text, me?.plan?.currency ?? 'USD');
  if (!parsed) return void (await chat.reply(t.askUsage));
  try {
    const request = await createRequest(chat.db, user, parsed);
    await chat.reply(t.sent(`${request.title} ${amountOf(request)}`));
  } catch (e) {
    if (e instanceof HttpError && e.code === 'insufficient') return void (await chat.reply(t.tooMuch(balanceText(me?.balances ?? {}))));
    // An amount with too many decimals, or anything else the rules refuse.
    if (e instanceof Error && e.name === 'ZodError') return void (await chat.reply(t.askUsage));
    throw e;
  }
};

/** A tap on Approve / Decline under a request (parents only; the caller has already refused everyone else). */
export const pocketTap = async (chat: Chat, messageId: number, data: string) => {
  const t = COPY[chat.user.lang];
  const m = /^p:([ad]):(.+)$/.exec(data);
  if (!m) return;
  const approve = m[1] === 'a';
  const result = await decideRequest(chat.db, m[2], approve, chat.user.username);
  const what = result.request ? `${result.request.title} ${amountOf(result.request)}` : '';
  const text =
    result.problem === 'missing'
      ? t.gone
      : result.problem === 'done'
        ? `${what}\n${t.done}`
        : result.problem === 'insufficient'
          ? `${what}\n${t.lacking}`
          : `${approve ? t.approved : t.declined}: ${what}`;
  await editMessage(chat.chatId, messageId, text, []);
};
