// Display helpers. Integer math only (bigint), never floats, so what the UI shows is exactly
// what the program computes. Inputs accept the wire strings (Micro, Units, Lamports) directly.
import { civilFromDays } from "./math";
import type { DayId, MonthIndex } from "./types";

type IntLike = string | number | bigint;

const U = 1_000_000n;
const LAMPORTS_PER_SOL = 1_000_000_000n;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function toBig(v: IntLike): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error(`format: expected an integer, got ${v}`);
    return BigInt(v);
  }
  if (!/^-?\d+$/.test(v)) throw new Error(`format: expected a decimal integer string, got "${v}"`);
  return BigInt(v);
}

function groupThousands(s: string): string {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Fixed-point render of an integer with `scale` decimals, rounded half away from zero to `decimals`. */
function fixed(v: bigint, scaleDigits: number, decimals: number, group = true): string {
  const neg = v < 0n;
  let a = neg ? -v : v;
  const drop = scaleDigits - decimals;
  if (drop > 0) {
    const f = 10n ** BigInt(drop);
    a = (a + f / 2n) / f;
  } else if (drop < 0) {
    a = a * 10n ** BigInt(-drop);
  }
  const s = a.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals) || "0";
  const frac = decimals > 0 ? "." + s.slice(s.length - decimals) : "";
  const out = (group ? groupThousands(whole) : whole) + frac;
  return (neg && a !== 0n ? "-" : "") + out;
}

export interface UsdOpts {
  /** Digits after the point. Default 2. */
  decimals?: number;
  /** Prefix "+" on positive values (PnL). */
  sign?: boolean;
  /** "$1.2K", "$3.4M" for large values. */
  compact?: boolean;
}

/** Micro-dollars to "$4.59". usd("4590000") === "$4.59"; usd("-1250000", {sign:true}) === "-$1.25". */
export function usd(micro: IntLike, opts: UsdOpts = {}): string {
  const v = toBig(micro);
  const decimals = opts.decimals ?? 2;
  const neg = v < 0n;
  const a = neg ? -v : v;
  let body: string;
  if (opts.compact && a >= 1_000n * U) {
    const units: [bigint, string][] = [[1_000_000_000n * U, "B"], [1_000_000n * U, "M"], [1_000n * U, "K"]];
    const [div, suffix] = units.find(([d]) => a >= d)!;
    // one decimal: a / div with 1 digit
    body = fixed((a * 10n) / div, 1, 1, false).replace(/\.0$/, "") + suffix;
  } else {
    body = fixed(a, 6, decimals);
  }
  // sign follows the rendered value: dust that rounds to $0.00 gets no sign
  const shown = /[1-9]/.test(body);
  const prefix = neg && shown ? "-" : opts.sign && !neg && shown ? "+" : "";
  return `${prefix}$${body}`;
}

/** "$4.59/hr" style price per GPU-hour. */
export function perHour(micro: IntLike, decimals = 2): string {
  return `${usd(micro, { decimals })}/hr`;
}

/** Token base units to a plain number string: tokens("12500000") === "12.5". Trailing zeros trimmed. */
export function tokens(units: IntLike, maxDecimals = 4): string {
  const s = fixed(toBig(units), 6, maxDecimals);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** "12.5 GPU-hours" / "1 GPU-hour". */
export function gpuHours(units: IntLike): string {
  const t = tokens(units);
  return `${t} GPU-hour${t === "1" ? "" : "s"}`;
}

/** Lamports to "0.0050 SOL". */
export function sol(lamports: IntLike, decimals = 4): string {
  return `${fixed(toBig(lamports), 9, decimals)} SOL`;
}

/** Basis points to "1.25%". */
export function bps(v: number, decimals = 2): string {
  return `${fixed(BigInt(Math.round(v)), 2, decimals, false)}%`;
}

function parseFixed6(input: string, allowDollar: boolean, what: string): string {
  let s = input.trim().replace(/[,\s]/g, "");
  if (allowDollar) s = s.replace(/^(-?)\$/, "$1");
  const m = /^(-)?(\d*)(?:\.(\d{0,6}))?$/.exec(s);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) throw new Error(`${what}: not a valid amount: "${input}"`);
  const v = BigInt(m[2] || "0") * U + BigInt((m[3] ?? "").padEnd(6, "0"));
  return (m[1] ? -v : v).toString();
}

/** Parse user input like "4.6", "$1,250.25" to micro-dollars (string). Throws on junk or more than 6 decimals. */
export function parseUsd(input: string): string {
  return parseFixed6(input, true, "parseUsd");
}

/** Parse a token amount like "12.5" to base units (string). */
export function parseTokens(input: string): string {
  return parseFixed6(input, false, "parseTokens");
}

/** Round micro-dollars DOWN (toward minus infinity) to a positive step (TICK = 10_000, GRID = 50_000). */
export function floorTo(micro: IntLike, step: IntLike): string {
  const v = toBig(micro);
  const s = toBig(step);
  if (s <= 0n) throw new Error(`floorTo: step must be positive, got ${s}`);
  const q = v / s; // bigint division truncates toward zero
  return ((v % s !== 0n && v < 0n ? q - 1n : q) * s).toString();
}

/** Round base units DOWN to a step (TRADE_LOT = 10_000, LOT = 100). */
export const floorUnits = floorTo;

// ---------------------------------------------------------------------------
// Calendar labels. The calendar math itself (daysFromCivil, civilFromDays, monthIndex, firstDayOf,
// daysIn) lives in math.ts (DESIGN.md section 2); import it from there.

/** "2026-12-06" for a day id. */
export function isoDate(day: DayId): string {
  const { y, m, d } = civilFromDays(day);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "Dec 6, 2026" (or "Dec 6" with year: false). */
export function dayLabel(day: DayId, year = true): string {
  const { y, m, d } = civilFromDays(day);
  return `${MONTHS[m - 1]!.slice(0, 3)} ${d}${year ? `, ${y}` : ""}`;
}

/** "January 2027" for 24324. `short` gives "Jan 2027". */
export function monthLabel(mi: MonthIndex, short = false): string {
  const y = Math.floor(mi / 12);
  const name = MONTHS[mi % 12]!;
  return `${short ? name.slice(0, 3) : name} ${y}`;
}

// ---------------------------------------------------------------------------
// Misc

/** "Exbh...Her6". */
export function shortAddress(a: string, head = 4, tail = 4): string {
  return a.length <= head + tail + 1 ? a : `${a.slice(0, head)}...${a.slice(-tail)}`;
}

/** Seconds to "4m 12s" / "3h 05m" / "2d 4h". Negative or zero gives "now". */
export function countdown(secs: number): string {
  if (secs <= 0) return "now";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}
