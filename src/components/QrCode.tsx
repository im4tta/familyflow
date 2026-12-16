import { qrMatrix, qrPath } from '@shared/qr';
import type React from 'react';
import { memo, useMemo } from 'react';

/**
 * A QR code as an SVG (no image to download, nothing leaves the phone). It is always black on white, whatever the theme, because
 * scanners need the contrast and the quiet border.
 */
export const QrCode: React.FC<{ text: string; label: string; size?: number; className?: string }> = memo(({ text, label, size = 208, className = '' }) => {
  const { d, size: n } = useMemo(() => qrPath(qrMatrix(text)), [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" className={`rounded-xl ${className}`}>
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
});
