/** The rules for a new password, shared by the server (which enforces them) and the form (which explains them as you type). */

export const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 200;

export type PasswordProblem = 'short' | 'long' | 'username' | 'repeated' | 'common';

// Passwords that pass a length rule and are still the first thing anyone tries.
const COMMON = [
  '123456789012',
  '1234567890123',
  '111111111111',
  'password1234',
  'password12345',
  'passwordpassword', // gitleaks:allow (a weak password the app refuses, not a secret)
  'qwertyuiop12',
  'qwertyuiopasdf',
  'iloveyou1234',
  'welcome12345',
  'administrator',
  'changemeplease',
  'change-me-please',
  'change-me-too!',
  'letmein123456',
  'abcdefghijkl',
  'familyflow123',
  'familyflow1234',
];

/** What is wrong with a new password, or null when it is acceptable. Length is counted in characters, so Khmer text counts fairly. */
export const passwordProblem = (password: string, username = ''): PasswordProblem | null => {
  const chars = Array.from(password);
  if (chars.length < MIN_PASSWORD_LENGTH) return 'short';
  if (chars.length > MAX_PASSWORD_LENGTH) return 'long';
  const lower = password.toLowerCase();
  const name = username.trim().toLowerCase();
  if (name.length >= 3 && lower.includes(name)) return 'username';
  if (new Set(chars).size <= 2) return 'repeated';
  if (COMMON.includes(lower)) return 'common';
  return null;
};
