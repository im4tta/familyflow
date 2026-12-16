import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import handler from '../api/index';
import { defaultBoardState } from '../shared/boardData';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

const login = async (username: string, password: string) => {
  const r = await call({ method: 'POST', url: '/api/auth/login', body: { username, password } });
  return String(r.headers['set-cookie']).split(';')[0];
};

// INITIAL_CAREGIVERS seeds Vichea (c3) as the family's child.
const CHILD = 'c3';

describe('Family Board API', () => {
  let dad = '';
  let mom = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
  });

  beforeEach(async () => {
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
  });

  it('rejects requests without a session', async () => {
    expect((await call({ url: '/api/board' })).status).toBe(401);
    expect((await call({ method: 'PUT', url: '/api/board', body: defaultBoardState() })).status).toBe(401);
    expect((await call({ method: 'POST', url: '/api/board/actions', body: { type: 'logJob', id: 'a', childId: CHILD, jobId: 'jr_role_1' } })).status).toBe(401);
  });

  it('seeds the starter board on first read, and keeps it', async () => {
    const r = await call({ url: '/api/board', cookie: dad });
    expect(r.status).toBe(200);
    expect(r.body.state.jobs.length).toBe(defaultBoardState().jobs.length);
    expect(r.body.state.rewards.map((x: any) => x.id)).toContain('rew_1');
    expect(r.body.state.goal.currentPoints).toBe(0);
    expect(r.body.updatedAt).toEqual(expect.any(String));
    const again = await call({ url: '/api/board', cookie: mom });
    expect(again.body.updatedAt).toBe(r.body.updatedAt);
  });

  it('gives Home a summary that agrees with the full board but is tiny', async () => {
    expect((await call({ url: '/api/board/summary' })).status).toBe(401);
    const full = await call({ url: '/api/board', cookie: dad });
    const today = new Date().toISOString();
    await call({ method: 'POST', url: '/api/board/actions', cookie: dad, body: { type: 'logJob', id: 'a1', childId: CHILD, jobId: 'jr_role_1' } });
    await call({ method: 'POST', url: '/api/board/actions', cookie: mom, body: { type: 'requestReward', id: 'rq1', childId: CHILD, rewardId: 'rew_1' } });

    const after = await call({ url: '/api/board', cookie: dad });
    const summary = await call({ url: '/api/board/summary', cookie: mom });
    expect(summary.status).toBe(200);
    expect(summary.body.goal).toEqual(after.body.state.goal);
    expect(summary.body.children[CHILD].points).toBe(after.body.state.children[CHILD].points);
    expect(summary.body.children[CHILD].streak).toBe(1); // one duty logged today
    expect(summary.body.pending).toBe(after.body.state.redemptions.filter((r: any) => r.status === 'pending').length);
    expect(Object.keys(summary.body).sort()).toEqual(['children', 'goal', 'pending']);
    // the whole point: a few hundred bytes, not the jobs, rewards and activity log
    expect(JSON.stringify(summary.body).length).toBeLessThan(600);
    expect(JSON.stringify(full.body).length).toBeGreaterThan(10_000);
    expect(today).toBeTruthy();
  });

  it('validates and persists a whole-board PUT', async () => {
    const bad = await call({ method: 'PUT', url: '/api/board', cookie: dad, body: { ...defaultBoardState(), jobs: [{ id: 'x', points: -5 }] } });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('invalid');

    const state = { ...defaultBoardState(), goal: { titleKh: 'អង្គរ', titleEn: 'Angkor', targetPoints: 100, currentPoints: 7 } };
    const ok = await call({ method: 'PUT', url: '/api/board', cookie: mom, body: state });
    expect(ok.status).toBe(200);
    expect(ok.body.updatedBy).toBe('Mom');
    const read = await call({ url: '/api/board', cookie: dad });
    expect(read.body.state.goal).toEqual(state.goal);
  });

  it('applies actions from both parents without losing either', async () => {
    const a = await call({ method: 'POST', url: '/api/board/actions', cookie: dad, body: { type: 'logJob', id: 'e1', childId: CHILD, jobId: 'jr_role_3' } });
    expect(a.status).toBe(200);
    const b = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: mom,
      body: { type: 'logMerit', id: 'e2', childId: CHILD, text: 'Helped grandma', points: 10 },
    });
    expect(b.status).toBe(200);
    const { state } = b.body;
    expect(state.children[CHILD].points).toBe(11);
    expect(state.goal.currentPoints).toBe(11);
    expect(state.activity.map((e: any) => [e.id, e.by])).toEqual([
      ['e2', 'Mom'],
      ['e1', 'Dad'],
    ]);

    // A retried request (same id) is not counted twice.
    const retry = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'logJob', id: 'e1', childId: CHILD, jobId: 'jr_role_3' },
    });
    expect(retry.body.state.children[CHILD].points).toBe(11);
  });

  it('runs a reward through request and approval, deducting points only on approval', async () => {
    await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'adjust', id: 'e1', childId: CHILD, points: 20, reason: 'Great week' },
    });
    const req = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'requestReward', id: 'r1', childId: CHILD, rewardId: 'rew_1' },
    });
    expect(req.body.state.children[CHILD].points).toBe(20);
    expect(req.body.state.redemptions[0].status).toBe('pending');

    // 20 points, 15 already promised: a second reward can't be requested.
    const second = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'requestReward', id: 'r2', childId: CHILD, rewardId: 'rew_1' },
    });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('insufficient_points');

    const ok = await call({ method: 'POST', url: '/api/board/actions', cookie: mom, body: { type: 'decideReward', redemptionId: 'r1', approve: true } });
    expect(ok.status).toBe(200);
    expect(ok.body.state.children[CHILD].points).toBe(5);
    expect(ok.body.state.redemptions[0]).toMatchObject({ status: 'approved', decidedBy: 'Mom' });
  });

  it('rejects invalid actions and children who are not on the board', async () => {
    const bad = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'logMerit', id: 'e1', childId: CHILD, text: '', points: 500 },
    });
    expect(bad.status).toBe(400);
    const parent = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'logJob', id: 'e1', childId: 'c1', jobId: 'jr_role_1' },
    });
    expect(parent.status).toBe(400);
    expect(parent.body.code).toBe('unknown_child');
    const unknownJob = await call({
      method: 'POST',
      url: '/api/board/actions',
      cookie: dad,
      body: { type: 'logJob', id: 'e1', childId: CHILD, jobId: 'nope' },
    });
    expect(unknownJob.status).toBe(409);
  });
});
