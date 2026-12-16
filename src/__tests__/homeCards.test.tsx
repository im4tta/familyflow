// @vitest-environment jsdom
import type { GlucoseLog } from '@shared/glucose';
import { instantAt } from '@shared/medicine';
import { translate } from '@shared/translate';
import { type Caregiver, Category } from '@shared/types';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ doc: {} as { glucoseLog?: unknown[] } }));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc }),
  useRecordActions: () => ({ save: () => {}, remove: () => {} }),
}));

import { GlucoseCard } from '../components/home/GlucoseCard';
import { DEFAULT_LAYOUT, HOME_CARDS, loadLayout } from '../components/home/homeLayout';
import { TodayStrip } from '../components/home/TodayStrip';

const t = (k: string) => translate('en', k);
const members = [
  { id: 'dad', name: 'Kosal (Dad)', role: 'Parent' },
  { id: 'mom', name: 'Chanthy (Mom)', role: 'Parent' },
] as unknown as Caregiver[];
const reading = (id: string, memberId: string, day: string, time: string, mgdl: number, slot: GlucoseLog['slot']): GlucoseLog => ({
  id,
  memberId,
  at: instantAt(day, time).toISOString(),
  day,
  mgdl,
  slot,
});
const mount = (node: React.ReactNode) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(node));
  return host;
};

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(instantAt('2026-12-07', '08:00'));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('Home: blood sugar card', () => {
  it("shows each person's latest reading, coloured by level, and opens the glucose tab", () => {
    state.doc = {
      glucoseLog: [
        reading('1', 'dad', '2026-12-07', '06:45', 99, 'fasting'),
        reading('2', 'mom', '2026-12-06', '06:50', 103, 'fasting'),
        reading('3', 'mom', '2026-12-07', '06:55', 150, 'afterBreakfast'),
      ],
    };
    const go = vi.fn();
    const host = mount(<GlucoseCard caregivers={members} t={t} onNavigate={go} />);
    expect(host.textContent).toContain('Kosal');
    expect(host.textContent).toContain('99');
    expect(host.textContent).toContain('Normal');
    expect(host.textContent).toContain('150'); // Mom's newest, not her 103 of yesterday
    expect(host.textContent).not.toContain('103');
    expect(host.textContent).toContain('A little high');
    act(() => (host.querySelector('[data-cover]') as HTMLButtonElement).click());
    expect(go).toHaveBeenCalledWith(Category.Health, 'glucose');
  });

  it('shows nothing when no one measured in the last three days', () => {
    state.doc = { glucoseLog: [reading('1', 'dad', '2026-12-01', '06:45', 99, 'fasting')] };
    expect(mount(<GlucoseCard caregivers={members} t={t} onNavigate={() => {}} />).textContent).toBe('');
    state.doc = {};
    expect(mount(<GlucoseCard caregivers={members} t={t} onNavigate={() => {}} />).textContent).toBe('');
  });
});

describe('Home: today block', () => {
  it('says nothing is left today, then what is next, in one block that opens the calendar', () => {
    const cal = vi.fn();
    const host = mount(<TodayStrip t={t} items={[]} nextUp="Next: NSSF · 10 Dec" onOpenCalendar={cal} />);
    expect(host.textContent).toContain(t('todayNothing'));
    expect(host.textContent).toContain('Next: NSSF · 10 Dec');
    act(() => ([...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t('openCalendar'))) as HTMLButtonElement).click());
    expect(cal).toHaveBeenCalledTimes(1);
  });

  it('shows overdue work as its own amber row only when there is some', () => {
    const none = mount(<TodayStrip t={t} items={[]} onOpenCalendar={() => {}} />);
    expect(none.textContent).not.toContain('overdue');
    const some = mount(<TodayStrip t={t} items={[]} overdue="2 overdue" onOpenCalendar={() => {}} />);
    expect(some.textContent).toContain('2 overdue');
  });
});

describe('Home: card layout', () => {
  it('has the blood sugar card right after the medicine plan', () => {
    expect(DEFAULT_LAYOUT.order.slice(0, 2)).toEqual(['medicine', 'glucose']);
  });

  it('puts a card added since into a saved layout after the one before it, not at the bottom', () => {
    const saved = HOME_CARDS.filter((c) => c !== 'glucose');
    localStorage.setItem('ff-home-layout:dad', JSON.stringify({ order: ['chores', ...saved.filter((c) => c !== 'chores')], more: [] }));
    const order = loadLayout('dad').order;
    expect(order[order.indexOf('medicine') + 1]).toBe('glucose');
    expect(order).toHaveLength(HOME_CARDS.length);
    expect(order[0]).toBe('chores');
  });

  it('keeps a saved layout that already has every card as it is', () => {
    const order = [...HOME_CARDS].reverse();
    localStorage.setItem('ff-home-layout:mom', JSON.stringify({ order, more: ['loans'] }));
    expect(loadLayout('mom')).toEqual({ order, more: ['loans'] });
  });
});
