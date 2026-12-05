// Today's provisional value per GPU, for the live API (EMBR_READER_STATE on the API side):
//
//   {"H100": {"provisional": "4590000", "readsSoFar": 7, ...}, ..., "updatedAt": 1796500000}
//
// provisional = cent(median over the panel clouds of each cloud's cent(floor(mean)) of today's OK
// hourly readings so far), the same shape as the day value but without the 12-read rule, so it
// moves during the day and settles into the fix after 00:00 UTC. readsSoFar = UTC hours of today
// with at least one stored read. Written after every hourly pass (and after an archive import).

import { centU, DAY_SECS, dayIdOf, dayOfTs, GPUS, hourly, medianU, PANELS, type GpuId } from "@embr/sources";
import { log } from "./log";
import type { Store } from "./store";
import { writeAtomicFile } from "./store";

export interface GpuLive {
  /** micro-USD as a decimal string, null before any OK read today */
  provisional: string | null;
  readsSoFar: number;
  /** panel clouds with at least one OK read today */
  clouds: number;
}

export type LiveState = Partial<Record<GpuId, GpuLive>> & { day?: string; updatedAt?: number };

export function liveState(store: Store, now: number): LiveState {
  const day = dayOfTs(now);
  const start = dayIdOf(day) * DAY_SECS;
  const lines = store.lines(day);
  const hours = new Set(lines.map((l) => Math.floor(l.fetched_at / 3600)));
  const readings = store.readings(day);
  const out: LiveState = { day, updatedAt: now };
  for (const g of GPUS) {
    const vals: number[] = [];
    for (const c of PANELS[g]) {
      const ok = hourly(readings[g][c] ?? [], start).filter((r) => r.state === "OK");
      if (ok.length === 0) continue;
      const sum = ok.reduce((a, r) => a + r.value_u, 0);
      vals.push(centU(Math.floor(sum / ok.length)));
    }
    const m = medianU(vals);
    out[g] = { provisional: m === null ? null : String(m), readsSoFar: hours.size, clouds: vals.length };
  }
  return out;
}

/** Write the live state file when `path` is set (EMBR_LIVE_STATE). Never throws. */
export function writeLive(store: Store, path: string | null | undefined, now = Math.floor(Date.now() / 1000)): LiveState | null {
  if (!path) return null;
  try {
    const s = liveState(store, now);
    writeAtomicFile(path, JSON.stringify(s));
    return s;
  } catch (e) {
    log(`live state not written: ${String((e as Error).message).slice(0, 200)}`);
    return null;
  }
}
