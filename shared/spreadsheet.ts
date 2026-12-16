import { strFromU8, unzipSync } from 'fflate';

/**
 * Minimal readers for bank statement files: the first sheet of an .xlsx (cell text and numbers only, which is all a
 * statement needs) and CSV. Used by the browser import and by the Telegram bot when a statement file is sent to it.
 */

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

// Excel files may or may not prefix every element with a namespace (ABA's use "x:").
const tag = (name: string) => `(?:\\w+:)?${name}`;
const textRuns = (xml: string) => [...xml.matchAll(new RegExp(`<${tag('t')}(?:\\s[^>]*)?>([^<]*)</${tag('t')}>`, 'g'))].map((m) => decode(m[1])).join('');

const columnIndex = (ref: string) => [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export const readXlsx = (data: Uint8Array): (string | number)[][] => {
  const files = unzipSync(data, { filter: (f) => f.name.startsWith('xl/') && f.name.endsWith('.xml') });
  const sheetName =
    Object.keys(files)
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => Number(/\d+/.exec(a.slice(14))?.[0]) - Number(/\d+/.exec(b.slice(14))?.[0]))[0] ?? '';
  if (!sheetName) throw new Error('This file has no worksheet.');
  const shared = files['xl/sharedStrings.xml']
    ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(new RegExp(`<${tag('si')}>([\\s\\S]*?)</${tag('si')}>`, 'g'))].map((m) => textRuns(m[1]))
    : [];
  const sheet = strFromU8(files[sheetName]);
  const rows: (string | number)[][] = [];
  const cellRe = new RegExp(`<${tag('c')}\\s([^>]*?)(?:/>|>([\\s\\S]*?)</${tag('c')}>)`, 'g');
  for (const row of sheet.matchAll(new RegExp(`<${tag('row')}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag('row')}>`, 'g'))) {
    const out: (string | number)[] = [];
    let next = 0;
    for (const c of row[1].matchAll(cellRe)) {
      const attrs = c[1];
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const index = ref ? columnIndex(ref) : next;
      next = index + 1;
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const body = c[2] ?? '';
      const v = new RegExp(`<${tag('v')}>([^<]*)</${tag('v')}>`).exec(body)?.[1];
      let value: string | number = '';
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textRuns(body);
      else if (type === 'str' || type === 'b' || type === 'e') value = decode(v ?? '');
      else if (v !== undefined) value = Number(v);
      out[index] = value;
    }
    rows.push(Array.from(out, (v) => v ?? ''));
  }
  return rows;
};

/** RFC 4180 CSV (quoted fields, doubled quotes, commas or semicolons). */
export const readCsv = (text: string): string[][] => {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.slice(0, source.indexOf('\n') >>> 0);
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
};

/** Rows of a statement file from its bytes: xlsx files are zip archives ("PK"); everything else is read as CSV text. */
export const readStatementBytes = (buffer: Uint8Array, fileName = ''): (string | number)[][] => {
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return readXlsx(buffer);
  if (/\.xls$/i.test(fileName)) throw new Error('Old .xls files are not supported. Export the statement as .xlsx or .csv.');
  return readCsv(new TextDecoder().decode(buffer));
};
