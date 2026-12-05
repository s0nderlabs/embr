// Integer money helpers. No floating point anywhere: prices are parsed from decimal strings
// into exact rationals and rounded to a whole cent, half up.

export const U = 1_000_000; // micro-dollars per dollar
export const CENT_U = 10_000; // micro-dollars per cent
export const P_MIN_U = 100_000; // $0.10 per GPU-hour
export const P_MAX_U = 1_000_000_000; // $1,000 per GPU-hour

/** An exact decimal: value = num / 10^scale dollars. */
export interface Dec {
  num: bigint;
  scale: number;
}

/**
 * Parse a price string such as "$4.50", "\\$4.50", "4.5", "$2,182.70", "15.77".
 * Returns null for anything that is not a plain non-negative decimal number.
 */
export function parseDecimal(raw: string): Dec | null {
  let s = raw.trim();
  s = s.replace(/^\\?\$/, "").replace(/^US\$/i, "").trim();
  s = s.replace(/\s*(USD)$/i, "");
  if (!/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/.test(s)) return null;
  s = s.replace(/,/g, "");
  const [whole, frac = ""] = s.split(".");
  if (frac.length > 12) return null;
  return { num: BigInt(whole + frac), scale: frac.length };
}

/** Round (num / 10^scale) / divisor dollars to whole cents, half up, and return micro-dollars. */
export function centsHalfUpU(d: Dec, divisor = 1): number {
  if (divisor <= 0 || !Number.isInteger(divisor)) throw new Error("bad divisor");
  // cents = num * 100 / (10^scale * divisor), rounded half up
  const den = 10n ** BigInt(d.scale) * BigInt(divisor);
  const cents = (d.num * 100n * 2n + den) / (2n * den);
  return Number(cents) * CENT_U;
}

/** cent rounding, half up, of an integer micro-dollar amount */
export function centU(v: number): number {
  if (!Number.isSafeInteger(v) || v < 0) throw new Error("centU: bad value " + v);
  return Math.floor((v + 5_000) / CENT_U) * CENT_U;
}

export function inBounds(v: number): boolean {
  return v >= P_MIN_U && v <= P_MAX_U;
}

/** "4.59" style string from micro-dollars (display only) */
export function usd(v: number): string {
  const cents = Math.floor((v + 5_000) / CENT_U);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
