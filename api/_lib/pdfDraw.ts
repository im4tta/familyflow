import type PDFDocument from 'pdfkit';
import { KHMER_BOLD_WOFF, KHMER_REGULAR_WOFF, LATIN_BOLD_WOFF, LATIN_REGULAR_WOFF } from './reportFonts.js';

/**
 * What FamilyFlow's PDFs (the monthly report, the illness summary for the doctor) are drawn with: an A4 page, the colours, and text
 * that mixes Khmer and Latin. Khmer needs real shaping (stacked consonants, vowels around them), which PDFKit's font engine does,
 * so the Kantumruy Pro faces are embedded (reportFonts.ts) and each piece of text is drawn in the face that has its letters.
 */

export const COLORS = {
  ink: '#0f172a',
  muted: '#64748b',
  line: '#e2e8f0',
  panel: '#f1f5f9',
  primary: '#6d4bd6',
  primarySoft: '#ede9fe',
  red: '#dc2626',
  amber: '#b45309',
  orange: '#c2410c',
  green: '#15803d',
};
export const PAGE = { width: 595.28, height: 841.89, margin: 40 };
export const CONTENT = PAGE.width - PAGE.margin * 2;
export const FOOTER_AT = PAGE.height - 34;

const KHMER = /[ក-៿᧠-᧿]/;
/** Splits text into pieces that are Khmer script and pieces that are not (spaces between Khmer words stay with the Khmer). */
const runsOf = (text: string): { text: string; khmer: boolean }[] => {
  const out: { text: string; khmer: boolean }[] = [];
  for (const ch of text) {
    const khmer = KHMER.test(ch) || (ch === ' ' && out.at(-1)?.khmer === true);
    if (out.length && out.at(-1)?.khmer === khmer) (out.at(-1) as { text: string }).text += ch;
    else out.push({ text: ch, khmer });
  }
  return out;
};

type Style = { size?: number; bold?: boolean; color?: string };

/** A new A4 document with the fonts, the text helpers, and `done`: the finished file once `doc.end()` is called. */
export const startPdf = async (title: string) => {
  const { default: Document } = (await import('pdfkit')) as unknown as { default: typeof PDFDocument };
  const doc = new Document({ size: 'A4', margin: PAGE.margin, bufferPages: true, info: { Title: title, Author: 'FamilyFlow', Creator: 'FamilyFlow' } });
  doc.registerFont('km', Buffer.from(KHMER_REGULAR_WOFF, 'base64'));
  doc.registerFont('kmb', Buffer.from(KHMER_BOLD_WOFF, 'base64'));
  doc.registerFont('la', Buffer.from(LATIN_REGULAR_WOFF, 'base64'));
  doc.registerFont('lab', Buffer.from(LATIN_BOLD_WOFF, 'base64'));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const face = (khmer: boolean, bold: boolean) => (khmer ? (bold ? 'kmb' : 'km') : bold ? 'lab' : 'la');

  const widthOf = (text: string, { size = 10, bold = false }: Style = {}) =>
    runsOf(text).reduce((sum, r) => sum + doc.font(face(r.khmer, bold)).fontSize(size).widthOfString(r.text), 0);

  /** Cuts text to fit a width, with an ellipsis. */
  const clip = (text: string, width: number, style: Style = {}) => {
    if (widthOf(text, style) <= width) return text;
    let cut = Array.from(text);
    while (cut.length > 1 && widthOf(`${cut.join('')}…`, style) > width) cut = cut.slice(0, -1);
    return `${cut.join('').trimEnd()}…`;
  };

  /**
   * Splits text into lines no wider than `width`. Breaks at spaces, and inside a run with no spaces (Khmer is written without spaces
   * between words) at word boundaries, else between letters, so nothing is ever cut off.
   */
  const wrap = (text: string, width: number, style: Style = {}): string[] => {
    const words = new Intl.Segmenter('km', { granularity: 'word' });
    const letters = new Intl.Segmenter('km', { granularity: 'grapheme' });
    // The pieces a line may break between: words, and the letters of a word too long for a line on its own.
    const pieces = [...words.segment(text)].flatMap(({ segment }) =>
      widthOf(segment, style) <= width ? [segment] : [...letters.segment(segment)].map((g) => g.segment),
    );
    const lines: string[] = [];
    let line = '';
    for (const piece of pieces) {
      if (!line || widthOf(line + piece, style) <= width) line += piece;
      else {
        lines.push(line.trimEnd());
        line = piece.trimStart();
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
    return lines;
  };

  /** Draws one line of text with its left edge (or right, or middle) at x, and its top at y. */
  const put = (text: string, x: number, y: number, style: Style & { align?: 'left' | 'right' | 'center' } = {}) => {
    const { size = 10, bold = false, color = COLORS.ink, align = 'left' } = style;
    const total = widthOf(text, { size, bold });
    let at = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    for (const r of runsOf(text)) {
      doc.font(face(r.khmer, bold)).fontSize(size).fillColor(color).text(r.text, at, y, { lineBreak: false });
      at += doc.widthOfString(r.text);
    }
  };

  /** A thin line across the page at y. */
  const rule = (y: number) =>
    doc
      .moveTo(PAGE.margin, y)
      .lineTo(PAGE.margin + CONTENT, y)
      .lineWidth(0.5)
      .strokeColor(COLORS.line)
      .stroke();

  /** On every page: a line, the words on the left and "Page 1 / 2" on the right. */
  const footers = (left: string, page: string) => {
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(pages.start + i);
      rule(FOOTER_AT - 6);
      put(left, PAGE.margin, FOOTER_AT, { size: 8.5, color: COLORS.muted });
      put(`${page} ${i + 1} / ${pages.count}`, PAGE.margin + CONTENT, FOOTER_AT, { size: 8.5, color: COLORS.muted, align: 'right' });
    }
  };

  return { doc, done, widthOf, clip, wrap, put, rule, footers };
};
