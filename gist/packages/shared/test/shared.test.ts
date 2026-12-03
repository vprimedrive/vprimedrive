import { describe, it, expect } from 'vitest';
import { validateUsername, formatNaira, parseNairaToKobo, normalizeNgPhone, shareLink } from '../src';

describe('username rules', () => {
  const ok = ['victor', 'amaka_23', 'shop_ade', 'abc', 'a'.repeat(20), 'Victor', '@Tunde'];
  const bad: [string, string][] = [
    ['ab', 'too_short'],
    ['a'.repeat(21), 'too_long'],
    ['1victor', 'must_start_with_letter'],
    ['_victor', 'must_start_with_letter'],
    ['vic-tor', 'invalid_characters'],
    ['vic tor', 'invalid_characters'],
    ['vïctor', 'invalid_characters'],
    ['admin', 'reserved'],
    ['support', 'reserved'],
    ['gist', 'reserved'],
    ['help', 'reserved'],
    ['real_admin_ng', 'reserved'],
  ];
  it.each(ok)('accepts %s', (u) => expect(validateUsername(u).ok).toBe(true));
  it.each(bad)('rejects %s (%s)', (u, problem) => {
    const r = validateUsername(u);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toBe(problem);
  });
  it('normalises case and the @ prefix', () => {
    const r = validateUsername('@VicTor');
    expect(r).toEqual({ ok: true, username: 'victor' });
  });
});

describe('money', () => {
  it('formats kobo as naira', () => {
    expect(formatNaira(500000)).toBe('₦5,000');
    expect(formatNaira(123456789)).toBe('₦1,234,567.89');
    expect(formatNaira(50)).toBe('₦0.50');
    expect(formatNaira(-2000000)).toBe('-₦20,000');
    expect(formatNaira(100, { showKobo: true })).toBe('₦1.00');
  });
  it('parses naira input without floats', () => {
    expect(parseNairaToKobo('5,000')).toBe(500000);
    expect(parseNairaToKobo('₦5000.5')).toBe(500050);
    expect(parseNairaToKobo('0.01')).toBe(1);
    expect(parseNairaToKobo('0.1')).toBe(10);
    expect(parseNairaToKobo('abc')).toBeNull();
    expect(parseNairaToKobo('1.234')).toBeNull();
  });
  it('rejects non-integer kobo', () => expect(() => formatNaira(1.5)).toThrow());
});

describe('phones', () => {
  it('normalises Nigerian numbers', () => {
    for (const p of ['08031234567', '8031234567', '2348031234567', '+234 803 123 4567'])
      expect(normalizeNgPhone(p)).toBe('+2348031234567');
    expect(normalizeNgPhone('0603123456')).toBeNull();
    expect(normalizeNgPhone('12345')).toBeNull();
  });
});

it('builds share links', () => expect(shareLink('victor')).toBe('https://gist.me/@victor'));
