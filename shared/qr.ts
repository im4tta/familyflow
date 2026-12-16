import qrcode from 'qrcode-generator';

/**
 * QR codes for share links and Wi-Fi. The matrix is drawn by the app as an SVG and by the bot as a PNG, so both show the same code.
 * Text is encoded as UTF-8 (a Wi-Fi name can be in Khmer); the error correction level is "M", which survives a scuffed screen or print.
 */

// Without this the library writes characters as Latin-1 and Khmer text would scan as garbage.
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

/** Rows of modules, true where the module is dark. */
export type QrMatrix = boolean[][];

export const qrMatrix = (text: string): QrMatrix => {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
};

/** The quiet zone (blank border) the QR standard asks for, in modules. */
export const QUIET = 4;

/** One SVG path for the dark modules (horizontal runs merged), in a (size + 2 × quiet) square. */
export const qrPath = (m: QrMatrix, quiet = QUIET): { d: string; size: number } => {
  let d = '';
  m.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end++;
      d += `M${x + quiet} ${y + quiet}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  return { d, size: m.length + quiet * 2 };
};
