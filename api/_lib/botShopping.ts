import { splitItems } from '../../shared/shopping.js';
import { type Chat, log } from './botCommon.js';
import { addShoppingItems, loadOpenItems, markBought } from './shopping.js';
import { type Buttons, editMessage } from './telegram.js';

/**
 * 🛒 The shopping list in the bot (parents only): "/buy milk, eggs" adds, "/list" shows what is left with a button per item, and tapping
 * an item ticks it bought (the buttons are "s:b:<item>"). The list is the app's (shared/shopping.ts, api/_lib/shopping.ts).
 */

const COPY = {
  en: {
    title: (n: number) => `🛒 Shopping list (${n})`,
    empty: 'The shopping list is empty. Add things with /buy milk, eggs',
    usage: 'Say what to buy, like this: /buy milk, eggs',
    added: (titles: string[]) => `🛒 Added: ${titles.join(', ')}`,
    already: 'Those are already on the list.',
    gone: 'That item is no longer on the list.',
    allBought: '🛒 Everything on the list is bought.',
    tap: 'Tap an item when you have bought it.',
  },
  km: {
    title: (n: number) => `🛒 បញ្ជីទិញ (${n})`,
    empty: 'បញ្ជីទិញនៅទទេ។ បន្ថែមដោយ /buy ទឹកដោះគោ, ស៊ុត',
    usage: 'សូមប្រាប់ថាត្រូវទិញអ្វី ដូចនេះ៖ /buy ទឹកដោះគោ, ស៊ុត',
    added: (titles: string[]) => `🛒 បានបន្ថែម៖ ${titles.join(', ')}`,
    already: 'ទាំងនេះមានក្នុងបញ្ជីរួចហើយ។',
    gone: 'របស់នោះលែងមានក្នុងបញ្ជីទៀតហើយ។',
    allBought: '🛒 អ្វីៗក្នុងបញ្ជីបានទិញអស់ហើយ។',
    tap: 'ចុចលើរបស់នីមួយៗនៅពេលបានទិញ។',
  },
} as const;

const MAX_BUTTONS = 40;

const view = async (chat: Chat): Promise<{ text: string; buttons?: Buttons }> => {
  const t = COPY[chat.user.lang];
  const items = await loadOpenItems(chat.db);
  if (!items.length) return { text: t.allBought };
  const buttons: Buttons = items.slice(0, MAX_BUTTONS).map((i) => [{ text: `☐ ${i.title}`, data: `s:b:${i.id}` }]);
  return { text: `${t.title(items.length)}\n${t.tap}`, buttons };
};

export const showShoppingList = async (chat: Chat) => {
  const t = COPY[chat.user.lang];
  const { text, buttons } = await view(chat);
  await chat.reply((await loadOpenItems(chat.db)).length ? text : t.empty, buttons);
  await log(chat.db, chat.chatId, 'bot', '[shopping list]');
};

/** "/buy milk, eggs": puts things on the list. */
export const buy = async (chat: Chat, text: string) => {
  const t = COPY[chat.user.lang];
  const titles = splitItems(text.replace(/^\/buy(?:@\w+)?/i, ''));
  if (!titles.length) return void (await chat.reply(t.usage));
  const added = await addShoppingItems(chat.db, titles, chat.user.username);
  await chat.reply(added.length ? t.added(added.map((i) => i.title)) : t.already);
};

/** A tap on an item: bought. The message becomes the list that is left. */
export const shoppingTap = async (chat: Chat, messageId: number, data: string) => {
  const t = COPY[chat.user.lang];
  const m = /^s:b:(.+)$/.exec(data);
  if (!m) return;
  if (!(await markBought(chat.db, m[1], true, chat.user.username))) return void (await chat.reply(t.gone));
  const { text, buttons } = await view(chat);
  await editMessage(chat.chatId, messageId, text, buttons ?? []);
};
