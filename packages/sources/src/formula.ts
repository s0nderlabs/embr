// The daily fix: one value per GPU per UTC day, from hourly readings of each cloud.
//
// Per cloud, per UTC day d:
//   - keep one reading per UTC hour (the first OK reading of the hour, else the first reading);
//   - if at least MIN_READS (12) hours are OK: p = cent(floor(sum / count)), the cloud is FRESH,
//     its last price becomes p and its miss count resets to 0;
//   - else miss += 1. While miss <= HOLD_DAYS (5) and it has a last price, the cloud is HELD and
//     its last price still counts. Past that it is OUT.
// Index value = cent(median of the FRESH and HELD cloud values); an even count takes the floor
// mean of the two middle values. Status from the FRESH count: FULL >= 5, DEGRADED 3 or 4,
// DEMO < 3 (then the keeper does not post this value: it carries yesterday's fix instead).
// The program re-takes the median of the values array it is sent, so the values are output too,
// with held_mask (bit i set = values[i] is a HELD value). The program derives the status from
// the same FRESH count, n - popcount(held_mask), so the on-chain status matches this one.

import { centU } from "./money";
import type { CarryState, CloudId, FixStatus, HourReading } from "./types";

export const MIN_READS = 12;
export const HOLD_DAYS = 5;
export const FULL_FRESH = 5;
export const DEGRADED_FRESH = 3;
export const DAY_SECS = 86_400;
/** the program accepts at most this many values (held_mask is a u16) */
export const MAX_VALUES = 16;

/** Carried per cloud from one day to the next. */
export interface CloudCarry {
  last_u: number | null;
  /** consecutive days without a fresh price */
  miss: number;
}
export type Carry = Partial<Record<CloudId, CloudCarry>>;

export interface CloudDay {
  cloud: CloudId;
  /** the readings that fell inside the day, one per hour, in time order */
  readings: HourReading[];
  reads_ok: number;
  /** the cloud's value used today (fresh price or held last price), null if OUT */
  value_u: number | null;
  carry: CarryState;
  /** days since the last fresh price (0 when FRESH) */
  miss: number;
}

export interface DayFix {
  day: string; // YYYY-MM-DD (UTC)
  day_id: number; // days since 1970-01-01
  clouds: CloudDay[];
  /** FRESH and HELD values, in panel order */
  values: number[];
  /** bit i set = values[i] is a HELD value (u16, sent to the program with values) */
  held_mask: number;
  fresh: number;
  held: number;
  /** cent(median(values)), null if no values */
  median_u: number | null;
  status: FixStatus;
  /** POST: send values to the program. CARRY: fewer than 3 fresh clouds, carry yesterday instead. */
  action: "POST" | "CARRY";
}

export function dayIdOf(day: string): number {
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(t)) throw new Error(`bad day ${day}`);
  const id = t / 1000 / DAY_SECS;
  // Date.parse rolls impossible dates over (2026-02-30 -> 2026-03-02): require a round trip
  if (dayOfId(id) !== day) throw new Error(`bad day ${day}`);
  return id;
}

export function dayOfId(id: number): string {
  return new Date(id * DAY_SECS * 1000).toISOString().slice(0, 10);
}

export function dayOfTs(ts: number): string {
  return dayOfId(Math.floor(ts / DAY_SECS));
}

/** sorted median; even count = floor mean of the two middles; then cent half up */
export function medianU(values: number[]): number | null {
  if (values.length === 0) return null;
  for (const v of values) if (!Number.isSafeInteger(v) || v < 0) throw new Error(`bad value ${v}`);
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  const mid = n % 2 === 1 ? s[(n - 1) / 2]! : Math.floor((s[n / 2 - 1]! + s[n / 2]!) / 2);
  return centU(mid);
}

export function statusOf(fresh: number): FixStatus {
  return fresh >= FULL_FRESH ? "FULL" : fresh >= DEGRADED_FRESH ? "DEGRADED" : "DEMO";
}

/** one reading per UTC hour inside [start, start + 1 day): first OK of the hour, else first */
export function hourly(readings: HourReading[], dayStart: number): HourReading[] {
  const inDay = readings
    .filter((r) => r.fetched_at >= dayStart && r.fetched_at < dayStart + DAY_SECS)
    .sort((a, b) => a.fetched_at - b.fetched_at);
  const byHour = new Map<number, HourReading>();
  for (const r of inDay) {
    const h = Math.floor(r.fetched_at / 3600);
    const cur = byHour.get(h);
    if (!cur || (cur.state !== "OK" && r.state === "OK")) byHour.set(h, r);
  }
  return [...byHour.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
}

/** held_mask for a values array built from these clouds (OUT clouds carry no value) */
export function heldMaskOf(clouds: readonly Pick<CloudDay, "value_u" | "carry">[]): number {
  let mask = 0;
  let i = 0;
  for (const c of clouds) {
    if (c.value_u === null) continue;
    if (c.carry === "HELD") mask |= 1 << i;
    i++;
  }
  return mask;
}

/** popcount of a held_mask */
export function heldCount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

/** cent(floor(mean)) of the OK readings, or null when fewer than MIN_READS */
export function dayPriceU(readings: HourReading[]): number | null {
  const okv = readings.filter((r) => r.state === "OK").map((r) => r.value_u);
  if (okv.length < MIN_READS) return null;
  const sum = okv.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(sum)) throw new Error("sum overflow");
  return centU(Math.floor(sum / okv.length));
}

/**
 * Compute one GPU's fix for one UTC day.
 * @param panel clouds in panel order
 * @param readings all readings per cloud (any days; only this day's are used)
 * @param carry state carried from the previous day (empty for the first day)
 */
export function computeDay(
  day: string,
  panel: readonly CloudId[],
  readings: Partial<Record<CloudId, HourReading[]>>,
  carry: Carry = {},
): { fix: DayFix; carry: Carry } {
  const day_id = dayIdOf(day);
  const start = day_id * DAY_SECS;
  const next: Carry = {};
  const clouds: CloudDay[] = [];
  for (const c of panel) {
    const rs = hourly(readings[c] ?? [], start);
    const reads_ok = rs.filter((r) => r.state === "OK").length;
    const p = dayPriceU(rs);
    const prev = carry[c] ?? { last_u: null, miss: 0 };
    if (p !== null) {
      next[c] = { last_u: p, miss: 0 };
      clouds.push({ cloud: c, readings: rs, reads_ok, value_u: p, carry: "FRESH", miss: 0 });
    } else {
      const miss = prev.last_u === null ? 0 : prev.miss + 1;
      next[c] = { last_u: prev.last_u, miss };
      const held = prev.last_u !== null && miss <= HOLD_DAYS;
      clouds.push({ cloud: c, readings: rs, reads_ok, value_u: held ? prev.last_u : null, carry: held ? "HELD" : "OUT", miss });
    }
  }
  const values = clouds.filter((c) => c.value_u !== null).map((c) => c.value_u!);
  if (values.length > MAX_VALUES) throw new Error(`more than ${MAX_VALUES} values`);
  const held_mask = heldMaskOf(clouds);
  const held = heldCount(held_mask);
  // the FRESH count exactly as the program derives it from the values it is sent
  const fresh = values.length - held;
  const status = statusOf(fresh);
  return {
    fix: {
      day,
      day_id,
      clouds,
      values,
      held_mask,
      fresh,
      held,
      median_u: medianU(values),
      status,
      action: status === "DEMO" ? "CARRY" : "POST",
    },
    carry: next,
  };
}

/** Run computeDay over consecutive days, threading the carry. */
export function computeDays(
  days: string[],
  panel: readonly CloudId[],
  readings: Partial<Record<CloudId, HourReading[]>>,
  carry: Carry = {},
): { fixes: DayFix[]; carry: Carry } {
  const fixes: DayFix[] = [];
  let c = carry;
  for (const d of days) {
    const r = computeDay(d, panel, readings, c);
    fixes.push(r.fix);
    c = r.carry;
  }
  return { fixes, carry: c };
}

/** inclusive list of UTC days from a to b */
export function dayRange(a: string, b: string): string[] {
  const out: string[] = [];
  for (let i = dayIdOf(a); i <= dayIdOf(b); i++) out.push(dayOfId(i));
  return out;
}
