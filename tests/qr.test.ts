import { describe, expect, it } from 'vitest';
import { qrPng } from '../api/_lib/qrPng';
import { QUIET, qrMatrix, qrPath } from '../shared/qr';
import { decodeQrPng } from './helpers';

describe('QR codes', () => {
  it('makes a square matrix with the three finder squares', () => {
    const m = qrMatrix('https://family.example.com/s/aB3dE5gH7k');
    const n = m.length;
    expect(m.every((row) => row.length === n)).toBe(true);
    // Version 2 (25 modules) or larger, and the 7×7 finder pattern in three corners: a dark ring, a light ring, a dark centre.
    expect((n - 17) % 4).toBe(0);
    for (const [r0, c0] of [
      [0, 0],
      [0, n - 7],
      [n - 7, 0],
    ]) {
      expect(m[r0][c0]).toBe(true);
      expect(m[r0 + 1][c0 + 1]).toBe(false);
      expect(m[r0 + 3][c0 + 3]).toBe(true);
      expect(m[r0 + 6][c0 + 6]).toBe(true);
    }
  });

  it('draws the same dark modules as the matrix has', () => {
    const m = qrMatrix('hello');
    const { d, size } = qrPath(m);
    expect(size).toBe(m.length + QUIET * 2);
    // Rebuild the modules from the path's runs and compare.
    const dark = new Set<string>();
    for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
      for (let i = 0; i < Number(w); i++) dark.add(`${Number(x) + i - QUIET},${Number(y) - QUIET}`);
    const expected = new Set<string>();
    for (const [y, row] of m.entries()) for (const [x, on] of row.entries()) if (on) expected.add(`${x},${y}`);
    expect(dark).toEqual(expected);
  });

  it.each([
    ['a share link', 'https://family.example.com/s/aB3dE5gH7k'],
    ['a Wi-Fi network with a Khmer name', 'WIFI:T:WPA;S:ផ្ទះយើង;P:secret-pass;;'],
    ['a long Wi-Fi password', `WIFI:T:WPA;S:Home5G;P:${'p@ss'.repeat(12)};;`],
  ])('is read back by a real QR decoder: %s', (_name, text) => {
    expect(decodeQrPng(qrPng(qrMatrix(text), 6))).toBe(text);
  });

  it('writes a small PNG', () => {
    expect(qrPng(qrMatrix('https://family.example.com/s/aB3dE5gH7k'), 8).length).toBeLessThan(4000);
  });
});
