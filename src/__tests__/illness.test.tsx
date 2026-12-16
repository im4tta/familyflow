import { instantAt, type MedCourse } from '@shared/medicine';
import { translate } from '@shared/translate';
import type { Caregiver, GrowthRecord, MedicalRecord } from '@shared/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ doc: {} as Record<string, unknown[]>, now: 0 }));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isPending: false, isError: false, refetch: () => {} }),
  useRecordActions: () => ({ save: () => {}, remove: () => {} }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => state.now }));

import { IllnessTab } from '../components/illness/IllnessTab';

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
const check = {
  id: 's1',
  memberId: 'vichea',
  illnessId: 'fever',
  at: at('2026-11-30', '06:45').toISOString(),
  day: '2026-11-30',
  celsius: 38.7,
  symptoms: ['fever', 'cough'],
  by: 'Mom',
};

beforeEach(() => {
  state.now = at('2026-11-30', '08:30').getTime();
  state.doc = { medCourse: [home], doseLog: [doseLog], symptomLog: [check] };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(state.now);
  return () => vi.useRealTimers();
});

const t = (k: string) => translate('en', k);

describe('the Illness tab', () => {
  it('shows who is ill, their temperature, each medicine with when it is safe again, and what happened', () => {
    const html = renderToStaticMarkup(
      <IllnessTab t={t} userName="Dad" members={members} memberId="all" health={[fever]} growth={growth} onHealthChanged={() => {}} onOpenIllness={() => {}} />,
    );
    expect(html).toContain('Fever');
    expect(html).toContain('Vichea · Day 2 · since');
    expect(html).toContain('38.7°');
    expect(html).toContain('Paracetamol');
    // 120 mg/5 mL for 14 kg: 6–8.5 mL.
    expect(html).toContain('guide 6–8.5 mL');
    // Given at 7:00, at least 4 hours apart: not before 11:00, in 2 h 30 min.
    expect(html).toContain('Not before 11:00 AM');
    expect(html).toContain('in 2 h 30 min');
    expect(html).toContain('Paracetamol 6 mL');
    expect(html).toContain('38.7 °C');
    expect(html).toContain('Fever, Cough');
    expect(html).toContain('Better now');
  });

  it('asks about a fever reading with no medicine written down near it, with the medicine given last', () => {
    state.doc = { ...state.doc, symptomLog: [{ ...check, id: 's0', at: at('2026-11-30', '04:00').toISOString(), celsius: 38.9 }, check] };
    const html = renderToStaticMarkup(
      <IllnessTab t={t} userName="Dad" members={members} memberId="all" health={[fever]} growth={growth} onHealthChanged={() => {}} onOpenIllness={() => {}} />,
    );
    expect(html).toContain('38.9 °C at 4:00 AM: was medicine given?');
    expect(html).toContain('Yes: Paracetamol 6 mL');
    expect(html).toContain('No medicine');
  });

  it('keeps the history: every illness searchable, how often they come, and which illness this is lately', () => {
    const flu: MedicalRecord = {
      id: 'flu',
      type: 'Illness',
      title: 'Flu A',
      memberId: 'vichea',
      date: '2026-11-02',
      endDate: '2026-11-07',
      status: 'Recovered',
    };
    const html = renderToStaticMarkup(
      <IllnessTab
        t={t}
        userName="Dad"
        members={members}
        memberId="all"
        health={[fever, flu]}
        growth={growth}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
      />,
    );
    expect(html).toContain('Illness history');
    expect(html).toContain('Illness 2 in the last 3 months. Before: Flu A (Nov 2)');
    expect(html).toContain('Flu A');
    expect(html).toContain('Nov 2 – Nov 7 · 6 days');
    expect(html).toContain('Illness, medicine, doctor, symptom…');
  });

  it('lists the medicines in the order that matters: OK to give before waiting, each with what it is waiting for', () => {
    const ibu = { ...home.drugs[0], id: 'ibu', name: 'Ibuprofen', strength: '100 mg/5 mL', dose: '5 mL', minGapHours: 6, maxPerDay: 3 };
    state.doc = { ...state.doc, medCourse: [{ ...home, drugs: [...home.drugs, ibu] }] };
    const html = renderToStaticMarkup(
      <IllnessTab t={t} userName="Dad" members={members} memberId="all" health={[fever]} growth={growth} onHealthChanged={() => {}} onOpenIllness={() => {}} />,
    );
    expect(html).toContain('OK to give');
    expect(html).toContain('Wait until 11:00 AM');
    expect(html.indexOf('Ibuprofen')).toBeLessThan(html.indexOf('Paracetamol'));
  });

  it('in Khmer, says in full words a medicine is not to be given yet, in amber', () => {
    const html = renderToStaticMarkup(
      <IllnessTab
        t={(k) => translate('km', k)}
        userName="Dad"
        members={members}
        memberId="all"
        health={[fever]}
        growth={growth}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
      />,
    );
    expect(html).toContain('លឿនពេក');
    expect(html).toContain('⚠️ រង់ចាំដល់');
    expect(html).toContain('bg-amber-50');
    expect(html).not.toContain('ឲ្យ…');
  });

  it('on Home: the illness going on with its medicines and Give, but no history; nothing when no one is sick', () => {
    const home = renderToStaticMarkup(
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
      />,
    );
    expect(home).toContain('Paracetamol');
    expect(home).toContain('Not before 11:00 AM');
    expect(home).not.toContain('Illness history');
    const well = renderToStaticMarkup(
      <IllnessTab
        home
        t={t}
        userName="Dad"
        members={members}
        memberId="all"
        health={[{ ...fever, status: 'Recovered', endDate: '2026-11-30' }]}
        growth={growth}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
      />,
    );
    expect(well).toBe('');
  });

  it('says no one is sick when no illness is going on, and lists the past ones', () => {
    const html = renderToStaticMarkup(
      <IllnessTab
        t={t}
        userName="Dad"
        members={members}
        memberId="vichea"
        health={[{ ...fever, status: 'Recovered', endDate: '2026-11-30' }]}
        growth={growth}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
      />,
    );
    expect(html).toContain('No one is sick');
    expect(html).toContain('Illness history');
  });

  it('speaks Khmer', () => {
    const html = renderToStaticMarkup(
      <IllnessTab
        t={(k) => translate('km', k)}
        userName="Dad"
        members={members}
        memberId="all"
        health={[fever]}
        growth={growth}
        onHealthChanged={() => {}}
        onOpenIllness={() => {}}
      />,
    );
    expect(html).toContain('ថ្ងៃទី 2');
    expect(html).toContain('ធូរស្បើយហើយ');
  });
});
