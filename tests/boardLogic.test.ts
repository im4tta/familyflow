import { describe, expect, it } from 'vitest';
import {
  ageInYears,
  applyBoardAction,
  availablePoints,
  BADGES,
  BoardError,
  type BoardState,
  badgeUnlocked,
  boardDay,
  heatmap,
  levelOf,
  PHASE_STARTS,
  phaseForAge,
  rewardsForPhase,
  streakOf,
  todaySummary,
  weekStart,
  weekSummary,
} from '../shared/board';
import { defaultBoardState, upgradeBoardLibrary } from '../shared/boardData';

const K = 'kid';
// 09:00 in Phnom Penh (UTC+7) on the given day.
const at = (day: string) => `${day}T02:00:00.000Z`;
const ctx = (day: string, by = 'Dad') => ({ now: at(day), by });

const log = (s: BoardState, id: string, day: string, jobId = 'jr_role_1') => applyBoardAction(s, { type: 'logJob', id, childId: K, jobId }, ctx(day));

describe('board rules', () => {
  it('uses the Phnom Penh calendar day', () => {
    expect(boardDay('2026-10-07T18:30:00.000Z')).toBe('2026-10-08');
    expect(boardDay('2026-10-07T16:00:00.000Z')).toBe('2026-10-07');
  });

  it('maps ages to the source app phases', () => {
    expect(ageInYears('2023-05-14', new Date(2026, 9, 8))).toBe(3);
    expect(ageInYears('2016-10-09', new Date(2026, 9, 8))).toBe(9);
    expect(ageInYears(undefined)).toBeNull();
    expect([phaseForAge(null), phaseForAge(7), phaseForAge(8), phaseForAge(12), phaseForAge(13)]).toEqual(['junior', 'junior', 'senior', 'senior', 'teen']);
    // Vichea at two and a half sits in the early years, which run to 3.
    expect([phaseForAge(0), phaseForAge(2), phaseForAge(3), phaseForAge(4)]).toEqual(['early', 'early', 'early', 'junior']);
  });

  it('credits job points to the child and the family goal without changing the input', () => {
    const s0 = defaultBoardState();
    const s1 = log(s0, 'a', '2026-10-08', 'jr_goal_1');
    expect(s1.children[K]).toEqual({ points: 15, earned: 15, maxStreak: 0, jobs: 1, deeds: 0, rewards: 0 });
    expect(s1.goal.currentPoints).toBe(15);
    expect(s0.children[K]).toBeUndefined();
    expect(s0.activity).toHaveLength(0);
    expect(log(s1, 'a', '2026-10-08', 'jr_goal_1')).toBe(s1); // replayed
    expect(() => log(s0, 'b', '2026-10-08', 'missing')).toThrow(BoardError);
  });

  it('counts a streak of days with at least one duty, alive until the day ends', () => {
    let s = defaultBoardState();
    s = log(s, 'a', '2026-10-05');
    s = log(s, 'b', '2026-10-06');
    s = log(s, 'c', '2026-10-06', 'jr_role_2');
    s = log(s, 'd', '2026-10-07');
    expect(streakOf(s.activity, K, '2026-10-07')).toBe(3);
    expect(streakOf(s.activity, K, '2026-10-08')).toBe(3); // nothing yet today
    expect(streakOf(s.activity, K, '2026-10-09')).toBe(0); // a day was missed
    expect(s.children[K].maxStreak).toBe(3);
    // Goals and good deeds don't keep a streak going.
    s = log(s, 'e', '2026-10-08', 'jr_goal_2');
    expect(streakOf(s.activity, K, '2026-10-09')).toBe(0);
  });

  it('pays a streak bonus once when the streak reaches the job’s interval, and undoing the job undoes it', () => {
    let s = defaultBoardState();
    for (const [i, day] of ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].entries()) s = log(s, `t${i}`, day, 'jr_role_3');
    expect(s.activity.some((e) => e.kind === 'bonus')).toBe(false);
    s = log(s, 't5', '2026-10-05', 'jr_role_3');
    const bonus = s.activity.find((e) => e.kind === 'bonus');
    expect(bonus).toMatchObject({ points: 3, parentId: 't5' });
    expect(s.children[K].points).toBe(5 + 3);
    s = log(s, 't6', '2026-10-05', 'jr_role_3');
    expect(s.activity.filter((e) => e.kind === 'bonus')).toHaveLength(1);

    s = applyBoardAction(s, { type: 'revert', entryId: 't5' }, ctx('2026-10-05'));
    expect(s.activity.some((e) => e.kind === 'bonus')).toBe(false);
    expect(s.children[K]).toMatchObject({ points: 5, earned: 5 });
    expect(s.goal.currentPoints).toBe(5);
  });

  it('holds requested rewards and deducts them only on approval', () => {
    let s = applyBoardAction(defaultBoardState(), { type: 'adjust', id: 'g', childId: K, points: 30, reason: 'Gift' }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'requestReward', id: 'r1', childId: K, rewardId: 'rew_2' }, ctx('2026-10-08'));
    expect(s.children[K].points).toBe(30);
    expect(availablePoints(s, K)).toBe(10);
    expect(() => applyBoardAction(s, { type: 'requestReward', id: 'r2', childId: K, rewardId: 'rew_1' }, ctx('2026-10-08'))).toThrow('insufficient_points');

    const declined = applyBoardAction(s, { type: 'decideReward', redemptionId: 'r1', approve: false }, ctx('2026-10-08', 'Mom'));
    expect(declined.children[K].points).toBe(30);
    expect(availablePoints(declined, K)).toBe(30);
    expect(() => applyBoardAction(declined, { type: 'decideReward', redemptionId: 'r1', approve: true }, ctx('2026-10-08'))).toThrow('not_pending');

    const approved = applyBoardAction(s, { type: 'decideReward', redemptionId: 'r1', approve: true }, ctx('2026-10-08', 'Mom'));
    expect(approved.children[K].points).toBe(10);
    expect(approved.children[K].earned).toBe(30); // spending keeps badges
    expect(approved.redemptions[0]).toMatchObject({ status: 'approved', decidedBy: 'Mom' });
    expect(approved.activity[0]).toMatchObject({ kind: 'redeem', points: -20 });
    // The other parent approving the same request again changes nothing.
    expect(applyBoardAction(approved, { type: 'decideReward', redemptionId: 'r1', approve: true }, ctx('2026-10-08'))).toBe(approved);
  });

  it('never deducts below zero', () => {
    let s = applyBoardAction(defaultBoardState(), { type: 'adjust', id: 'a', childId: K, points: 4, reason: 'x' }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'adjust', id: 'b', childId: K, points: -10, reason: 'rule' }, ctx('2026-10-08'));
    expect(s.children[K].points).toBe(0);
    expect(s.activity[0].points).toBe(-4);
    expect(s.goal.currentPoints).toBe(4);
    expect(() => applyBoardAction(s, { type: 'adjust', id: 'c', childId: K, points: -1, reason: 'rule' }, ctx('2026-10-08'))).toThrow('nothing_to_deduct');
  });

  it('summarises today, the heatmap and badges', () => {
    let s = defaultBoardState();
    s = log(s, 'a', '2026-10-07');
    s = log(s, 'b', '2026-10-08');
    s = log(s, 'c', '2026-10-08');
    s = applyBoardAction(s, { type: 'logMerit', id: 'd', childId: K, text: 'Shared toys', points: 10 }, ctx('2026-10-08'));
    const today = todaySummary(s, K, '2026-10-08');
    expect(today).toMatchObject({ count: 3, points: 12 });
    expect(today.jobCounts.get('jr_role_1')).toBe(2);
    const map = heatmap(s.activity, '2026-10-08');
    expect(map).toHaveLength(28);
    expect(map[27]).toEqual({ day: '2026-10-08', count: 3 });
    expect(map[26].count).toBe(1);
    expect(map[0].day).toBe('2026-09-11');
    const stats = { earned: 120, maxStreak: 4 };
    expect(BADGES.filter((b) => badgeUnlocked(b, stats)).map((b) => b.id)).toEqual(['streak3', 'points50', 'points100']);
  });

  it('manages jobs, rewards and the goal', () => {
    let s = defaultBoardState();
    const job = { id: 'custom1', titleKh: 'ស្រោចផ្កា', titleEn: 'Water the plants', points: 2, category: 'role' as const, phase: 'all' as const, custom: true };
    s = applyBoardAction(s, { type: 'saveJob', job }, ctx('2026-10-08'));
    expect(s.jobs.at(-1)).toEqual(job);
    s = applyBoardAction(s, { type: 'saveJob', job: { ...job, points: 3 } }, ctx('2026-10-08'));
    expect(s.jobs.filter((j) => j.id === 'custom1')).toEqual([{ ...job, points: 3 }]);
    s = applyBoardAction(s, { type: 'deleteJob', jobId: 'custom1' }, ctx('2026-10-08'));
    expect(s.jobs.some((j) => j.id === 'custom1')).toBe(false);
    const before = s.rewards.length;
    s = applyBoardAction(s, { type: 'deleteReward', rewardId: 'rew_5' }, ctx('2026-10-08'));
    expect(s.rewards).toHaveLength(before - 1);
    s = log(s, 'x', '2026-10-08', 'jr_goal_1');
    s = applyBoardAction(s, { type: 'setGoal', titleKh: 'ថ្មី', titleEn: 'New', targetPoints: 50, reset: true }, ctx('2026-10-08'));
    expect(s.goal).toEqual({ titleKh: 'ថ្មី', titleEn: 'New', targetPoints: 50, currentPoints: 0 });
  });

  it('has something to do and something to save for at every age from 0 to 15', () => {
    const s = defaultBoardState();
    for (const { phase } of PHASE_STARTS) {
      const jobs = s.jobs.filter((j) => j.phase === 'all' || j.phase === phase);
      for (const category of ['role', 'goal', 'merit'] as const)
        expect(
          jobs.some((j) => j.category === category),
          `${phase} ${category}`,
        ).toBe(true);
      expect(rewardsForPhase(s.rewards, phase).length, phase).toBeGreaterThanOrEqual(3);
    }
    // Every phase starts where the previous one ends: no age is left out.
    expect(PHASE_STARTS.map((p) => p.from)).toEqual([0, 4, 8, 13]);
    expect(phaseForAge(PHASE_STARTS[1].from - 1)).toBe(PHASE_STARTS[0].phase);
  });

  it('offers screen time and camping only after the toddler years', () => {
    const s = defaultBoardState();
    const ids = (phase: Parameters<typeof rewardsForPhase>[1]) => rewardsForPhase(s.rewards, phase).map((r) => r.id);
    expect(ids('early')).not.toContain('rew_1');
    expect(ids('early')).not.toContain('rew_5');
    expect(ids('early')).toContain('er_rew_1');
    expect(ids('junior')).toContain('rew_1');
    expect(ids('junior')).not.toContain('er_rew_1');
    expect(ids('teen')).toContain('rew_5');
  });

  it('brings an older board up to date once, without bringing back what was deleted', () => {
    const fresh = defaultBoardState();
    const old: BoardState = {
      ...fresh,
      library: undefined,
      jobs: fresh.jobs.filter((j) => j.phase !== 'early' && j.id !== 'jr_role_2'),
      rewards: fresh.rewards.filter((r) => !r.id.startsWith('er_')).map(({ phases: _phases, ...r }) => r),
    };
    const up = upgradeBoardLibrary(old);
    expect(up.library).toBe(fresh.library);
    expect(up.jobs.map((j) => j.id).sort()).toEqual(
      fresh.jobs
        .filter((j) => j.id !== 'jr_role_2')
        .map((j) => j.id)
        .sort(),
    );
    expect(up.rewards.map((r) => r.id).sort()).toEqual(fresh.rewards.map((r) => r.id).sort());
    expect(up.rewards.find((r) => r.id === 'rew_1')?.phases).toEqual(['junior', 'senior', 'teen']);
    expect(upgradeBoardLibrary(up)).toBe(up);
  });

  it('counts duties, good deeds and rewards for life, and takes them back on undo', () => {
    let s = log(defaultBoardState(), 'j1', '2026-10-08', 'jr_role_1');
    s = applyBoardAction(s, { type: 'logMerit', id: 'm1', childId: K, text: 'Helped', points: 10 }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'adjust', id: 'a1', childId: K, points: 30, reason: 'Great week' }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'requestReward', id: 'r1', childId: K, rewardId: 'rew_2' }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'decideReward', redemptionId: 'r1', approve: true }, ctx('2026-10-08'));
    expect(s.children[K]).toMatchObject({ jobs: 1, deeds: 1, rewards: 1 });
    s = applyBoardAction(s, { type: 'revert', entryId: 'm1' }, ctx('2026-10-08'));
    s = applyBoardAction(s, { type: 'revert', entryId: 'j1' }, ctx('2026-10-08'));
    expect(s.children[K]).toMatchObject({ jobs: 0, deeds: 0, rewards: 1 });
  });

  it('unlocks the long-haul badges from the lifetime counts', () => {
    const base = { earned: 0, maxStreak: 0 };
    const unlocked = (stats: Parameters<typeof badgeUnlocked>[1]) => BADGES.filter((b) => badgeUnlocked(b, stats)).map((b) => b.id);
    expect(unlocked({ ...base, jobs: 25, deeds: 5, rewards: 1 })).toEqual(['helper10', 'kind5', 'firstTreat']);
    expect(unlocked({ earned: 500, maxStreak: 30 })).toEqual(expect.arrayContaining(['streak30', 'level5', 'points500', 'points100', 'elite']));
    expect(unlocked({ earned: 49, maxStreak: 2 })).toEqual([]);
  });

  it('levels up a little more slowly each time', () => {
    expect(levelOf(0)).toMatchObject({ level: 1, nameEn: 'Beginner', toNext: 50, pct: 0 });
    expect(levelOf(49).level).toBe(1);
    expect(levelOf(50)).toMatchObject({ level: 2, nameEn: 'Helper', into: 0, span: 100 });
    expect([levelOf(149).level, levelOf(150).level, levelOf(299).level, levelOf(300).level]).toEqual([2, 3, 3, 4]);
    expect(levelOf(2500).level).toBeGreaterThanOrEqual(10);
    expect(levelOf(500).nameEn).toBe('Rising Star'); // level 5
  });

  it('runs a kid-mode claim through a parent’s approval, giving the points only on approval', () => {
    let s = defaultBoardState();
    s = applyBoardAction(s, { type: 'claimJob', id: 'c1', childId: K, jobId: 'jr_role_3' }, ctx('2026-10-08', 'Vichea'));
    expect(s.claims?.[0]).toMatchObject({ id: 'c1', status: 'pending' });
    expect(s.children[K]).toBeUndefined();
    // Tapping again while it is waiting does not ask twice; replaying the same claim changes nothing.
    expect(applyBoardAction(s, { type: 'claimJob', id: 'c2', childId: K, jobId: 'jr_role_3' }, ctx('2026-10-08')).claims).toHaveLength(1);
    expect(applyBoardAction(s, { type: 'claimJob', id: 'c1', childId: K, jobId: 'jr_role_3' }, ctx('2026-10-08'))).toBe(s);

    const ok = applyBoardAction(s, { type: 'decideClaim', claimId: 'c1', approve: true }, ctx('2026-10-08', 'Mom'));
    expect(ok.claims?.[0]).toMatchObject({ status: 'approved', decidedBy: 'Mom' });
    expect(ok.children[K]).toMatchObject({ points: 1, jobs: 1 });
    expect(ok.activity[0]).toMatchObject({ id: 'c1', kind: 'job', by: 'Mom' });
    // The other parent approving too is a no-op; declining after is an error.
    expect(applyBoardAction(ok, { type: 'decideClaim', claimId: 'c1', approve: true }, ctx('2026-10-08'))).toBe(ok);
    expect(() => applyBoardAction(ok, { type: 'decideClaim', claimId: 'c1', approve: false }, ctx('2026-10-08'))).toThrow(BoardError);

    const no = applyBoardAction(s, { type: 'decideClaim', claimId: 'c1', approve: false }, ctx('2026-10-08'));
    expect(no.claims?.[0].status).toBe('declined');
    expect(no.children[K]).toBeUndefined();
    expect(() => applyBoardAction(s, { type: 'decideClaim', claimId: 'nope', approve: true }, ctx('2026-10-08'))).toThrow(BoardError);
  });

  it('keeps one note per week for the family meeting, newest first', () => {
    let s = defaultBoardState();
    s = applyBoardAction(s, { type: 'holdMeeting', week: '2026-10-05', note: 'Talked about sharing' }, ctx('2026-10-11'));
    s = applyBoardAction(s, { type: 'holdMeeting', week: '2026-10-12', note: '' }, ctx('2026-10-18'));
    s = applyBoardAction(s, { type: 'holdMeeting', week: '2026-10-05', note: 'Edited' }, ctx('2026-10-12'));
    expect(s.meetings?.map((m) => [m.week, m.note])).toEqual([
      ['2026-10-12', null],
      ['2026-10-05', 'Edited'],
    ]);
  });

  it('finds the Monday of a week and sums up the last seven days', () => {
    expect([weekStart('2026-10-05'), weekStart('2026-10-08'), weekStart('2026-10-11')]).toEqual(['2026-10-05', '2026-10-05', '2026-10-05']);
    expect(weekStart('2026-10-12')).toBe('2026-10-12');
    let s = log(defaultBoardState(), 'a', '2026-10-01', 'jr_role_1'); // before the week
    s = log(s, 'b', '2026-10-06', 'jr_role_1');
    s = log(s, 'c', '2026-10-08', 'jr_role_2');
    s = applyBoardAction(s, { type: 'logMerit', id: 'm', childId: K, text: 'Shared a toy', points: 10 }, ctx('2026-10-08'));
    const week = weekSummary(s, [K], '2026-10-08');
    expect(week.from).toBe('2026-10-02');
    expect(week.children[0]).toMatchObject({ id: K, points: 12, duties: 2, goals: 0 });
    expect(week.children[0].deeds.map((d) => d.titleEn)).toEqual(['Shared a toy']);
  });
});
