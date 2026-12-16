import type React from 'react';
import { memo, useState } from 'react';

const TONES = ['bg-rust-600', 'bg-gilt-600', 'bg-moss', 'bg-indigo-600', 'bg-ink'];

const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();

/** Photo with an initials fallback, so a missing or broken image never shows a broken-image icon (and nothing is fetched from third parties). */
export const Avatar: React.FC<{ name: string; src?: string | null; size?: number; className?: string }> = memo(({ name, src, size = 36, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const tone = TONES[Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length];
  const style = { width: size, height: size, fontSize: Math.max(11, size * 0.38) };
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={style}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 ${className}`}
      />
    );
  }
  return (
    <span
      style={style}
      aria-hidden="true"
      className={`rounded-full ${tone} text-white font-bold inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {initials(name) || '?'}
    </span>
  );
});
