import { categoryForPlace, reversePlace } from '../../shared/places.js';
import { type Chat, COPY, describeExpense, entryButtons, log } from './botCommon.js';

/**
 * 📍 Where an expense was paid, from Telegram: the 📍 Place key of the menu shares where the phone is, and the place there (its name
 * from OpenStreetMap, or the point itself when no name is known) goes on the expense this chat recorded last, within the hour. An
 * expense still in "Other" takes the category the kind of place means (a petrol station is Gas, a café Food).
 */
export const attachPlace = async (chat: Chat, at: { latitude: number; longitude: number }) => {
  const t = COPY[chat.user.lang];
  const [saved] = await chat.db.query<{ text: string }>(
    `SELECT text FROM telegram_log WHERE chat_id = $1 AND role = 'saved' AND text NOT LIKE 'growth:%' AND created_at > now() - interval '1 hour'
     ORDER BY id DESC LIMIT 1`,
    [chat.chatId],
  );
  if (!saved) return chat.reply(t.placeNothing);
  const place = await reversePlace(at.latitude, at.longitude, fetch).catch(() => null);
  const name = (place?.name ?? `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}`).slice(0, 200);
  const category = categoryForPlace(place?.kind);
  const [row] = await chat.db.query(
    `UPDATE expenses SET location = $2, category = CASE WHEN category = 'Other' AND $3::text IS NOT NULL THEN $3 ELSE category END
     WHERE id = $1 RETURNING title, amount, currency, riel, category, location, date`,
    [saved.text, name, category],
  );
  if (!row) return chat.reply(t.placeNothing);
  await log(chat.db, chat.chatId, 'bot', `[place] ${name}`);
  return chat.reply(
    t.placeSaved(
      describeExpense(
        {
          title: row.title,
          amount: Number(row.amount),
          currency: row.currency,
          riel: row.riel == null ? null : Number(row.riel),
          category: row.category,
          location: row.location,
          date: row.date,
        },
        chat.user.lang,
      ),
    ),
    entryButtons(chat.user.lang, saved.text),
  );
};
