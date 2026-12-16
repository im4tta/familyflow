import { type DoseLog, dayOf, instantAt, type MedCourse } from '@shared/medicine';
import { parsePrescriptionText } from '@shared/medicineParse';
import { translate } from '@shared/translate';
import type { Caregiver, MedicalRecord } from '@shared/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  doc: {} as { medCourse?: unknown[]; doseLog?: unknown[] },
  now: 0,
  info: { ai: true, timed: false },
}));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isPending: false, isError: false, refetch: () => {} }),
  useRecordActions: () => ({ save: () => {}, remove: () => {} }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => state.now }));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: state.info }),
}));

import { IllnessMedicine } from '../components/medicine/IllnessMedicine';
import { MedicineCard } from '../components/medicine/MedicineCard';
import { MedicineView } from '../components/views/Medicine';

const SUMMARY = JSON.stringify({
  patient: { name: 'Sok Vichea', prescription_date: '2026-11-02' },
  medications: [
    { name: 'FLUVIR (Oseltamivir)', dose: '1.0 mL', frequency: 'Twice daily (every 12 hours)', total_days: 5, type: 'Scheduled' },
    { name: 'PEDIARIUS (Desloratadine)', dose: '2.0 mL (1.0 mg)', frequency: 'Once daily (Evening)', total_days: 5, type: 'Scheduled' },
    {
      name: 'PEDIAPROFEN (Ibuprofen)',
      dose: '2.5 mL',
      frequency: 'Every 6 to 8 hours as needed (Max 3 doses/day)',
      total_days: 3,
      min_interval_same_drug: '6 hours',
      type: 'As-needed',
    },
    {
      name: 'PEDIACETAMOL (Paracetamol)',
      dose: 'As directed',
      frequency: 'Every 4 to 6 hours as needed',
      total_days: 3,
      min_interval_same_drug: '4 hours',
      type: 'As-needed',
    },
  ],
});
const RULES = '\nBetween alternating Pediaprofen and Pediacetamol: Minimum 3 hours apart.\n';
const draft = parsePrescriptionText(`${SUMMARY}${RULES}`, '2026-11-02');
if (!draft) throw new Error('the summary should parse');

const course: MedCourse = {
  id: 'c1',
  memberId: 'vichea',
  patientName: 'Sok Vichea',
  diagnosis: 'Influenza A',
  prescribedOn: '2026-11-02',
  startOn: '2026-11-02',
  drugs: draft.drugs,
  gaps: draft.gaps,
  illnessId: 'flu-a',
};
const at = (day: string, time: string) => instantAt(day, time);
const dose = (n: number, drug: string, when: Date): DoseLog => ({
  id: `l${n}`,
  memberId: 'vichea',
  courseId: 'c1',
  drugId: drug,
  givenAt: when.toISOString(),
  day: dayOf(when),
});
const logs = [
  dose(1, 'fluvir', at('2026-11-02', '15:00')),
  dose(2, 'pediaprofen', at('2026-11-02', '17:00')),
  dose(3, 'pediacetamol', at('2026-11-02', '21:00')),
];
const members = [
  { id: 'vichea', name: 'Sok Vichea (Baby)', role: 'Child' },
  { id: 'mom', name: 'Mom', role: 'Mother' },
] as Caregiver[];
const flu: MedicalRecord = { id: 'flu-a', type: 'Illness', title: 'Flu A', memberId: 'vichea', date: '2026-11-02', status: 'Active' };

const render = (lang = 'en', memberId = 'all', health: MedicalRecord[] = [flu]) =>
  renderToStaticMarkup(
    <MedicineView
      t={(k) => translate(lang, k)}
      userName="Dad"
      members={members}
      memberId={memberId}
      health={health}
      onHealthChanged={() => {}}
      onOpenIllness={() => {}}
    />,
  );

/** Everything logged on 2 November (the pasted log) and the night dose after it. */
const history = [
  dose(10, 'pediacetamol', at('2026-11-02', '12:40')),
  dose(11, 'fluvir', at('2026-11-02', '15:00')),
  dose(12, 'pediaprofen', at('2026-11-02', '17:00')),
  dose(13, 'pediarius', at('2026-11-02', '17:00')),
  dose(14, 'pediacetamol', at('2026-11-02', '21:00')),
  { ...dose(15, 'pediaprofen', at('2026-11-03', '02:00')), dose: '2.5 mL', by: 'Dad' },
];

describe('the medicine screen', () => {
  beforeEach(() => {
    state.doc = {};
    state.now = at('2026-11-03', '00:55').getTime();
    state.info = { ai: true, timed: false };
  });

  it('says there is no plan yet, and how to start', () => {
    const html = render();
    expect(html).toContain('No medicine plan yet');
    expect(html).toContain('Add a prescription');
  });

  it('shows each medicine with where it stands and a way to give it', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    const html = render();
    expect(html).toContain('Sok Vichea');
    expect(html).toContain('Influenza A · Day 2');
    expect(html).toContain('1 of 10 doses given');
    expect(html).toContain('Next: 7:30 AM');
    expect(html).toContain('Fluvir');
    expect(html).toContain('(Oseltamivir)');
    // 5 PM ibuprofen: 6 hours on is long past; the paracetamol at 9 PM and the 3-hour rule is 12 AM: it may be given now
    expect(html).toContain('OK to give now');
    // paracetamol 9 PM + 4 hours
    expect(html).toContain('Not before 1:00 AM');
    expect(html).toContain('Last given Nov 2, 9:00 PM');
    expect(html.match(/>Give</g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('lists today’s planned doses in order', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    const html = render();
    expect(html).toContain('7:30 AM · Fluvir');
    expect(html).toContain('7:30 PM · Fluvir');
    expect(html.indexOf('7:30 AM · Fluvir')).toBeLessThan(html.indexOf('7:30 PM · Fluvir'));
    expect(html).toContain('Planned');
  });

  it('says reminders need the timer while none is calling the job, and not once one is', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    expect(render()).toContain('need the 10-minute timer');
    state.info = { ai: true, timed: true };
    expect(render()).not.toContain('need the 10-minute timer');
    expect(render()).toContain('This is not medical advice');
  });

  it('offers to close a current course because the person has recovered, in both languages, and not on a finished one', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    expect(render()).toContain('Recovered: close this medicine');
    expect(render('km')).toContain(translate('km', 'medRecoveredClose'));
    state.doc = { medCourse: [{ ...course, stopped: true }], doseLog: logs };
    expect(render()).not.toContain('Recovered: close this medicine');
  });

  it('moves a stopped course under Finished courses', () => {
    state.doc = { medCourse: [{ ...course, stopped: true }], doseLog: logs };
    const html = render();
    expect(html).toContain('Finished courses');
    expect(html).not.toContain('Day 2');
  });

  it('shows every dose given on yesterday, 2 November, in order, under its own day', () => {
    state.doc = { medCourse: [course], doseLog: history };
    const html = render();
    expect(html).toContain('Dose history');
    expect(html).toContain('Yesterday');
    expect(html).toContain('5 doses');
    const times = ['12:40 PM · Pediacetamol', '3:00 PM · Fluvir', '5:00 PM · Pediaprofen', '5:00 PM · Pediarius', '9:00 PM · Pediacetamol'];
    for (const row of times) expect(html).toContain(row);
    expect(times.map((row) => html.indexOf(row))).toEqual([...times.map((row) => html.indexOf(row))].sort((a, b) => a - b));
  });

  it('says when a dose was given sooner than the plan allows, and only on that dose', () => {
    state.doc = { medCourse: [course], doseLog: history };
    expect(render()).not.toContain('Given sooner than the plan allows.');
    // a second Fluvir two hours after the 3 PM one
    state.doc = { medCourse: [course], doseLog: [...history, dose(40, 'fluvir', at('2026-11-02', '17:30'))] };
    const html = render();
    expect(html.match(/Given sooner than the plan allows\./g)).toHaveLength(1);
    expect(html).toContain('Fluvir was given at 3:00 PM.');
    expect(render('km')).toContain('បានឲ្យឆាប់ជាងផែនការអនុញ្ញាត។');
  });

  it('keeps a dose after midnight on the next day, with its amount and who gave it', () => {
    state.doc = { medCourse: [course], doseLog: history };
    const html = render();
    expect(html).toContain('2:00 AM · Pediaprofen');
    expect(render('en', 'vichea')).toContain('2.5 mL · by Dad');
    // the history lists Today (the 2 AM dose) before Yesterday
    expect(html.indexOf('>Today<', html.indexOf('Dose history'))).toBeLessThan(html.indexOf('>Yesterday<'));
  });

  it('says who each dose was for only when more than one person has doses, and not when one person is shown', () => {
    state.doc = { medCourse: [course], doseLog: history };
    // one person: their name on every row would say nothing
    expect(render('en', 'all')).not.toContain('2.5 mL · Sok Vichea');
    expect(render('en', 'vichea')).not.toContain('2.5 mL · Sok Vichea');
    const moms: MedCourse = { ...course, id: 'c2', memberId: 'mom', patientName: 'Mom' };
    const momsDose: DoseLog = { ...dose(20, 'pediaprofen', at('2026-11-02', '10:00')), id: 'm1', memberId: 'mom', courseId: 'c2', dose: '5 mL' };
    state.doc = { medCourse: [course, moms], doseLog: [...history, momsDose] };
    const all = render('en', 'all');
    expect(all).toContain('2.5 mL · Sok Vichea');
    expect(all).toContain('5 mL · Mom');
    expect(render('en', 'vichea')).not.toContain('5 mL · Mom');
  });

  it('is linked to its illness in Health, and says so', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    expect(render()).toContain('Illness: Flu A');
    expect(render('en', 'all', [])).not.toContain('Illness: Flu A');
    state.doc = { medCourse: [{ ...course, illnessId: null }], doseLog: logs };
    expect(render()).not.toContain('Illness: Flu A');
  });

  it('shows only the person chosen in Health, and says when they have no plan', () => {
    state.doc = { medCourse: [course], doseLog: history };
    expect(render('en', 'vichea')).toContain('Fluvir');
    const html = render('en', 'mom');
    expect(html).toContain('No medicine plan for Mom.');
    expect(html).not.toContain('Fluvir');
    expect(html).not.toContain('Dose history');
  });

  it('is in Khmer', () => {
    state.doc = { medCourse: [course], doseLog: logs };
    const html = render('km');
    expect(html).toContain('ថ្នាំ');
    expect(html).toContain('បានឲ្យ 1 ក្នុងចំណោម 10 លើក');
    expect(html).toContain('7:30 ព្រឹក');
  });
});

describe('the medicine on an illness in Health', () => {
  const view = (illness: MedicalRecord, courses: MedCourse[] = [course], lang = 'en') =>
    renderToStaticMarkup(
      <IllnessMedicine
        t={(k) => translate(lang, k)}
        illness={illness}
        courses={courses}
        logs={history}
        now={new Date(state.now)}
        onOpenPlan={() => {}}
        onOpenDose={() => {}}
      />,
    );
  beforeEach(() => {
    state.now = at('2026-11-03', '07:55').getTime();
  });

  it('shows the medicines of the linked plan and every dose given for the illness', () => {
    const html = view(flu);
    expect(html).toContain('Medicine for this illness');
    expect(html).toContain('Fluvir');
    expect(html).toContain('Pediaprofen');
    expect(html).toContain('Open the medicine plan');
    expect(html).toContain('Dose history');
    expect(html).toContain('5 doses');
    expect(html).toContain('9:00 PM · Pediacetamol');
  });

  it('offers to link a plan written at the time of the illness, and shows no doses until it is linked', () => {
    const html = view(flu, [{ ...course, illnessId: null }]);
    expect(html).toContain('Is this medicine plan for this illness?');
    expect(html).toContain('>Link<');
    expect(html).not.toContain('Dose history');
  });

  it('shows nothing for an illness with no medicine plan, or for another person’s plan', () => {
    expect(view({ ...flu, id: 'other' }, [{ ...course, illnessId: null, memberId: 'mom' }])).toBe('');
    expect(view({ ...flu, id: 'cold', date: '2026-09-01' }, [{ ...course, illnessId: null }])).toBe('');
  });

  it('is in Khmer', () => {
    expect(view(flu, [course], 'km')).toContain('ថ្នាំសម្រាប់ជំងឺនេះ');
  });
});

describe('the medicine card on Home', () => {
  const card = (lang = 'en') => renderToStaticMarkup(<MedicineCard members={members} t={(k) => translate(lang, k)} onOpen={() => {}} />);
  beforeEach(() => {
    state.doc = { medCourse: [course], doseLog: logs };
    state.now = at('2026-11-03', '00:55').getTime();
  });

  it('shows who and the next dose', () => {
    const html = card();
    expect(html).toContain('Medicine');
    expect(html).toContain('Sok Vichea · Fluvir: Next: 7:30 AM');
  });

  it('says a dose is due now, in red', () => {
    state.now = at('2026-11-03', '07:40').getTime();
    const html = card();
    expect(html).toContain('Sok Vichea · Fluvir: Due now');
    expect(html).toContain('text-red-600');
  });

  it('is in Khmer, and is not there at all when no course is current', () => {
    expect(card('km')).toContain('Fluvir: បន្ទាប់៖ 7:30 ព្រឹក');
    state.doc = { medCourse: [{ ...course, stopped: true }], doseLog: logs };
    expect(card()).toBe('');
  });
});
