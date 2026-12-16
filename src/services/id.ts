/**
 * An id for a new record. Random, so two parents saving in the same millisecond (or one tapping twice) never collide, and an
 * id cannot be guessed from the time it was made. `randomUUID` needs a secure page (https or localhost), which an installed
 * app always is; the fallback only exists for old browsers.
 */
export const newId = (): string =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
