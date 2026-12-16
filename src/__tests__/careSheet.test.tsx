// @vitest-environment jsdom
import { instantAt, type MedCourse } from '@shared/medicine';
import { translate } from '@shared/translate';
import type { Caregiver, GrowthRecord, MedicalRecord } from '@shared/types';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ doc: {} as Record<string, unknown[]>, now: 0, saved: [] as [string, Record<string, unknown>][] }));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isPending: false, isError: false, refetch: () => {} }),
  useRecordActions: () => ({ save: (c: string, r: Record<string, unknown>) => state.saved.push([c, r]), remove: () => {} }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => state.now }));
vi.mock('../hooks/useHousehold', () => ({
  useHousehold: () => ({ data: { contacts: [{ id: 'dr', name: 'Dr. Sok', kind: 'doctor', phone: '012 345 678' }], locations: [], shares: [] } }),
}));
vi.mock('../services/api', () => ({ saveHealthRecord: async (r: Record<string, unknown>) => void state.saved.push(['health', r]) }));

import { CareSheet } from '../components/illness/CareSheet';
import { IllnessTab } from '../components/illness/IllnessTab';
import { ImportSheet } from '../components/illness/ImportSheet';
import { TempSheet } from '../components/illness/TempSheet';
import { ToastHost } from '../components/Toast';

const at = (day: string, time: string) => instantAt(day, time);
const members = [
  { id: 'vichea', name: 'Vichea (Son)', role: 'Child', dateOfBirth: '2024-05-15' },
  { id: 'mom', name: 'Mom', role: 'Parent' },
] as Caregiver[];
const fever: MedicalRecord = { id: 'fever', type: 'Illness', title: 'Fever', memberId: 'vichea', date: '2026-11-29', status: 'Active' };
const growth: GrowthRecord[] = [{ id: 'g', date: '2026-11-01', ageMonths: 29, heightCm: 92, weightKg: 14, headCircumferenceCm: 48, childId: 'vichea' }];
const home: MedCourse = {
  id: 'home',
  memberId: 'vichea',
  patientName: null,
  diagnosis: 'Fever',
  prescribedOn: '2026-11-29',
  startOn: '2026-11-29',
  prescriber: null,
  notes: null,
  drugs: [
    {
      id: 'para',
      name: 'Paracetamol',
      generic: null,
      strength: '120 mg/5 mL',
      dose: '6 mL',
      kind: 'asNeeded',
      times: [],
      everyHours: null,
      minGapHours: 4,
      maxPerDay: 4,
      days: 3,
      instructions: null,
      useWhen: null,
      withFood: null,
    },
  ],
  gaps: [],
  stopped: null,
  illnessId: 'fever',
  home: true,
};
const given = at('2026-11-30', '07:00');
const doseLog = { id: 'd1', memberId: 'vichea', courseId: 'home', drugId: 'para', givenAt: given.toISOString(), day: '2026-11-30', dose: '6 mL', by: 'Mom' };

beforeEach(() => {
  state.now = at('2026-11-30', '08:30').getTime();
  state.saved = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(state.now);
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
  return () => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  };
});

const t = (k: string) => translate('en', k);

/** Renders into the page (the sheet is a dialog laid over it) and gives back what the page shows. */
const renderToStaticMarkup = (ui: React.ReactElement): string => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(ui));
  return document.body.innerHTML.replace(/&nbsp;/g, ' ');
};

describe('giving medicine', () => {
  const sheet = (props: Partial<React.ComponentProps<typeof CareSheet>> = {}) =>
    renderToStaticMarkup(
      <CareSheet
        t={t}
        mode="give"
        members={members}
        userName="Dad"
        health={[fever]}
        growth={growth}
        courses={[home]}
        logs={[doseLog as never]}
        memberId="vichea"
        onHealthChanged={() => {}}
        onClose={() => {}}
        {...props}
      />,
    );

  it('fills in the medicine, amount and bottle given last time, and shows the dose guide for his weight', () => {
    const html = sheet();
    expect(html).toContain('value="Paracetamol"');
    expect(html).toContain('value="6 mL"');
    expect(html).toContain('value="120 mg/5 mL"');
    expect(html).toContain('Paracetamol: children’s dose guide');
    expect(html).toContain('For 14 kg');
    expect(html).toContain('Each dose: 6–8.5 mL');
    expect(html).toContain('At least 4 hours apart, at most 4 doses and 840 mg in 24 hours');
    expect(html).toContain('Given in the last 24 hours: 1 of 4 (144 mg)');
    // Given at 7:00 and it is 8:30: too soon.
    expect(html).toContain('was given at 7:00 AM');
    expect(html).toContain('not medical advice');
  });

  it('starts empty for someone with no medicine yet, and says when there is no weight', () => {
    const html = sheet({ courses: [], logs: [], medicine: 'Ibuprofen', growth: [] });
    expect(html).toContain('value="Ibuprofen"');
    expect(html).toContain('No weight on file');
    expect(html).toContain('Not when dengue is possible');
    expect(html).toContain('100 mg/5 mL');
  });

  it('writes down a temperature on its own', () => {
    const html = renderToStaticMarkup(
      <CareSheet
        t={t}
        mode="check"
        members={members}
        userName="Dad"
        health={[fever]}
        growth={growth}
        courses={[home]}
        logs={[]}
        memberId="vichea"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('Temperature (°C)');
    expect(html).toContain('Runny nose');
    expect(html).not.toContain('children’s dose guide');
  });
});

describe('typing it in one line', () => {
  const type = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

  it('fills the form from the line, and Give writes the medicine on the illness’s home list with the dose and temperature', async () => {
    renderToStaticMarkup(
      <CareSheet
        t={t}
        mode="give"
        members={members}
        userName="Dad"
        health={[fever]}
        growth={growth}
        courses={[home]}
        logs={[doseLog as never]}
        memberId="vichea"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    const line = document.querySelector('input[placeholder^="e.g. Paracetamol"]') as HTMLInputElement;
    type(line, 'Smecta 1 sachet at 8am, 37.9 diarrhea');
    act(() => button('Fill').click());
    expect((document.querySelector('input[value="Smecta"]') as HTMLInputElement | null)?.value).toBe('Smecta');
    expect(document.querySelector('input[value="1 sachet"]')).not.toBeNull();
    expect(document.querySelector('input[type="time"]')?.getAttribute('value')).toBe('08:00');
    expect(document.querySelector('input[value="37.9"]')).not.toBeNull();
    expect(document.body.innerHTML).toContain('No built-in guide for this medicine');

    await act(async () => button('Give').click());
    const course = state.saved.find(([c]) => c === 'medCourse')?.[1] as MedCourse;
    expect(course.id).toBe('home');
    expect(course.drugs.map((d) => d.name)).toEqual(['Paracetamol', 'Smecta']);
    const dose = state.saved.find(([c]) => c === 'doseLog')?.[1];
    expect(dose).toMatchObject({ courseId: 'home', dose: '1 sachet', by: 'Dad', day: '2026-11-30', givenAt: at('2026-11-30', '08:00').toISOString() });
    expect(state.saved.find(([c]) => c === 'symptomLog')?.[1]).toMatchObject({ illnessId: 'fever', celsius: 37.9, symptoms: ['diarrhea'] });
  });
});

describe('pasting an illness log', () => {
  const LOG = JSON.stringify({
    patient: { age_months: 30, weight_kg: 14 },
    logs: [
      { date: '2026-11-30', time: '01:30', temperature_c: 38.4, medication: 'Pediacetamol (Paracetamol)', dose: '2.0 mL', symptoms: ['fever', 'hot head'] },
      { date: '2026-11-30', time: '02:30', temperature_c: 36.1, symptoms: ['sweaty head'], notes: 'Fever broke' },
    ],
    dosing_status: { precautions: 'Avoid Ibuprofen until dengue is ruled out.' },
  });

  it('reads it, shows each entry to check, and saves only on Save, with the bottle’s strength', async () => {
    renderToStaticMarkup(
      <ImportSheet
        t={t}
        members={members}
        userName="Dad"
        health={[]}
        growth={growth}
        courses={[]}
        logs={[]}
        checks={[]}
        memberId="vichea"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    const area = document.querySelector('textarea') as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(area, LOG);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
    act(() => button('Read it').click());

    const page = document.body.textContent ?? '';
    expect(page).toContain('Check before saving');
    expect(page).toContain('Weight: 14 kg, the same as in the app.');
    expect(page).toContain('Added to the illness notes: Avoid Ibuprofen until dengue is ruled out.');
    expect(page).toContain('38.4 °C · Fever');
    expect(page).toContain('Pediacetamol 2.0 mL');
    expect(page).toContain('Hot head');
    expect(state.saved).toEqual([]);

    const strength = document.querySelector('input[placeholder="120 mg/5 mL"]') as HTMLInputElement;
    const input = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      input?.call(strength, '100 mg/mL');
      strength.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Save 3 entries').click());

    const illness = state.saved.find(([c]) => c === 'health')?.[1];
    expect(illness).toMatchObject({
      type: 'Illness',
      title: 'Fever',
      date: '2026-11-30',
      status: 'Active',
      memberId: 'vichea',
      notes: 'Avoid Ibuprofen until dengue is ruled out.',
    });
    const course = state.saved.find(([c]) => c === 'medCourse')?.[1] as MedCourse;
    expect(course).toMatchObject({ home: true, illnessId: illness?.id });
    expect(course.drugs[0]).toMatchObject({ name: 'Pediacetamol', generic: 'Paracetamol', strength: '100 mg/mL' });
    expect(state.saved.filter(([c]) => c === 'doseLog')).toHaveLength(1);
    expect(state.saved.filter(([c]) => c === 'symptomLog').map(([, r]) => r.illnessId)).toEqual([illness?.id, illness?.id]);
  });
});

describe('a dose on a prescription', () => {
  it('does not start an illness when nobody is ill', async () => {
    const rx: MedCourse = {
      ...home,
      id: 'rx',
      home: null,
      illnessId: null,
      drugs: [{ ...home.drugs[0], id: 'amox', name: 'Amoxicillin', strength: null, minGapHours: 6, maxPerDay: 3, days: 7 }],
    };
    renderToStaticMarkup(
      <CareSheet
        t={t}
        mode="give"
        members={members}
        userName="Dad"
        health={[]}
        growth={growth}
        courses={[rx]}
        logs={[]}
        memberId="vichea"
        medicine="Amoxicillin"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    const give = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Give') as HTMLButtonElement;
    await act(async () => give.click());
    expect(state.saved.map(([c]) => c)).toEqual(['doseLog']);
    expect(state.saved[0][1]).toMatchObject({ courseId: 'rx', drugId: 'amox' });
  });
});

describe('a temperature in two taps', () => {
  const last = {
    id: 'c0',
    memberId: 'vichea',
    illnessId: 'fever',
    at: at('2026-11-30', '07:30').toISOString(),
    day: '2026-11-30',
    celsius: 38.4,
    symptoms: [],
  };
  const button = (label: string) =>
    [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label) as HTMLButtonElement;

  it('starts at the last reading, + adds a tenth, and Save writes it on the illness going on', async () => {
    renderToStaticMarkup(
      <TempSheet
        t={t}
        members={members}
        userName="Dad"
        health={[fever]}
        checks={[last as never]}
        memberId="vichea"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    expect(document.body.textContent).toContain('38.4');
    expect(document.body.textContent).toContain('Last: 38.4 °C at 7:30 AM');
    act(() => button('0.1 higher').click());
    await act(async () => button('Save 38.5 °C').click());
    expect(state.saved.find(([c]) => c === 'symptomLog')?.[1]).toMatchObject({ celsius: 38.5, illnessId: 'fever', memberId: 'vichea', day: '2026-11-30' });
  });

  it('a common value is one tap, with when and symptoms', async () => {
    renderToStaticMarkup(
      <TempSheet t={t} members={members} userName="Dad" health={[fever]} checks={[]} memberId="vichea" onHealthChanged={() => {}} onClose={() => {}} />,
    );
    act(() => button('39.0').click());
    act(() => button('15 min ago').click());
    act(() => button('Cough').click());
    await act(async () => button('Save 39.0 °C').click());
    expect(state.saved.find(([c]) => c === 'symptomLog')?.[1]).toMatchObject({
      celsius: 39,
      symptoms: ['cough'],
      at: new Date(at('2026-11-30', '08:30').getTime() - 15 * 60_000).toISOString(),
    });
  });

  it('a reading not written down at the time takes any time in the last week, never one still to come', async () => {
    renderToStaticMarkup(
      <TempSheet t={t} members={members} userName="Dad" health={[fever]} checks={[]} memberId="vichea" onHealthChanged={() => {}} onClose={() => {}} />,
    );
    act(() => button('38.0').click());
    act(() => button('Other time').click());
    const input = document.querySelector('input[type="datetime-local"]') as HTMLInputElement;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type('2026-12-05T10:00');
    expect(document.body.textContent).toContain('That time has not come yet.');
    expect([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Save'))?.disabled).toBe(true);
    type('2026-11-29T20:00');
    const save = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Save 38.0 °C · ')) as HTMLButtonElement;
    expect(save).toBeTruthy();
    await act(async () => save.click());
    expect(state.saved.find(([c]) => c === 'symptomLog')?.[1]).toMatchObject({ celsius: 38, at: new Date('2026-11-29T20:00').toISOString() });
  });
});

describe('giving from the illness card', () => {
  it('Give asks when it was given: the sheet opens at the time now with the planned amount, and the time can be changed', async () => {
    state.doc = { medCourse: [home], doseLog: [], symptomLog: [] };
    renderToStaticMarkup(
      <>
        <ToastHost />
        <IllnessTab
          t={t}
          userName="Dad"
          members={members}
          memberId="all"
          health={[fever]}
          growth={growth}
          onHealthChanged={() => {}}
          onOpenIllness={() => {}}
        />
      </>,
    );
    const give = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Give') as HTMLButtonElement;
    await act(async () => give.click());
    // Nothing is written down yet: the sheet asks first.
    expect(state.saved.find(([c]) => c === 'doseLog')).toBeUndefined();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    const time = dialog.querySelector('input[type="time"]') as HTMLInputElement;
    expect(time.value).toBe('08:30');
    expect(dialog.innerHTML).toContain('value="6 mL"');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(time, '08:05');
      time.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...dialog.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Give').at(-1) as HTMLButtonElement;
    await act(async () => save.click());
    expect(state.saved.find(([c]) => c === 'doseLog')?.[1]).toMatchObject({
      courseId: 'home',
      drugId: 'para',
      dose: '6 mL',
      by: 'Dad',
      givenAt: at('2026-11-30', '08:05').toISOString(),
    });
  });
});

describe('the summary for the doctor', () => {
  it('shows what the doctor will get, to send as text, copy, or make into a PDF', () => {
    state.doc = { medCourse: [home], doseLog: [], symptomLog: [] };
    renderToStaticMarkup(
      <IllnessTab t={t} userName="Dad" members={members} memberId="all" health={[fever]} growth={growth} onHealthChanged={() => {}} onOpenIllness={() => {}} />,
    );
    const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
    act(() => button('For the doctor').click());
    const preview = document.querySelector('pre')?.textContent ?? '';
    expect(preview).toMatch(/^🩺 Illness summary for the doctor\n\nPatient: Vichea, 2 years 6 months, 14 kg\nIllness: Fever, since Sun, Nov 29 \(day 2\)/);
    expect(button('Send text')).toBeTruthy();
    expect(button('PDF')).toBeTruthy();
  });
});

describe('the night, the doctor and the shortcuts', () => {
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  const tab = (extra: Partial<React.ComponentProps<typeof IllnessTab>> = {}) => (
    <IllnessTab
      home
      t={t}
      userName="Dad"
      members={members}
      memberId="all"
      health={[fever]}
      growth={growth}
      onHealthChanged={() => {}}
      onOpenIllness={() => {}}
      {...extra}
    />
  );

  it('night mode: a dark screen with a big Give for each medicine that may be given, which asks when it was given', () => {
    state.doc = { medCourse: [home], doseLog: [], symptomLog: [] };
    renderToStaticMarkup(tab());
    act(() => button('Night mode').click());
    expect(document.querySelector('[role="dialog"][aria-label="Night mode"]')).toBeTruthy();
    act(() => button('Give Paracetamol6 mL').click());
    // The night screen gives way to the sheet, with the time to pick; nothing is written down yet.
    expect(document.querySelector('[role="dialog"][aria-label="Night mode"]')).toBeNull();
    expect(document.querySelector('[role="dialog"] input[type="time"]')).toBeTruthy();
    expect(state.saved.find(([c]) => c === 'doseLog')).toBeUndefined();
  });

  it('says to call the doctor for a very high temperature, with the doctor’s number', () => {
    state.doc = {
      medCourse: [home],
      doseLog: [],
      symptomLog: [
        { id: 'hot', memberId: 'vichea', illnessId: 'fever', at: at('2026-11-30', '08:00').toISOString(), day: '2026-11-30', celsius: 40.3, symptoms: [] },
      ],
    };
    renderToStaticMarkup(tab());
    const banner = document.querySelector('[data-testid="doctor-banner"]');
    expect(banner?.textContent).toContain('Call the doctor');
    expect(banner?.textContent).toContain('40.3 °C at 8:00 AM');
    expect(banner?.querySelector('a')?.getAttribute('href')).toBe('tel:012345678');
  });

  it('the app icon’s Temperature shortcut opens the temperature sheet on Home, even when no one is sick', () => {
    state.doc = { medCourse: [], doseLog: [], symptomLog: [] };
    renderToStaticMarkup(tab({ health: [], start: 'check' }));
    expect(document.body.textContent).toContain('Temperature · Vichea');
  });

  it('a medicine on the child’s allergy list is not given in one tap: the sheet opens with a red warning', () => {
    state.doc = { medCourse: [{ ...home, drugs: [{ ...home.drugs[0], name: 'Ibuprofen', generic: 'ibuprofen' }] }], doseLog: [], symptomLog: [] };
    const allergic = [{ ...members[0], allergies: 'NSAIDs' }, members[1]] as Caregiver[];
    renderToStaticMarkup(tab({ members: allergic }));
    const give = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Give') as HTMLButtonElement;
    act(() => give.click());
    expect(state.saved.find(([c]) => c === 'doseLog')).toBeUndefined();
    expect(document.querySelector('[data-testid="allergy"]')?.textContent).toContain('Vichea is allergic to NSAIDs');
  });
});

describe('the medicine cabinet in the Give sheet', () => {
  it('warns before a dose from a bottle that is out of date, and offers the strength of a good one', () => {
    state.doc = {
      medCourse: [],
      doseLog: [],
      symptomLog: [],
      medBottle: [{ id: 'old', name: 'Calpol', strength: '120 mg/5 mL', form: 'syrup', openedOn: '2026-09-01', expiresOn: '2027-06-30' }],
    };
    renderToStaticMarkup(
      <CareSheet
        t={t}
        mode="give"
        members={members}
        userName="Dad"
        health={[fever]}
        growth={growth}
        courses={[]}
        logs={[]}
        memberId="vichea"
        medicine="Paracetamol"
        onHealthChanged={() => {}}
        onClose={() => {}}
      />,
    );
    expect(document.querySelector('[data-testid="bad-bottle"]')?.textContent).toBe('Calpol at home: Open too long. Use a new bottle.');
  });
});
