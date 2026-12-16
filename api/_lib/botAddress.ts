import {
  addressLineFor,
  englishNote,
  formatPhone,
  type HouseholdContact,
  type HouseholdLocation,
  hasPin,
  mapLinks,
  NATIONAL_EMERGENCY,
  riderNote,
  shareUrl,
  wifiQrText,
} from '../../shared/household.js';
import { canShareHousehold, isParent } from '../../shared/permissions.js';
import { qrMatrix } from '../../shared/qr.js';
import { appOrigin } from './appOrigin.js';
import { type Chat, COPY, type Lang, log } from './botCommon.js';
import { createShare, loadContacts, loadLocations } from './household.js';
import { qrPng } from './qrPng.js';
import { type Buttons, editMessage, sendCopyable, sendLocation, sendPhoto } from './telegram.js';

/**
 * 📍 Address and 🆘 Emergency in the bot. The family's address is entered once in the app (Home & Address); here each way of
 * sharing it is one tap: the Khmer note for a delivery rider, the English address, a map link, a map pin, or a link with a QR code.
 *
 * Buttons carry "a:<what>:<place>" where the place is the first 40 characters of its id (Telegram allows 64 bytes in all).
 */

const KEY = 40;
const ref = (l: HouseholdLocation) => l.id.slice(0, KEY);

const header = (lang: Lang, l: HouseholdLocation) => {
  const t = COPY[lang];
  const line = addressLineFor(l, lang);
  return `${t.addrHeader(l.label, line)}${hasPin(l) ? '' : `\n\n⚠️ ${t.addrNoPin}`}`;
};

/** What can be sent for one place. Without a map pin there is nothing to send as a location. */
const actionButtons = (lang: Lang, l: HouseholdLocation, several: boolean, canShare = true): Buttons => {
  const t = COPY[lang];
  const r = ref(l);
  return [
    [
      { text: t.addrKhmer, data: `a:k:${r}` },
      { text: t.addrEnglish, data: `a:e:${r}` },
    ],
    [
      { text: t.addrGoogle, data: `a:g:${r}` },
      { text: t.addrApple, data: `a:m:${r}` },
    ],
    [
      ...(hasPin(l) ? [{ text: t.addrTelegram, data: `a:t:${r}` }] : []),
      ...(l.wifiName ? [{ text: t.addrWifi, data: `a:w:${r}` }] : []),
      ...(canShare ? [{ text: t.addrShare, data: `a:s:${r}` }] : []),
    ],
    ...(several ? [[{ text: t.addrOthers, data: 'a:l:' }]] : []),
  ];
};

const pickButtons = (locations: HouseholdLocation[]): Buttons => locations.map((l) => [{ text: `📍 ${l.label}`, data: `a:p:${ref(l)}` }]);

/** 📍 Address: straight to the buttons when there is one place, a choice of places first when there are several. */
export const showAddress = async (chat: Chat) => {
  const t = COPY[chat.user.lang];
  const locations = await loadLocations(chat.db);
  if (!locations.length) return chat.reply(t.addrNone);
  if (locations.length === 1)
    return chat.reply(header(chat.user.lang, locations[0]), actionButtons(chat.user.lang, locations[0], false, canShareHousehold(chat.user.role)));
  return chat.reply(t.addrPick, pickButtons(locations));
};

const phoneLine = (c: { phone: string }) => formatPhone(c.phone) || c.phone;

const KIND_ICON: Record<HouseholdContact['kind'], string> = { family: '👨‍👩‍👧', doctor: '🩺', neighbour: '🏘️', school: '🏫', other: '📞' };

/** 🆘 Emergency: the national numbers, the family's own contacts and phone numbers, and the address to read out. */
export const showEmergency = async (chat: Chat) => {
  const { db, user } = chat;
  const t = COPY[user.lang];
  const [locations, contacts, family] = await Promise.all([
    loadLocations(db),
    loadContacts(db),
    db.query<{ name: string; role: string; phone: string }>(
      `SELECT name, role, phone FROM caregivers WHERE coalesce(phone, '') <> '' AND role <> 'Child' ORDER BY name`,
    ),
  ]);
  const home = locations[0];
  // A person already listed as a contact is not listed again from the family profiles.
  const known = new Set(contacts.map((c) => formatPhone(c.phone).replace(/\D/g, '')));
  const lines = [
    t.emergencyTitle,
    '',
    `${t.emergencyCambodia}: ${NATIONAL_EMERGENCY.map((n) => `${n[user.lang]} ${n.phone}`).join(' · ')}`,
    ...(contacts.length || family.length ? ['', `${t.emergencyFamily}:`] : []),
    ...contacts.map((c) => `${KIND_ICON[c.kind]} ${(user.lang === 'km' && c.nameKm) || c.name}: ${phoneLine(c)}${c.note ? ` · ${c.note}` : ''}`),
    ...family.filter((f) => !known.has(formatPhone(f.phone).replace(/\D/g, ''))).map((f) => `👤 ${f.name} (${f.role}): ${phoneLine(f)}`),
    '',
    home ? `${t.emergencyAddress}\n${addressLineFor(home, user.lang)}` : t.emergencyNoAddress,
  ];
  const r = home && ref(home);
  const buttons = [
    ...(home
      ? [
          [
            { text: t.addrKhmer, data: `a:k:${r}` },
            { text: t.addrEnglish, data: `a:e:${r}` },
          ],
          ...(hasPin(home) ? [[{ text: t.addrTelegram, data: `a:t:${r}` }]] : []),
        ]
      : []),
    // Medical cards are for parents (the button is not shown to anyone else, and a forged tap is refused before it gets anywhere).
    ...(isParent(user.role) ? [[{ text: t.medMenu, data: 'v:l' }]] : []),
  ];
  return chat.reply(lines.join('\n'), buttons.length ? buttons : undefined);
};

/** The Wi-Fi of a place: its name and password in a block that copies with one tap, and a QR code that joins the network when scanned. */
const sendWifi = async (chat: Chat, place: HouseholdLocation) => {
  const t = COPY[chat.user.lang];
  if (!place.wifiName) return chat.reply(t.wifiNone);
  const password = place.wifiPassword ?? '';
  const text = t.wifiMsg(place.wifiName, password);
  try {
    await sendPhoto(chat.chatId, 'wifi-qr.png', qrPng(qrMatrix(wifiQrText(place.wifiName, password))), text);
    await log(chat.db, chat.chatId, 'bot', `[wifi ${place.label}]`);
  } catch {
    await chat.reply(text);
  }
};

/** 📶 Wi-Fi: the main place's network (a guest's menu has this key; everyone else reaches it from 📍 Address). */
export const showWifi = async (chat: Chat) => {
  const place = (await loadLocations(chat.db))[0];
  if (!place) return chat.reply(COPY[chat.user.lang].addrNone);
  return sendWifi(chat, place);
};

/** Sends text in a block that can be copied with one tap, and keeps it in the chat log. */
const copyable = async (chat: Chat, text: string) => {
  await sendCopyable(chat.chatId, text);
  await log(chat.db, chat.chatId, 'bot', text);
};

/** A tap on one of the address buttons. The tap was already answered; anything that goes wrong is reported by the caller. */
export const addressTap = async (chat: Chat, messageId: number, data: string) => {
  const m = /^a:([a-z]):(.*)$/.exec(data);
  if (!m) return;
  const [, what, key] = m;
  const { db, user } = chat;
  const t = COPY[user.lang];
  const locations = await loadLocations(db);
  if (what === 'l') return void (await editMessage(chat.chatId, messageId, t.addrPick, pickButtons(locations)));
  const place = locations.find((l) => l.id.startsWith(key));
  if (!place) return chat.reply(t.addrGone);

  switch (what) {
    case 'p':
      return void (await editMessage(
        chat.chatId,
        messageId,
        header(user.lang, place),
        actionButtons(user.lang, place, locations.length > 1, canShareHousehold(user.role)),
      ));
    case 'k':
      return copyable(chat, riderNote(place));
    case 'e':
      return copyable(chat, englishNote(place));
    case 'g':
      return chat.reply(t.addrMap(place.label, 'Google Maps', mapLinks(place).google));
    case 'm':
      return chat.reply(t.addrMap(place.label, 'Apple Maps', mapLinks(place).apple));
    case 't':
      if (!hasPin(place)) return chat.reply(t.addrNoPin);
      await sendLocation(chat.chatId, place.lat, place.lng);
      return void (await log(db, chat.chatId, 'bot', `[location ${place.label}]`));
    case 'w':
      return sendWifi(chat, place);
    case 's': {
      // A guest cannot make links to the address (a stale button from before they were a guest gets the same answer).
      if (!canShareHousehold(user.role)) return chat.reply(t.restricted);
      const origin = appOrigin();
      if (!origin) return chat.reply(t.addrNoOrigin);
      const share = await createShare(db, place.id, user.username, { ttlHours: 24, includePhone: true });
      const text = t.addrLinkMade(shareUrl(origin, share.token), 24);
      // The QR code and the link travel in one message, so forwarding it to a rider sends both.
      try {
        await sendPhoto(chat.chatId, 'address-qr.png', qrPng(qrMatrix(shareUrl(origin, share.token))), text);
        return void (await log(db, chat.chatId, 'bot', text));
      } catch {
        return chat.reply(text);
      }
    }
  }
};
