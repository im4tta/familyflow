import { type IllnessSummary, illnessSummary, REPORT_WORDS, type ReportLang } from '../../shared/illnessReport.js';
import { feverLevel } from '../../shared/medicineGuide.js';
import type { Db } from './db.js';
import { fileHeaders, HttpError, type Req, type Res, sendJson } from './http.js';
import { reportInputOf } from './illness.js';
import { COLORS, CONTENT, FOOTER_AT, PAGE, startPdf } from './pdfDraw.js';
import { throttle } from './rateLimit.js';
import { requireUser } from './session.js';
import { sendDocument, telegramConfigured } from './telegram.js';

/**
 * The summary of an illness for the doctor as a one- or two-page PDF (A4, in Khmer or English): the patient, the temperatures with
 * a chart, the medicines, the symptoms and notes, and everything written down day by day. The same facts as the text summary
 * (shared/illnessReport.ts), laid out to print or show on a phone at the clinic.
 */

const tempColor = (c: number) => {
  const level = feverLevel(c);
  return level === 'normal' ? COLORS.green : level === 'raised' ? COLORS.amber : level === 'fever' ? COLORS.orange : COLORS.red;
};

export const renderIllnessPdf = async (s: IllnessSummary): Promise<Buffer> => {
  const w = REPORT_WORDS[s.lang];
  const { doc, done, widthOf, wrap, put, rule, footers } = await startPdf(`${s.title} · ${s.person}`);
  const left = PAGE.margin;
  const right = PAGE.margin + CONTENT;

  let y = PAGE.margin;
  const room = (height: number) => {
    if (y + height > FOOTER_AT - 8) {
      doc.addPage();
      y = PAGE.margin;
    }
  };
  /** A section's title, kept on the same page as the first `follow` points of what comes under it. */
  const heading = (text: string, follow = 30) => {
    room(38 + follow);
    y += 10;
    doc.roundedRect(left, y, 4, 18, 2).fill(COLORS.primary);
    put(text, left + 12, y + 1, { size: 13.5, bold: true });
    y += 28;
  };
  const paragraph = (text: string, x = left, size = 10.5, color: string = COLORS.ink) => {
    for (const line of wrap(text, right - x, { size })) {
      room(17);
      put(line, x, y, { size, color });
      y += 16;
    }
  };

  // ---------- the title ----------
  doc.roundedRect(left, y, CONTENT, 92, 14).fill(COLORS.primary);
  put('FamilyFlow', left + 20, y + 14, { size: 10.5, bold: true, color: '#ddd6fe' });
  put(s.heading, left + 20, y + 30, { size: 18, bold: true, color: '#ffffff' });
  put(s.person, left + 20, y + 58, { size: 12, bold: true, color: '#ffffff' });
  put(`${s.title} · ${s.when}`, left + 20, y + 74, { size: 10, color: '#ede9fe' });
  y += 108;

  // ---------- temperature ----------
  heading(w.temperature);
  if (!s.temperature) paragraph(w.noTemp, left, 10.5, COLORS.muted);
  else {
    room(70);
    const card = (x: number, label: string, celsius: number, at: string) => {
      const width = CONTENT / 2 - 6;
      doc.roundedRect(x, y, width, 60, 10).fill(COLORS.panel);
      put(label, x + 14, y + 10, { size: 9.5, bold: true, color: COLORS.muted });
      put(`${celsius.toFixed(1)} °C`, x + 14, y + 24, { size: 20, bold: true, color: tempColor(celsius) });
      put(at, x + width - 14, y + 31, { size: 9, color: COLORS.muted, align: 'right' });
    };
    card(left, w.highest, s.temperature.highest.celsius, s.temperature.highest.at);
    card(left + CONTENT / 2 + 6, w.latest, s.temperature.latest.celsius, s.temperature.latest.at);
    y += 70;

    // A chart of every reading, with the fever line at 38 °C.
    if (s.readings.length >= 2) {
      room(140);
      const top = y + 6;
      const height = 104;
      const x0 = left + 30;
      const width = CONTENT - 30;
      const lo = Math.min(36, Math.floor(Math.min(...s.readings.map((r) => r.celsius))));
      const hi = Math.max(40, Math.ceil(Math.max(...s.readings.map((r) => r.celsius))));
      const first = s.readings[0].at;
      const span = Math.max(1, (s.readings.at(-1) as { at: number }).at - first);
      const xOf = (at: number) => x0 + ((at - first) / span) * width;
      const yOf = (c: number) => top + height - ((c - lo) / (hi - lo)) * height;
      for (let c = lo; c <= hi; c++) {
        doc
          .moveTo(x0, yOf(c))
          .lineTo(x0 + width, yOf(c))
          .lineWidth(c === 38 ? 0.8 : 0.4)
          .strokeColor(c === 38 ? '#fdba74' : COLORS.line)
          .stroke();
        put(`${c}°`, left, yOf(c) - 5, { size: 8, color: c === 38 ? COLORS.orange : COLORS.muted });
      }
      s.readings.forEach((r, i) => {
        if (i === 0) doc.moveTo(xOf(r.at), yOf(r.celsius));
        else doc.lineTo(xOf(r.at), yOf(r.celsius));
      });
      doc.lineWidth(1.6).strokeColor(COLORS.primary).stroke();
      for (const r of s.readings) doc.circle(xOf(r.at), yOf(r.celsius), 2.6).fill(tempColor(r.celsius));
      y = top + height + 6;
      put(s.readings[0].label, x0, y, { size: 8.5, color: COLORS.muted });
      put(w.readings(s.temperature.count), x0 + width / 2, y, { size: 8.5, color: COLORS.muted, align: 'center' });
      put((s.readings.at(-1) as { label: string }).label, right, y, { size: 8.5, color: COLORS.muted, align: 'right' });
      y += 18;
    }
  }

  // ---------- medicine ----------
  heading(w.medicine);
  if (!s.medicines.length) paragraph(w.noMedicine, left, 10.5, COLORS.muted);
  for (const m of s.medicines) {
    room(52);
    const tag = m.home ? w.home : w.prescribed;
    const tagWidth = widthOf(tag, { size: 8.5, bold: true }) + 14;
    doc.roundedRect(right - tagWidth, y - 1, tagWidth, 15, 7).fill(m.home ? COLORS.primarySoft : '#dcfce7');
    put(tag, right - tagWidth / 2, y + 1.5, { size: 8.5, bold: true, color: m.home ? COLORS.primary : COLORS.green, align: 'center' });
    put(wrap(m.name, CONTENT - tagWidth - 10, { size: 11, bold: true })[0] ?? m.name, left, y, { size: 11, bold: true });
    y += 17;
    put([m.amount, w.doses(m.doses)].filter(Boolean).join('  ·  '), left, y, { size: 10 });
    y += 15;
    put(m.span, left, y, { size: 9.5, color: COLORS.muted });
    y += 14;
    rule(y);
    y += 8;
  }

  // ---------- symptoms and notes ----------
  if (s.symptoms.length) {
    heading(w.symptoms);
    paragraph(s.symptoms.join(', '));
  }
  if (s.notes.length) {
    heading(w.notes);
    for (const n of s.notes) {
      const lines = wrap(n, CONTENT - 12, { size: 10.5 });
      lines.forEach((line, i) => {
        room(17);
        if (i === 0) doc.circle(left + 3, y + 7, 1.8).fill(COLORS.muted);
        put(line, left + 12, y, { size: 10.5 });
        y += 16;
      });
      y += 2;
    }
  }

  // ---------- day by day ----------
  if (s.days.length) {
    heading(w.dayByDay, 26 + 16 * Math.min(3, s.days[0].entries.length));
    for (const d of s.days) {
      // The day's heading with at least its first few lines, never alone at the bottom of a page.
      room(26 + 16 * Math.min(3, d.entries.length));
      doc.roundedRect(left, y, CONTENT, 20, 6).fill(COLORS.panel);
      put(d.day, left + 10, y + 4, { size: 10, bold: true });
      y += 26;
      for (const e of d.entries) {
        const lines = wrap(e.text, CONTENT - 96, { size: 10 });
        room(16 * lines.length + 2);
        put(e.time, left + 10, y, { size: 9.5, color: COLORS.muted });
        doc.circle(left + 80, y + 6.5, 3).fill(e.kind === 'dose' ? COLORS.primary : tempColor(e.celsius ?? 37));
        lines.forEach((line, i) => {
          put(line, left + 92, y, { size: 10, bold: i === 0 && e.kind === 'temp' && e.celsius != null && e.celsius >= 38 });
          y += 16;
        });
      }
      y += 6;
    }
  }

  footers(s.footer, w.page);
  doc.end();
  return done;
};

/** "Fever-Vichea-2026-11-30.pdf": what the file is called when saved. */
export const illnessFileName = (title: string, who: string, day: string) =>
  `${[title, who, day]
    .map((p) => p.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, ''))
    .filter(Boolean)
    .join('-')}.pdf`;

const LANG = (v: unknown): ReportLang => (v === 'en' ? 'en' : 'km');

/** The PDF of an illness and its file name, for the person asking (after their limit on reports is checked). */
const makePdf = async (db: Db, username: string, id: string, lang: ReportLang) => {
  await throttle(db, `report|${username}`, { max: 20, windowMinutes: 60, message: 'Too many reports in the last hour. Try again later.' });
  const input = id ? await reportInputOf(db, id, lang, new Date()) : null;
  if (!input) throw new HttpError(404, 'That illness is not in Health any more', 'not_found');
  return { input, pdf: await renderIllnessPdf(illnessSummary(input)), name: illnessFileName(input.illness.title, input.who, input.illness.date) };
};

/**
 * GET /api/report/illness?id=…&lang=km: the summary of one illness for the doctor, as a PDF. Anyone signed in to the family can
 * download it (a caregiver may be the one at the clinic).
 */
export const getIllnessPdf = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
  const { input, pdf, name } = await makePdf(db, user.username, params.get('id') ?? '', LANG(params.get('lang')));
  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  fileHeaders(res, 'pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="FamilyFlow-${input.illness.date}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(pdf);
};

/**
 * POST /api/report/illness/telegram {id, lang}: the same PDF sent to the person's own Telegram chat with the bot. Inside the
 * Telegram Mini App a file cannot be downloaded, so this is how it arrives there, ready to forward to the doctor.
 */
export const postIllnessPdfToTelegram = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (!telegramConfigured()) throw new HttpError(503, 'The Telegram bot is not set up', 'telegram_unconfigured');
  const chats = await db.query<{ chat_id: string }>(`SELECT chat_id FROM telegram_chats WHERE username = $1`, [user.username]);
  if (!chats.length) throw new HttpError(400, 'Connect Telegram first (Settings → Telegram)', 'no_chat');
  const body = (req.body ?? {}) as { id?: unknown; lang?: unknown };
  const { input, pdf, name } = await makePdf(db, user.username, typeof body.id === 'string' ? body.id : '', LANG(body.lang));
  for (const c of chats) await sendDocument(Number(c.chat_id), name, pdf, `📄 ${input.illness.title} · ${input.who}`, 'application/pdf');
  sendJson(res, 200, { ok: true });
};
