import { addDays, phnomPenhDate, toISODate } from './dates.js';
import type { BoardAction, BoardClaim, BoardEntry, BoardJob, BoardMeeting, BoardRedemption, BoardReward, BoardState } from './schemas.js';

/**
 * The Family Board's rules, shared by the browser (instant, optimistic updates) and the API (the same change applied
 * to the latest saved board). Every function here is pure: the time and the parent making the change come in `ctx`.
 */

export type { BoardAction, BoardEntry, BoardJob, BoardRedemption, BoardReward, BoardState };
export type JobCategory = BoardJob['category'];
export type AgePhase = 'early' | 'junior' | 'senior' | 'teen';

interface BoardContext {
  /** ISO timestamp of the change. */
  now: string;
  /** Display name of the parent making it. */
  by: string;
}

type BoardErrorCode =
  | 'unknown_job'
  | 'unknown_reward'
  | 'unknown_request'
  | 'unknown_claim'
  | 'insufficient_points'
  | 'not_pending'
  | 'not_revertable'
  | 'nothing_to_deduct'
  | 'too_many';

export class BoardError extends Error {
  constructor(public code: BoardErrorCode) {
    super(code);
  }
}

const MAX_ACTIVITY = 1000;
const MAX_REDEMPTIONS = 300;
const MAX_JOBS = 200;
const MAX_REWARDS = 100;
const MAX_CLAIMS = 60;
const MAX_MEETINGS = 120;

// ---------- reading the board ----------

/** The family's calendar day (Phnom Penh) for an instant, so a streak means the same thing on every phone and on the server. */
export const boardDay = (iso: string): string => toISODate(phnomPenhDate(new Date(iso)));

/** Whole years since a date of birth, or null when it is unknown. */
export const ageInYears = (dob: string | undefined | null, now: Date = new Date()): number | null => {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return null;
  const [y, m, d] = dob.slice(0, 10).split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age < 0 ? null : age;
};

/**
 * Age phases: early up to 3, junior 4–7, senior 8–12 and teen 13 and over (the source app's three phases, with the toddler
 * years in front so the board is useful from the start). Unknown ages get the junior jobs.
 */
export const phaseForAge = (age: number | null): AgePhase =>
  age === null ? 'junior' : age <= 3 ? 'early' : age <= 7 ? 'junior' : age <= 12 ? 'senior' : 'teen';

/** The phases in order, with the age each starts at, for showing a child's way to 15. */
export const PHASE_STARTS: { phase: AgePhase; from: number }[] = [
  { phase: 'early', from: 0 },
  { phase: 'junior', from: 4 },
  { phase: 'senior', from: 8 },
  { phase: 'teen', from: 13 },
];

export const jobsForPhase = (jobs: BoardJob[], phase: AgePhase): BoardJob[] => jobs.filter((j) => j.phase === 'all' || j.phase === phase);

/** Rewards offered at this age: those for every age and those that name the phase. */
export const rewardsForPhase = (rewards: BoardReward[], phase: AgePhase): BoardReward[] =>
  rewards.filter((r) => !r.phases?.length || r.phases.includes('all') || r.phases.includes(phase));

/** A child's totals. The lifetime counts are 0 on a board that has not counted them yet. */
export const childStats = (state: BoardState, childId: string) => {
  const c = state.children[childId];
  return { points: c?.points ?? 0, earned: c?.earned ?? 0, maxStreak: c?.maxStreak ?? 0, jobs: c?.jobs ?? 0, deeds: c?.deeds ?? 0, rewards: c?.rewards ?? 0 };
};
type ChildStats = ReturnType<typeof childStats>;

const DUTY = (e: BoardEntry, childId: string) => e.childId === childId && e.kind === 'job' && e.category === 'role';

/**
 * Consecutive days on which the child did at least one household duty, ending today — or yesterday, when nothing has
 * been logged yet today (the streak is still alive until the day is over).
 */
export const streakOf = (activity: BoardEntry[], childId: string, today: string): number => {
  const days = new Set(activity.filter((e) => DUTY(e, childId)).map((e) => boardDay(e.at)));
  let day = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
};

/** What Home's Family Board card shows: the family goal, rewards waiting for a parent, and each child's points and streak. */
export interface BoardSummary {
  goal: BoardState['goal'];
  pending: number;
  children: Record<string, { points: number; streak: number }>;
}

/** The few numbers the card needs, so Home does not download the whole board (jobs, rewards and a year of activity). */
export const boardSummary = (state: BoardState, today: string): BoardSummary => ({
  goal: state.goal,
  pending: state.redemptions.filter((r) => r.status === 'pending').length,
  children: Object.fromEntries(
    Object.keys(state.children).map((id) => [id, { points: childStats(state, id).points, streak: streakOf(state.activity, id, today) }]),
  ),
});

/** Points waiting on a parent's approval for rewards; they can't be spent twice. */
export const pendingPoints = (state: BoardState, childId: string): number =>
  state.redemptions.filter((r) => r.childId === childId && r.status === 'pending').reduce((sum, r) => sum + r.points, 0);

export const availablePoints = (state: BoardState, childId: string): number => Math.max(0, childStats(state, childId).points - pendingPoints(state, childId));

const EARNING = new Set<BoardEntry['kind']>(['job', 'merit', 'bonus']);

/** What a child did today: entries, points earned, and which jobs were already logged. */
export const todaySummary = (state: BoardState, childId: string, today: string) => {
  const entries = state.activity.filter((e) => e.childId === childId && EARNING.has(e.kind) && boardDay(e.at) === today);
  const jobCounts = new Map<string, number>();
  for (const e of entries) if (e.kind === 'job' && e.jobId) jobCounts.set(e.jobId, (jobCounts.get(e.jobId) ?? 0) + 1);
  return { count: entries.filter((e) => e.kind !== 'bonus').length, points: entries.reduce((s, e) => s + e.points, 0), jobCounts };
};

/** Activity per day for the last `days` days (oldest first), counting jobs, good deeds and bonuses. */
export const heatmap = (activity: BoardEntry[], today: string, days = 28, childId?: string): { day: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const e of activity) {
    if (!EARNING.has(e.kind) || (childId && e.childId !== childId)) continue;
    const d = boardDay(e.at);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i - days + 1);
    return { day, count: counts.get(day) ?? 0 };
  });
};

// ---------- badges and levels ----------

export type BadgeIcon = 'zap' | 'flame' | 'star' | 'medal' | 'crown' | 'heart' | 'home' | 'gift' | 'trophy' | 'sparkles';

interface Badge {
  id: string;
  titleKh: string;
  titleEn: string;
  descriptionKh: string;
  descriptionEn: string;
  icon: BadgeIcon;
  /** What unlocks it: every number given must be reached. Missing means no requirement. */
  need: { streak?: number; earned?: number; jobs?: number; deeds?: number; rewards?: number; level?: number };
}

/**
 * The source app's honorary milestones, and more for the long way to 15. Everything counts what the child has earned
 * over the years, so spending points never takes a badge away.
 */
export const BADGES: Badge[] = [
  {
    id: 'streak3',
    titleKh: 'អ្នកតស៊ូ (៣ ថ្ងៃ)',
    titleEn: 'Persistent (3 days)',
    descriptionKh: 'រក្សាភាពទៀងទាត់បាន ៣ ថ្ងៃជាប់គ្នា',
    descriptionEn: 'Kept a 3-day streak',
    icon: 'zap',
    need: { streak: 3 },
  },
  {
    id: 'streak7',
    titleKh: 'ជើងឯកទម្លាប់ (៧ ថ្ងៃ)',
    titleEn: 'Habit Champion (7 days)',
    descriptionKh: 'រក្សាភាពទៀងទាត់បាន ៧ ថ្ងៃជាប់គ្នា',
    descriptionEn: 'Kept a 7-day streak',
    icon: 'flame',
    need: { streak: 7 },
  },
  {
    id: 'points50',
    titleKh: 'អ្នកសន្សំថ្នាក់ដំបូង',
    titleEn: 'Novice Saver',
    descriptionKh: 'សន្សំបាន ៥០ ពិន្ទុក្នុងធនាគារ',
    descriptionEn: 'Earned 50 points',
    icon: 'star',
    need: { earned: 50 },
  },
  {
    id: 'points100',
    titleKh: 'មេដាយមាសអ្នកសន្សំ',
    titleEn: 'Gold Medal Saver',
    descriptionKh: 'សន្សំបាន ១០០ ពិន្ទុក្នុងធនាគារ',
    descriptionEn: 'Earned 100 points',
    icon: 'medal',
    need: { earned: 100 },
  },
  {
    id: 'elite',
    titleKh: 'កុមារឆ្នើម',
    titleEn: 'Elite Achiever',
    descriptionKh: 'សន្សំបាន ២០០ ពិន្ទុ និង ទៀងទាត់ ១៤ ថ្ងៃ',
    descriptionEn: 'Earned 200 points and kept a 14-day streak',
    icon: 'crown',
    need: { earned: 200, streak: 14 },
  },
  {
    id: 'helper10',
    titleKh: 'ដៃជួយ',
    titleEn: 'Helping Hand',
    descriptionKh: 'បានធ្វើភារកិច្ច ឬគោលដៅ ២៥ ដង',
    descriptionEn: 'Finished 25 duties or goals',
    icon: 'home',
    need: { jobs: 25 },
  },
  {
    id: 'kind5',
    titleKh: 'បេះដូងល្អ',
    titleEn: 'Kind Heart',
    descriptionKh: 'បានធ្វើអំពើល្អ ៥ ដង',
    descriptionEn: 'Did 5 good deeds',
    icon: 'heart',
    need: { deeds: 5 },
  },
  {
    id: 'firstTreat',
    titleKh: 'រង្វាន់ដំបូង',
    titleEn: 'First Treat',
    descriptionKh: 'ទទួលបានរង្វាន់ដំបូងដែលបានសន្សំ',
    descriptionEn: 'Earned a first reward with saved points',
    icon: 'gift',
    need: { rewards: 1 },
  },
  {
    id: 'streak30',
    titleKh: 'មិនចេះឈប់ (៣០ ថ្ងៃ)',
    titleEn: 'Unstoppable (30 days)',
    descriptionKh: 'រក្សាភាពទៀងទាត់បាន ៣០ ថ្ងៃជាប់គ្នា',
    descriptionEn: 'Kept a 30-day streak',
    icon: 'flame',
    need: { streak: 30 },
  },
  {
    id: 'level5',
    titleKh: 'ផ្កាយរះ',
    titleEn: 'Rising Star',
    descriptionKh: 'ឡើងដល់កម្រិតទី ៥',
    descriptionEn: 'Reached level 5',
    icon: 'sparkles',
    need: { level: 5 },
  },
  {
    id: 'points500',
    titleKh: 'អ្នកថែរក្សាកំណប់',
    titleEn: 'Treasure Keeper',
    descriptionKh: 'សន្សំបាន ៥០០ ពិន្ទុ',
    descriptionEn: 'Earned 500 points',
    icon: 'trophy',
    need: { earned: 500 },
  },
  {
    id: 'deeds25',
    titleKh: 'បេះដូងមាស',
    titleEn: 'Heart of Gold',
    descriptionKh: 'បានធ្វើអំពើល្អ ២៥ ដង',
    descriptionEn: 'Did 25 good deeds',
    icon: 'heart',
    need: { deeds: 25 },
  },
  {
    id: 'points1000',
    titleKh: 'ជើងឯកអ្នកសន្សំ',
    titleEn: 'Legend Saver',
    descriptionKh: 'សន្សំបាន ១០០០ ពិន្ទុ',
    descriptionEn: 'Earned 1,000 points',
    icon: 'crown',
    need: { earned: 1000 },
  },
];

type BadgeStats = Pick<ChildStats, 'earned' | 'maxStreak'> & Partial<Pick<ChildStats, 'jobs' | 'deeds' | 'rewards'>>;

export const badgeUnlocked = (badge: Badge, stats: BadgeStats): boolean => {
  const n = badge.need;
  return (
    stats.maxStreak >= (n.streak ?? 0) &&
    stats.earned >= (n.earned ?? 0) &&
    (stats.jobs ?? 0) >= (n.jobs ?? 0) &&
    (stats.deeds ?? 0) >= (n.deeds ?? 0) &&
    (stats.rewards ?? 0) >= (n.rewards ?? 0) &&
    levelOf(stats.earned).level >= (n.level ?? 0)
  );
};

/** Level n starts at 25 × n × (n − 1) points earned: 0, 50, 150, 300, 500, 750… so each level takes a little longer than the last. */
const levelStart = (n: number) => 25 * n * (n - 1);

const LEVEL_NAMES: { kh: string; en: string }[] = [
  { kh: 'អ្នកចាប់ផ្តើម', en: 'Beginner' },
  { kh: 'អ្នកជួយ', en: 'Helper' },
  { kh: 'អ្នករៀនសូត្រ', en: 'Learner' },
  { kh: 'អ្នកស្វែងរក', en: 'Explorer' },
  { kh: 'ផ្កាយរះ', en: 'Rising Star' },
  { kh: 'អ្នកក្លាហាន', en: 'Brave One' },
  { kh: 'មិត្តល្អ', en: 'Good Friend' },
  { kh: 'អ្នកដឹកនាំ', en: 'Leader' },
  { kh: 'អ្នកប្រាជ្ញ', en: 'Wise One' },
  { kh: 'វីរបុរសគ្រួសារ', en: 'Family Hero' },
];

/** Where a child is on the way up: the level, how far into it, and what is next. */
export const levelOf = (earned: number) => {
  let level = 1;
  while (earned >= levelStart(level + 1)) level++;
  const from = levelStart(level);
  const to = levelStart(level + 1);
  const name = LEVEL_NAMES[Math.min(level, LEVEL_NAMES.length) - 1];
  return { level, nameKh: name.kh, nameEn: name.en, into: earned - from, span: to - from, pct: ((earned - from) / (to - from)) * 100, toNext: to - earned };
};

// ---------- the week ----------

/** The Monday of the week a day falls in (YYYY-MM-DD). */
export const weekStart = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
};

/** How the last seven days went, for the family meeting. */
export const weekSummary = (state: BoardState, childIds: string[], today: string) => {
  const from = addDays(today, -6);
  const inWeek = (e: BoardEntry) => {
    const d = boardDay(e.at);
    return d >= from && d <= today;
  };
  const week = state.activity.filter(inWeek);
  return {
    from,
    to: today,
    children: childIds.map((id) => {
      const mine = week.filter((e) => e.childId === id);
      const earning = mine.filter((e) => e.kind === 'job' || e.kind === 'merit' || e.kind === 'bonus');
      return {
        id,
        points: earning.reduce((sum, e) => sum + e.points, 0),
        duties: mine.filter((e) => e.kind === 'job' && e.category === 'role').length,
        goals: mine.filter((e) => e.kind === 'job' && e.category === 'goal').length,
        deeds: mine.filter((e) => e.kind === 'merit'),
        rewards: mine.filter((e) => e.kind === 'redeem'),
        streak: streakOf(state.activity, id, today),
      };
    }),
  };
};

// ---------- changing the board ----------

const withChild = (state: BoardState, childId: string, fn: (c: ChildStats) => ChildStats): BoardState => ({
  ...state,
  children: { ...state.children, [childId]: fn(childStats(state, childId)) },
});

/** Points earned count towards the child's balance, their lifetime total (badges) and the shared family goal. */
const earn = (state: BoardState, childId: string, points: number): BoardState => ({
  ...withChild(state, childId, (c) => ({ ...c, points: c.points + points, earned: c.earned + points })),
  goal: { ...state.goal, currentPoints: state.goal.currentPoints + points },
});

const addEntries = (state: BoardState, entries: BoardEntry[]): BoardState => ({ ...state, activity: [...entries, ...state.activity].slice(0, MAX_ACTIVITY) });

const upsertById = <T extends { id: string }>(rows: T[], row: T, max: number): T[] => {
  if (rows.some((r) => r.id === row.id)) return rows.map((r) => (r.id === row.id ? row : r));
  if (rows.length >= max) throw new BoardError('too_many');
  return [...rows, row];
};

/** Keeps every pending request and the most recent decisions. */
const trimRedemptions = (rows: BoardRedemption[]): BoardRedemption[] => {
  if (rows.length <= MAX_REDEMPTIONS) return rows;
  const extra = rows.length - MAX_REDEMPTIONS;
  let dropped = 0;
  return [...rows]
    .reverse()
    .filter((r) => !(r.status !== 'pending' && dropped < extra && ++dropped))
    .reverse();
};

/** Keeps every pending claim and the most recent decisions. */
const trimClaims = (rows: BoardClaim[]): BoardClaim[] => {
  if (rows.length <= MAX_CLAIMS) return rows;
  let extra = rows.length - MAX_CLAIMS;
  return [...rows]
    .reverse()
    .filter((r) => !(r.status !== 'pending' && extra > 0 && extra--))
    .reverse();
};

/**
 * Applies one change and returns the new board (the input is never modified). Replaying an action that was already
 * applied (same id, e.g. a retried request) changes nothing.
 */
export const applyBoardAction = (state: BoardState, action: BoardAction, ctx: BoardContext): BoardState => {
  const base = { at: ctx.now, by: ctx.by };
  switch (action.type) {
    case 'logJob': {
      if (state.activity.some((e) => e.id === action.id)) return state;
      const job = state.jobs.find((j) => j.id === action.jobId);
      if (!job) throw new BoardError('unknown_job');
      const entry: BoardEntry = {
        id: action.id,
        childId: action.childId,
        kind: 'job',
        titleKh: job.titleKh,
        titleEn: job.titleEn,
        points: job.points,
        jobId: job.id,
        category: job.category,
        ...base,
      };
      let next = addEntries(
        withChild(earn(state, action.childId, job.points), action.childId, (c) => ({ ...c, jobs: c.jobs + 1 })),
        [entry],
      );
      if (job.category !== 'role') return next;

      const today = boardDay(ctx.now);
      const streak = streakOf(next.activity, action.childId, today);
      next = withChild(next, action.childId, (c) => ({ ...c, maxStreak: Math.max(c.maxStreak, streak) }));
      const every = job.streakDays ?? 5;
      const alreadyToday = next.activity.some((e) => e.kind === 'bonus' && e.childId === action.childId && e.jobId === job.id && boardDay(e.at) === today);
      if (job.streakBonus && streak > 0 && streak % every === 0 && !alreadyToday) {
        const bonus: BoardEntry = { ...entry, id: `${action.id}-bonus`, kind: 'bonus', points: job.streakBonus, parentId: action.id };
        next = addEntries(earn(next, action.childId, job.streakBonus), [bonus]);
      }
      return next;
    }

    case 'logMerit': {
      if (state.activity.some((e) => e.id === action.id)) return state;
      const entry: BoardEntry = {
        id: action.id,
        childId: action.childId,
        kind: 'merit',
        titleKh: action.text,
        titleEn: action.text,
        points: action.points,
        category: 'merit',
        ...base,
      };
      return addEntries(
        withChild(earn(state, action.childId, action.points), action.childId, (c) => ({ ...c, deeds: c.deeds + 1 })),
        [entry],
      );
    }

    case 'adjust': {
      if (state.activity.some((e) => e.id === action.id)) return state;
      const current = childStats(state, action.childId).points;
      // A deduction never takes the balance below zero.
      const delta = action.points >= 0 ? action.points : -Math.min(-action.points, current);
      if (delta === 0) throw new BoardError('nothing_to_deduct');
      const entry: BoardEntry = {
        id: action.id,
        childId: action.childId,
        kind: 'adjust',
        titleKh: action.reason,
        titleEn: action.reason,
        points: delta,
        ...base,
      };
      const next = delta > 0 ? earn(state, action.childId, delta) : withChild(state, action.childId, (c) => ({ ...c, points: c.points + delta }));
      return addEntries(next, [entry]);
    }

    case 'revert': {
      const entry = state.activity.find((e) => e.id === action.entryId);
      if (!entry) return state; // already undone
      if (entry.kind !== 'job' && entry.kind !== 'merit' && entry.kind !== 'adjust') throw new BoardError('not_revertable');
      const linked = state.activity.filter((e) => e.id === entry.id || e.parentId === entry.id);
      const total = linked.reduce((s, e) => s + e.points, 0);
      const gained = linked.reduce((s, e) => s + Math.max(0, e.points), 0);
      const next = withChild(state, entry.childId, (c) => ({
        ...c,
        points: Math.max(0, c.points - total),
        earned: Math.max(0, c.earned - gained),
        jobs: entry.kind === 'job' ? Math.max(0, c.jobs - 1) : c.jobs,
        deeds: entry.kind === 'merit' ? Math.max(0, c.deeds - 1) : c.deeds,
      }));
      return {
        ...next,
        goal: { ...next.goal, currentPoints: Math.max(0, next.goal.currentPoints - gained) },
        activity: next.activity.filter((e) => !linked.includes(e)),
      };
    }

    case 'requestReward': {
      if (state.redemptions.some((r) => r.id === action.id)) return state;
      const reward = state.rewards.find((r) => r.id === action.rewardId);
      if (!reward) throw new BoardError('unknown_reward');
      if (availablePoints(state, action.childId) < reward.pointsRequired) throw new BoardError('insufficient_points');
      const request: BoardRedemption = {
        id: action.id,
        rewardId: reward.id,
        childId: action.childId,
        titleKh: reward.titleKh,
        titleEn: reward.titleEn,
        points: reward.pointsRequired,
        status: 'pending',
        requestedAt: ctx.now,
        requestedBy: ctx.by,
      };
      return { ...state, redemptions: trimRedemptions([request, ...state.redemptions]) };
    }

    case 'decideReward': {
      const request = state.redemptions.find((r) => r.id === action.redemptionId);
      if (!request) throw new BoardError('unknown_request');
      const status = action.approve ? 'approved' : 'declined';
      if (request.status === status) return state; // the other parent already did the same
      if (request.status !== 'pending') throw new BoardError('not_pending');
      // Points leave the balance only when a parent approves.
      if (action.approve && childStats(state, request.childId).points < request.points) throw new BoardError('insufficient_points');
      const decided = { ...request, status, decidedAt: ctx.now, decidedBy: ctx.by } as BoardRedemption;
      const entry: BoardEntry = {
        id: `${request.id}-${action.approve ? 'ok' : 'no'}`,
        childId: request.childId,
        kind: action.approve ? 'redeem' : 'declined',
        titleKh: request.titleKh,
        titleEn: request.titleEn,
        points: action.approve ? -request.points : 0,
        ...base,
      };
      const next = action.approve ? withChild(state, request.childId, (c) => ({ ...c, points: c.points - request.points, rewards: c.rewards + 1 })) : state;
      return addEntries({ ...next, redemptions: next.redemptions.map((r) => (r.id === request.id ? decided : r)) }, [entry]);
    }

    case 'claimJob': {
      const claims = state.claims ?? [];
      if (claims.some((c) => c.id === action.id)) return state;
      if (!state.jobs.some((j) => j.id === action.jobId)) throw new BoardError('unknown_job');
      // Tapping twice does not ask twice.
      if (claims.some((c) => c.status === 'pending' && c.childId === action.childId && c.jobId === action.jobId)) return state;
      const claim: BoardClaim = { id: action.id, childId: action.childId, jobId: action.jobId, at: ctx.now, status: 'pending' };
      return { ...state, claims: trimClaims([claim, ...claims]) };
    }

    case 'decideClaim': {
      const claims = state.claims ?? [];
      const claim = claims.find((c) => c.id === action.claimId);
      if (!claim) throw new BoardError('unknown_claim');
      const status = action.approve ? 'approved' : 'declined';
      if (claim.status === status) return state; // the other parent already did the same
      if (claim.status !== 'pending') throw new BoardError('not_pending');
      // Approving does what a parent logging the job would, under the claim's own id.
      const next = action.approve ? applyBoardAction(state, { type: 'logJob', id: claim.id, childId: claim.childId, jobId: claim.jobId }, ctx) : state;
      const decided: BoardClaim = { ...claim, status, decidedBy: ctx.by, decidedAt: ctx.now };
      return { ...next, claims: claims.map((c) => (c.id === claim.id ? decided : c)) };
    }

    case 'holdMeeting': {
      const row: BoardMeeting = { week: action.week, at: ctx.now, by: ctx.by, note: action.note.trim() || null };
      const others = (state.meetings ?? []).filter((m) => m.week !== action.week);
      return { ...state, meetings: [row, ...others].sort((a, b) => b.week.localeCompare(a.week)).slice(0, MAX_MEETINGS) };
    }

    case 'saveJob':
      return { ...state, jobs: upsertById(state.jobs, action.job, MAX_JOBS) };
    case 'deleteJob':
      return { ...state, jobs: state.jobs.filter((j) => j.id !== action.jobId) };
    case 'saveReward':
      return { ...state, rewards: upsertById(state.rewards, action.reward, MAX_REWARDS) };
    case 'deleteReward':
      return { ...state, rewards: state.rewards.filter((r) => r.id !== action.rewardId) };
    case 'setGoal':
      return {
        ...state,
        goal: {
          titleKh: action.titleKh,
          titleEn: action.titleEn,
          targetPoints: action.targetPoints,
          currentPoints: action.reset ? 0 : state.goal.currentPoints,
        },
      };
  }
};
