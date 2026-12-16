import type { LabJudgement } from '@shared/labs';
import type { BmiLevel, BpLevel, PulseLevel, WaistLevel } from '@shared/vitals';

/** How worrying a number is, for its colour: in range, worth watching, out of range, or get help now. */
type Tone = 'good' | 'watch' | 'bad' | 'urgent';

export const BP_TONE: Record<BpLevel, Tone> = { low: 'watch', normal: 'good', elevated: 'watch', stage1: 'bad', stage2: 'bad', crisis: 'urgent' };
export const PULSE_TONE: Record<PulseLevel, Tone> = { low: 'watch', normal: 'good', high: 'watch' };
export const BMI_TONE: Record<BmiLevel, Tone> = { under: 'watch', normal: 'good', over: 'watch', obese: 'bad' };
export const WAIST_TONE: Record<WaistLevel, Tone> = { normal: 'good', high: 'watch' };
export const labTone = (j: LabJudgement | null): Tone => (!j || j.level === 'normal' ? 'good' : j.level === 'borderline' ? 'watch' : 'bad');
/** The words for a lab judgement's key: labLevel_normal, labLevel_out_high… */
export const labLevelKey = (j: LabJudgement) => (j.level === 'normal' ? 'labLevel_normal' : `labLevel_${j.level}_${j.dir}`);

/** The colour of a number. */
export const TONE_TEXT: Record<Tone, string> = {
  good: 'text-green-700 dark:text-green-400',
  watch: 'text-amber-600 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
  urgent: 'text-red-700 dark:text-red-300',
};
/** A soft background with the same colour, for a chip or a cell. */
export const TONE_SOFT: Record<Tone, string> = {
  good: 'bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300',
  watch: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  bad: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  urgent: 'bg-red-600 text-white',
};
/** Chart dots (SVG fill), readable on light and dark. */
export const TONE_DOT: Record<Tone, string> = { good: '#16a34a', watch: '#d97706', bad: '#dc2626', urgent: '#b91c1c' };
