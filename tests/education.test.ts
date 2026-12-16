import { describe, expect, it } from 'vitest';
import { datesOf, isRecurring, minutesIn, occurrencesIn, weekOf } from '../shared/activities';
import {
  assessmentPercent,
  assignmentCounts,
  assignmentState,
  attendanceSummary,
  averagePercent,
  educationSnapshot,
  effectiveStatus,
  eventReminder,
  eventReminderDates,
  gradeFor,
  homeworkReminder,
  monthlyAttendance,
  percent,
  STANDARD_GRADING_SCALE,
  sortAssignments,
  strongestAndWeakest,
  subjectSummaries,
  termAverages,
  termChange,
  trendOf,
  upcomingEvents,
} from '../shared/education';
import type { Activity, Assessment, Assignment, Attendance, SchoolEvent, Subject } from '../shared/records';
import { assessmentSchema, attendanceSchema, schoolEventSchema } from '../shared/records';

const subject = (id: string): Subject => ({ id, childId: 'c', name: id });
const test = (id: string, subjectId: string, score: number, maxScore: number, date: string, term = 'T1'): Assessment => ({
  id,
  childId: 'c',
  subjectId,
  academicYear: '2026',
  term,
  title: id,
  date,
  score,
  maxScore,
});
const work = (id: string, dueDate: string, status: Assignment['status'] = 'not_started'): Assignment => ({
  id,
  childId: 'c',
  title: id,
  dueDate,
  status,
  priority: 'normal',
});
const mark = (date: string, status: Attendance['status']): Attendance => ({ id: date, childId: 'c', date, status });

describe('percentages and grades', () => {
  it('works the percentage out from score and maximum', () => {
    expect(percent(45, 50)).toBe(90);
    expect(percent(7, 20)).toBe(35);
    expect(percent(5, 0)).toBeNull();
    expect(assessmentPercent({ score: 0, maxScore: 10 })).toBe(0);
  });

  it('picks the grade from the scale, whatever order it is written in', () => {
    const scale = [...STANDARD_GRADING_SCALE].reverse();
    expect(gradeFor(95, scale)).toBe('A');
    expect(gradeFor(90, scale)).toBe('A');
    expect(gradeFor(89.9, scale)).toBe('B');
    expect(gradeFor(0, scale)).toBe('F');
    expect(gradeFor(50, [])).toBeNull();
    expect(gradeFor(null, scale)).toBeNull();
    expect(gradeFor(40, [{ label: 'Pass', min: 50 }])).toBeNull();
  });

  it('averages the percentages, so every assessment counts once', () => {
    expect(
      averagePercent([
        { score: 8, maxScore: 10 },
        { score: 45, maxScore: 50 },
      ]),
    ).toBe(85);
    expect(averagePercent([{ score: 1, maxScore: 3 }])).toBe(33.3);
    expect(averagePercent([])).toBeNull();
  });
});

describe('subjects, terms and trends', () => {
  const subjects = [subject('math'), subject('art'), subject('music')];
  const tests = [
    test('m1', 'math', 6, 10, '2026-01-10'),
    test('m2', 'math', 7, 10, '2026-02-10'),
    test('m3', 'math', 9, 10, '2026-03-10', 'T2'),
    test('m4', 'math', 10, 10, '2026-04-10', 'T2'),
    test('a1', 'art', 95, 100, '2026-01-12'),
  ];

  it('summarises each subject, optionally for one term', () => {
    const all = subjectSummaries(subjects, tests);
    expect(all.map((s) => [s.subjectId, s.count, s.average])).toEqual([
      ['math', 4, 80],
      ['art', 1, 95],
      ['music', 0, null],
    ]);
    expect(all[0].latest?.id).toBe('m4');
    expect(subjectSummaries(subjects, tests, { term: 'T2' })[0].average).toBe(95);
    expect(subjectSummaries(subjects, tests, { year: '2025' })[0].count).toBe(0);
  });

  it('finds the strongest and the weakest subject only when there is a real comparison', () => {
    const found = strongestAndWeakest(subjectSummaries(subjects, tests));
    expect([found?.strongest.subjectId, found?.weakest.subjectId]).toEqual(['art', 'math']);
    expect(strongestAndWeakest(subjectSummaries([subject('math')], tests))).toBeNull();
    expect(strongestAndWeakest(subjectSummaries(subjects, [test('a1', 'art', 9, 10, '2026-01-01')]))).toBeNull();
  });

  it('compares terms', () => {
    const rows = termAverages(tests, ['T1', 'T2', 'T3'], '2026');
    expect(rows.map((r) => [r.term, r.average, r.count])).toEqual([
      ['T1', 75, 3],
      ['T2', 95, 2],
      ['T3', null, 0],
    ]);
    expect(termChange(rows)).toEqual({ from: 'T1', to: 'T2', delta: 20 });
    expect(termChange(termAverages(tests, ['T1', 'T3']))).toBeNull();
  });

  it('says whether results are improving, declining or steady', () => {
    const math = tests.filter((t) => t.subjectId === 'math');
    expect(trendOf(math)).toBe('improving');
    expect(trendOf([...math].reverse().map((t, i) => ({ ...t, date: `2026-0${i + 1}-10` })))).toBe('declining');
    expect(trendOf([test('x', 'math', 8, 10, '2026-01-01'), test('y', 'math', 8.1, 10, '2026-02-01')])).toBe('steady');
    expect(trendOf([test('x', 'math', 8, 10, '2026-01-01')])).toBeNull();
  });

  it('refuses a score above the maximum', () => {
    const ok = { ...test('x', 'math', 5, 10, '2026-01-01') };
    expect(assessmentSchema.safeParse(ok).success).toBe(true);
    expect(assessmentSchema.safeParse({ ...ok, score: 11 }).success).toBe(false);
    expect(assessmentSchema.safeParse({ ...ok, maxScore: 0 }).success).toBe(false);
  });
});

describe('assignments', () => {
  const today = '2026-10-20';

  it('knows where an assignment stands', () => {
    expect(assignmentState(work('a', '2026-10-19'), today)).toBe('overdue');
    expect(assignmentState(work('a', '2026-10-20'), today)).toBe('dueToday');
    expect(assignmentState(work('a', '2026-10-22'), today)).toBe('dueSoon');
    expect(assignmentState(work('a', '2026-10-23'), today)).toBe('upcoming');
    expect(assignmentState(work('a', '2026-10-01', 'completed'), today)).toBe('completed');
    expect(assignmentState(work('a', '2026-10-01', 'submitted'), today)).toBe('submitted');
  });

  it('shows an unfinished past-due assignment as late', () => {
    expect(effectiveStatus(work('a', '2026-10-19', 'in_progress'), today)).toBe('late');
    expect(effectiveStatus(work('a', '2026-10-21', 'in_progress'), today)).toBe('in_progress');
    expect(effectiveStatus(work('a', '2026-10-19', 'completed'), today)).toBe('completed');
  });

  it('counts and orders them', () => {
    const list = [
      work('done', '2026-10-18', 'completed'),
      work('later', '2026-11-01'),
      work('late', '2026-10-10'),
      work('today', '2026-10-20', 'in_progress'),
      work('sent', '2026-10-19', 'submitted'),
      work('soon', '2026-10-21'),
    ];
    expect(assignmentCounts(list, today)).toEqual({ open: 4, overdue: 1, dueToday: 1, dueSoon: 1, submitted: 1, completed: 1 });
    expect(sortAssignments(list, today).map((a) => a.id)).toEqual(['late', 'today', 'soon', 'later', 'sent', 'done']);
  });
});

describe('attendance', () => {
  const records = [
    mark('2026-03-02', 'present'),
    mark('2026-03-03', 'present'),
    mark('2026-03-04', 'late'),
    mark('2026-03-05', 'absent'),
    mark('2026-03-06', 'excused'),
    mark('2026-03-09', 'holiday'),
    mark('2026-04-01', 'present'),
  ];

  it('works out the rate over school days, leaving holidays out', () => {
    const march = attendanceSummary(records, '2026-03-01', '2026-03-31');
    expect(march).toMatchObject({ present: 2, late: 1, absent: 1, excused: 1, holiday: 1, schoolDays: 5, rate: 60 });
    expect(attendanceSummary([mark('2026-03-09', 'holiday')]).rate).toBeNull();
    expect(attendanceSummary([]).rate).toBeNull();
  });

  it('summarises each month of the year', () => {
    const year = monthlyAttendance(records, 2026);
    expect(year).toHaveLength(12);
    expect(year[2].rate).toBe(60);
    expect(year[3].rate).toBe(100);
    expect(year[0].rate).toBeNull();
  });

  it('accepts only real dates and known statuses', () => {
    expect(attendanceSchema.safeParse(mark('2026-03-02', 'present')).success).toBe(true);
    expect(attendanceSchema.safeParse(mark('2026-02-30', 'present')).success).toBe(false);
    expect(attendanceSchema.safeParse({ ...mark('2026-03-02', 'present'), status: 'sleeping' }).success).toBe(false);
  });
});

describe('school events', () => {
  const event = (id: string, date: string, over: Partial<SchoolEvent> = {}): SchoolEvent => ({
    id,
    childId: 'c',
    kind: 'exam',
    title: id,
    date,
    remindDays: [],
    ...over,
  });

  it('lists reminder dates that are still ahead', () => {
    expect(eventReminderDates(event('e', '2026-11-10', { remindDays: [7, 1, 0, 1] }), '2026-10-20')).toEqual(['2026-11-03', '2026-11-09', '2026-11-10']);
    expect(eventReminderDates(event('e', '2026-10-22', { remindDays: [7, 1] }), '2026-10-20')).toEqual(['2026-10-21']);
  });

  it('lists what is coming, soonest first, including an event that is under way', () => {
    const list = [event('old', '2026-09-01'), event('away', '2026-10-15', { endDate: '2026-10-25' }), event('b', '2026-11-02'), event('a', '2026-10-30')];
    expect(upcomingEvents(list, '2026-10-20').map((e) => e.id)).toEqual(['away', 'a', 'b']);
    expect(upcomingEvents(list, '2026-10-20', 1)).toHaveLength(1);
  });

  it('refuses an event that ends before it starts', () => {
    expect(schoolEventSchema.safeParse(event('e', '2026-11-10', { endDate: '2026-11-09' })).success).toBe(false);
    expect(schoolEventSchema.safeParse(event('e', '2026-11-10', { endDate: '2026-11-12' })).success).toBe(true);
  });
});

describe('activities', () => {
  const activity = (over: Partial<Activity> = {}): Activity => ({
    id: 'a',
    childId: 'c',
    kind: 'swimming',
    title: 'Swim',
    date: '2026-10-05',
    durationMin: 45,
    ...over,
  });

  it('a single session happens on its date only', () => {
    expect(datesOf(activity(), '2026-10-01', '2026-10-31')).toEqual(['2026-10-05']);
    expect(datesOf(activity(), '2026-10-06', '2026-10-31')).toEqual([]);
    expect(isRecurring(activity())).toBe(false);
  });

  it('a lesson repeats on its weekdays until the end date', () => {
    // 2026-10-05 is a Monday; Monday and Wednesday for two weeks
    const lesson = activity({ repeatWeekdays: [1, 3], repeatUntil: '2026-10-14' });
    expect(datesOf(lesson, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-14']);
    expect(datesOf(lesson, '2026-10-08', '2026-10-13')).toEqual(['2026-10-12']);
    expect(isRecurring(lesson)).toBe(true);
  });

  it('never looks further than about a year', () => {
    const forever = activity({ repeatWeekdays: [0, 1, 2, 3, 4, 5, 6] });
    expect(datesOf(forever, '2026-10-05', '2036-10-05').length).toBeLessThanOrEqual(401);
  });

  it('puts every session of the week in order and adds up the time', () => {
    const list = [
      activity({ id: 'swim', repeatWeekdays: [1, 3], repeatUntil: '2026-12-01' }),
      activity({ id: 'read', title: 'Read', kind: 'reading', date: '2026-10-06', durationMin: 20 }),
    ];
    const week = weekOf('2026-10-07');
    expect(week).toEqual({ from: '2026-10-05', to: '2026-10-11' });
    expect(occurrencesIn(list, week.from, week.to).map((o) => [o.date, o.activity.id])).toEqual([
      ['2026-10-05', 'swim'],
      ['2026-10-06', 'read'],
      ['2026-10-07', 'swim'],
    ]);
    expect(minutesIn(list, week.from, week.to)).toBe(45 + 20 + 45);
    expect(weekOf('2026-10-11')).toEqual({ from: '2026-10-05', to: '2026-10-11' });
  });
});

describe('the one-line summary of a child', () => {
  it('puts the year, the homework, the attendance and the next event together', () => {
    const snap = educationSnapshot(
      {
        profile: { academicYear: '2026', gradingScale: STANDARD_GRADING_SCALE },
        assessments: [test('a', 'math', 9, 10, '2026-10-01'), { ...test('old', 'math', 1, 10, '2025-05-01'), academicYear: '2025' }],
        assignments: [work('late', '2026-10-10'), work('soon', '2026-10-21'), work('done', '2026-10-01', 'completed')],
        attendance: [mark('2026-10-05', 'present'), mark('2026-10-06', 'absent')],
        events: [{ id: 'e', childId: 'c', kind: 'exam', title: 'Maths exam', date: '2026-10-30', remindDays: [] }],
      },
      '2026-10-20',
    );
    expect(snap).toMatchObject({ average: 90, grade: 'A', openHomework: 2, overdueHomework: 1, dueSoon: 1, attendanceRate: 50 });
    expect(snap.nextEvent?.title).toBe('Maths exam');
  });

  it('has nothing to say about a child with no records', () => {
    expect(educationSnapshot({ assessments: [], assignments: [], attendance: [], events: [] }, '2026-10-20')).toEqual({
      average: null,
      grade: null,
      openHomework: 0,
      overdueHomework: 0,
      dueSoon: 0,
      attendanceRate: null,
      nextEvent: null,
    });
  });
});

describe('school reminders', () => {
  const today = '2026-10-20';

  it('reminds about homework the day before, on the day and while it is late', () => {
    expect(homeworkReminder(work('a', '2026-10-21'), today)).toEqual({ stage: 'd1', days: 1, late: false });
    expect(homeworkReminder(work('a', '2026-10-20', 'in_progress'), today)).toEqual({ stage: 'd0', days: 0, late: false });
    expect(homeworkReminder(work('a', '2026-10-19'), today)).toEqual({ stage: 'late1', days: 1, late: true });
    expect(homeworkReminder(work('a', '2026-10-17'), today)).toEqual({ stage: 'late3', days: 3, late: true });
    expect(homeworkReminder(work('a', '2026-10-10'), today)).toEqual({ stage: 'late7', days: 10, late: true });
  });

  it('stays quiet about finished, far-off and long-forgotten homework', () => {
    expect(homeworkReminder(work('a', '2026-10-20', 'completed'), today)).toBeNull();
    expect(homeworkReminder(work('a', '2026-10-20', 'submitted'), today)).toBeNull();
    expect(homeworkReminder(work('a', '2026-10-25'), today)).toBeNull();
    expect(homeworkReminder(work('a', '2026-09-01'), today)).toBeNull();
  });

  it('reminds about an event at its lead times, making up a missed day', () => {
    const exam = { date: '2026-10-27', remindDays: [7, 1] };
    expect(eventReminder(exam, '2026-10-19')).toBeNull();
    expect(eventReminder(exam, '2026-10-20')).toEqual({ stage: 'r7', days: 7, late: false });
    expect(eventReminder(exam, '2026-10-23')).toEqual({ stage: 'r7', days: 4, late: false });
    expect(eventReminder(exam, '2026-10-26')).toEqual({ stage: 'r1', days: 1, late: false });
    expect(eventReminder(exam, '2026-10-27')).toEqual({ stage: 'r1', days: 0, late: false });
    expect(eventReminder(exam, '2026-10-28')).toBeNull();
    expect(eventReminder({ date: '2026-10-27', remindDays: [] }, '2026-10-26')).toBeNull();
  });
});
