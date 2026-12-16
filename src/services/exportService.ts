import { todayISO } from '@shared/dates';
import { parseFrequency } from '@shared/frequency';

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const csvCell = (val: unknown): string => {
  if (val === null || val === undefined) return '';
  const text = typeof val === 'object' ? JSON.stringify(val) : String(val);
  // Cells starting with = + - @ are executed as formulas by spreadsheet apps; neutralise them (data may come from anyone in the family).
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Plain CSV of any list of records. UTF-8 with a BOM so Excel shows Khmer correctly instead of garbage. */
export const exportToCSV = <T extends object>(data: T[], filename: string) => {
  if (!data?.length) return;
  const rows = data as Record<string, unknown>[];
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))];
  const lines = [columns.map(csvCell).join(','), ...rows.map((row) => columns.map((c) => csvCell(row?.[c])).join(','))];
  downloadBlob(new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }), `${filename}.csv`);
};

// ---------- calendar (.ics) ----------
const icsEscape = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 requires lines of at most 75 octets; continuation lines start with a space. Never split inside a UTF-8 character. */
const fold = (line: string): string => {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
};

const compact = (iso: string) => iso.replace(/-/g, '');
const nextDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const n = new Date(Date.UTC(y, m - 1, d + 1));
  return `${n.getUTCFullYear()}${String(n.getUTCMonth() + 1).padStart(2, '0')}${String(n.getUTCDate()).padStart(2, '0')}`;
};

export interface IcsEvent {
  id: string;
  title: string;
  date: string;
  /** Last day for multi-day events (inclusive). */
  endDate?: string;
  description?: string;
  /** Comes round every year (birthdays and anniversaries). */
  yearly?: boolean;
  /** How often it repeats ('Weekly', 'Monthly', 'Yearly' or 'Every:<n>:<unit>'), and the last day it does. */
  repeat?: string;
  repeatUntil?: string;
  /** Days before to alert (0 is the day itself); each becomes an alarm at 09:00. */
  alertDays?: number[];
}

/** An alarm `days` before an all-day event, at 09:00 local time (all-day alarms count from midnight at the start of the day). */
const alarm = (days: number, title: string): string[] => [
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  `DESCRIPTION:${icsEscape(title)}`,
  days <= 0 ? 'TRIGGER:PT9H' : `TRIGGER:-P${days - 1}DT15H`,
  'END:VALARM',
];

/** The iCalendar rule for something that repeats, e.g. every 6 months until the end of 2027: RRULE:FREQ=MONTHLY;INTERVAL=6;UNTIL=20271231. */
const repeatRule = (repeat: string, until?: string): string => {
  const { every, unit } = parseFrequency(repeat);
  const freq = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[unit];
  return `RRULE:FREQ=${freq}${every > 1 ? `;INTERVAL=${every}` : ''}${until ? `;UNTIL=${compact(until)}` : ''}`;
};

export const buildCalendarICS = (events: IcsEvent[], now: Date = new Date()): string => {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FamilyFlow//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:FamilyFlow',
    'X-WR-TIMEZONE:Asia/Phnom_Penh',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@familyflow.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`,
      // DTEND is exclusive for all-day events
      `DTEND;VALUE=DATE:${nextDay(e.endDate && e.endDate >= e.date ? e.endDate : e.date)}`,
      `SUMMARY:${icsEscape(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []),
      ...(e.yearly ? ['RRULE:FREQ=YEARLY'] : []),
      ...(e.repeat ? [repeatRule(e.repeat, e.repeatUntil)] : []),
      ...(e.alertDays ?? []).flatMap((d) => alarm(d, e.title)),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
};

export const generateCalendarICS = (events: IcsEvent[]) =>
  downloadBlob(new Blob([buildCalendarICS(events)], { type: 'text/calendar;charset=utf-8' }), `FamilyFlow_${todayISO()}.ics`);
