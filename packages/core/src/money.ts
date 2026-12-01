/**
 * All money in VPrime Drive is stored and computed as integer kobo
 * (1 Naira = 100 kobo). Never use floating point for amounts.
 */
export type Kobo = number;

export const KOBO_PER_NAIRA = 100;

export function nairaToKobo(naira: number): Kobo {
  // Accepts user input such as 300 or 299.5; rounds to the nearest kobo.
  return Math.round(naira * KOBO_PER_NAIRA);
}

export function koboToNaira(kobo: Kobo): number {
  return kobo / KOBO_PER_NAIRA;
}

/** Integer division rounding half up, for non-negative integers. */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
    throw new Error("divRoundHalfUp expects safe integers");
  }
  if (denominator <= 0) throw new Error("denominator must be positive");
  if (numerator < 0) return -divRoundHalfUp(-numerator, denominator);
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
}

/**
 * Format kobo as Naira, e.g. 300000 -> "₦3,000" and 83 -> "₦0.83".
 * Whole-Naira amounts drop the decimals unless `alwaysDecimals` is set.
 */
export function formatNaira(kobo: Kobo, opts: { alwaysDecimals?: boolean } = {}): string {
  const negative = kobo < 0;
  const abs = Math.abs(Math.round(kobo));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const showFrac = opts.alwaysDecimals || frac !== 0;
  const body = showFrac ? `${wholeStr}.${frac.toString().padStart(2, "0")}` : wholeStr;
  return `${negative ? "-" : ""}₦${body}`;
}
