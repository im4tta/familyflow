import { zlibSync } from 'fflate';
import { type QrMatrix, QUIET } from '../../shared/qr.js';

/**
 * A QR code as a PNG, for sending in Telegram (which cannot show an SVG). Greyscale, 8 bits, every module `scale` pixels wide,
 * with the quiet zone around it; small enough (a few KB) that nothing needs to be stored.
 */

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

export const qrPng = (m: QrMatrix, scale = 8): Uint8Array => {
  const size = (m.length + QUIET * 2) * scale;
  // Each scanline starts with filter byte 0 (none).
  const raw = new Uint8Array((size + 1) * size).fill(255);
  for (let y = 0; y < size; y++) raw[y * (size + 1)] = 0;
  for (const [r, row] of m.entries()) {
    for (const [c, dark] of row.entries()) {
      if (!dark) continue;
      for (let dy = 0; dy < scale; dy++) {
        const line = ((r + QUIET) * scale + dy) * (size + 1) + 1 + (c + QUIET) * scale;
        raw.fill(0, line, line + scale);
      }
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  header[8] = 8; // bit depth
  header[9] = 0; // greyscale
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  return png;
};
