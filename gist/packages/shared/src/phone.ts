/**
 * Nigerian phone numbers. Accepts 0803..., 803..., 234803..., +234803...
 * and returns E.164 (+2348031234567), or null if it is not a valid NG mobile.
 */
export function normalizeNgPhone(input: string): string | null {
  let d = input.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('234')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  // NG mobiles: 10 digits after the country code, starting 7, 8 or 9.
  if (!/^[789][01]\d{8}$/.test(d)) return null;
  return `+234${d}`;
}

export function maskPhone(e164: string): string {
  return e164.slice(0, 7) + '****' + e164.slice(-3);
}
