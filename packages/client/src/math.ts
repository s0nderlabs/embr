// embr pure math: TypeScript mirror of crates/embr-math (docs/DESIGN.md sections 1 to 3).
//
// Exact integer math with bigint: never floats. Money and prices are micro-dollars (U = 1e6),
// token amounts are base units (6 decimals). Every function reproduces the Rust crate and the
// Python model (tools/model/model.py) to the micro-dollar, errors included; the golden vectors in
// programs/embr/tests/vectors/ are the contract (see packages/client/test/math.test.ts).
//
// Types: money, prices and token amounts are bigint; day ids, month indexes, n and k are numbers;
// unix times are numbers. Inputs accept bigint | number | decimal string.

export const U = 1_000_000n;
export const LOT = 100n;
export const TRADE_LOT = 10_000n;
export const TICK = 10_000n;
export const GRID = 50_000n;
export const P_MIN = 100_000n;
export const P_MAX = 1_000_000_000n;
export const MAX_Q = 1_000_000_000_000n;
export const RING = 96;
export const MAX_VALUES = 16;

const U32_MAX = 0xffff_ffffn;
const U64_MAX = 0xffff_ffff_ffff_ffffn;
const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;

export type MathErrorCode =
  | "MathOverflow"
  | "BadDate"
  | "BadBand"
  | "BadValueCount"
  | "ValueOffTick"
  | "ValueOutOfRange"
  | "MonthFinal"
  | "MonthNotFinal"
  | "ZeroAmount"
  | "AmountTooLarge"
  | "NotLot"
  | "NotTradeLot";

export class EmbrMathError extends Error {
  readonly code: MathErrorCode;
  constructor(code: MathErrorCode) {
    super(code);
    this.code = code;
    this.name = "EmbrMathError";
  }
}

const fail = (code: MathErrorCode): never => {
  throw new EmbrMathError(code);
};

export type Int = bigint | number | string;

/** Any integer input as a bigint. Numbers must be safe integers, strings plain decimal
 *  integers (`/^-?\d+$/`: no blanks, signs other than a leading minus, hex or empty strings). */
export function big(v: Int): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new RangeError(`not a safe integer: ${v}`);
    return BigInt(v);
  }
  if (!/^-?\d+$/.test(v)) throw new RangeError(`not a decimal integer string: "${v}"`);
  return BigInt(v);
}

const u64 = (v: bigint): bigint => (v < 0n || v > U64_MAX ? fail("MathOverflow") : v);
const u32 = (v: bigint): bigint => (v < 0n || v > U32_MAX ? fail("MathOverflow") : v);
const num = (v: bigint): number => Number(v); // only for values already range-checked
const floorDiv = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
};

// ---------------------------------------------------------------------------------------------
// Side and fix status
// ---------------------------------------------------------------------------------------------

export type Side = "long" | "short";
export const SIDE_U8: Record<Side, number> = { long: 0, short: 1 };
export function sideFromU8(v: number): Side {
  if (v === 0) return "long";
  if (v === 1) return "short";
  throw new RangeError(`bad side ${v}`);
}
const asSide = (s: Side | number): Side => (typeof s === "number" ? sideFromU8(s) : s);

/** On-chain fix status code names (the u8 stored in a fix). The lowercase wire form served by
 *  the API is `FixStatus` in types.ts. */
export type FixStatusCode = "FULL" | "DEGRADED" | "DEMO" | "CARRIED";
export const FIX_STATUS_U8: Record<FixStatusCode, number> = { FULL: 0, DEGRADED: 1, DEMO: 2, CARRIED: 3 };
export const FIX_STATUS: readonly FixStatusCode[] = ["FULL", "DEGRADED", "DEMO", "CARRIED"];

// ---------------------------------------------------------------------------------------------
// 2. Calendar
// ---------------------------------------------------------------------------------------------

const MAX_ABS_YEAR = 1_000_000_000n;
const MAX_ABS_DAY = 1n << 40n;

export const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function daysInCivilMonth(y: number, m: number): number {
  switch (m) {
    case 1: case 3: case 5: case 7: case 8: case 10: case 12:
      return 31;
    case 4: case 6: case 9: case 11:
      return 30;
    case 2:
      return isLeap(y) ? 29 : 28;
    default:
      return 0;
  }
}

/** Days since 1970-01-01 of civil date y-m-d (negative before 1970). BadDate if impossible. */
export function daysFromCivil(yIn: Int, mIn: Int, dIn: Int): number {
  const yb = big(yIn), mb = big(mIn), db = big(dIn);
  if (mb < 1n || mb > 12n || (yb < 0n ? -yb : yb) > MAX_ABS_YEAR) fail("BadDate");
  const y0 = num(yb), m = num(mb);
  if (db < 1n || db > BigInt(daysInCivilMonth(y0, m))) fail("BadDate");
  const d = num(db);
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.trunc((y >= 0 ? y : y - 399) / 400);
  const yoe = y - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.trunc((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.trunc(yoe / 4) - Math.trunc(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

/** Civil date of a day id. BadDate if |day| > 2^40. */
export function civilFromDays(dayIn: Int): { y: number; m: number; d: number } {
  const db = big(dayIn);
  if ((db < 0n ? -db : db) > MAX_ABS_DAY) fail("BadDate");
  const z = num(db) + 719_468;
  const era = Math.trunc((z >= 0 ? z : z - 146_096) / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.trunc((doe - Math.trunc(doe / 1_460) + Math.trunc(doe / 36_524) - Math.trunc(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.trunc(yoe / 4) - Math.trunc(yoe / 100));
  const mp = Math.trunc((5 * doy + 2) / 153);
  const d = doy - Math.trunc((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

/** Month index of civil year y and month mo (1..12). Jan 2027 = 24_324. */
export function monthIndex(y: Int, mo: Int): number {
  const yb = big(y), mb = big(mo);
  if (mb < 1n || mb > 12n || yb < 0n) fail("BadDate");
  const m = yb * 12n + mb - 1n;
  if (m > U32_MAX) fail("BadDate");
  return num(m);
}

/** Day id of the first day of month index m. BadDate before 1970 or past u32 day ids. */
export function firstDayOf(mIn: Int): number {
  const m = big(mIn);
  if (m < 0n || m > U32_MAX) fail("BadDate");
  const days = daysFromCivil(m / 12n, (m % 12n) + 1n, 1);
  if (days < 0 || BigInt(days) > U32_MAX) fail("BadDate");
  return days;
}

/** Days in month index m (28..31). */
export function daysIn(mIn: Int): number {
  const m = big(mIn);
  return daysInCivilMonth(num(m / 12n), num(m % 12n) + 1);
}

/** Month index of a day id. */
export function monthOf(day: Int): number {
  const { y, m } = civilFromDays(day);
  return y * 12 + (m - 1);
}

/** Per-index clock. Real indexes: { epochTs: 0, epochDay: 0, daySecs: 86_400 }. */
export interface Clock {
  epochTs: Int;
  epochDay: Int;
  daySecs: Int;
}
export const REAL_CLOCK: Clock = { epochTs: 0, epochDay: 0, daySecs: 86_400 };

/** Day id containing unix time t (floor division). MathOverflow if daySecs is 0 or not a u32. */
export function dayId(clock: Clock, t: Int): number {
  const secs = big(clock.daySecs);
  if (secs <= 0n) fail("MathOverflow");
  return num(u32(big(clock.epochDay) + floorDiv(big(t) - big(clock.epochTs), secs)));
}

/** Unix time at which day d starts on this clock. */
export function dayStart(clock: Clock, d: Int): number {
  const v = big(clock.epochTs) + (big(d) - big(clock.epochDay)) * big(clock.daySecs);
  if (v < I64_MIN || v > I64_MAX || v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) {
    fail("MathOverflow");
  }
  return num(v);
}

// ---------------------------------------------------------------------------------------------
// 3. Band, fix median, money
// ---------------------------------------------------------------------------------------------

export interface Band {
  floor: bigint;
  cap: bigint;
}

/** F = (sum5 / 500_000) * 50_000, C = ((sum5 + 124_999) / 125_000) * 50_000.
 *  BadBand unless GRID <= F < C; then MathOverflow if C does not fit a u32. */
export function bandFromSum5(sum5In: Int): Band {
  const sum5 = u64(big(sum5In));
  const floor = (sum5 / 500_000n) * 50_000n;
  const cap = ((sum5 + 124_999n) / 125_000n) * 50_000n;
  if (floor < GRID || floor >= cap) fail("BadBand");
  return { floor: u32(floor), cap: u32(cap) };
}

/** sum5 of a SEEDED listing: five times the index's first value. */
export const sum5Seeded = (firstValue: Int): bigint => 5n * big(firstValue);

export const centRound = (v: Int): bigint => ((big(v) + 5_000n) / 10_000n) * 10_000n;

export function statusFromN(n: number): FixStatusCode {
  if (n >= 5) return "FULL";
  if (n >= 3) return "DEGRADED";
  return "DEMO";
}

/** Median without validation (odd: middle; even: floor mean of the two middles). */
export function median(values: readonly Int[]): bigint {
  const n = values.length;
  if (n === 0 || n > MAX_VALUES) fail("BadValueCount");
  const s = values.map(big).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return n % 2 === 1 ? s[n >> 1]! : (s[(n >> 1) - 1]! + s[n >> 1]!) / 2n;
}

export interface FixValue {
  value: bigint;
  status: FixStatusCode;
  n: number;
}

/** Value of a post_fix: count (BadValueCount), then each value in order: on TICK
 *  (ValueOffTick), in [P_MIN, P_MAX] (ValueOutOfRange). Value = cent-rounded median. */
export function fixValue(values: readonly Int[]): FixValue {
  const n = values.length;
  if (n === 0 || n > MAX_VALUES) fail("BadValueCount");
  for (const raw of values) {
    const v = big(raw);
    if (v % TICK !== 0n) fail("ValueOffTick");
    if (v < P_MIN || v > P_MAX) fail("ValueOutOfRange");
  }
  return { value: u32(centRound(median(values))), status: statusFromN(n), n };
}

export const clamp = (x: Int, floor: Int, cap: Int): bigint => {
  const xb = big(x), f = big(floor), c = big(cap);
  const lo = xb > f ? xb : f;
  return lo < c ? lo : c;
};

/** What a pair of q costs: ceil(q * C / U). q is a u64 and cap a u32 (MathOverflow otherwise). */
export const mintCost = (q: Int, cap: Int): bigint => {
  const n = u64(big(q)) * u32(big(cap));
  return u64((n + U - 1n) / U);
};

/** What a pair of q returns: floor(q * C / U). q is a u64 and cap a u32 (MathOverflow otherwise). */
export const redeemValue = (q: Int, cap: Int): bigint => u64((u64(big(q)) * u32(big(cap))) / U);

/** Nonzero, at most MAX_Q, a LOT multiple. A negative q (or one past u64) is MathOverflow, as the
 *  program's u64 argument cannot hold it. */
export function checkQ(qIn: Int): void {
  const q = u64(big(qIn));
  if (q === 0n) fail("ZeroAmount");
  if (q > MAX_Q) fail("AmountTooLarge");
  if (q % LOT !== 0n) fail("NotLot");
}

/** checkQ plus a TRADE_LOT multiple (anything that goes through Phoenix). */
export function checkTradeQ(qIn: Int): void {
  checkQ(qIn);
  if (big(qIn) % TRADE_LOT !== 0n) fail("NotTradeLot");
}

// ---------------------------------------------------------------------------------------------
// Series math
// ---------------------------------------------------------------------------------------------

/** The math part of a Series account. */
export interface SeriesMath {
  n: number;
  floor: bigint;
  cap: bigint;
  k: number;
  s: bigint;
  lastX: bigint;
}

/** Fresh month: k = 0, s = 0, lastX = x0. BadDate unless 1 <= n <= 31; BadBand unless GRID <= F < C. */
export function newSeries(n: number, floor: Int, cap: Int, x0: Int): SeriesMath {
  if (!Number.isInteger(n) || n < 1 || n > 31) fail("BadDate");
  const f = big(floor), c = big(cap);
  if (f < GRID || f >= c) fail("BadBand");
  return { n, floor: f, cap: c, k: 0, s: 0n, lastX: big(x0) };
}

/** Normalise any account-shaped object ({n, floor, cap, k, s, lastX} with Int fields). */
export function seriesMath(v: { n: Int; floor: Int; cap: Int; k: Int; s: Int; lastX: Int }): SeriesMath {
  return { n: Number(big(v.n)), floor: big(v.floor), cap: big(v.cap), k: Number(big(v.k)), s: big(v.s), lastX: big(v.lastX) };
}

const daysLeft = (st: SeriesMath): bigint => (st.k > st.n ? fail("MathOverflow") : BigInt(st.n - st.k));
const den = (st: SeriesMath): bigint => (st.n <= 0 ? fail("MathOverflow") : BigInt(st.n) * U);

/** Apply one day (pure): returns the new state and the clamped value c. MonthFinal when k == N. */
export function applyDay(st: SeriesMath, x: Int): { series: SeriesMath; c: bigint } {
  if (st.k >= st.n) fail("MonthFinal");
  const xb = big(x);
  const c = clamp(xb, st.floor, st.cap);
  return { series: { ...st, s: u64(st.s + c), k: st.k + 1, lastX: xb }, c };
}

/** G_LONG(k) = S + (N - k) * F. */
export const gLong = (st: SeriesMath): bigint => st.s + daysLeft(st) * st.floor;

/** G_SHORT(k) = k * C - S. */
export const gShort = (st: SeriesMath): bigint => {
  const v = BigInt(st.k) * st.cap - st.s;
  return v < 0n ? fail("MathOverflow") : v;
};

/** floor(q * G_side / (N * U)), each side from its own numerator. */
export function owed(st: SeriesMath, side: Side | number, q: Int): bigint {
  const g = asSide(side) === "long" ? gLong(st) : gShort(st);
  return u64((big(q) * g) / den(st));
}
export const owedLong = (st: SeriesMath, q: Int): bigint => owed(st, "long", q);
export const owedShort = (st: SeriesMath, q: Int): bigint => owed(st, "short", q);

/** owed - paid for a position. MathOverflow if paid > owed. */
export function claimable(st: SeriesMath, side: Side | number, q: Int, paid: Int): bigint {
  const v = owed(st, side, q) - u64(big(paid));
  return v < 0n ? fail("MathOverflow") : v;
}

/** Settlement of q tokens at k == N (MonthNotFinal before). */
export function settleValue(st: SeriesMath, side: Side | number, q: Int): bigint {
  if (st.k !== st.n) fail("MonthNotFinal");
  let numer: bigint;
  if (asSide(side) === "long") numer = st.s;
  else {
    numer = BigInt(st.n) * st.cap - st.s;
    if (numer < 0n) fail("MathOverflow");
  }
  return u64((big(q) * numer) / den(st));
}

/** Per-token Long fair value if every remaining day prints x: floor((S + (N - k) * clamp(x)) / N). */
export function fairValue(st: SeriesMath, x: Int): bigint {
  if (st.n <= 0) fail("MathOverflow");
  return u64((st.s + daysLeft(st) * clamp(x, st.floor, st.cap)) / BigInt(st.n));
}

/** Hard per-token bounds of a Long: [floor(G_LONG / N), floor((S + (N - k) * C) / N)]. */
export function coneBounds(st: SeriesMath): { low: bigint; high: bigint } {
  if (st.n <= 0) fail("MathOverflow");
  const n = BigInt(st.n);
  return { low: u64(gLong(st) / n), high: u64((st.s + daysLeft(st) * st.cap) / n) };
}

/** Hard per-token bounds of a Short: [floor(G_SHORT / N), floor((G_SHORT + (N - k) * (C - F)) / N)].
 *  Not cap minus the Long bounds: the Short settles at floor((N * C - S) / N) = C - ceil(S / N),
 *  one micro-dollar below C - floor(S / N) whenever N does not divide S. */
export function coneBoundsShort(st: SeriesMath): { low: bigint; high: bigint } {
  if (st.n <= 0 || st.cap < st.floor) fail("MathOverflow");
  const n = BigInt(st.n);
  const g = gShort(st);
  return { low: u64(g / n), high: u64((g + daysLeft(st) * (st.cap - st.floor)) / n) };
}

// ---------------------------------------------------------------------------------------------
// Sync loop (same as the program's sync; used for previews by the keeper and the UI)
// ---------------------------------------------------------------------------------------------

export interface RingSlot {
  day: number;
  value: Int;
}
export interface SyncWindow {
  startDay: number;
  startTs: Int;
  daySecs: Int;
}
/** One applied day (the FixApplied event): k is the count AFTER applying. */
export interface Applied {
  k: number;
  day: number;
  x: bigint;
  c: bigint;
  forced: boolean;
}

/** Apply every ended day the ring answers, up to maxDays (0..255). `ring(d)` returns
 *  ring[d % 64] of the GpuIndex (an empty slot reads as day 0). Pure: returns the new state. */
export function sync(
  st: SeriesMath,
  w: SyncWindow,
  now: Int,
  maxDays: number,
  ring: (d: number) => RingSlot,
): { series: SeriesMath; applied: Applied[] } {
  const nowB = big(now);
  const startTs = big(w.startTs);
  const secs = big(w.daySecs);
  let cur = st;
  const applied: Applied[] = [];
  while (cur.k < cur.n && applied.length < maxDays) {
    const d = w.startDay + cur.k;
    if (d > Number(U32_MAX)) fail("MathOverflow");
    const end = startTs + BigInt(cur.k + 1) * secs;
    if (nowB < end) break;
    const slot = ring(d);
    let x: bigint;
    let forced: boolean;
    if (slot.day === d) {
      x = big(slot.value);
      forced = false;
    } else if (slot.day > d) {
      x = cur.lastX;
      forced = true;
    } else break;
    const r = applyDay(cur, x);
    cur = r.series;
    applied.push({ k: cur.k, day: d, x, c: r.c, forced });
  }
  return { series: cur, applied };
}

/** Alias kept for the client contract (HANDOFF 5.2). */
export const previewSync = sync;

/** Ring view helper: build a ring(d) from a GpuIndex ring array of RING (96) slots. */
export function ringFromSlots(slots: readonly RingSlot[]): (d: number) => RingSlot {
  return (d) => slots[d % RING] ?? { day: 0, value: 0 };
}
