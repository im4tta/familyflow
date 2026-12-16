import { afterEach, describe, expect, it } from 'vitest';
import { afterResponse } from '../api/_lib/http';

const KEY = Symbol.for('@vercel/request-context');

describe('afterResponse', () => {
  afterEach(() => {
    delete (globalThis as any)[KEY];
  });

  it('hands the work to Vercel instead of holding up the reply', async () => {
    const handed: Promise<unknown>[] = [];
    (globalThis as any)[KEY] = { get: () => ({ waitUntil: (p: Promise<unknown>) => handed.push(p) }) };
    let finished = false;
    const slow = new Promise((r) => setTimeout(r, 50)).then(() => {
      finished = true;
    });
    await afterResponse(slow);
    expect(finished).toBe(false);
    expect(handed).toHaveLength(1);
    await handed[0];
    expect(finished).toBe(true);
  });

  it('waits for the work when not running on Vercel', async () => {
    let finished = false;
    await afterResponse(new Promise((r) => setTimeout(r, 10)).then(() => (finished = true)));
    expect(finished).toBe(true);
  });
});
