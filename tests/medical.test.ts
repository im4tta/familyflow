import { describe, expect, it } from 'vitest';
import { addressLines, ageText, cardCalls, cardLines, cardText } from '../shared/medical';

const TODAY = '2026-10-17';
const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };
const home = { label: 'Home', km: { ...blank, houseNo: '12', street: '315' }, en: { ...blank, houseNo: '12', street: '315' }, lat: 11.5564, lng: 104.9282 };

describe('the medical card', () => {
  const base = {
    person: { name: 'Vichea', role: 'Child', dateOfBirth: '2024-03-02', bloodType: 'O+', allergies: 'Penicillin', doctorName: 'Dr. Sok' },
    card: { conditions: 'Asthma', medications: 'Ventolin when wheezing', note: 'Afraid of needles' },
    contacts: [
      { name: 'Dr. Sok Pisey', kind: 'doctor' as const, phone: '012 999 888' },
      { name: 'Neighbour Heng', kind: 'neighbour' as const, phone: '015 111 222' },
    ],
    family: [
      { name: 'Dad', phone: '012 345 678' },
      { name: 'Mom', phone: '011 222 333' },
      { name: 'Vichea', phone: '099 000 000' },
      { name: 'Grandma', phone: '010 555 666' },
      { name: 'Auntie', phone: '010 777 888' },
    ],
    home,
    today: TODAY,
    lang: 'en' as const,
  };

  it('puts what matters in an emergency on one card: who, how old, blood, allergies, conditions, medicines, doctor, whom to call, where', () => {
    const lines = cardLines(base);
    expect(lines.map((l) => l.key)).toEqual(['name', 'age', 'blood', 'allergies', 'conditions', 'medications', 'doctor', 'call', 'address', 'note']);
    const by = Object.fromEntries(lines.map((l) => [l.key, l.value]));
    expect(by.name).toBe('Vichea');
    expect(by.age).toBe('2 years 7 months');
    expect(by.blood).toBe('O+');
    expect(by.allergies).toBe('Penicillin');
    expect(by.doctor).toBe('Dr. Sok · +855 12 999 888');
    // The person's own number is not offered as someone to call, and no more than three are.
    expect(by.call).toBe('Dad +855 12 345 678 · Mom +855 11 222 333 · Grandma +855 10 555 666');
    expect(by.address).toContain('https://www.google.com/maps');
    expect(by.address).toContain('12');
  });

  it('always shows blood type and allergies, and marks them when they are not recorded', () => {
    const lines = cardLines({ ...base, person: { name: 'Vichea' }, card: null, home: null, family: [], contacts: [] });
    expect(lines.map((l) => l.key)).toEqual(['name', 'blood', 'allergies']);
    expect(lines.filter((l) => l.missing).map((l) => l.key)).toEqual(['blood', 'allergies']);
    expect(lines[1].value).toBe('not recorded');
  });

  it('names the first doctor in the contacts when the profile names none, and keeps a doctor that has no number on file', () => {
    const noName = cardLines({ ...base, person: { ...base.person, doctorName: '' } });
    expect(noName.find((l) => l.key === 'doctor')?.value).toBe('Dr. Sok Pisey · +855 12 999 888');
    const unknown = cardLines({ ...base, person: { ...base.person, doctorName: 'Dr. Who' } });
    expect(unknown.find((l) => l.key === 'doctor')?.value).toBe('Dr. Who');
  });

  it('is written in Khmer for a Khmer reader, and as a message with a title and one line per fact', () => {
    const km = cardText({ ...base, lang: 'km' });
    expect(km.split('\n')[0]).toBe('🩺 កាតសុខភាព');
    expect(km).toContain('ក្រុមឈាម: O+');
    const en = cardText(base);
    expect(en.split('\n')[0]).toBe('🩺 Medical card');
    expect(en).toContain('Blood type: O+');
    expect(en).toContain('Medicines: Ventolin when wheezing');
  });

  it('gives a small child’s age in months, a bare name, the address once, and how they are now', () => {
    expect(ageText('2025-05-20', '2026-12-02', 'en')).toBe('18 months');
    expect(ageText('2025-05-20', '2026-12-02', 'km')).toBe('18 ខែ');
    expect(ageText('2024-11-02', '2026-12-02', 'en')).toBe('2 years 1 month');
    const lines = cardLines({
      ...base,
      person: { ...base.person, name: 'Vichea (Son)' },
      family: [{ name: 'Vichea', phone: '099 000 000' }, ...base.family.slice(0, 2)],
      now: { weightKg: 13, weighedOn: 'Nov 20', illness: 'Acute bronchitis', medicines: ['Salbutamol 2.5 mL', 'Paracetamol 6 mL'] },
    });
    const by = Object.fromEntries(lines.map((l) => [l.key, l.value]));
    expect(by.name).toBe('Vichea');
    expect(by.weight).toBe('13 kg (Nov 20)');
    expect(by.illness).toBe('Acute bronchitis');
    expect(by.current).toBe('Salbutamol 2.5 mL, Paracetamol 6 mL');
    expect(by.call).toBe('Dad +855 12 345 678 · Mom +855 11 222 333');
    // An address written only in Khmer is shown once, not once more as the "English" line.
    expect(addressLines(home)).toHaveLength(2);
    expect(addressLines({ ...home, en: blank })).toEqual(['ផ្ទះលេខ 12, ផ្លូវលេខ 315']);
    expect(by.address.split('\n')).toHaveLength(3);
    expect(cardCalls({ ...base, person: { ...base.person, name: 'Vichea (Son)' } })).toEqual({
      doctor: { name: 'Dr. Sok', phone: '+855 12 999 888' },
      emergency: null,
      family: [
        { name: 'Dad', phone: '+855 12 345 678' },
        { name: 'Mom', phone: '+855 11 222 333' },
        { name: 'Grandma', phone: '+855 10 555 666' },
      ],
    });
  });

  it('for a grown-up also gives height, the last blood pressure, operations and the emergency contact', () => {
    const input = {
      ...base,
      person: { name: 'Kosal (Dad)', role: 'Parent', dateOfBirth: '1985-06-01', bloodType: 'B+', allergies: 'None', doctorName: 'Dr. Sok' },
      card: {
        conditions: 'High blood pressure',
        heightCm: 168,
        surgeries: 'Appendix removed, 2015',
        emergencyName: 'Sister',
        emergencyPhone: '012 444 555',
      },
      now: { weightKg: 72.5, weighedOn: 'Dec 14', bp: '124/80 mmHg (Dec 15)' },
    };
    const lines = cardLines(input);
    expect(lines.map((l) => l.key)).toEqual([
      'name',
      'age',
      'weight',
      'height',
      'bp',
      'blood',
      'allergies',
      'conditions',
      'surgeries',
      'doctor',
      'emergency',
      'call',
      'address',
    ]);
    const by = Object.fromEntries(lines.map((l) => [l.key, l.value]));
    expect(by.height).toBe('168 cm');
    expect(by.bp).toBe('124/80 mmHg (Dec 15)');
    expect(by.emergency).toBe('Sister · +855 12 444 555');
    expect(cardText({ ...input, lang: 'km' })).toContain('អ្នកទំនាក់ទំនងពេលអាសន្ន: Sister · +855 12 444 555');
    expect(cardCalls(input).emergency).toEqual({ name: 'Sister', phone: '+855 12 444 555' });
  });
});
