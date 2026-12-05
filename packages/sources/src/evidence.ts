// Evidence file: one canonical JSON document per GPU per UTC day, holding every hourly reading
// (fetch time, url, page sha256, parser version, state, value), each cloud's day value and
// FRESH/HELD/OUT, the values array with its held_mask (bit i = values[i] is HELD), the median and the
// status (from the FRESH count n - popcount(held_mask), as the program derives it). evidence_hash = sha256 of the exact
// canonical bytes; it goes on-chain with the fix (post_fix / on_report evidence_hash).
// Raw page bodies are never included: the sha256 lets anyone holding the page check the reading.

import { canonical } from "./canonical";
import { CLOUD_INFO } from "./clouds";
import type { DayFix } from "./formula";
import { sha256Hex } from "./hash";
import { METHOD_ID, methodHash } from "./method";
import type { GpuId } from "./types";

export const EVIDENCE_FORMAT = "embr-evidence/1";

export function evidenceObject(gpu: GpuId, fix: DayFix, opts: { seeded?: boolean; method_hash?: string } = {}) {
  return {
    format: EVIDENCE_FORMAT,
    method_id: METHOD_ID,
    method_hash: opts.method_hash ?? methodHash(),
    gpu,
    day: fix.day,
    day_id: fix.day_id,
    clouds: fix.clouds.map((c) => ({
      cloud: c.cloud,
      url: CLOUD_INFO[c.cloud].url,
      parser: CLOUD_INFO[c.cloud].parser.version,
      readings: c.readings.map((r) => ({
        fetched_at: r.fetched_at,
        url: r.url,
        sha256: r.sha256,
        parser: r.parser,
        state: r.state,
        value_u: r.value_u,
      })),
      reads_ok: c.reads_ok,
      day_value_u: c.value_u,
      carry: c.carry,
      miss: c.miss,
    })),
    values: [...fix.values],
    held_mask: fix.held_mask,
    n: fix.values.length,
    fresh: fix.fresh,
    held: fix.held,
    median_u: fix.median_u,
    status: fix.status,
    action: fix.action,
    seeded: opts.seeded === true,
  };
}

export interface Evidence {
  object: ReturnType<typeof evidenceObject>;
  /** the canonical text (ASCII) */
  text: string;
  bytes: Uint8Array;
  evidence_hash: string;
}

export function buildEvidence(gpu: GpuId, fix: DayFix, opts: { seeded?: boolean; method_hash?: string } = {}): Evidence {
  const object = evidenceObject(gpu, fix, opts);
  const text = canonical(object);
  const bytes = new TextEncoder().encode(text);
  return { object, text, bytes, evidence_hash: sha256Hex(bytes) };
}

/**
 * Recompute: parse an evidence text, re-canonicalize, and check it hashes to the claimed value.
 * Never throws: text that is not JSON, or not canonical-encodable (a non-integer number), is ok:false.
 */
export function verifyEvidence(text: string, claimedHash: string): { ok: boolean; hash: string; canonical: boolean } {
  const hash = sha256Hex(new TextEncoder().encode(text));
  let recanon: string | null;
  try {
    recanon = canonical(JSON.parse(text));
  } catch {
    recanon = null;
  }
  const isCanon = recanon === text;
  return { ok: hash === claimedHash && isCanon, hash, canonical: isCanon };
}
