// Demo clock logic (pure): which seed record a demo day replays, which days are due, which
// months should be listed. The demo index dH100 runs 600 s days with real dates (DESIGN 2).
import { readFileSync } from "node:fs";
import { math } from "@embr/client";

export interface SeedPoint {
  day: string;
  day_id: number;
  value_u: number;
  values: number[];
  held_mask: number;
  evidence_hash: string;
  status: string;
}

export function loadSeed(gpu = "H100"): SeedPoint[] {
  const p = new URL(`../../../packages/sources/seed/${gpu}.json`, import.meta.url).pathname;
  const j = JSON.parse(readFileSync(p, "utf8")) as { points: SeedPoint[] };
  const pts = [...j.points].sort((a, b) => a.day_id - b.day_id);
  if (pts.length === 0) throw new Error(`seed ${gpu} has no points`);
  return pts;
}

/**
 * The seed record replayed on demo day `d`: the seed day with the same date while the seed covers
 * it, otherwise the series wraps around (day offset modulo the seed length), so the demo never
 * runs out. Seed gaps fall back to the latest earlier record.
 */
export function seedFor(points: SeedPoint[], epochDay: number, d: number): SeedPoint {
  const first = points[0]!.day_id;
  const last = points[points.length - 1]!.day_id;
  const span = last - first + 1;
  const off = (((d - epochDay) % span) + span) % span;
  const target = first + off;
  let pick = points[0]!;
  for (const p of points) {
    if (p.day_id <= target) pick = p;
    else break;
  }
  return pick;
}

export interface GpuClockView {
  epochTs: bigint | number;
  epochDay: number;
  daySecs: number;
  nextDay: number;
  firstDay: number;
  hasFirst: number | boolean;
}

/** Days that have ended and are not posted yet (oldest first, at most `max`). */
export function dueDays(gi: GpuClockView, now: number, max = 12): number[] {
  const clock = { epochTs: gi.epochTs, epochDay: gi.epochDay, daySecs: gi.daySecs };
  if (now < Number(gi.epochTs)) return [];
  const out: number[] = [];
  for (let d = gi.nextDay; out.length < max; d++) {
    if (now < math.dayStart(clock, d + 1)) break;
    out.push(d);
  }
  return out;
}

/** Today's day id on the index clock (null before go-live). */
export function today(gi: GpuClockView, now: number): number | null {
  if (now < Number(gi.epochTs)) return null;
  return math.dayId({ epochTs: gi.epochTs, epochDay: gi.epochDay, daySecs: gi.daySecs }, now);
}

/**
 * Months the demo driver wants listed now: the current month (if the index starts on or before
 * its first day) and, once `leadDays` or fewer days of it remain, the next one. Listing needs a
 * first posted value (SEEDED band) or the anchors (RULE): the program decides, the driver retries.
 */
export function wantedMonths(gi: GpuClockView, now: number, leadDays: number): number[] {
  const t = today(gi, now);
  if (t === null || !gi.hasFirst) return [];
  const cur = math.monthOf(t);
  const out: number[] = [];
  if (gi.firstDay <= math.firstDayOf(cur)) out.push(cur);
  const left = math.firstDayOf(cur + 1) - t;
  if (left <= leadDays) out.push(cur + 1);
  return out;
}

export function monthLabel(m: number): string {
  const y = Math.floor(m / 12);
  const mo = (m % 12) + 1;
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/** Seeds for createAccountWithSeed (max 32 bytes). */
export const mintSeed = (gpu: string, month: number, side: "L" | "S") => `embr-${gpu}-${month}-${side}`;
