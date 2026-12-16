import type React from 'react';
import { useEffect, useMemo } from 'react';
import { armBackground } from '../services/backgroundGuard';

/**
 * Floating Lines Background
 * Thin accent-coloured lines drifting across the screen. Each line is a plain element that only has its transform
 * animated, so the phone's GPU does the work; there are no SVG filters or blurs (25 blurred full-screen lines used to
 * use up a phone browser's memory and the page kept crashing). The soft edge is a gradient across the line's width.
 */
const LINES = Array.from({ length: 14 }, (_, n) => ({
  id: n,
  left: `${3 + n * 7.1}%`,
  width: `${6 + (n % 3) * 3}px`,
  opacity: 0.25 + (n % 5) * 0.12,
  animation: `float-line-${n % 3} ${16 + (n % 7) * 3}s ease-in-out ${-n * 2.3}s infinite`,
}));

const FloatingLines: React.FC = () => {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none surface-contained">
      <div aria-hidden="true" className="absolute inset-0 opacity-60 dark:opacity-80">
        {LINES.map((line) => (
          <div
            key={line.id}
            className="absolute -top-[25%] h-[150%] will-change-transform"
            style={{
              left: line.left,
              width: line.width,
              opacity: line.opacity,
              animation: line.animation,
              background: 'linear-gradient(90deg, transparent, rgb(var(--color-primary)) 50%, transparent)',
            }}
          />
        ))}
      </div>
      <style>{`
        @keyframes float-line-0 { 0%, 100% { transform: translate3d(-6vw, 0, 0) rotate(12deg); } 50% { transform: translate3d(6vw, 0, 0) rotate(16deg); } }
        @keyframes float-line-1 { 0%, 100% { transform: translate3d(5vw, 0, 0) rotate(14deg); } 50% { transform: translate3d(-5vw, 0, 0) rotate(10deg); } }
        @keyframes float-line-2 { 0%, 100% { transform: translate3d(0, 0, 0) rotate(8deg); } 50% { transform: translate3d(8vw, 0, 0) rotate(13deg); } }
      `}</style>
    </div>
  );
};

/**
 * Pixel Snow Background
 * Large, glowing falling squares for a tech-retro feel.
 */
const PixelSnow: React.FC = () => {
  const pixels = useMemo(() => {
    return [...Array(120)].map((_, i) => ({
      id: i,
      left: `${Math.random() * 100}%`,
      size: `${Math.random() * 15 + 8}px`,
      delay: `${Math.random() * 6}s`,
      duration: `${Math.random() * 5 + 3}s`,
      opacity: Math.random() * 0.9 + 0.4,
    }));
  }, []);

  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none surface-contained">
      {pixels.map((p) => (
        <div
          key={p.id}
          className="absolute bg-primary rounded-sm shadow-[0_0_25px_rgba(var(--color-primary),1)]"
          style={{
            left: p.left,
            top: '-30px',
            width: p.size,
            height: p.size,
            opacity: p.opacity,
            animation: `pixel-fall-extreme ${p.duration} linear infinite`,
            animationDelay: p.delay,
          }}
        />
      ))}
      <style>{`
        @keyframes pixel-fall-extreme {
          0% { transform: translateY(0) rotate(0deg); opacity: 0; }
          15% { opacity: 1; }
          85% { opacity: 1; }
          100% { transform: translateY(115vh) rotate(1800deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
};

/**
 * Dot Grid Background
 * Large, structural tech grid that dominates the backdrop.
 */
const DotGrid: React.FC = () => {
  return (
    <div className="fixed inset-0 -z-10 pointer-events-none surface-contained">
      <div
        className="w-full h-full opacity-40 dark:opacity-60"
        style={{
          backgroundImage: `radial-gradient(rgb(var(--color-primary)) 4px, transparent 4px)`,
          backgroundSize: '80px 80px',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-br from-primary/15 via-transparent to-primary/15" />
    </div>
  );
};

/**
 * Color Bends Background
 * Massive, liquid-like moving gradients.
 */
const ColorBends: React.FC = () => {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none surface-contained">
      <div className="absolute top-[-35%] left-[-25%] w-[120%] h-[120%] bg-primary/50 blur-[220px] rounded-full animate-float-slow" />
      <div
        className="absolute bottom-[-25%] right-[-20%] w-[100%] h-[100%] bg-rust-600/40 blur-[200px] rounded-full animate-float"
        style={{ animationDelay: '-4s' }}
      />
      <div className="absolute top-[10%] right-[-5%] w-[80%] h-[80%] bg-gilt-400/35 blur-[180px] rounded-full animate-pulse-slow" />
      <div className="absolute inset-0 opacity-20 bg-slate-50/10 dark:bg-slate-900/10" />
    </div>
  );
};

/**
 * Prism Background
 * Sharp, high-contrast geometric shards.
 */
const Prism: React.FC = () => {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none surface-contained">
      <svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" className="opacity-35 dark:opacity-50">
        <polygon points="0,0 90,0 0,90" fill="rgb(var(--color-primary))" className="animate-pulse" style={{ animationDuration: '2s' }} />
        <polygon points="100,0 100,90 10,0" fill="orange" className="animate-pulse" style={{ animationDelay: '0.3s', animationDuration: '3s' }} />
        <polygon points="0,100 0,10 90,100" fill="darkorange" className="animate-pulse" style={{ animationDelay: '0.6s', animationDuration: '4s' }} />
        <polygon points="100,100 10,100 100,10" fill="amber" className="animate-pulse" style={{ animationDelay: '0.9s', animationDuration: '5s' }} />
      </svg>
    </div>
  );
};

const BACKGROUNDS = { 'floating-lines': FloatingLines, 'pixel-snow': PixelSnow, 'dot-grid': DotGrid, 'color-bends': ColorBends, prism: Prism } as const;

/** Single entry point so the app can lazy-load the whole file only when a live background is selected. */
export const LiveBackground: React.FC<{ kind: keyof typeof BACKGROUNDS }> = ({ kind }) => {
  // biome-ignore lint/correctness/useExhaustiveDependencies: each background that starts is counted by the crash guard
  useEffect(() => armBackground(), [kind]);
  const Component = BACKGROUNDS[kind];
  return Component ? <Component /> : null;
};
