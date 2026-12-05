// Daily fix for one GPU and one UTC day, from the stored hourly lines and the carry state of the
// previous day. The formula itself is @embr/sources computeDay (never re-implemented here).

import {
  buildEvidence,
  computeDay,
  dayIdOf,
  dayOfId,
  PANELS,
  sha256Hex,
  type Carry,
  type DayFix,
  type Evidence,
  type GpuId,
} from "@embr/sources";
import type { Store } from "./store";

/** How far back the roll recomputes when no carry or evidence is stored for the previous day. */
export const ROLL_BACK_DAYS = 7;

/** Any OUT cloud with miss > 0 had a last price the file does not show; it can never be HELD again. */
const UNKNOWN_LAST = 1;

/**
 * Carry state after the day of an evidence file (the input to the next day). Same derivation as the
 * CRE verifier (apps/cre/embr-fix/verify.ts carryAfter), so a carry read from a published file is
 * exactly the carry the workflow uses when it checks the next day.
 */
export function carryAfterEvidence(text: string): Carry {
  const o = JSON.parse(text) as { format?: string; clouds?: { cloud: string; day_value_u: number | null; carry: string; miss: number }[] };
  if (o.format !== "embr-evidence/1" || !Array.isArray(o.clouds)) throw new Error("not an embr-evidence/1 file");
  const c: Carry = {};
  for (const x of o.clouds) {
    const k = x.cloud as keyof Carry;
    if (x.carry === "FRESH" || x.carry === "HELD") c[k] = { last_u: x.day_value_u, miss: x.miss };
    else c[k] = x.miss === 0 ? { last_u: null, miss: 0 } : { last_u: UNKNOWN_LAST, miss: x.miss };
  }
  return c;
}

/**
 * Carry state going INTO `day` (the state after day-1). In order: the published evidence of
 * day-1 (`prevEvidence`, what the CRE workflow derives its carry from); the stored carry; the local
 * evidence of day-1 (exact miss counts); else a roll forward from the newest stored carry (or from an empty carry at
 * day-ROLL_BACK_DAYS-1) over the stored readings, saving each intermediate carry.
 *
 * The empty-carry roll gets every day VALUE right (prices older than D-5 never count on day D,
 * HOLD_DAYS = 5) but not the miss count of a cloud OUT for longer than the window: it restarts at
 * 0, while the published history keeps counting. That is why the evidence of day-1 is preferred.
 */
export function carryInto(store: Store, gpu: GpuId, day: string, prevEvidence?: string | null): Carry {
  const id = dayIdOf(day);
  const prev = dayOfId(id - 1);
  if (prevEvidence) {
    // the published day-1 file is what the CRE workflow derives its carry from: it wins
    const carry = carryAfterEvidence(prevEvidence);
    store.saveCarry(gpu, prev, carry);
    return carry;
  }
  const have = store.carryAfter(gpu, prev);
  if (have) return have;
  const local = store.evidence(prev, gpu);
  if (local) {
    const carry = carryAfterEvidence(local);
    store.saveCarry(gpu, prev, carry);
    return carry;
  }
  const floorDay = dayOfId(id - 1 - ROLL_BACK_DAYS);
  const last = store.lastCarryDay(gpu, prev);
  let from: number;
  let carry: Carry;
  if (last && last >= floorDay) {
    from = dayIdOf(last) + 1;
    carry = store.carryAfter(gpu, last)!;
  } else {
    from = dayIdOf(floorDay) + 1;
    carry = {};
  }
  for (let d = from; d <= id - 1; d++) {
    const ds = dayOfId(d);
    const r = computeDay(ds, PANELS[gpu], store.readings(ds)[gpu], carry);
    carry = r.carry;
    store.saveCarry(gpu, ds, carry);
  }
  return carry;
}

export interface BuiltDay {
  gpu: GpuId;
  fix: DayFix;
  evidence: Evidence;
  carry: Carry;
}

/**
 * Compute day `day` for `gpu`, save its carry and its evidence file locally. `prevEvidence` is the
 * published evidence of day-1, used for the carry when no carry is stored for day-1.
 */
export function buildDay(
  store: Store,
  gpu: GpuId,
  day: string,
  opts: { seeded?: boolean; method_hash?: string; prevEvidence?: string | null } = {},
): BuiltDay {
  const carryIn = carryInto(store, gpu, day, opts.prevEvidence);
  const { fix, carry } = computeDay(day, PANELS[gpu], store.readings(day)[gpu], carryIn);
  const evidence = buildEvidence(gpu, fix, opts);
  store.saveCarry(gpu, day, carry);
  store.saveEvidence(day, gpu, evidence.text);
  return { gpu, fix, evidence, carry };
}

/** What the program needs from a published evidence file (used when the published bytes win). */
export interface Postable {
  day: string;
  day_id: number;
  gpu: string;
  values: number[];
  held_mask: number;
  action: "POST" | "CARRY";
  evidence_hash: string;
}

export function postableFromEvidence(text: string): Postable {
  const o = JSON.parse(text) as {
    format?: string;
    day: string;
    day_id: number;
    gpu: string;
    values: number[];
    held_mask: number;
    action: "POST" | "CARRY";
  };
  if (o.format !== "embr-evidence/1") throw new Error("not an embr-evidence/1 file");
  if (!Array.isArray(o.values) || typeof o.held_mask !== "number") throw new Error("evidence without values/held_mask");
  if (o.action !== "POST" && o.action !== "CARRY") throw new Error("evidence without action");
  return {
    day: o.day,
    day_id: o.day_id,
    gpu: o.gpu,
    values: o.values,
    held_mask: o.held_mask,
    action: o.action,
    evidence_hash: sha256Hex(new TextEncoder().encode(text)),
  };
}
