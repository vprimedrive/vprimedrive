/**
 * Money helpers. All amounts are integer kobo (₦1 = 100 kobo). Never floats.
 */
export type Kobo = number;

export const KOBO_PER_NAIRA = 100;

export function assertKobo(n: number): asserts n is Kobo {
  if (!Number.isSafeInteger(n)) throw new Error(`Amount must be an integer number of kobo, got ${n}`);
}

/** ₦5,000 or ₦5,000.50. Pass { kobo: true } to always show 2 decimals. */
export function formatNaira(kobo: Kobo, opts: { showKobo?: boolean; sign?: boolean } = {}): string {
  assertKobo(kobo);
  const neg = kobo < 0;
  const abs = Math.abs(kobo);
  const naira = Math.trunc(abs / 100);
  const k = abs % 100;
  const whole = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = opts.showKobo || k !== 0 ? '.' + k.toString().padStart(2, '0') : '';
  const sign = neg ? '-' : opts.sign && kobo > 0 ? '+' : '';
  return `${sign}₦${whole}${frac}`;
}

/** Parses user input like "5,000", "₦5000.5", "5000.50" into kobo, without floats. */
export function parseNairaToKobo(input: string): Kobo | null {
  const s = input.replace(/[₦,\s]/g, '');
  const m = /^(\d{1,12})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const naira = parseInt(m[1]!, 10);
  const k = parseInt((m[2] ?? '').padEnd(2, '0') || '0', 10);
  return naira * 100 + k;
}

export const naira = (n: number): Kobo => {
  const k = n * 100;
  assertKobo(k);
  return k;
};
