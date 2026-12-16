/** A short tap of vibration where the device supports it (Android); silently nothing elsewhere. */
export const haptic = (pattern: number | number[] = 10) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // not supported
  }
};
