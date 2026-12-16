import type { GlucoseLevel } from '@shared/glucose';

/** The colour of a reading's number: green in range, amber a little high, red high or low. */
export const LEVEL_TEXT: Record<GlucoseLevel, string> = {
  veryLow: 'text-red-700 dark:text-red-300',
  low: 'text-red-600 dark:text-red-400',
  normal: 'text-green-700 dark:text-green-400',
  elevated: 'text-amber-600 dark:text-amber-400',
  high: 'text-red-600 dark:text-red-400',
};

/** A log book cell's background, the same colours softened. */
export const LEVEL_CELL: Record<GlucoseLevel, string> = {
  veryLow: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  low: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  normal: 'bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300',
  elevated: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  high: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
};

/** The chart's dot colours (SVG fill), readable on light and dark. */
export const LEVEL_DOT: Record<GlucoseLevel, string> = {
  veryLow: '#dc2626',
  low: '#ef4444',
  normal: '#16a34a',
  elevated: '#d97706',
  high: '#dc2626',
};
