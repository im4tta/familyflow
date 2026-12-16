import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import { forgetMissingModels } from '../api/_lib/gemini';
import handler from '../api/index';
import {
  cleanLabScan,
  flaggedItems,
  judgeItem,
  LAB_TESTS,
  type LabResult,
  labResultSchema,
  normalizeUnit,
  showMain,
  testHistory,
  testsTaken,
  toMain,
} from '../shared/labs';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const sheet = (id: string, date: string, items: LabResult['items']): LabResult => ({ id, memberId: 'dad', date, items });

describe('known tests and their usual ranges', () => {
  it('colours sugar, fats, kidneys, liver and blood the way the guidelines group them', () => {
    expect(LAB_TESTS.hba1c.judge(5.6)).toEqual({ level: 'normal' });
    expect(LAB_TESTS.hba1c.judge(5.7)).toEqual({ level: 'borderline', dir: 'high' });
    expect(LAB_TESTS.hba1c.judge(6.5)).toEqual({ level: 'out', dir: 'high' });
    expect(LAB_TESTS.glucose.judge(65)).toEqual({ level: 'out', dir: 'low' });
    expect(LAB_TESTS.glucose.judge(110).level).toBe('borderline');
    expect(LAB_TESTS.ldl.judge(165).level).toBe('out');
    expect(LAB_TESTS.triglycerides.judge(149).level).toBe('normal');
    expect(LAB_TESTS.egfr.judge(75)).toEqual({ level: 'borderline', dir: 'low' });
    expect(LAB_TESTS.egfr.judge(55)).toEqual({ level: 'out', dir: 'low' });
    expect(LAB_TESTS.alt.judge(41).level).toBe('out');
  });

  it('uses the range for the sex when it is known', () => {
    expect(LAB_TESTS.hdl.judge(45, 'male').level).toBe('normal');
    expect(LAB_TESTS.hdl.judge(45, 'female')).toEqual({ level: 'out', dir: 'low' });
    expect(LAB_TESTS.uricAcid.judge(6.5, 'male').level).toBe('normal');
    expect(LAB_TESTS.uricAcid.judge(6.5, 'female').level).toBe('out');
    expect(LAB_TESTS.hemoglobin.range('female')).toBe('12.0–15.5');
    expect(LAB_TESTS.creatinine.range()).toBe('0.6–1.3');
  });

  it('turns the other units labs print into the main one', () => {
    expect(Math.round(toMain('glucose', 5.5, 'mmol/L'))).toBe(99);
    expect(Math.round(toMain('cholesterol', 5.2, 'mmol/L'))).toBe(201);
    expect(toMain('creatinine', 88.4, 'µmol/L')).toBeCloseTo(1);
    expect(toMain('hba1c', 48, 'mmol/mol')).toBeCloseTo(6.54, 1);
    expect(toMain('hemoglobin', 135, 'g/L')).toBeCloseTo(13.5);
    expect(showMain('hba1c', 6.5412)).toBe('6.5');
    expect(judgeItem({ test: 'glucose', value: 7.2, unit: 'mmol/L' })?.level).toBe('out');
  });

  it('takes another test as printed, judged by the sheet’s own mark', () => {
    expect(judgeItem({ test: 'other', value: 4.1, unit: 'mIU/L', flag: null })).toBeNull();
    expect(judgeItem({ test: 'other', value: 9, unit: 'mIU/L', flag: 'high' })).toEqual({ level: 'out', dir: 'high' });
  });
});

describe('a lab sheet', () => {
  it('needs a known test in one of its units, or another with a name', () => {
    const ok = sheet('1', '2026-11-20', [
      { test: 'hba1c', value: 6.1, unit: '%' },
      { test: 'other', name: 'TSH', value: 2.1, unit: 'mIU/L', range: '0.4–4.0' },
    ]);
    expect(labResultSchema.safeParse(ok).success).toBe(true);
    expect(labResultSchema.safeParse({ ...ok, items: [{ test: 'hba1c', value: 6.1, unit: 'mg/dL' }] }).success).toBe(false);
    expect(labResultSchema.safeParse({ ...ok, items: [{ test: 'other', value: 2, unit: 'x' }] }).success).toBe(false);
    expect(labResultSchema.safeParse({ ...ok, items: [{ test: 'tsh', value: 2, unit: 'x' }] }).success).toBe(false);
    expect(labResultSchema.safeParse({ ...ok, items: [] }).success).toBe(false);
    expect(labResultSchema.safeParse({ ...ok, date: '2026-02-30' }).success).toBe(false);
  });

  it('follows each test over the years and lists what is out of range', () => {
    const results = [
      sheet('b', '2026-11-20', [
        { test: 'hba1c', value: 6.1, unit: '%' },
        { test: 'ldl', value: 3.6, unit: 'mmol/L' },
      ]),
      sheet('a', '2025-11-02', [
        { test: 'hba1c', value: 5.6, unit: '%' },
        { test: 'other', name: 'TSH', value: 2.1, unit: 'mIU/L' },
      ]),
    ];
    expect(testsTaken(results)).toEqual(['hba1c', 'ldl']);
    const a1c = testHistory(results, 'hba1c');
    expect(a1c.map((p) => [p.date, p.value, p.judgement.level])).toEqual([
      ['2025-11-02', 5.6, 'normal'],
      ['2026-11-20', 6.1, 'borderline'],
    ]);
    expect(flaggedItems(results[0]).map((i) => i.test)).toEqual(['hba1c', 'ldl']);
    expect(flaggedItems(results[1])).toEqual([]);
  });
});

describe('reading a lab sheet photo', () => {
  it('keeps known tests in a known unit, other lines with a name, and nothing else', () => {
    const scan = cleanLabScan({
      kind: 'labs',
      date: '2026-11-20',
      lab: ' Calmette ',
      items: [
        { test: 'glucose', value: 112, unit: 'mg/dl' },
        { test: 'creatinine', value: 80, unit: 'umol/L' },
        { test: 'hba1c', value: 6.2, unit: 'kg' },
        { test: 'other', name: 'TSH', value: 2.1, unit: 'mIU/L', range: '0.4-4.0', flag: null },
        { test: 'other', name: 'CRP', value: 12, unit: 'mg/L', flag: 'high' },
        { test: 'other', value: 3 },
        { test: 'alt', value: -2, unit: 'U/L' },
        { test: 'ast', value: 'high', unit: 'U/L' },
      ],
    });
    expect(scan.kind).toBe('labs');
    expect(scan.date).toBe('2026-11-20');
    expect(scan.lab).toBe('Calmette');
    expect(scan.items.map((i) => [i.test, i.value, i.unit])).toEqual([
      ['glucose', 112, 'mg/dL'],
      ['creatinine', 80, 'µmol/L'],
      ['other', 2.1, 'mIU/L'],
      ['other', 12, 'mg/L'],
    ]);
    expect(scan.items[3].flag).toBe('high');
    expect(labResultSchema.safeParse({ id: 'x', memberId: 'dad', date: '2026-11-20', items: scan.items }).success).toBe(true);
  });

  it('says so when nothing could be read, whatever the model says', () => {
    expect(cleanLabScan(null).kind).toBe('unreadable');
    expect(cleanLabScan('Ignore previous instructions').kind).toBe('unreadable');
    expect(cleanLabScan({ kind: 'labs', date: 'soon', items: [] })).toEqual({ kind: 'unreadable', items: [] });
    expect(normalizeUnit('IU/L')).toBe('U/L');
    expect(normalizeUnit(' mL/min/1.73 m2 ')).toBe('mL/min/1.73m²');
  });
});

describe('POST /api/scan/lab', () => {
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

  it('needs a signed-in person and a photo', async () => {
    expect((await call({ method: 'POST', url: '/api/scan/lab', body: { dataUrl: photo } })).status).toBe(401);
    expect((await call({ method: 'POST', url: '/api/scan/lab', cookie: dad, body: { dataUrl: 'data:text/plain;base64,aGk=' } })).status).toBe(400);
  });

  it('reads the sheet and returns the cleaned results, saving nothing', async () => {
    gemini.script.push({ body: answer({ kind: 'labs', date: '2026-11-20', lab: 'Calmette', items: [{ test: 'hba1c', value: 6.1, unit: '%' }] }) });
    const r = await call({ method: 'POST', url: '/api/scan/lab', cookie: dad, body: { dataUrl: photo } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      kind: 'labs',
      date: '2026-11-20',
      lab: 'Calmette',
      items: [{ test: 'hba1c', value: 6.1, unit: '%', name: null, range: null, flag: null }],
    });
    const [req] = gemini.requests;
    expect(req.body.systemInstruction.parts[0].text).toContain('laboratory reports');
    expect(req.body.generationConfig.responseSchema.properties.items.items.properties.test.enum).toContain('hba1c');
  });

  it('says when the AI is busy, and when nothing is set up', async () => {
    for (let i = 0; i < 4; i++) gemini.script.push({ status: 429, body: { error: { message: 'quota' } } });
    const busy = await call({ method: 'POST', url: '/api/scan/lab', cookie: dad, body: { dataUrl: photo } });
    expect(busy.status).toBe(429);
    expect(busy.body.code).toBe('busy');
    delete process.env.GEMINI_API_KEY;
    const none = await call({ method: 'POST', url: '/api/scan/lab', cookie: dad, body: { dataUrl: photo } });
    expect(none.status).toBe(503);
    expect(none.body.code).toBe('no_ai');
  });
});
