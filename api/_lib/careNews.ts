import { phnomPenhMinutes } from '../../shared/dates.js';
import type { SymptomLog } from '../../shared/illness.js';
import { clockOf, type DoseLog } from '../../shared/medicine.js';
import type { Db } from './db.js';
import { afterResponse } from './http.js';
import { notify } from './push.js';

/**
 * When one parent gives a dose or takes a fever, the other is told (push, inbox, Telegram), so no one gives the same medicine again
 * thinking it was not given, and both know how the child is. Only a dose or reading of the last 20 minutes (one typed in later, pasted,
 * or edited is not news), once per record, and never to the one who wrote it down (their account, when the caller knows it). Not at night (10 PM to 6 AM), so it does not wake the other
 * parent: the dose is on the illness card, and the app holds back a dose that is too soon whoever gave the last one.
 */

const RECENT_MS = 20 * 60_000;
const firstName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim();

/** The account of the person a record names as its writer ("Dad"), so they are not told about their own dose. */
const accountOf = async (db: Db, by: string | null | undefined): Promise<string | null> => {
  if (!by) return null;
  const users = await db.query<{ username: string; name: string }>(`SELECT username, name FROM users`);
  const want = firstName(by).toLowerCase();
  return users.find((u) => firstName(u.name).toLowerCase() === want || u.username.toLowerCase() === want)?.username ?? null;
};

const childName = async (db: Db, memberId: string) =>
  firstName((await db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [memberId]))[0]?.name ?? '');

type News = { kind: 'dose'; log: DoseLog } | { kind: 'temp'; log: SymptomLog };

const doseParams = async (db: Db, log: DoseLog) => {
  const [course] = await db.query<{ data: { drugs: { id: string; name: string; dose: string | null }[] } }>(
    `SELECT data FROM family_records WHERE collection = 'medCourse' AND id = $1`,
    [log.courseId],
  );
  const drug = course?.data.drugs.find((d) => d.id === log.drugId);
  if (!drug) return null;
  return {
    title: drug.name,
    amount: log.dose || drug.dose || '',
    name: await childName(db, log.memberId),
    actor: log.by ? firstName(log.by) : '',
    time: clockOf(new Date(log.givenAt)),
    module: 'Medicine' as const,
  };
};

const news = async (db: Db, input: News, now: Date, actor: string | null) => {
  const minutes = phnomPenhMinutes(now);
  if (minutes < 6 * 60 || minutes >= 22 * 60) return;
  if (input.kind === 'dose') {
    const log = input.log;
    if (log.skipped || Math.abs(now.getTime() - Date.parse(log.givenAt)) > RECENT_MS) return;
    const params = await doseParams(db, log);
    if (!params) return;
    await notify(db, { kind: 'doseGiven', params, url: '/', dedupeKey: `news:dose:${log.id}`, actor: actor ?? (await accountOf(db, log.by)) });
    return;
  }
  const log = input.log;
  if (log.celsius == null || log.celsius < 37.5 || Math.abs(now.getTime() - Date.parse(log.at)) > RECENT_MS) return;
  await notify(db, {
    kind: 'tempLogged',
    params: {
      title: log.celsius.toFixed(1),
      name: await childName(db, log.memberId),
      actor: log.by ? firstName(log.by) : '',
      time: clockOf(new Date(log.at)),
      module: 'Medicine',
    },
    url: '/',
    dedupeKey: `news:temp:${log.id}`,
    actor: actor ?? (await accountOf(db, log.by)),
  });
};

/**
 * Tells the other parents about a dose or a fever just written down, after the answer is sent (a failure only loses the message).
 * `actor` is the account of the person who wrote it down, when known (else it is worked out from the name on the record).
 */
export const tellOthers = (db: Db, input: News, opts: { actor?: string | null; now?: Date } = {}) =>
  afterResponse(news(db, input, opts.now ?? new Date(), opts.actor ?? null).catch((e) => console.error('Care news failed', e)));

/**
 * A dose that was undone (Undo, or deleted) after the other parent was told about it: they are told it was not given after all, so
 * they do not skip a dose the child needs.
 */
export const tellUndone = (db: Db, log: DoseLog, actor: string | null) =>
  afterResponse(
    (async () => {
      if (!(await db.query(`SELECT 1 FROM notifications WHERE dedupe_key = $1`, [`news:dose:${log.id}`])).length) return;
      const params = await doseParams(db, log);
      if (!params) return;
      // Named after whoever took it back, not whoever gave it.
      const who = actor ? (await db.query<{ name: string }>(`SELECT name FROM users WHERE username = $1`, [actor]))[0]?.name : null;
      await notify(db, {
        kind: 'doseUndone',
        params: { ...params, actor: who ? firstName(who) : params.actor },
        url: '/',
        dedupeKey: `news:undo:${log.id}`,
        actor,
      });
    })().catch((e) => console.error('Care news failed', e)),
  );
