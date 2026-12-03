/**
 * @username rules (shared by the API and the mobile app):
 * 3–20 characters, lowercase letters, digits and underscores, starts with a
 * letter, unique and case-insensitive, not a reserved word.
 */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;

export const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'support', 'help', 'helpdesk', 'gist', 'gistapp', 'gist_app',
  'root', 'system', 'official', 'staff', 'team', 'security', 'safety', 'verify', 'verified',
  'pay', 'payment', 'payments', 'wallet', 'bank', 'cbn', 'nibss', 'paystack', 'flutterwave',
  'moderator', 'mod', 'api', 'www', 'app', 'me', 'settings', 'login', 'signup', 'register',
  'null', 'undefined', 'anonymous', 'customer_care', 'customercare', 'billing', 'refund',
  'refunds', 'escrow', 'safebuy', 'safe_buy', 'ajo', 'esusu', 'info', 'contact', 'about',
]);

/** Words that may not appear anywhere in a handle (impersonation risk). */
const RESERVED_FRAGMENTS = ['admin', 'support', 'gistofficial', 'customercare', 'customer_care'];

export type UsernameProblem =
  | 'too_short'
  | 'too_long'
  | 'must_start_with_letter'
  | 'invalid_characters'
  | 'reserved';

export function normalizeUsername(input: string): string {
  return input.trim().replace(/^@/, '').toLowerCase();
}

export function validateUsername(input: string): { ok: true; username: string } | { ok: false; problem: UsernameProblem; message: string } {
  const u = normalizeUsername(input);
  if (u.length < USERNAME_MIN) return { ok: false, problem: 'too_short', message: `At least ${USERNAME_MIN} characters, please.` };
  if (u.length > USERNAME_MAX) return { ok: false, problem: 'too_long', message: `${USERNAME_MAX} characters max.` };
  if (!/^[a-z]/.test(u)) return { ok: false, problem: 'must_start_with_letter', message: 'Start with a letter.' };
  if (!USERNAME_PATTERN.test(u)) return { ok: false, problem: 'invalid_characters', message: 'Only letters, numbers and underscores.' };
  if (RESERVED_USERNAMES.has(u) || RESERVED_FRAGMENTS.some((f) => u.includes(f)))
    return { ok: false, problem: 'reserved', message: 'That one is reserved. Try another.' };
  return { ok: true, username: u };
}
