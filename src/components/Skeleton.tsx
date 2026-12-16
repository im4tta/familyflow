import type React from 'react';

/**
 * A placeholder block that holds a screen's shape while its data or code loads, so nothing jumps when it arrives. Hidden
 * from screen readers (the surrounding region announces the loading); the sweep is a transform, which stays at 60fps, and
 * stops entirely when the person has asked for reduced motion.
 */
export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => <div aria-hidden="true" className={`skeleton ${className}`} />;
