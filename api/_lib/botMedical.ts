import { childName } from '../../shared/children.js';
import { cardText } from '../../shared/medical.js';
import { drugStatus, usualAmount } from '../../shared/medicine.js';
import { type Chat, COPY, log } from './botCommon.js';
import type { Db } from './db.js';
import { loadContacts, loadLocations } from './household.js';
import { currentIllnesses, guideFacts } from './illness.js';
import { loadAllDoses, loadCourses } from './medicine.js';
import { sendCopyable } from './telegram.js';

/**
 * 🩺 Medical cards in the bot (parents only): pick a person, get their card in a block that copies with one tap, ready to read to a doctor
 * or an ambulance. The card is the same one the app shows (shared/medical.ts). Buttons are "v:l" (the list) and "v:c:<person>".
 */

interface Person {
  id: string;
  name: string;
  role: string;
  dateofbirth: string | null;
  bloodtype: string | null;
  allergies: string | null;
  doctorname: string | null;
  phone: string | null;
}

const people = (db: Db) =>
  db.query<Person>(`SELECT id, name, role, dateofbirth, bloodtype, allergies, doctorname, phone FROM caregivers ORDER BY (role = 'Child') DESC, name`);

/** How a person is now: the newest weight, an illness going on, and the medicines being given (a plan not stopped or finished). */
const nowOf = async (db: Db, memberId: string, today: string) => {
  const [facts, illnesses, courses, logs] = await Promise.all([
    guideFacts(db, memberId, today),
    currentIllnesses(db, memberId),
    loadCourses(db, { activeOnly: true }),
    loadAllDoses(db),
  ]);
  const at = new Date();
  const medicines = courses
    .filter((c) => c.memberId === memberId)
    .flatMap((c) => c.drugs.filter((d) => !drugStatus(c, d, logs, at).ended).map((d) => [d.name, usualAmount(d, logs) || d.dose].filter(Boolean).join(' ')));
  return {
    weightKg: facts.person?.role === 'Child' ? (facts.weight?.kg ?? null) : null,
    weighedOn: facts.person?.role === 'Child' ? (facts.weight?.date ?? null) : null,
    illness: illnesses[0]?.title ?? null,
    medicines: [...new Set(medicines)],
  };
};

/** The text of one person's card (null when there is no such person). */
const medicalCardOf = async (db: Db, personId: string, lang: 'en' | 'km', today: string): Promise<string | null> => {
  const [person] = await db.query<Person>(
    `SELECT id, name, role, dateofbirth, bloodtype, allergies, doctorname, phone FROM caregivers WHERE id = $1 OR id LIKE $2 || '%' ORDER BY (id = $1) DESC LIMIT 1`,
    [personId, personId],
  );
  if (!person) return null;
  const [[record], contacts, locations, family, now] = await Promise.all([
    db.query<{ data: { conditions?: string; medications?: string; note?: string } }>(
      `SELECT data FROM family_records WHERE collection = 'medicalCard' AND member_id = $1`,
      [person.id],
    ),
    loadContacts(db),
    loadLocations(db),
    db.query<{ name: string; phone: string }>(
      `SELECT name, phone FROM caregivers WHERE role <> 'Child' AND coalesce(phone, '') <> '' ORDER BY (role = 'Parent') DESC, name`,
    ),
    nowOf(db, person.id, today),
  ]);
  return cardText({
    person: {
      name: childName(person),
      role: person.role,
      dateOfBirth: person.dateofbirth ?? undefined,
      bloodType: person.bloodtype ?? undefined,
      allergies: person.allergies ?? undefined,
      doctorName: person.doctorname ?? undefined,
    },
    card: record?.data ?? null,
    contacts,
    family: family.map((f) => ({ name: childName(f), phone: f.phone })),
    home: locations[0] ?? null,
    now,
    today,
    lang,
  });
};

/** "Whose card?": one button per person in the family profiles. */
export const showMedicalPicker = async (chat: Chat) => {
  const t = COPY[chat.user.lang];
  const list = await people(chat.db);
  if (!list.length) return chat.reply(t.medNone);
  return chat.reply(
    t.medPick,
    list.slice(0, 12).map((p) => [{ text: `${p.role === 'Child' ? '🧒' : '👤'} ${childName(p)}`, data: `v:c:${p.id.slice(0, 40)}` }]),
  );
};

/** A tap on one of the medical card buttons. */
export const medicalTap = async (chat: Chat, data: string, today: string) => {
  const m = /^v:(l|c):?(.*)$/.exec(data);
  if (!m) return;
  if (m[1] === 'l') return showMedicalPicker(chat);
  const text = await medicalCardOf(chat.db, m[2], chat.user.lang, today);
  if (!text) return chat.reply(COPY[chat.user.lang].medNone);
  await sendCopyable(chat.chatId, text);
  await log(chat.db, chat.chatId, 'bot', '[medical card]');
};
