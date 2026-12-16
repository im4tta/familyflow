import { describe, expect, it } from 'vitest';
import { startPdf } from '../api/_lib/pdfDraw';

describe('text in the PDFs', () => {
  it('wraps Khmer written without spaces onto more lines, losing nothing', async () => {
    const { wrap, widthOf, doc } = await startPdf('test');
    const note = 'កូនក្អួតនិងរាគតាំងពីព្រឹកមិនព្រមញ៉ាំអ្វីទាំងអស់ហើយផឹកទឹកបន្តិចបន្តួចប៉ុណ្ណោះគ្រុនក្តៅខ្លាំងនៅពេលយប់';
    const lines = wrap(note, 120, { size: 10.5 });
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('')).toBe(note);
    for (const l of lines) expect(widthOf(l, { size: 10.5 })).toBeLessThanOrEqual(120);
    // English still breaks at spaces.
    expect(wrap('Avoid ibuprofen until dengue is ruled out by the doctor.', 120, { size: 10.5 }).join(' ')).toBe(
      'Avoid ibuprofen until dengue is ruled out by the doctor.',
    );
    doc.end();
  });
});
