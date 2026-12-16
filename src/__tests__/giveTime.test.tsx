// @vitest-environment jsdom
import { instantAt, type MedCourse } from '@shared/medicine';
import { translate } from '@shared/translate';
import type { Caregiver } from '@shared/types';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  doc: {} as { medCourse?: unknown[]; doseLog?: unknown[] },
  now: 0,
  saved: [] as [string, Record<string, unknown>][],
}));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isPending: false, isError: false, refetch: () => {} }),
  useRecordActions: () => ({ save: (c: string, r: Record<string, unknown>) => state.saved.push([c, r]), remove: () => {} }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => state.now }));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: { ai: false, timed: false } }),
}));

import { MedicineView } from '../components/views/Medicine';

const course: MedCourse = {
  id: 'c1',
  memberId: 'vichea',
  prescribedOn: '2026-11-30',
  startOn: '2026-11-30',
  drugs: [{ id: 'para', name: 'Paracetamol', dose: '5 mL', kind: 'scheduled', times: ['08:00', '14:00', '20:00'], days: 5 }],
  gaps: [],
};
const members = [{ id: 'vichea', name: 'Vichea', role: 'Child' }] as Caregiver[];

const render = (extra: Partial<React.ComponentProps<typeof MedicineView>> = {}) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() =>
    createRoot(host).render(
      <MedicineView
        t={(k) => translate('en', k)}
        userName="Dad"
        members={members}
        memberId="all"
        health={[]}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
        {...extra}
      />,
    ),
  );
};
const buttons = (root: ParentNode, label: string) => [...root.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label);

describe('Give on the medicine card', () => {
  beforeEach(() => {
    const now = instantAt('2026-11-30', '08:30');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    state.now = now.getTime();
    state.doc = { medCourse: [course], doseLog: [] };
    state.saved = [];
    document.body.innerHTML = '';
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // What jsdom does not have.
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
  afterEach(() => vi.useRealTimers());

  it('asks when it was given: the sheet opens at the time now, and saves the time picked', () => {
    render();
    act(() => buttons(document, 'Give')[0].click());
    // Nothing is written down until the time is confirmed.
    expect(state.saved).toEqual([]);
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const time = dialog.querySelector('input[type="time"]') as HTMLInputElement;
    expect(time.value).toBe('08:30');
    // The quick choices are there too.
    expect(buttons(dialog, '30 min ago')).toHaveLength(1);
    act(() => buttons(dialog, '30 min ago')[0].click());
    expect(time.value).toBe('08:00');
    act(() => buttons(dialog, 'Save')[0].click());
    expect(state.saved[0]).toEqual([
      'doseLog',
      expect.objectContaining({ courseId: 'c1', drugId: 'para', dose: '5 mL', by: 'Dad', givenAt: instantAt('2026-11-30', '08:00').toISOString() }),
    ]);
  });
});

describe('"Other time" under a medicine notification', () => {
  beforeEach(() => {
    const now = instantAt('2026-11-30', '08:30');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    state.now = now.getTime();
    state.doc = { medCourse: [course], doseLog: [] };
    state.saved = [];
    document.body.innerHTML = '';
  });
  afterEach(() => vi.useRealTimers());

  it('opens the dose sheet for that medicine and planned time, at the time now, and saves the time picked for that planned time', () => {
    let done = 0;
    render({ giveRequest: { courseId: 'c1', drugId: 'para', slot: '08:00' }, onGiveRequestDone: () => done++ });
    expect(done).toBe(1);
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Paracetamol');
    const time = dialog.querySelector('input[type="time"]') as HTMLInputElement;
    expect(time.value).toBe('08:30');
    act(() => buttons(dialog, '30 min ago')[0].click());
    act(() => buttons(dialog, 'Save')[0].click());
    expect(state.saved[0]?.[1]).toMatchObject({ drugId: 'para', slot: '08:00', givenAt: instantAt('2026-11-30', '08:00').toISOString() });
  });

  it('a medicine that is no longer in the plan opens nothing', () => {
    let done = 0;
    render({ giveRequest: { courseId: 'gone', drugId: 'para', slot: null }, onGiveRequestDone: () => done++ });
    expect(done).toBe(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
