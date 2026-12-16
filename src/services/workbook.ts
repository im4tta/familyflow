import { DEFAULT_ELECTRIC_RATE, KHR_PER_USD } from '@shared/constants';
import { parseISODate, todayISO } from '@shared/dates';
import type { Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, TranslateFn, Trip } from '@shared/types';
import writeXlsxFile, { type Cell, type SheetData } from 'write-excel-file/browser';
import { downloadBlob } from './exportService';
import { childSummaries, growthRows, inRange, spendByCategory, utilityRows, utilityTotals } from './reportData';

interface WorkbookInput {
  expenses: Expense[];
  healthRecords: MedicalRecord[];
  growthRecords: GrowthRecord[];
  milestones: Milestone[];
  trips: Trip[];
  caregivers: Caregiver[];
  startDate: string;
  endDate: string;
  lang: 'en' | 'km';
  t: TranslateFn;
}

const HEAD = { fontWeight: 'bold' as const, textColor: '#FFFFFF', backgroundColor: '#14171F', alignVertical: 'center' as const, wrap: true };
const ONE_DP = '#,##0.0';
const TITLE = { fontWeight: 'bold' as const, fontSize: 16 };
const MUTED = { textColor: '#64748B' };

const L = {
  en: {
    summary: 'Summary',
    expenses: 'Expenses',
    utilities: 'Utilities',
    health: 'Health',
    vaccines: 'Vaccinations',
    growth: 'Growth',
    milestones: 'Milestones',
    trips: 'Trips',
    date: 'Date',
    title: 'Title',
    category: 'Category',
    amountUsd: 'Amount (USD)',
    amountKhr: 'Amount (KHR)',
    enteredIn: 'Entered in',
    recurring: 'Recurring',
    frequency: 'Frequency',
    status: 'Status',
    location: 'Location',
    type: 'Type',
    previous: 'Previous reading',
    current: 'Current reading',
    usage: 'Usage',
    unitRate: 'Rate (KHR/unit)',
    liters: 'Liters',
    pricePerLiter: 'Price per liter (USD)',
    provider: 'Provider',
    member: 'Family member',
    time: 'Time',
    end: 'End date',
    nextDue: 'Next due',
    medicine: 'Medicine',
    notes: 'Notes',
    child: 'Child',
    vaccine: 'Vaccine',
    dueAge: 'Due at (months)',
    dueDate: 'Due date',
    done: 'Done',
    overdue: 'Overdue',
    upcoming: 'Due soon',
    later: 'Later',
    age: 'Age (months)',
    height: 'Height (cm)',
    weight: 'Weight (kg)',
    head: 'Head (cm)',
    whoHeight: 'WHO median height',
    whoWeight: 'WHO median weight',
    heightDiff: 'Height vs WHO',
    weightDiff: 'Weight vs WHO',
    expected: 'Expected at (months)',
    completed: 'Completed',
    completedOn: 'Completed on',
    yes: 'Yes',
    no: 'No',
    start: 'Start',
    todos: 'To-dos done',
    period: 'Period',
    generated: 'Generated',
    totalSpend: 'Total spending',
    byCategory: 'Spending by category',
    records: 'Records',
    healthEvents: 'Health events',
    milestonesDone: 'Milestones achieved',
    trips2: 'Trips',
  },
  km: {
    summary: 'សង្ខេប',
    expenses: 'ចំណាយ',
    utilities: 'ទឹកភ្លើង',
    health: 'សុខភាព',
    vaccines: 'វ៉ាក់សាំង',
    growth: 'កំណើន',
    milestones: 'សមិទ្ធផល',
    trips: 'ដំណើរកម្សាន្ត',
    date: 'កាលបរិច្ឆេទ',
    title: 'ចំណងជើង',
    category: 'ប្រភេទ',
    amountUsd: 'ទឹកប្រាក់ (USD)',
    amountKhr: 'ទឹកប្រាក់ (៛)',
    enteredIn: 'បញ្ចូលជា',
    recurring: 'ដដែលៗ',
    frequency: 'ភាពញឹកញាប់',
    status: 'ស្ថានភាព',
    location: 'ទីតាំង',
    type: 'ប្រភេទ',
    previous: 'លេខអានមុន',
    current: 'លេខអានបច្ចុប្បន្ន',
    usage: 'ការប្រើប្រាស់',
    unitRate: 'តម្លៃ (៛/ឯកតា)',
    liters: 'លីត្រ',
    pricePerLiter: 'តម្លៃក្នុងមួយលីត្រ (USD)',
    provider: 'គ្រូពេទ្យ',
    member: 'សមាជិកគ្រួសារ',
    time: 'ម៉ោង',
    end: 'កាលបរិច្ឆេទបញ្ចប់',
    nextDue: 'ដល់កំណត់បន្ទាប់',
    medicine: 'ថ្នាំ',
    notes: 'កំណត់ចំណាំ',
    child: 'កុមារ',
    vaccine: 'វ៉ាក់សាំង',
    dueAge: 'ត្រូវចាក់នៅអាយុ (ខែ)',
    dueDate: 'ថ្ងៃត្រូវចាក់',
    done: 'បានចាក់',
    overdue: 'ហួសកំណត់',
    upcoming: 'ជិតដល់',
    later: 'នៅពេលក្រោយ',
    age: 'អាយុ (ខែ)',
    height: 'កម្ពស់ (ស.ម)',
    weight: 'ទម្ងន់ (គ.ក)',
    head: 'ក្បាល (ស.ម)',
    whoHeight: 'កម្ពស់មធ្យម WHO',
    whoWeight: 'ទម្ងន់មធ្យម WHO',
    heightDiff: 'កម្ពស់ធៀប WHO',
    weightDiff: 'ទម្ងន់ធៀប WHO',
    expected: 'រំពឹងនៅអាយុ (ខែ)',
    completed: 'បានសម្រេច',
    completedOn: 'សម្រេចនៅថ្ងៃ',
    yes: 'បាទ/ចាស',
    no: 'ទេ',
    start: 'ចាប់ផ្តើម',
    todos: 'កិច្ចការបានធ្វើ',
    period: 'រយៈពេល',
    generated: 'បង្កើតនៅ',
    totalSpend: 'ចំណាយសរុប',
    byCategory: 'ចំណាយតាមប្រភេទ',
    records: 'កំណត់ត្រា',
    healthEvents: 'ព្រឹត្តិការណ៍សុខភាព',
    milestonesDone: 'សមិទ្ធផលសម្រេចបាន',
    trips2: 'ដំណើរកម្សាន្ត',
  },
} as const;

const text = (v: unknown, style: Record<string, unknown> = {}): Cell =>
  v === undefined || v === null || v === '' ? null : { value: String(v), type: String, wrap: true, alignVertical: 'top', ...style };
const num = (v: number | undefined | null, format = '#,##0.00', style: Record<string, unknown> = {}): Cell =>
  v === undefined || v === null || Number.isNaN(v) ? null : { value: v, type: Number, format, ...style };
// Excel stores dates as UTC serials, so build the Date from the calendar day in UTC to avoid an off-by-one in any timezone.
const day = (iso?: string | null): Cell => {
  if (!iso) return null;
  const d = parseISODate(iso);
  return { value: new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), type: Date, format: 'yyyy-mm-dd', align: 'left' };
};
const head = (labels: string[]): Cell[] => labels.map((value) => ({ value, ...HEAD }));

/** One .xlsx with a tidy sheet per area. Everything is real cells (dates, numbers), so filters, pivots and charts work. */
export const buildWorkbook = async (input: WorkbookInput): Promise<Blob> => {
  const { startDate, endDate, lang, t } = input;
  const w = L[lang];
  const tr = (key: string) => (t(key) === key ? key : t(key));
  const member = (id?: string) => input.caregivers.find((c) => c.id === id)?.name ?? '';

  const expenses = input.expenses.filter((e) => inRange(e.date, startDate, endDate)).sort((a, b) => a.date.localeCompare(b.date));
  const health = input.healthRecords.filter((h) => inRange(h.date, startDate, endDate)).sort((a, b) => a.date.localeCompare(b.date));
  const milestones = input.milestones.filter((m) => !m.dateCompleted || inRange(m.dateCompleted, startDate, endDate));
  const trips = input.trips.filter((tp) => inRange(tp.startDate, startDate, endDate));
  const utilities = utilityRows(expenses);
  const totalSpend = expenses.reduce((s, e) => s + e.amount, 0);

  const summary: SheetData = [
    [{ value: 'FamilyFlow', ...TITLE }],
    [text(w.period, MUTED), text(`${startDate}  →  ${endDate}`)],
    [text(w.generated, MUTED), day(todayISO())],
    [],
    [text(w.totalSpend, { fontWeight: 'bold' }), num(totalSpend, '$#,##0.00', { fontWeight: 'bold' })],
    [text(w.healthEvents), num(health.length, '0')],
    [text(w.milestonesDone), num(input.milestones.filter((m) => m.completed && inRange(m.dateCompleted, startDate, endDate)).length, '0')],
    [text(w.trips2), num(trips.length, '0')],
    [],
    head([w.byCategory, w.amountUsd, '%']),
    ...spendByCategory(expenses).map(
      (c): Row => [text(tr(c.name.toLowerCase())), num(c.value, '$#,##0.00'), num(totalSpend ? c.value / totalSpend : 0, '0.0%')],
    ),
  ];

  const expenseSheet: SheetData = [
    head([w.date, w.title, w.category, w.amountUsd, w.amountKhr, w.enteredIn, w.recurring, w.frequency, w.status, w.location]),
    ...expenses.map(
      (e): Row => [
        day(e.date),
        text(e.title),
        text(tr(e.category.toLowerCase())),
        num(e.amount, '$#,##0.00'),
        num(Math.round(e.amount * KHR_PER_USD), '#,##0'),
        text(e.currency ?? 'USD'),
        text(e.isSubscription ? w.yes : ''),
        text(e.frequency),
        text(e.status),
        text(e.location),
      ],
    ),
    expenses.length
      ? [
          text(''),
          text(''),
          text('Σ', { fontWeight: 'bold' }),
          num(totalSpend, '$#,##0.00', { fontWeight: 'bold' }),
          num(Math.round(totalSpend * KHR_PER_USD), '#,##0', { fontWeight: 'bold' }),
        ]
      : [],
  ];

  const totals = utilityTotals(utilities);
  const utilitySheet: SheetData = [
    head([w.date, w.type, w.previous, w.current, w.usage, w.unitRate, w.liters, w.pricePerLiter, w.amountUsd]),
    ...utilities.map(
      (u): Row => [
        day(u.date),
        text(tr(u.type.toLowerCase())),
        num(u.previous, '#,##0.##'),
        num(u.current, '#,##0.##'),
        num(u.usage, '#,##0.##'),
        num(u.unitRate ?? (u.type === 'Electricity' ? DEFAULT_ELECTRIC_RATE : undefined), '#,##0'),
        num(u.liters, '#,##0.##'),
        num(u.pricePerLiter, '$#,##0.000'),
        num(u.amount, '$#,##0.00'),
      ],
    ),
    [],
    ...totals
      .filter((x) => x.count)
      .map(
        (x): Row => [
          text(''),
          text(tr(x.type.toLowerCase()), { fontWeight: 'bold' }),
          null,
          null,
          num(x.usage, '#,##0.##', { fontWeight: 'bold' }),
          null,
          null,
          null,
          num(x.spend, '$#,##0.00', { fontWeight: 'bold' }),
        ],
      ),
  ];

  const healthSheet: SheetData = [
    head([w.date, w.type, w.title, w.status, w.member, w.provider, w.time, w.end, w.nextDue, w.medicine, w.notes]),
    ...health.map(
      (h): Row => [
        day(h.date),
        text(tr(h.type.toLowerCase())),
        text(h.title),
        text(tr(h.status.toLowerCase())),
        text(member(h.memberId)),
        text(h.doctorName),
        text(h.time),
        day(h.endDate),
        day(h.nextDueDate),
        text([h.medicineName, ...(h.medications ?? []).map((m) => m.name)].filter(Boolean).join(', ')),
        text(h.notes),
      ],
    ),
  ];

  const today = new Date();
  const kids = childSummaries(input.caregivers, input.healthRecords, today);
  const stateLabel = { done: w.done, overdue: w.overdue, upcoming: w.upcoming, later: w.later };
  const stateColor = { done: '#047857', overdue: '#B91C1C', upcoming: '#B45309', later: '#64748B' };
  const vaccineSheet: SheetData = [
    head([w.child, w.vaccine, w.dueAge, w.dueDate, w.status]),
    ...kids.flatMap((k) =>
      k.schedule.map(
        (v): Row => [
          text(k.child.name),
          text(tr(v.name)),
          num(v.ageMonths, '0'),
          day(v.dueDate),
          text(stateLabel[v.state], { textColor: stateColor[v.state], fontWeight: 'bold' }),
        ],
      ),
    ),
  ];

  const growthSheet: SheetData = [
    head([w.date, w.age, w.height, w.weight, w.head, w.whoHeight, w.whoWeight, w.heightDiff, w.weightDiff]),
    ...growthRows(input.growthRecords).map(
      ({ record: g, who }): Row => [
        day(g.date),
        num(g.ageMonths, '0'),
        num(g.heightCm, ONE_DP),
        num(g.weightKg, '#,##0.00'),
        num(g.headCircumferenceCm || undefined, ONE_DP),
        num(who?.height, ONE_DP),
        num(who?.weight, '#,##0.00'),
        num(who ? g.heightCm - who.height : undefined, '+0.0;-0.0;0.0'),
        num(who ? g.weightKg - who.weight : undefined, '+0.00;-0.00;0.00'),
      ],
    ),
  ];

  const milestoneSheet: SheetData = [
    head([w.title, w.category, w.expected, w.completed, w.completedOn, w.notes]),
    ...[...milestones]
      .sort((a, b) => a.ageMonth - b.ageMonth)
      .map(
        (m): Row => [
          text(m.title),
          text(tr(m.category.toLowerCase())),
          num(m.ageMonth, '0'),
          text(m.completed ? w.yes : w.no),
          day(m.dateCompleted),
          text(m.notes),
        ],
      ),
  ];

  const tripSheet: SheetData = [
    head([w.title, w.location, w.start, w.end, w.status, w.todos]),
    ...trips.map(
      (tp): Row => [
        text(tp.title),
        text(tp.location),
        day(tp.startDate),
        day(tp.endDate),
        text(tr(tp.status.toLowerCase())),
        text(`${tp.todos.filter((x) => x.done).length}/${tp.todos.length}`),
      ],
    ),
  ];

  const sheets = [
    { data: summary, sheet: w.summary, columns: [{ width: 30 }, { width: 18 }, { width: 10 }] },
    {
      data: expenseSheet,
      sheet: w.expenses,
      columns: [
        { width: 12 },
        { width: 28 },
        { width: 16 },
        { width: 14 },
        { width: 14 },
        { width: 11 },
        { width: 11 },
        { width: 11 },
        { width: 11 },
        { width: 22 },
      ],
      stickyRowsCount: 1,
    },
    {
      data: utilitySheet,
      sheet: w.utilities,
      columns: [{ width: 12 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 14 }, { width: 10 }, { width: 18 }, { width: 14 }],
      stickyRowsCount: 1,
    },
    {
      data: healthSheet,
      sheet: w.health,
      columns: [
        { width: 12 },
        { width: 13 },
        { width: 28 },
        { width: 13 },
        { width: 18 },
        { width: 18 },
        { width: 8 },
        { width: 12 },
        { width: 12 },
        { width: 22 },
        { width: 36 },
      ],
      stickyRowsCount: 1,
    },
    { data: vaccineSheet, sheet: w.vaccines, columns: [{ width: 20 }, { width: 26 }, { width: 16 }, { width: 13 }, { width: 13 }], stickyRowsCount: 1 },
    {
      data: growthSheet,
      sheet: w.growth,
      columns: [{ width: 12 }, { width: 11 }, { width: 12 }, { width: 12 }, { width: 11 }, { width: 18 }, { width: 18 }, { width: 15 }, { width: 15 }],
      stickyRowsCount: 1,
    },
    {
      data: milestoneSheet,
      sheet: w.milestones,
      columns: [{ width: 34 }, { width: 13 }, { width: 18 }, { width: 11 }, { width: 14 }, { width: 36 }],
      stickyRowsCount: 1,
    },
    {
      data: tripSheet,
      sheet: w.trips,
      columns: [{ width: 28 }, { width: 22 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }],
      stickyRowsCount: 1,
    },
  ];

  return writeXlsxFile(sheets).toBlob();
};

export const exportWorkbook = async (input: WorkbookInput) => downloadBlob(await buildWorkbook(input), `FamilyFlow_${input.startDate}_${input.endDate}.xlsx`);

type Row = Cell[];
