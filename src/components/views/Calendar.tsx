import { datesOf } from '@shared/activities';
import { childName } from '@shared/children';
import { addDays, parseISODate, todayISO, toISODate } from '@shared/dates';
import { assignmentState } from '@shared/education';
import { type FamilyEvent, nextOccurrence, occurrencesIn } from '@shared/events';
import { type Occurrence, occurrencesInMonth } from '@shared/familyDates';
import { frequencyLabel } from '@shared/frequency';
import { dueBetween } from '@shared/loans';
import type { Caregiver, KhmerDate, MedicalRecord, TranslateFn, Trip } from '@shared/types';
import { readableTitle } from '@shared/vaccines';
import {
  Activity as ActivityIcon,
  Cake,
  CalendarClock,
  Calendar as CalendarIcon,
  Download,
  FileText,
  Gem,
  GraduationCap,
  Heart,
  Landmark,
  Map as MapIcon,
  Moon,
  Plane,
  Plus,
  Target,
  Thermometer,
} from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { birthdaysOf, useFamilyDates } from '../../hooks/useFamilyDates';
import { useLoans } from '../../hooks/useLoans';
import { useRecords } from '../../hooks/useRecords';
import { generateCalendarICS, type IcsEvent } from '../../services/exportService';
import { getKhmerLunarDate } from '../../services/khmerCalendar';
import { blankEvent, EventSheet } from '../calendar/EventSheet';
import { shortDate } from '../education/shared';
import { MonthCalendar } from '../MonthCalendar';
import { AddButton, Badge, Button, Card, EmptyState, IconButton, IconTile, List, ListRow, Modal, PageHero, Section, uiLocale } from '../UI';

interface Props {
  trips: Trip[];
  healthRecords: MedicalRecord[];
  caregivers: Caregiver[];
  isDark: boolean;
  t: TranslateFn;
  onQuickAdd: (type: 'Trip' | 'Health', data?: any) => void;
}

interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  type: 'Trip' | 'Health' | 'Illness' | 'Date' | 'School' | 'Homework' | 'Activity' | 'Loan' | 'Document' | 'Goal' | 'Event';
  color: string;
  data: Trip | MedicalRecord | Occurrence | FamilyEvent | { subtitle: string };
}

/** The calendar's dot colours: one per part of family life (UI.tsx AREA_TONE has the matching pastel cards). */
const AREA_DOT = { family: '#7C3AED', health: '#E11D48', money: '#059669', home: '#0284C7' } as const;
const AREA_LABEL: Record<keyof typeof AREA_DOT, string> = {
  family: 'exploreGroupFamily',
  health: 'exploreGroupHealth',
  money: 'exploreGroupMoney',
  home: 'exploreGroupHome',
};

export const CalendarView: React.FC<Props> = ({ trips, healthRecords, caregivers, t, onQuickAdd }) => {
  const { data: familyDates } = useFamilyDates();
  // What the children have on: school events, homework due dates and activities (every child; the title says whose).
  const { data: family } = useRecords(['schoolEvent', 'assignment', 'activity', 'document', 'goal', 'familyEvent']);
  const { data: loanDoc } = useLoans();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [eventSheet, setEventSheet] = useState<{ event: FamilyEvent; isNew: boolean } | null>(null);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-indexed

  // Navigation
  const _prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const _nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const _jumpToToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setSelectedDate(toISODate(now));
  };

  // Calendar Logic
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 = Sunday

  // Process Events
  const eventsMap = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};

    // Add Health Records
    healthRecords.forEach((r) => {
      if (r.type === 'Illness') {
        // Handle Illness Spanning
        const start = new Date(r.date);
        // If active (no endDate), show for today/ongoing, otherwise use endDate
        const end = r.endDate ? new Date(r.endDate) : new Date(r.date);

        const current = new Date(start);

        // Safety break for loop
        const maxDays = 30;
        let daysCount = 0;

        while (current <= end && daysCount < maxDays) {
          const dateStr = toISODate(current);
          if (!map[dateStr]) map[dateStr] = [];

          // Unique ID for daily instances
          const instanceId = `ill-${r.id}-${dateStr}`;

          if (!map[dateStr].find((e) => e.id === instanceId)) {
            map[dateStr].push({
              id: instanceId,
              title: readableTitle(r.title, t),
              date: dateStr,
              type: 'Illness',
              color: 'bg-rust-500',
              data: r,
            });
          }
          current.setDate(current.getDate() + 1);
          daysCount++;
        }
      } else {
        // Standard Appointment (Single Day)
        if (!map[r.date]) map[r.date] = [];
        map[r.date].push({
          id: `h-${r.id}`,
          title: readableTitle(r.title, t),
          date: r.date,
          type: 'Health',
          color: 'bg-rose-500',
          data: r,
        });
      }
    });

    // Add Trips (handle multi-day)
    trips.forEach((trip) => {
      if (trip.status === 'Idea') return; // Skip ideas

      const current = parseISODate(trip.startDate);
      const end = parseISODate(trip.endDate || trip.startDate);

      // Loop through each day of the trip
      while (current <= end) {
        const dateStr = toISODate(current);
        if (!map[dateStr]) map[dateStr] = [];

        const instanceId = `t-${trip.id}-${dateStr}`; // Unique ID

        // Avoid duplicates
        if (!map[dateStr].find((e) => e.id.startsWith(`t-${trip.id}`))) {
          map[dateStr].push({
            id: instanceId,
            title: trip.title,
            date: dateStr,
            type: 'Trip',
            color: 'bg-indigo-500',
            data: trip,
          });
        }

        current.setDate(current.getDate() + 1);
      }
    });

    // Birthdays and saved dates of the month on show
    for (const o of occurrencesInMonth(year, month + 1, birthdaysOf(caregivers), familyDates?.dates ?? [])) {
      if (!map[o.date]) map[o.date] = [];
      map[o.date].push({ id: `d-${o.id}-${o.date}`, title: o.title, date: o.date, type: 'Date', color: 'bg-pink-500', data: o });
    }

    // School and activities
    const who = (id: string) => childName(caregivers.find((c) => c.id === id) ?? { name: '' });
    const put = (e: CalendarEvent) => {
      if (!map[e.date]) map[e.date] = [];
      map[e.date].push(e);
    };
    const first = toISODate(new Date(year, month, 1));
    const last = toISODate(new Date(year, month + 1, 0));
    for (const ev of family?.schoolEvent ?? []) {
      // an event can last several days (a school holiday); each day of this month shows it
      for (let d = ev.date, n = 0; d <= (ev.endDate ?? ev.date) && n < 62; d = addDays(d, 1), n++)
        if (d >= first && d <= last)
          put({
            id: `se-${ev.id}-${d}`,
            title: ev.title,
            date: d,
            type: 'School',
            color: 'bg-teal-500',
            data: { subtitle: [who(ev.childId), ev.time].filter(Boolean).join(' · ') },
          });
    }
    const today = todayISO();
    for (const a of family?.assignment ?? []) {
      if (a.dueDate < first || a.dueDate > last || ['completed', 'submitted'].includes(assignmentState(a, today))) continue;
      put({ id: `hw-${a.id}`, title: a.title, date: a.dueDate, type: 'Homework', color: 'bg-orange-500', data: { subtitle: who(a.childId) } });
    }
    for (const act of family?.activity ?? []) {
      for (const d of datesOf(act, first, last))
        put({ id: `ac-${act.id}-${d}`, title: act.title, date: d, type: 'Activity', color: 'bg-sky-500', data: { subtitle: who(act.childId) } });
    }
    // The family's own events (one day or several)
    for (const ev of family?.familyEvent ?? []) {
      for (const occ of occurrencesIn(ev, first, last))
        for (let d = occ.date, n = 0; d <= occ.endDate && n < 62; d = addDays(d, 1), n++)
          if (d >= first && d <= last) put({ id: `fe-${ev.id}-${d}`, title: ev.title, date: d, type: 'Event', color: 'bg-purple-600', data: ev });
    }
    for (const doc of family?.document ?? []) {
      if (doc.expiry && doc.expiry >= first && doc.expiry <= last)
        put({ id: `dc-${doc.id}`, title: doc.title, date: doc.expiry, type: 'Document', color: 'bg-slate-500', data: { subtitle: t('docExpires') } });
    }
    for (const g of family?.goal ?? []) {
      if (g.status === 'active' && g.targetDate && g.targetDate >= first && g.targetDate <= last)
        put({ id: `gl-${g.id}`, title: g.title, date: g.targetDate, type: 'Goal', color: 'bg-green-600', data: { subtitle: t('goalTargetDate') } });
    }
    // Loan instalments not yet paid (one per instalment, whatever loan it is)
    for (const loan of loanDoc?.loans ?? []) {
      for (const due of dueBetween(loan, loanDoc?.payments ?? [], first, last))
        put({
          id: `ln-${loan.id}-${due.n}`,
          title: loan.name,
          date: due.date,
          type: 'Loan',
          color: 'bg-amber-500',
          data: { subtitle: loan.currency === 'KHR' ? `${due.payment.toLocaleString(uiLocale())}៛` : `$${due.payment.toFixed(2)}` },
        });
    }
    return map;
  }, [trips, healthRecords, caregivers, familyDates, family, loanDoc, year, month, t]);

  const handleExportCalendar = () => {
    const today = todayISO();
    const events: IcsEvent[] = [
      // Past completed visits would only clutter the phone's calendar
      ...healthRecords
        .filter((h) => h.status !== 'Completed' || h.date >= today)
        .map((h) => ({
          id: `health_${h.id}`,
          title: `${t(h.type.toLowerCase() as any)}: ${readableTitle(h.title, t)}`,
          date: h.date,
          endDate: h.endDate,
          description: [h.doctorName, h.notes].filter(Boolean).join(' - '),
        })),
      ...trips
        .filter((tr) => tr.status !== 'Idea')
        .map((tr) => ({ id: `trip_${tr.id}`, title: `${t('trip')}: ${tr.title}`, date: tr.startDate, endDate: tr.endDate, description: tr.location })),
      // Birthdays and saved dates repeat every year and carry the family's reminder days along as alarms.
      ...birthdaysOf(caregivers).map((b) => ({
        id: `birthday_${b.memberId}`,
        title: `🎂 ${b.name.replace(/\s*\(.*\)$/, '')}`,
        date: b.dateOfBirth,
        yearly: true,
        alertDays: familyDates?.birthdayRemindDays,
      })),
      ...(family?.schoolEvent ?? []).map((e) => ({
        id: `school_${e.id}`,
        title: `${t('eduSchool')}: ${e.title}`,
        date: e.date,
        endDate: e.endDate ?? undefined,
        description: [childName(caregivers.find((c) => c.id === e.childId) ?? { name: '' }), e.notes].filter(Boolean).join(' - '),
      })),
      ...(family?.assignment ?? [])
        .filter((a) => !['completed', 'submitted'].includes(assignmentState(a, today)))
        .map((a) => ({ id: `homework_${a.id}`, title: `${t('eduHomework')}: ${a.title}`, date: a.dueDate })),
      ...(family?.familyEvent ?? [])
        .filter((e) => nextOccurrence(e, today))
        .map((e) => ({
          id: `event_${e.id}`,
          title: e.title,
          date: e.date,
          endDate: e.endDate || undefined,
          description: [e.time, e.place, e.note].filter(Boolean).join(' - '),
          alertDays: e.remindDays,
          repeat: e.repeat || undefined,
          repeatUntil: e.repeatUntil || undefined,
        })),
      ...(family?.document ?? [])
        .filter((d) => d.expiry && d.expiry >= today)
        .map((d) => ({ id: `document_${d.id}`, title: `${t('documents')}: ${d.title}`, date: d.expiry as string })),
      ...(family?.goal ?? [])
        .filter((g) => g.status === 'active' && g.targetDate && g.targetDate >= today)
        .map((g) => ({ id: `goal_${g.id}`, title: `${t('goals')}: ${g.title}`, date: g.targetDate as string })),
      ...(loanDoc?.loans ?? []).flatMap((loan) =>
        dueBetween(loan, loanDoc?.payments ?? [], today, addDays(today, 365)).map((due) => ({
          id: `loan_${loan.id}_${due.n}`,
          title: `${loan.name}: ${loan.currency === 'KHR' ? `${due.payment.toLocaleString('en-US')}៛` : `$${due.payment.toFixed(2)}`}`,
          date: due.date,
        })),
      ),
      ...(familyDates?.dates ?? []).map((d) => ({
        id: `date_${d.id}`,
        title: d.title,
        date: d.date,
        yearly: d.yearly,
        alertDays: d.remindDays,
        description: d.note,
      })),
    ];
    generateCalendarICS(events);
  };

  // Generate Calendar Grid
  const calendarDays = [];
  // Empty slots for previous month
  for (let i = 0; i < firstDayOfMonth; i++) {
    calendarDays.push(null);
  }
  // Days of current month
  for (let i = 1; i <= daysInMonth; i++) {
    calendarDays.push(i);
  }

  const selectedDateEvents = eventsMap[selectedDate] || [];

  // Calculate Khmer Date
  const khmerDate: KhmerDate | null = useMemo(() => {
    if (!selectedDate) return null;
    return getKhmerLunarDate(new Date(selectedDate));
  }, [selectedDate]);

  // A dot's colour is the part of family life the event belongs to, the same four groups (and colours) as Explore's cards,
  // so the legend is four entries instead of one per kind of event.
  const AREA_OF: Record<string, keyof typeof AREA_DOT> = {
    Date: 'family',
    Event: 'family',
    School: 'family',
    Homework: 'family',
    Activity: 'family',
    Health: 'health',
    Illness: 'health',
    Loan: 'money',
    Goal: 'money',
    Trip: 'home',
    Document: 'home',
  };
  const LEGEND = (Object.keys(AREA_DOT) as (keyof typeof AREA_DOT)[]).map((area) => ({ color: AREA_DOT[area], label: t(AREA_LABEL[area]) }));
  const dots = Object.fromEntries(Object.entries(eventsMap).map(([d, list]) => [d, list.map((e) => AREA_DOT[AREA_OF[e.type]] ?? '#94A3B8')]));

  return (
    <div className="space-y-5">
      <PageHero
        title={t('calendar')}
        action={
          <div className="flex items-center gap-1">
            <IconButton label={t('sync')} icon={<Download />} variant="tinted" size="sm" onClick={handleExportCalendar} />
            <AddButton text={t('add')} onClick={() => setShowAddMenu(true)} />
          </div>
        }
      />

      <Card>
        <MonthCalendar
          month={currentDate}
          onMonthChange={setCurrentDate}
          selected={selectedDate}
          onSelect={setSelectedDate}
          dots={dots}
          todayLabel={t('today')}
        />
      </Card>

      {/* What each dot colour means (colour alone is not enough to tell them apart). */}
      <ul className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1" aria-label={t('calendar')}>
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5 text-caption text-slate-600 dark:text-slate-300">
            <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>

      <Section title={new Date(`${selectedDate}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}>
        {khmerDate && (
          <p className="px-1 -mt-1 mb-2 text-footnote text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Moon size={14} className="text-gilt-500 shrink-0" /> {khmerDate.compactDate}
          </p>
        )}
        <List>
          {selectedDateEvents.length > 0 ? (
            selectedDateEvents.map((evt) => {
              if (evt.type === 'Date') {
                const o = evt.data as Occurrence;
                return (
                  <ListRow
                    key={evt.id}
                    leading={<IconTile icon={o.kind === 'birthday' ? <Cake /> : o.kind === 'wedding' ? <Gem /> : <Heart />} tone="pink" />}
                    title={o.title}
                    subtitle={
                      o.years
                        ? o.kind === 'birthday'
                          ? t('datesTurns').replace('{n}', String(o.years))
                          : t('datesYears').replace('{n}', String(o.years))
                        : undefined
                    }
                    trailing={<Badge color="purple">{t(o.kind === 'birthday' ? 'birthday' : 'familyDates')}</Badge>}
                  />
                );
              }
              if (evt.type === 'Event') {
                const e = evt.data as FamilyEvent;
                return (
                  <ListRow
                    key={evt.id}
                    leading={<IconTile icon={<CalendarClock />} tone="purple" />}
                    title={e.title}
                    subtitle={
                      [e.time, e.place, e.endDate ? `${shortDate(e.date)} – ${shortDate(e.endDate)}` : null, e.repeat ? frequencyLabel(e.repeat, t) : null]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                    trailing={<Badge color="purple">{t('calEvent')}</Badge>}
                    onClick={() => setEventSheet({ event: e, isNew: false })}
                  />
                );
              }
              if (
                evt.type === 'School' ||
                evt.type === 'Homework' ||
                evt.type === 'Activity' ||
                evt.type === 'Loan' ||
                evt.type === 'Document' ||
                evt.type === 'Goal'
              ) {
                const extra = evt.data as { subtitle: string };
                return (
                  <ListRow
                    key={evt.id}
                    leading={
                      <IconTile
                        icon={
                          evt.type === 'Activity' ? (
                            <ActivityIcon />
                          ) : evt.type === 'Loan' ? (
                            <Landmark />
                          ) : evt.type === 'Document' ? (
                            <FileText />
                          ) : evt.type === 'Goal' ? (
                            <Target />
                          ) : (
                            <GraduationCap />
                          )
                        }
                        tone={
                          evt.type === 'School'
                            ? 'teal'
                            : evt.type === 'Homework'
                              ? 'orange'
                              : evt.type === 'Loan'
                                ? 'amber'
                                : evt.type === 'Document'
                                  ? 'gray'
                                  : evt.type === 'Goal'
                                    ? 'green'
                                    : 'blue'
                        }
                      />
                    }
                    title={evt.title}
                    subtitle={extra.subtitle}
                    trailing={
                      <Badge
                        color={
                          evt.type === 'School'
                            ? 'green'
                            : evt.type === 'Homework'
                              ? 'orange'
                              : evt.type === 'Loan'
                                ? 'yellow'
                                : evt.type === 'Document'
                                  ? 'gray'
                                  : evt.type === 'Goal'
                                    ? 'green'
                                    : 'blue'
                        }
                      >
                        {t(
                          evt.type === 'School'
                            ? 'eduSchool'
                            : evt.type === 'Homework'
                              ? 'eduHomework'
                              : evt.type === 'Loan'
                                ? 'loans'
                                : evt.type === 'Document'
                                  ? 'documents'
                                  : evt.type === 'Goal'
                                    ? 'goals'
                                    : 'activities',
                        )}
                      </Badge>
                    }
                  />
                );
              }
              const isTrip = evt.type === 'Trip';
              const record = evt.data as MedicalRecord;
              return (
                <ListRow
                  key={evt.id}
                  leading={
                    <IconTile
                      icon={isTrip ? <MapIcon /> : evt.type === 'Illness' ? <Thermometer /> : <Heart />}
                      tone={isTrip ? 'indigo' : evt.type === 'Illness' ? 'amber' : 'red'}
                    />
                  }
                  title={evt.title}
                  subtitle={
                    isTrip
                      ? (evt.data as Trip).location
                      : [record.time, evt.type === 'Illness' && record.medicineName ? record.medicineName : undefined].filter(Boolean).join(' · ') ||
                        t(record.type.toLowerCase())
                  }
                  trailing={
                    <Badge color={isTrip ? 'blue' : evt.type === 'Illness' ? 'yellow' : 'red'}>
                      {t(isTrip ? 'trip' : evt.type === 'Illness' ? 'illness' : 'health')}
                    </Badge>
                  }
                />
              );
            })
          ) : (
            <EmptyState
              icon={<CalendarIcon />}
              title={t('noEvents')}
              action={
                <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => setShowAddMenu(true)}>
                  {t('add')}
                </Button>
              }
            />
          )}
        </List>
      </Section>

      <Modal isOpen={showAddMenu} onClose={() => setShowAddMenu(false)} title={t('create')}>
        <List className="!bg-slate-50 dark:!bg-white/[0.04] !shadow-none !border-0">
          <ListRow
            onClick={() => {
              setShowAddMenu(false);
              onQuickAdd('Trip', { startDate: selectedDate, endDate: selectedDate });
            }}
            leading={<IconTile icon={<Plane />} tone="indigo" />}
            title={t('newTrip')}
          />
          <ListRow
            onClick={() => {
              setShowAddMenu(false);
              onQuickAdd('Health', { date: selectedDate });
            }}
            leading={<IconTile icon={<Heart />} tone="red" />}
            title={t('addRecord')}
          />
          <ListRow
            onClick={() => {
              setShowAddMenu(false);
              setEventSheet({ event: blankEvent(selectedDate), isNew: true });
            }}
            leading={<IconTile icon={<CalendarClock />} tone="purple" />}
            title={t('calEventAdd')}
          />
        </List>
      </Modal>
      {eventSheet && <EventSheet key={eventSheet.event.id} initial={eventSheet.event} isNew={eventSheet.isNew} t={t} onClose={() => setEventSheet(null)} />}
    </div>
  );
};
