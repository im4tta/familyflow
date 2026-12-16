// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetKept, keepDeleteForLater, keepForLater, keptCount, markUndone, sendKept, setOutboxOwner, withKept } from '../services/outbox';

const dose = (id: string) => ({
  id,
  memberId: 'son',
  courseId: 'c',
  drugId: 'd',
  givenAt: '2026-11-30T19:00:00.000Z',
  day: '2026-12-01',
  dose: '6 mL',
  by: 'Dad',
});

describe('doses kept on the phone while offline', () => {
  beforeEach(() => {
    localStorage.clear();
    setOutboxOwner('Kosal');
  });

  it('show in the lists until sent, are sent when back online, and stay while still offline', async () => {
    keepForLater('doseLog', dose('a') as never);
    keepForLater('doseLog', dose('b') as never);
    expect(keptCount()).toBe(2);
    expect(withKept({ doseLog: [dose('x')] } as never)).toMatchObject({ doseLog: [{ id: 'x' }, { id: 'a' }, { id: 'b' }] });

    const offline = Object.assign(new Error('offline'), { code: 'offline', status: 0 });
    expect(await sendKept(async () => Promise.reject(offline))).toEqual({ sent: 0, dropped: 0 });
    expect(keptCount()).toBe(2);
    // Signed out, too many requests, or a server error (a cold start timing out): kept for the next try, never lost.
    for (const status of [401, 429, 500, 504])
      expect(await sendKept(async () => Promise.reject(Object.assign(new Error('x'), { status })))).toEqual({ sent: 0, dropped: 0 });
    expect(keptCount()).toBe(2);

    const sent: string[] = [];
    expect(await sendKept(async (_c, r) => void sent.push(r.id))).toEqual({ sent: 2, dropped: 0 });
    expect(sent).toEqual(['a', 'b']);
    expect(keptCount()).toBe(0);
  });

  it('Undo before it was sent forgets it; one the server refuses is dropped', async () => {
    keepForLater('doseLog', dose('a') as never);
    expect(forgetKept('a')).toBe(true);
    expect(forgetKept('a')).toBe(false);
    keepForLater('symptomLog', { id: 's', memberId: 'son' } as never);
    expect(await sendKept(async () => Promise.reject(Object.assign(new Error('bad'), { status: 400 })))).toEqual({ sent: 0, dropped: 1 });
    expect(keptCount()).toBe(0);
  });

  it('a record undone while its save was on its way is never kept; the plan of a new medicine is kept before its dose', async () => {
    markUndone('u');
    expect(keepForLater('doseLog', dose('u') as never)).toBe(false);
    expect(keptCount()).toBe(0);
    keepForLater('medCourse', { id: 'plan' } as never);
    keepForLater('doseLog', dose('d') as never);
    keepForLater('medCourse', { id: 'plan', stopped: null } as never);
    const order: string[] = [];
    await sendKept(async (c, r) => void order.push(`${c}:${r.id}`));
    expect(order).toEqual(['medCourse:plan', 'doseLog:d']);
  });

  it('sends once when asked twice at the same time', async () => {
    keepForLater('doseLog', dose('a') as never);
    let calls = 0;
    const send = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
    };
    const [one, two] = await Promise.all([sendKept(send), sendKept(send)]);
    expect(one).toEqual({ sent: 1, dropped: 0 });
    expect(two).toBe(one);
    expect(calls).toBe(1);
  });

  it('a dose taken back offline is hidden at once and deleted when back online', async () => {
    keepDeleteForLater('doseLog', 'x');
    expect(withKept({ doseLog: [dose('x'), dose('y')] } as never)).toMatchObject({ doseLog: [{ id: 'y' }] });
    const removed: string[] = [];
    expect(
      await sendKept(
        async () => {},
        async (_c, id) => void removed.push(id),
      ),
    ).toEqual({ sent: 1, dropped: 0 });
    expect(removed).toEqual(['x']);
  });

  it('what one parent kept is only ever sent as them, never by whoever signs in next on the phone', async () => {
    keepForLater('doseLog', dose('mom') as never);
    setOutboxOwner('Dad');
    expect(keptCount()).toBe(0);
    const sent: string[] = [];
    await sendKept(async (_c, r) => void sent.push(r.id));
    expect(sent).toEqual([]);
    setOutboxOwner('Kosal');
    expect(keptCount()).toBe(1);
  });
});
