import { previousMonth } from '../../shared/monthlyReport.js';
import { translations } from '../../shared/translations.js';
import { categoryLabel, type Lang } from './botCommon.js';
import type { MonthlyReport } from './monthlyReport.js';
import { COLORS, CONTENT, FOOTER_AT, PAGE, startPdf } from './pdfDraw.js';

/**
 * The monthly family report as a PDF (A4, in Khmer or English). The words come from the tables below; the numbers and lists from
 * api/_lib/monthlyReport.ts. Khmer needs real shaping (stacked consonants, vowels around them), which PDFKit's font engine does,
 * so the Kantumruy Pro faces are embedded (api/_lib/reportFonts.ts) and each piece of text is drawn in the face that has its
 * letters: Khmer runs in the Khmer face, everything else in the Latin one (names in either script can appear in either report).
 */

const MONTHS: Record<Lang, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  km: ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'],
};

const WORDS = {
  en: {
    title: 'Family report',
    partial: 'so far this month',
    spent: 'Spent',
    payments: (n: number) => `${n} payment${n === 1 ? '' : 's'}`,
    vs: (pct: number, month: string) => `${pct > 0 ? '+' : ''}${pct}% vs ${month}`,
    budget: 'Budget',
    used: (pct: number) => `${pct}% used`,
    left: (amount: string) => `${amount} left`,
    over: (amount: string) => `${amount} over`,
    income: 'Income',
    afterSpending: (amount: string) => `${amount} left after spending`,
    overSpending: (amount: string) => `${amount} more spent than came in`,
    byDay: 'Spending by day',
    byCategory: 'Where it went',
    biggest: 'Biggest payments',
    riel: (n: number, riel: string) => `${n} paid in riel, ${riel} in all`,
    nothingSpent: 'Nothing was spent this month.',
    subscriptions: 'Subscriptions',
    perMonth: 'a month',
    subscriptionCount: (n: number) => `${n} active`,
    charges: 'Charges in the next 30 days',
    health: 'Health',
    vaccines: 'Vaccines due',
    overdue: 'overdue',
    appointments: 'Appointments',
    coming: 'Coming up in the next 30 days',
    events: 'Events',
    dates: 'Birthdays and special days',
    turns: (n: number) => `turns ${n}`,
    years: (n: number) => `${n} years`,
    trips: 'Trips',
    loans: 'Loan payments',
    late: 'late',
    nothing: 'Nothing in the next 30 days.',
    more: (n: number) => `and ${n} more`,
    made: 'Made on',
    page: 'Page',
  },
  km: {
    title: 'របាយការណ៍គ្រួសារ',
    partial: 'រហូតមកដល់ពេលនេះក្នុងខែ',
    spent: 'ចំណាយ',
    payments: (n: number) => `ការទូទាត់ ${n}`,
    vs: (pct: number, month: string) => `${pct > 0 ? '+' : ''}${pct}% ធៀបនឹងខែ${month}`,
    budget: 'ថវិកា',
    used: (pct: number) => `បានប្រើ ${pct}%`,
    left: (amount: string) => `នៅសល់ ${amount}`,
    over: (amount: string) => `លើស ${amount}`,
    income: 'ចំណូល',
    afterSpending: (amount: string) => `នៅសល់ ${amount} បន្ទាប់ពីចំណាយ`,
    overSpending: (amount: string) => `ចំណាយច្រើនជាងចំណូល ${amount}`,
    byDay: 'ចំណាយតាមថ្ងៃ',
    byCategory: 'ចំណាយលើអ្វីខ្លះ',
    biggest: 'ការទូទាត់ធំបំផុត',
    riel: (n: number, riel: string) => `បានបង់ជារៀល ${n} សរុប ${riel}`,
    nothingSpent: 'មិនមានការចំណាយក្នុងខែនេះទេ។',
    subscriptions: 'សេវាប្រចាំ',
    perMonth: 'ក្នុងមួយខែ',
    subscriptionCount: (n: number) => `កំពុងប្រើ ${n}`,
    charges: 'ការកាត់ប្រាក់ក្នុង ៣០ ថ្ងៃខាងមុខ',
    health: 'សុខភាព',
    vaccines: 'ថ្នាំបង្ការដែលត្រូវចាក់',
    overdue: 'យឺត',
    appointments: 'ការណាត់ជួប',
    coming: 'នៅក្នុង ៣០ ថ្ងៃខាងមុខ',
    events: 'ព្រឹត្តិការណ៍',
    dates: 'ថ្ងៃកំណើត និងថ្ងៃពិសេស',
    turns: (n: number) => `អាយុ ${n}`,
    years: (n: number) => `${n} ឆ្នាំ`,
    trips: 'ដំណើរកម្សាន្ត',
    loans: 'ការបង់ប្រាក់កម្ចី',
    late: 'យឺត',
    nothing: 'គ្មានអ្វីក្នុង ៣០ ថ្ងៃខាងមុខទេ។',
    more: (n: number) => `និងផ្សេងទៀត ${n}`,
    made: 'រៀបចំនៅថ្ងៃទី',
    page: 'ទំព័រ',
  },
} as const;

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rielText = (n: number) => `${Math.round(n).toLocaleString('en-US')}៛`;
/** "10 Sep" (the English month is cut to three letters so a date always fits its column; the Khmer names are short already). */
const shortDate = (iso: string, lang: Lang) => {
  const month = MONTHS[lang][Number(iso.slice(5, 7)) - 1];
  return `${Number(iso.slice(8, 10))} ${lang === 'en' ? month.slice(0, 3) : month}`;
};

/** "October" for "2026-10". */
const monthName = (month: string, lang: Lang) => MONTHS[lang][Number(month.slice(5, 7)) - 1];

export const renderReportPdf = async (report: MonthlyReport, lang: Lang): Promise<Buffer> => {
  const w = WORDS[lang];
  const { doc, done, widthOf, clip, put, rule, footers } = await startPdf(`FamilyFlow ${w.title} ${report.month}`);

  let y = PAGE.margin;
  /** Starts a new page when the next block (of `height`) would run into the footer. */
  const room = (height: number) => {
    if (y + height > FOOTER_AT - 8) {
      doc.addPage();
      y = PAGE.margin;
    }
  };

  const heading = (text: string) => {
    room(44);
    y += 8;
    doc.roundedRect(PAGE.margin, y, 4, 18, 2).fill(COLORS.primary);
    put(text, PAGE.margin + 12, y + 1, { size: 14, bold: true });
    y += 28;
  };
  const subheading = (text: string) => {
    // With room for at least a couple of rows under it, so a heading is never left alone at the bottom of a page.
    room(66);
    put(text, PAGE.margin, y, { size: 10.5, bold: true, color: COLORS.muted });
    y += 18;
  };
  const note = (text: string) => {
    room(18);
    put(text, PAGE.margin, y, { size: 10, color: COLORS.muted });
    y += 18;
  };
  /** A row of a list: a date (or nothing) on the left, the text, and something on the right (an amount, a tag). */
  const row = (left: string, text: string, right = '', rightColor: string = COLORS.ink) => {
    room(20);
    const textX = PAGE.margin + (left ? 62 : 0);
    const rightWidth = right ? widthOf(right, { size: 10, bold: true }) + 12 : 0;
    if (left) put(left, PAGE.margin, y, { size: 10, color: COLORS.muted });
    put(clip(text, PAGE.margin + CONTENT - rightWidth - textX), textX, y, { size: 10.5 });
    if (right) put(right, PAGE.margin + CONTENT, y, { size: 10, bold: true, color: rightColor, align: 'right' });
    y += 19;
    rule(y - 5);
  };
  const bar = (x: number, top: number, width: number, height: number, value: number, color: string) => {
    doc.roundedRect(x, top, width, height, height / 2).fill(COLORS.panel);
    if (value > 0) doc.roundedRect(x, top, Math.max(height, width * Math.min(1, value)), height, height / 2).fill(color);
  };

  // ---------- the title ----------
  const monthTitle = `${lang === 'km' ? 'ខែ' : ''}${monthName(report.month, lang)} ${report.month.slice(0, 4)}`;
  doc.roundedRect(PAGE.margin, y, CONTENT, 74, 14).fill(COLORS.primary);
  put('FamilyFlow', PAGE.margin + 20, y + 14, { size: 11, bold: true, color: '#ddd6fe' });
  put(w.title, PAGE.margin + 20, y + 30, { size: 22, bold: true, color: '#ffffff' });
  put(monthTitle, PAGE.margin + CONTENT - 20, y + 34, { size: 16, bold: true, color: '#ffffff', align: 'right' });
  if (report.partial) put(w.partial, PAGE.margin + CONTENT - 20, y + 54, { size: 9, color: '#ddd6fe', align: 'right' });
  y += 90;

  // ---------- money ----------
  const m = report.money;
  heading(w.spent);
  room(96);
  doc.roundedRect(PAGE.margin, y, CONTENT, 86, 12).fill(COLORS.panel);
  put(money(m.total), PAGE.margin + 18, y + 12, { size: 28, bold: true });
  put(w.payments(m.count), PAGE.margin + 18, y + 50, { size: 10, color: COLORS.muted });
  if (m.changePct !== null)
    put(w.vs(m.changePct, monthName(previousMonth(report.month), lang)), PAGE.margin + 18, y + 64, {
      size: 10,
      bold: true,
      color: m.changePct > 0 ? COLORS.red : COLORS.green,
    });
  // The budget, and what is left of the income, on the right.
  const right = PAGE.margin + 300;
  const barWidth = CONTENT - 300 - 18;
  let side = y + 14;
  if (m.budget !== null) {
    const used = Math.round((m.total / m.budget) * 100);
    put(`${w.budget} ${money(m.budget)}`, right, side, { size: 10, bold: true });
    bar(right, side + 17, barWidth, 8, m.total / m.budget, used >= 100 ? COLORS.red : used >= 80 ? COLORS.amber : COLORS.primary);
    put(`${w.used(used)}  ·  ${m.total > m.budget ? w.over(money(m.total - m.budget)) : w.left(money(m.budget - m.total))}`, right, side + 31, {
      size: 9,
      color: COLORS.muted,
    });
    side += 52;
  }
  if (m.income !== null)
    put(
      `${w.income} ${money(m.income)}: ${m.income >= m.total ? w.afterSpending(money(m.income - m.total)) : w.overSpending(money(m.total - m.income))}`,
      right,
      side,
      {
        size: 9,
        color: m.income >= m.total ? COLORS.green : COLORS.red,
      },
    );
  y += 100;

  if (m.count === 0) {
    note(w.nothingSpent);
  } else {
    // By day: one bar for each day of the month.
    subheading(w.byDay);
    room(70);
    const days = m.daily.length;
    const gap = 2;
    const slot = (CONTENT - gap * (days - 1)) / days;
    const peak = Math.max(...m.daily, 0.01);
    m.daily.forEach((amount, i) => {
      const height = amount > 0 ? Math.max(2, (amount / peak) * 48) : 1;
      doc.rect(PAGE.margin + i * (slot + gap), y + 52 - height, slot, height).fill(amount > 0 ? COLORS.primary : COLORS.line);
    });
    put('1', PAGE.margin, y + 56, { size: 8, color: COLORS.muted });
    put(String(days), PAGE.margin + CONTENT, y + 56, { size: 8, color: COLORS.muted, align: 'right' });
    y += 76;

    subheading(w.byCategory);
    for (const c of m.byCategory.slice(0, 8)) {
      room(22);
      put(clip(categoryLabel(c.category, lang), 150), PAGE.margin, y, { size: 10.5 });
      bar(PAGE.margin + 160, y + 3, CONTENT - 160 - 130, 8, c.share / 100, COLORS.primary);
      put(`${c.share}%`, PAGE.margin + CONTENT - 70, y, { size: 9.5, color: COLORS.muted, align: 'right' });
      put(money(c.total), PAGE.margin + CONTENT, y, { size: 10.5, bold: true, align: 'right' });
      y += 21;
    }
    if (m.byCategory.length > 8) {
      const rest = m.byCategory.slice(8).reduce((s, c) => s + c.total, 0);
      put(w.more(m.byCategory.length - 8), PAGE.margin, y, { size: 10, color: COLORS.muted });
      put(money(rest), PAGE.margin + CONTENT, y, { size: 10, color: COLORS.muted, align: 'right' });
      y += 20;
    }
    y += 6;
    subheading(w.biggest);
    for (const p of m.biggest) row(shortDate(p.date, lang), `${p.title}  ·  ${categoryLabel(p.category, lang)}`, money(p.amount));
    if (m.riel.count) {
      y += 4;
      note(w.riel(m.riel.count, rielText(m.riel.total)));
    }
  }

  // ---------- subscriptions ----------
  heading(w.subscriptions);
  room(50);
  put(`${money(report.subscriptions.monthlyCost)} ${w.perMonth}`, PAGE.margin, y, { size: 16, bold: true });
  put(w.subscriptionCount(report.subscriptions.count), PAGE.margin + CONTENT, y + 4, { size: 10, color: COLORS.muted, align: 'right' });
  y += 30;
  subheading(w.charges);
  if (!report.subscriptions.coming.length) note(w.nothing);
  for (const s of report.subscriptions.coming) row(shortDate(s.date, lang), s.title, money(s.amount));

  // ---------- health ----------
  heading(w.health);
  subheading(w.vaccines);
  if (!report.health.vaccines.length) note(w.nothing);
  const dict = translations[lang] as Record<string, string>;
  for (const v of report.health.vaccines) row(shortDate(v.dueDate, lang), `${v.child}: ${dict[v.code] ?? v.code}`, v.overdue ? w.overdue : '', COLORS.red);
  y += 4;
  subheading(w.appointments);
  if (!report.health.appointments.length) note(w.nothing);
  for (const a of report.health.appointments) row(shortDate(a.date, lang), a.title, a.time ?? '');

  // ---------- coming up ----------
  heading(w.coming);
  const c = report.coming;
  if (!c.events.length && !c.dates.length && !c.trips.length && !c.loans.length) note(w.nothing);
  const group = (title: string, rows: { when: string; text: string; right?: string; red?: boolean }[]) => {
    if (!rows.length) return;
    subheading(title);
    for (const r of rows) row(shortDate(r.when, lang), r.text, r.right ?? '', r.red ? COLORS.red : COLORS.ink);
    y += 4;
  };
  group(
    w.events,
    c.events.map((e) => ({ when: e.date, text: [e.title, e.place].filter(Boolean).join('  ·  '), right: e.time })),
  );
  group(
    w.dates,
    c.dates.map((d) => ({ when: d.date, text: d.title, right: d.years ? (d.kind === 'birthday' ? w.turns(d.years) : w.years(d.years)) : '' })),
  );
  group(
    w.trips,
    c.trips.map((t) => ({ when: t.date, text: `${t.title}${t.location ? `  ·  ${t.location}` : ''}` })),
  );
  group(
    w.loans,
    c.loans.map((l) => ({
      when: l.date,
      text: l.loan,
      right: `${l.currency === 'KHR' ? rielText(l.amount) : money(l.amount)}${l.late ? `  ${w.late}` : ''}`,
      red: l.late,
    })),
  );

  // ---------- footers ----------
  footers(`FamilyFlow  ·  ${w.made} ${shortDate(report.generatedOn, lang)} ${report.generatedOn.slice(0, 4)}`, w.page);
  doc.end();
  return done;
};

/** The file name for a month's report. */
export const reportFileName = (month: string) => `FamilyFlow-${month}.pdf`;
