// @vitest-environment jsdom
import type { GlucoseLog } from '@shared/glucose';
import { instantAt } from '@shared/medicine';
import { translate } from '@shared/translate';
import type { Caregiver } from '@shared/types';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  doc: {} as { glucoseLog?: unknown[]; glucoseMeter?: unknown[] },
  saved: [] as [string, Record<string, unknown>][],
}));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isLoading: false }),
  useRecordActions: () => ({ save: (c: string, r: Record<string, unknown>) => state.saved.push([c, r]), remove: () => {} }),
}));

import { GlucoseTab } from '../components/glucose/GlucoseTab';

const members = [
  { id: 'dad', name: 'Dad', role: 'Father' },
  { id: 'mom', name: 'Mom', role: 'Mother' },
] as unknown as Caregiver[];

const roots: ReturnType<typeof createRoot>[] = [];
const render = (memberId = 'all') => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(<GlucoseTab t={(k) => translate('en', k)} members={members} memberId={memberId} userName="Dad" />));
};
const button = (label: string | RegExp) =>
  [...document.querySelectorAll('button')].find((b) =>
    typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? ''),
  ) as HTMLButtonElement;
const type = (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('Glucose tab', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) act(() => root.unmount());
    vi.useRealTimers();
  });
  // Closing a sheet with a field focused starts the viewport fix's timers (up to 450 ms): let them run before the page goes away.
  afterAll(() => new Promise((resolve) => setTimeout(resolve, 600)));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(instantAt('2026-12-06', '07:05'));
    state.doc = { glucoseLog: [] };
    state.saved = [];
    document.body.innerHTML = '';
    localStorage.clear();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    window.matchMedia ??= ((q: string) => ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })) as unknown as typeof window.matchMedia;
  });

  it('shows everyone in the family, with a way to add a reading for each', () => {
    render();
    expect(document.body.textContent).toContain('Dad');
    expect(document.body.textContent).toContain('Mom');
    expect(document.querySelector('[aria-label="Add reading: Mom"]')).not.toBeNull();
  });

  it("saves Mom's 103 as a fasting reading in the morning, and says it is a little high", () => {
    render();
    act(() => (document.querySelector('[aria-label="Add reading: Mom"]') as HTMLButtonElement).click());
    const input = document.getElementById('glu-value') as HTMLInputElement;
    type(input, '103');
    expect(document.body.textContent).toContain('A little high');
    expect(document.body.textContent).toContain('normal 70–99');
    act(() => button('Save 103 mg/dL').click());
    expect(state.saved).toHaveLength(1);
    const [collection, log] = state.saved[0];
    expect(collection).toBe('glucoseLog');
    expect(log).toMatchObject({ memberId: 'mom', mgdl: 103, slot: 'fasting', day: '2026-12-06', by: 'Dad' });
  });

  it('takes a reading in mmol/L and keeps it in mg/dL', () => {
    render('dad');
    act(() => button('Add reading').click());
    act(() => button('mmol/L').click());
    type(document.getElementById('glu-value') as HTMLInputElement, '5.5');
    act(() => button(/^Save 5\.5/).click());
    expect(state.saved[0][1]).toMatchObject({ memberId: 'dad', mgdl: 99 });
    expect(localStorage.getItem('glucose_unit')).toBe('mmol');
  });

  it('shows a person’s log book with each reading in its column, and an empty cell adds one for that moment', () => {
    const log: GlucoseLog = { id: 'g1', memberId: 'dad', at: instantAt('2026-12-06', '06:40').toISOString(), day: '2026-12-06', mgdl: 99, slot: 'fasting' };
    state.doc = { glucoseLog: [log] };
    render('dad');
    expect(document.body.textContent).toContain('Log book');
    expect(document.querySelector('[aria-label^="99 mg/dL, Normal"]')).not.toBeNull();
    act(() => (document.querySelector('[aria-label="Add reading: After lunch, Today"]') as HTMLButtonElement).click());
    type(document.getElementById('glu-value') as HTMLInputElement, '150');
    act(() => button('Save 150 mg/dL').click());
    expect(state.saved[0][1]).toMatchObject({ memberId: 'dad', mgdl: 150, slot: 'afterLunch', day: '2026-12-06' });
  });

  it('records LO from the meter as very low, shown as LO', () => {
    render('dad');
    act(() => button('Add reading').click());
    act(() => button('LO').click());
    expect(document.body.textContent).toContain('too low for the meter to read');
    act(() => button('Save LO').click());
    expect(state.saved[0][1]).toMatchObject({ memberId: 'dad', beyond: 'lo', mgdl: 20 });
  });

  it('shows the Finetest meter, saves whose user ID is whose, and reminds which ID to pick', () => {
    render();
    expect(document.body.textContent).toContain('Finetest Auto-coding Premium');
    act(() => button('Meter user IDs').click());
    const inputs = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')];
    expect(inputs.map((i) => i.value)).toEqual(['1', '2']);
    type(inputs[1], '1');
    expect(document.body.textContent).toContain('Two people have the same ID.');
    type(inputs[1], '2');
    act(() => button('Save').click());
    expect(state.saved[0]).toEqual(['glucoseMeter', { id: 'meter', model: 'Finetest Auto-coding Premium', userIds: { dad: 1, mom: 2 } }]);

    document.body.innerHTML = '';
    state.doc = { glucoseLog: [], glucoseMeter: [{ id: 'meter', model: 'Finetest Auto-coding Premium', userIds: { dad: 1, mom: 2 } }] };
    render();
    expect(document.body.textContent).toContain('Meter ID 2');
    act(() => (document.querySelector('[aria-label="Add reading: Mom"]') as HTMLButtonElement).click());
    expect(document.body.textContent).toContain('On the meter, choose user ID 2');
  });

  it('warns about a low reading before it is saved', () => {
    render('dad');
    act(() => button('Add reading').click());
    type(document.getElementById('glu-value') as HTMLInputElement, '62');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('15 g of fast sugar');
  });
});
