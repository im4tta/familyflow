import { randomInt } from 'node:crypto';

/** No look-alikes (0/O, 1/l/I), so a code read aloud or typed from a screen is not misheard. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random code of `length` letters and digits from a cryptographic source: 10 characters are about 58 bits, out of reach of guessing. */
export const randomToken = (length = 10): string => Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
