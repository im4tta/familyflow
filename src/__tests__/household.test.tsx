import { qrMatrix, qrPath } from '@shared/qr';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QrCode } from '../components/QrCode';
import { ListRow } from '../components/UI';

describe('household screens', () => {
  it('draws a QR code as an SVG with a name for screen readers and the same modules the matrix has', () => {
    const html = renderToStaticMarkup(<QrCode text="https://family.example.com/s/aB3dE5gH7k" label="QR code for the link" size={160} />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="QR code for the link"');
    const { d, size } = qrPath(qrMatrix('https://family.example.com/s/aB3dE5gH7k'));
    expect(html).toContain(`viewBox="0 0 ${size} ${size}"`);
    expect(html).toContain(`d="${d}"`);
    // Black on white whatever the theme: scanners need the contrast.
    expect(html).toContain('fill="#fff"');
    expect(html).toContain('fill="#000"');
  });

  it('a contact row opens the contact for editing and still has its own phone link (a link is never inside a button)', () => {
    const html = renderToStaticMarkup(
      <ListRow title="Dr. Sok" subtitle="Doctor" onClick={() => {}} trailing={<a href="tel:+85512999888">+855 12 999 888</a>} />,
    );
    expect(html).toContain('href="tel:+85512999888"');
    // The row's cover button and the link are siblings, not parent and child.
    expect(/<button[^>]*>[^<]*<a\b/.test(html)).toBe(false);
  });
});
