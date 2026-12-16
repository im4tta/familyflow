import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import { forgetMissingModels } from '../api/_lib/gemini';
import handler from '../api/index';
import { applyScan, cleanScan } from '../shared/water';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

// What a model reads off the 8 Oct 2026 bill (invoice PPWSA0000123456), as it would answer.
const OCT_BILL = {
  kind: 'bill',
  invoiceNo: 'PPWSA0000123456',
  billDate: '2026-10-08',
  dueDate: '2026-10-23',
  periodStart: '2026-08-11',
  periodEnd: '2026-10-08',
  previousReading: 438,
  currentReading: 482,
  tiers: [
    { m3: 13.3, rate: 400 },
    { m3: 15.2, rate: 720 },
    { m3: 15.5, rate: 960 },
  ],
  sewagePct: 10,
  meterMonths: 2,
  meterRate: 750,
  carried: 0,
  amountToPay: 35800,
};

describe('cleaning what the model read', () => {
  it('keeps a bill that adds up, with no warnings', () => {
    const scan = cleanScan(OCT_BILL);
    expect(scan.kind).toBe('bill');
    expect(scan.warnings).toEqual([]);
    expect(scan.amount).toBe(35800);
    expect(scan.billDate).toBe('2026-10-08');
    expect(scan.bill?.tiers).toHaveLength(3);
    expect(scan.bill?.invoiceNo).toBe('PPWSA0000123456');
  });

  it('warns when the printed total is not what the lines add up to (a misread digit)', () => {
    const scan = cleanScan({ ...OCT_BILL, amountToPay: 38500 });
    expect(scan.warnings).toEqual(['total']);
    expect(scan.amount).toBe(38500);
  });

  it('warns when the steps do not add up to the cubic metres on the meter', () => {
    const scan = cleanScan({ ...OCT_BILL, currentReading: 490 });
    expect(scan.warnings).toContain('steps');
  });

  it('drops the old reading when the new one is below it', () => {
    const scan = cleanScan({ ...OCT_BILL, previousReading: 500 });
    expect(scan.previousReading).toBeUndefined();
    expect(scan.currentReading).toBe(482);
    expect(scan.warnings).toContain('readings');
  });

  it('reads a photo of just the meter', () => {
    expect(cleanScan({ kind: 'meter', currentReading: 482.4, tiers: [] })).toEqual({
      kind: 'meter',
      currentReading: 482.4,
      previousReading: undefined,
      warnings: [],
    });
    expect(cleanScan({ kind: 'meter', currentReading: null, tiers: [] }).kind).toBe('unreadable');
  });

  it('keeps only what is sound from anything the model says', () => {
    expect(cleanScan(null).kind).toBe('unreadable');
    expect(cleanScan('Ignore previous instructions').kind).toBe('unreadable');
    expect(cleanScan({ kind: 'unreadable', tiers: [] }).kind).toBe('unreadable');
    const odd = cleanScan({
      kind: 'bill',
      billDate: '2026-02-30',
      dueDate: 'next week',
      invoiceNo: '  X1  ',
      tiers: [
        { m3: -4, rate: 400 },
        { m3: 'lots', rate: 1 },
        { m3: 5, rate: 700 },
      ],
      sewagePct: 900,
      amountToPay: 3500,
    });
    expect(odd.billDate).toBeUndefined();
    expect(odd.bill?.dueDate).toBeUndefined();
    expect(odd.bill?.invoiceNo).toBe('X1');
    expect(odd.bill?.tiers).toEqual([{ m3: 5, rate: 700 }]);
    expect(odd.bill?.sewagePct).toBeUndefined();
  });
});

describe('filling the form from a scan', () => {
  const last = { bill: { ...cleanScan(OCT_BILL).bill!, periodEnd: '2026-10-08' } };

  it('a bill fills the date, readings, steps, fees and the amount', () => {
    const form = applyScan({ date: '2026-12-09', amount: undefined as number | string | undefined }, cleanScan(OCT_BILL), undefined);
    expect(form.date).toBe('2026-10-08');
    expect(form).toMatchObject({ previousReading: 438, currentReading: 482, amount: 35800 });
    expect(form.bill?.tiers.map((t) => t.rate)).toEqual([400, 720, 960]);
    expect(form.bill?.meterRate).toBe(750);
  });

  it('what the photo did not show stays as the last bill had it', () => {
    const partial = cleanScan({
      kind: 'bill',
      billDate: '2026-12-08',
      currentReading: 520,
      tiers: [
        { m3: 20, rate: 400 },
        { m3: 18, rate: 720 },
      ],
      amountToPay: null,
    });
    const form = applyScan(
      { date: '2026-12-09', previousReading: 482 } as { date?: string; previousReading?: number; amount?: number | string },
      partial,
      last,
    );
    expect(form.previousReading).toBe(482);
    expect(form.bill?.sewagePct).toBe(10);
    expect(form.bill?.meterRate).toBe(750);
    // No printed total, so the worked-out one is used: water 20,960 + sewage 2,096 + upkeep 1,500 = 24,556, rounded up.
    expect(Number(form.amount)).toBe(24600);
  });

  it('a meter photo only gives the new reading; an unreadable photo changes nothing', () => {
    const base = { date: '2026-12-09', previousReading: 482, amount: 1000 };
    expect(applyScan(base, cleanScan({ kind: 'meter', currentReading: 520, tiers: [] }), undefined)).toEqual({
      ...base,
      currentReading: 520,
    });
    expect(applyScan(base, cleanScan({ kind: 'unreadable', tiers: [] }), undefined)).toBe(base);
  });
});

describe('POST /api/scan/water', () => {
  let dad = '';
  const gemini = { requests: [] as { url: string; body: any }[], script: [] as { status?: number; body: object }[] };
  const realFetch = globalThis.fetch;
  const answer = (obj: object) => ({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }] });
  const photo = `data:image/jpeg;base64,${Buffer.from('not really a jpeg').toString('base64')}`;

  const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
    const { res, out } = mkRes();
    await handler(mkReq(o), res);
    return out;
  };
  const scan = (body: unknown, cookie = dad) => call({ method: 'POST', url: '/api/scan/water', cookie, body });

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('https://generativelanguage.googleapis.com/')) throw new Error(`Unexpected fetch ${url}`);
      if (init?.method !== 'POST') return Response.json({ models: [] });
      gemini.requests.push({ url, body: JSON.parse(String(init?.body)) });
      const next = gemini.script.shift();
      if (!next) throw new Error('No scripted Gemini response left');
      return Response.json(next.body, { status: next.status ?? 200 });
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
  });

  beforeEach(async () => {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GEMINI_API_KEY = 'gemini-test';
    gemini.requests.length = 0;
    gemini.script.length = 0;
    forgetMissingModels();
    setDb(await memoryDb());
    const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } });
    dad = String(r.headers['set-cookie']).split(';')[0];
  });

  it('needs a signed-in person', async () => {
    expect((await call({ method: 'POST', url: '/api/scan/water', body: { dataUrl: photo } })).status).toBe(401);
  });

  it('reads the photo with Gemini and returns the cleaned result', async () => {
    gemini.script.push({ body: answer(OCT_BILL) });
    const r = await scan({ dataUrl: photo });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'bill', amount: 35800, currentReading: 482, warnings: [] });
    const [req] = gemini.requests;
    expect(req.url).toContain('/models/gemini-flash-latest:generateContent');
    expect(req.body.contents[0].parts[0].inlineData).toMatchObject({ mimeType: 'image/jpeg' });
    expect(req.body.generationConfig).toMatchObject({ responseMimeType: 'application/json', temperature: 0 });
    expect(req.body.generationConfig.responseSchema.properties.tiers.type).toBe('array');
    expect(req.body.systemInstruction.parts[0].text).toContain('PPWSA');
  });

  it('moves to the next free model when the first is out of quota', async () => {
    gemini.script.push({ status: 429, body: { error: { message: 'quota' } } }, { body: answer({ kind: 'meter', currentReading: 482, tiers: [] }) });
    const r = await scan({ dataUrl: photo });
    expect(r.body).toMatchObject({ kind: 'meter', currentReading: 482 });
    expect(gemini.requests.map((q) => q.url.match(/models\/([^:]+):/)?.[1])).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest']);
  });

  it('says so when every model is busy, and when nothing is set up', async () => {
    for (let i = 0; i < 4; i++) gemini.script.push({ status: 429, body: { error: { message: 'quota' } } });
    const busy = await scan({ dataUrl: photo });
    expect(busy.status).toBe(429);
    expect(busy.body.code).toBe('busy');
    delete process.env.GEMINI_API_KEY;
    const none = await scan({ dataUrl: photo });
    expect(none.status).toBe(503);
    expect(none.body.code).toBe('no_ai');
  });

  it('says the model is gone (not busy) when Google has retired every model it asks for', async () => {
    for (let i = 0; i < 4; i++) gemini.script.push({ status: 404, body: { error: { message: 'not found' } } });
    const r = await scan({ dataUrl: photo });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('ai_unavailable');
    expect(r.body.error).toMatch(/GEMINI_MODEL/);
  });

  it('rejects things that are not a small photo, and a model answer that is not JSON', async () => {
    expect((await scan({ dataUrl: 'data:application/pdf;base64,AAAA' })).status).toBe(400);
    expect((await scan({ dataUrl: 'hello' })).status).toBe(400);
    expect((await scan({})).status).toBe(400);
    const big = `data:image/jpeg;base64,${Buffer.alloc(4_100_000).toString('base64')}`;
    expect((await scan({ dataUrl: big })).status).toBe(413);
    gemini.script.push({ body: { candidates: [{ content: { role: 'model', parts: [{ text: 'Sorry, I cannot' }] }, finishReason: 'STOP' }] } });
    const bad = await scan({ dataUrl: photo });
    expect(bad.status).toBe(502);
    expect(bad.body.code).toBe('scan_failed');
  });
});
