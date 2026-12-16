import { type Chore, type ChoreRun, daysUntil, nextDue, SNOOZE_MINUTES } from '../../shared/chores.js';
import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { isParent, isRole, type Role } from '../../shared/permissions.js';
import { type Chat, COPY, type Lang } from './botCommon.js';
import { completeRun, loadChores, reassignRun, snoozeRun, toChore, toRun } from './chores.js';
import type { Db } from './db.js';
import { type Buttons, editMessage, sendMessage } from './telegram.js';

/**
 * Tasks in the bot. A reminder is a message with ✅ Done, 🔁 Reassign to… and ⏰ Remind in 30m under it, sent to the person who is
 * asked (or to the parents' and children's chats when the task is for anyone). 📋 Tasks (/tasks) lists what is open today, each with the same buttons.
 *
 * Buttons carry "k:<what>:<run>[:<person>]": d done, z snooze, r pick someone, a assign to them, b back.
 */

const roleOf = (v: unknown): Role => (isRole(v) ? v : 'User');

const timeAt = (date: Date) => {
  const shifted = new Date(date.getTime() + 7 * 3600_000);
  return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
};

/** A child can finish or snooze a task; handing it to someone else is a parent's call. */
const runButtons = (lang: Lang, runId: string, role: Role = 'User'): Buttons => {
  const t = COPY[lang];
  const snooze = { text: t.choreSnooze, data: `k:z:${runId}` };
  return [[{ text: t.choreDone, data: `k:d:${runId}` }], isParent(role) ? [{ text: t.choreReassign, data: `k:r:${runId}` }, snooze] : [snooze]];
};

const names = async (db: Db): Promise<Map<string, string>> =>
  new Map((await db.query(`SELECT username, name FROM users`)).map((r) => [String(r.username), String(r.name)]));

interface RunWithChore {
  run: ChoreRun;
  chore: Chore;
}

const loadRun = async (db: Db, runId: string): Promise<RunWithChore | null> => {
  const [row] = await db.query(
    `SELECT r.id AS r_id, r.chore_id, r.due_date, r.assignee, r.status, r.done_by, r.done_at, r.snooze_until, r.created_at AS r_created, c.*
     FROM chore_runs r JOIN chores c ON c.id = r.chore_id WHERE r.id = $1`,
    [runId],
  );
  if (!row) return null;
  return {
    run: toRun({
      id: row.r_id,
      chore_id: row.chore_id,
      due_date: row.due_date,
      assignee: row.assignee,
      status: row.status,
      done_by: row.done_by,
      done_at: row.done_at,
      snooze_until: row.snooze_until,
    }),
    chore: toChore(row),
  };
};

/** What a reminder says: the task, its time, and (when it is not obvious from who gets it) whom it is for. */
const titleOf = (lang: Lang, c: Chore, who: string) => COPY[lang].choreTitle(c.title, c.time, who);

/**
 * Sends a task's reminder with its buttons. It goes to the chats of the person it is for. When that person has no chat connected it goes
 * to the parents, naming who it is for; a task for anyone goes to the parents and the children (never to guests).
 */
export const sendRunReminder = async (db: Db, run: ChoreRun, chore: Chore, opts: { late?: number; from?: string } = {}) => {
  const who = await names(db);
  const chats = await db.query<{ chat_id: string; username: string; role: string; language: string | null }>(
    `SELECT t.chat_id, t.username, u.role, a.language FROM telegram_chats t JOIN users u ON u.username = t.username
     LEFT JOIN app_settings a ON a.user_id = t.username
     WHERE coalesce((t.prefs->>'alerts')::boolean, true) AND u.role <> 'Guest'`,
  );
  const mine = run.assignee ? chats.filter((c) => c.username === run.assignee) : [];
  const to = mine.length ? mine : run.assignee ? chats.filter((c) => isParent(roleOf(c.role))) : chats;
  await Promise.allSettled(
    to.map((c) => {
      const lang: Lang = c.language === 'en' ? 'en' : 'km';
      const t = COPY[lang];
      const forName = run.assignee && !mine.length ? (who.get(run.assignee) ?? run.assignee) : '';
      const lines = [
        opts.from && run.assignee ? t.choreGivenToYou(chore.title, opts.from) : '',
        opts.late ? t.choreLate(chore.title, opts.late) : '',
        titleOf(lang, chore, forName),
        chore.note ?? '',
      ].filter(Boolean);
      return sendMessage(Number(c.chat_id), lines.join('\n'), runButtons(lang, run.id, roleOf(c.role)));
    }),
  );
};

/** 📋 Tasks: what is open for you (and for anyone) today, each with its buttons, and what is coming in the next days. */
export const showTasks = async (chat: Chat) => {
  const { db, user } = chat;
  const t = COPY[user.lang];
  const today = toISODate(phnomPenhDate());
  const [chores, open, week] = await Promise.all([
    loadChores(db),
    db.query(`SELECT r.*, c.title, c.time, c.note FROM chore_runs r JOIN chores c ON c.id = r.chore_id WHERE r.status = 'open' ORDER BY r.due_date, c.time`),
    db.query<{ n: number }>(`SELECT count(*)::int AS n FROM chore_runs WHERE status = 'done' AND due_date >= $1`, [addDays(today, -6)]),
  ]);
  const mine = open.filter((r) => !r.assignee || r.assignee === user.username);
  const others = open.length - mine.length;
  const soon = chores
    .filter((c) => c.active && !open.some((r) => r.chore_id === c.id))
    .map((c) => ({ c, day: nextDue(c, addDays(today, 1)) }))
    .filter((x): x is { c: Chore; day: string } => !!x.day && daysUntil(today, x.day) <= 3)
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 4);
  const upcoming = soon.map((x) => `${x.c.title} (${x.day.slice(5)})`).join(' · ');

  if (!chores.length) return chat.reply(t.choreNone);
  await chat.reply(
    [t.choreSummary(mine.length, others, Number(week[0]?.n ?? 0)), mine.length ? '' : t.choreNothing, upcoming ? t.choreNext(upcoming) : '']
      .filter(Boolean)
      .join('\n'),
  );
  for (const r of mine.slice(0, 8)) {
    const late = daysUntil(String(r.due_date), today);
    const text = [late > 0 ? t.choreLate(r.title, late) : '', titleOf(user.lang, { title: r.title, time: r.time } as Chore, ''), r.note ?? '']
      .filter(Boolean)
      .join('\n');
    await chat.reply(text, runButtons(user.lang, String(r.id), user.role));
  }
};

/** A tap on one of the task buttons. The tap was already answered; anything that goes wrong is reported by the caller. */
export const choreTap = async (chat: Chat, messageId: number, data: string) => {
  const m = /^k:([dzrab]):([\w]+)(?::(.+))?$/.exec(data);
  if (!m) return;
  const [, what, runId, person] = m;
  const { db, user } = chat;
  const t = COPY[user.lang];
  // Handing a task to someone else is for parents; a child's buttons never offer it, and a forged tap is refused here too.
  if ((what === 'r' || what === 'a') && !isParent(user.role)) return void (await editMessage(chat.chatId, messageId, t.restricted));
  const found = await loadRun(db, runId);
  if (!found) return void (await editMessage(chat.chatId, messageId, t.choreGone));
  const { run, chore } = found;
  const who = await names(db);
  const display = (u: string | null | undefined) => (u ? (who.get(u) ?? u) : '');

  if (run.status !== 'open') {
    // Someone else (or an earlier tap) already dealt with it: say so, and take the buttons away.
    return void (await editMessage(
      chat.chatId,
      messageId,
      run.status === 'done' ? t.choreDoneMsg(chore.title, display(run.doneBy)) : `${chore.title}: ${t.choreAlready}`,
    ));
  }

  switch (what) {
    case 'd': {
      const done = await completeRun(db, runId, user.username);
      return void (await editMessage(chat.chatId, messageId, done ? t.choreDoneMsg(chore.title, user.name) : t.choreAlready));
    }
    case 'z': {
      const now = new Date();
      await snoozeRun(db, runId, SNOOZE_MINUTES, now);
      // The reminder comes back at the next job run after this time; when the job only runs once a day that is tomorrow morning, and
      // the message says so instead of promising 30 minutes.
      const [gap] = await db.query<{ value: string }>(`SELECT value FROM schema_meta WHERE key = 'chore_tick_gap'`);
      const minutes = Number(gap?.value);
      const sparse = Number.isFinite(minutes) && minutes > 120;
      const text = sparse ? t.choreSnoozedDaily(chore.title) : t.choreSnoozed(chore.title, timeAt(new Date(now.getTime() + SNOOZE_MINUTES * 60_000)));
      return void (await editMessage(chat.chatId, messageId, text, [[{ text: t.choreDone, data: `k:d:${runId}` }]]));
    }
    case 'r': {
      const people = [...who.entries()];
      return void (await editMessage(chat.chatId, messageId, t.choreWho(chore.title), [
        ...people.map(([username, name]) => [{ text: `${username === run.assignee ? '✓ ' : ''}${name}`, data: `k:a:${runId}:${username}` }]),
        [{ text: t.choreBack, data: `k:b:${runId}` }],
      ]));
    }
    case 'b':
      return void (await editMessage(chat.chatId, messageId, titleOf(user.lang, chore, ''), runButtons(user.lang, runId, user.role)));
    case 'a': {
      if (!person || !who.has(person)) return void (await editMessage(chat.chatId, messageId, t.choreGone));
      await reassignRun(db, runId, person);
      // Handing it to oneself keeps the buttons; handing it to someone else asks them straight away.
      if (person === user.username)
        return void (await editMessage(chat.chatId, messageId, titleOf(user.lang, chore, ''), runButtons(user.lang, runId, user.role)));
      await editMessage(chat.chatId, messageId, t.choreReassigned(chore.title, display(person)));
      await sendRunReminder(db, { ...run, assignee: person }, chore, { from: user.name });
    }
  }
};
