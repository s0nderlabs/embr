// Pure recomputation of a published evidence file (no CRE imports; unit-tested by verify.test.ts).
//
// The workflow does not trust the file's own conclusions. From the hourly readings inside the file
// it re-runs the method (packages/sources/src/formula.ts computeDay, the same code the reader uses,
// bundled into the WASM) and requires every derived field to match: the one-reading-per-hour
// selection, each cloud's OK count, day value, FRESH/HELD/OUT and miss count, then values,
// held_mask, n, fresh, held, median, status and action. The previous day's evidence file, when
// available, proves the HELD values (they must equal yesterday's day values); without it the hold
// state is taken from the file and the run says so.
//
// Canonical JSON is re-encoded here with a minimal encoder (sources' canonical.ts pulls node:crypto
// through hash.ts, which the CRE WASM build cannot load); verify.test.ts proves byte equality with
// @embr/sources canonical on real evidence files.
import { sha256 } from "@noble/hashes/sha2.js";
import { computeDay, dayIdOf, type Carry, type DayFix } from "../../../packages/sources/src/formula";
import type { CloudId, GpuId, HourReading, ParseState } from "../../../packages/sources/src/types";

/** Panels in value order (docs/METHOD.md). Pinned by the method hash; checked by verify.test.ts. */
export const PANELS: Record<GpuId, readonly CloudId[]> = {
  H100: ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"],
  H200: ["verda", "nebius", "coreweave", "civo", "hyperstack"],
  B200: ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"],
};

export const EVIDENCE_FORMAT = "embr-evidence/1";

export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256Hex = (b: Uint8Array): string => hex(sha256(b));
export const hexToNums = (h: string): number[] => Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));

function str(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += '\\"';
    else if (c === 0x5c) out += "\\\\";
    else if (c === 0x08) out += "\\b";
    else if (c === 0x0c) out += "\\f";
    else if (c === 0x0a) out += "\\n";
    else if (c === 0x0d) out += "\\r";
    else if (c === 0x09) out += "\\t";
    else if (c < 0x20 || c > 0x7e) out += "\\u" + c.toString(16).padStart(4, "0");
    else out += s[i];
  }
  return out + '"';
}

/** Canonical JSON (docs/METHOD.md): sorted keys, no whitespace, ASCII only, safe integers only. */
export function canonicalJson(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error(`non-integer number ${v}`);
    return Object.is(v, -0) ? "0" : String(v);
  }
  if (typeof v === "string") return str(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + keys.map((k) => str(k) + ":" + canonicalJson(o[k])).join(",") + "}";
  }
  throw new Error(`unsupported type ${typeof v}`);
}

interface EvCloud {
  cloud: CloudId;
  readings: HourReading[];
  reads_ok: number;
  day_value_u: number | null;
  carry: "FRESH" | "HELD" | "OUT";
  miss: number;
}

export interface EvFile {
  format: string;
  method_hash: string;
  gpu: GpuId;
  day: string;
  day_id: number;
  clouds: EvCloud[];
  values: number[];
  held_mask: number;
  n: number;
  fresh: number;
  held: number;
  median_u: number | null;
  status: string;
  action: "POST" | "CARRY";
  seeded: boolean;
}

export interface Verified {
  gpu: GpuId;
  day: string;
  day_id: number;
  values: number[];
  held_mask: number;
  median_u: number | null;
  status: string;
  action: "POST" | "CARRY";
  evidence_hash: string;
  /** "prev" when HELD values were proven against yesterday's file, "file" when taken from it */
  holds: "prev" | "file" | "none";
  seeded: boolean;
  file: EvFile;
}

/** Any OUT cloud with miss > 0 had a last price we cannot see; it can never be HELD again. */
const UNKNOWN_LAST = 1;

/** Parse + canonical check. Throws on anything that is not a canonical evidence file. */
export function parseEvidence(text: string): EvFile {
  let o: EvFile;
  try {
    o = JSON.parse(text) as EvFile;
  } catch {
    throw new Error("evidence is not JSON");
  }
  if (canonicalJson(o) !== text) throw new Error("evidence is not canonical JSON");
  if (o.format !== EVIDENCE_FORMAT) throw new Error(`evidence format ${o.format}`);
  return o;
}

/** Carry state after a verified day (the input to the next day). */
export function carryAfter(f: EvFile): Carry {
  const c: Carry = {};
  for (const x of f.clouds) {
    if (x.carry === "FRESH" || x.carry === "HELD") c[x.cloud] = { last_u: x.day_value_u, miss: x.miss };
    else c[x.cloud] = x.miss === 0 ? { last_u: null, miss: 0 } : { last_u: UNKNOWN_LAST, miss: x.miss };
  }
  return c;
}

/** Carry state going into the file's day, read back from the file itself (no previous file). */
export function carryInto(f: EvFile): Carry {
  const c: Carry = {};
  for (const x of f.clouds) {
    if (x.carry === "HELD") c[x.cloud] = { last_u: x.day_value_u, miss: x.miss - 1 };
    else if (x.carry === "OUT" && x.miss > 0) c[x.cloud] = { last_u: UNKNOWN_LAST, miss: x.miss - 1 };
    else c[x.cloud] = { last_u: null, miss: 0 };
  }
  return c;
}

function eq(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/**
 * Recompute an evidence file. `expect` pins what the run asked for (gpu, day, method hash);
 * `prevText` is yesterday's file for the same GPU when it exists.
 */
export function verifyEvidence(
  text: string,
  expect: { gpu: GpuId; day: string; methodHash?: string },
  prevText?: string | null,
): Verified {
  const f = parseEvidence(text);
  if (f.gpu !== expect.gpu) throw new Error(`evidence is for ${f.gpu}, expected ${expect.gpu}`);
  if (f.day !== expect.day) throw new Error(`evidence is for ${f.day}, expected ${expect.day}`);
  if (f.day_id !== dayIdOf(f.day)) throw new Error("evidence day_id does not match its day");
  if (expect.methodHash && f.method_hash !== expect.methodHash) throw new Error(`evidence method ${f.method_hash.slice(0, 12)} is not the index method`);
  const panel = PANELS[f.gpu];
  if (!panel) throw new Error(`unknown gpu ${f.gpu}`);
  if (!eq(f.clouds.map((c) => c.cloud), panel)) throw new Error("evidence clouds are not the GPU panel");

  let carry: Carry;
  let holds: Verified["holds"] = f.clouds.some((c) => c.carry === "HELD") ? "file" : "none";
  if (prevText) {
    const p = parseEvidence(prevText);
    if (p.gpu !== f.gpu || p.day_id !== f.day_id - 1) throw new Error("previous evidence is not the day before");
    if (p.method_hash !== f.method_hash) throw new Error("previous evidence has another method");
    carry = carryAfter(p);
    if (holds === "file") holds = "prev";
  } else carry = carryInto(f);

  const readings: Partial<Record<CloudId, HourReading[]>> = {};
  for (const c of f.clouds)
    readings[c.cloud] = c.readings.map((r) => ({
      fetched_at: r.fetched_at,
      url: r.url,
      sha256: r.sha256,
      parser: r.parser,
      state: r.state as ParseState,
      value_u: r.value_u,
    }));
  const { fix } = computeDay(f.day, panel, readings, carry);
  compareFix(fix, f);

  const bytes = new TextEncoder().encode(text);
  return {
    gpu: f.gpu,
    day: f.day,
    day_id: f.day_id,
    values: fix.values,
    held_mask: fix.held_mask,
    median_u: fix.median_u,
    status: fix.status,
    action: fix.action,
    evidence_hash: sha256Hex(bytes),
    holds,
    seeded: f.seeded === true,
    file: f,
  };
}

/** Field-by-field comparison of the recomputed fix with the file. Throws on the first mismatch. */
export function compareFix(fix: DayFix, f: EvFile) {
  for (let i = 0; i < fix.clouds.length; i++) {
    const a = fix.clouds[i]!;
    const b = f.clouds[i]!;
    const w = `${b.cloud}`;
    if (!eq(a.readings.map((r) => r.fetched_at), b.readings.map((r) => r.fetched_at))) throw new Error(`${w}: hourly selection differs`);
    if (a.reads_ok !== b.reads_ok) throw new Error(`${w}: reads_ok ${a.reads_ok} != file ${b.reads_ok}`);
    if (a.value_u !== b.day_value_u) throw new Error(`${w}: day value ${a.value_u} != file ${b.day_value_u}`);
    if (a.carry !== b.carry) throw new Error(`${w}: ${a.carry} != file ${b.carry}`);
    if (a.miss !== b.miss) throw new Error(`${w}: miss ${a.miss} != file ${b.miss}`);
  }
  const checks: [string, unknown, unknown][] = [
    ["values", fix.values, f.values],
    ["held_mask", fix.held_mask, f.held_mask],
    ["n", fix.values.length, f.n],
    ["fresh", fix.fresh, f.fresh],
    ["held", fix.held, f.held],
    ["median_u", fix.median_u, f.median_u],
    ["status", fix.status, f.status],
    ["action", fix.action, f.action],
  ];
  for (const [k, a, b] of checks) if (!eq(a, b)) throw new Error(`${k}: recomputed ${canonicalJson(a)} != file ${canonicalJson(b)}`);
}

/** The latest OK reading of a cloud for the GPU in the file (for the live spot check). */
export function lastReading(f: EvFile, cloud: CloudId): HourReading | null {
  const c = f.clouds.find((x) => x.cloud === cloud);
  if (!c) return null;
  const ok = c.readings.filter((r) => r.state === "OK");
  return ok[ok.length - 1] ?? null;
}

export const gpuIdBytes = (s: string): number[] => {
  if (s.length === 0 || s.length > 8) throw new Error(`bad gpu id ${s}`);
  const out = new Array<number>(8).fill(0);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0x7f;
  return out;
};

/** day id = days since 1970-01-01 UTC */
export const dayId = (ms: number, offset: number): number => Math.floor(ms / 86_400_000) + offset;
export const dayString = (id: number): string => new Date(id * 86_400_000).toISOString().slice(0, 10);

const TX = ["FATAL", "ABORTED", "SUCCESS"];
const RX = ["SUCCESS", "REVERTED"];
const TX_SUCCESS = 2;
const RX_SUCCESS = 0;

export type WriteResult = {
  txStatus: number;
  receiverContractExecutionStatus?: number;
  errorMessage?: string;
};

/** null when the write landed and the receiver accepted it, else a one-line reason. */
export const writeFailure = (res: WriteResult): string | null => {
  const tx = TX[res.txStatus] ?? String(res.txStatus);
  const rx = res.receiverContractExecutionStatus;
  if (res.txStatus !== TX_SUCCESS) return `txStatus=${tx}${res.errorMessage ? ` error=${res.errorMessage}` : ""}`;
  if (rx !== undefined && rx !== RX_SUCCESS) return `receiver=${RX[rx] ?? rx}${res.errorMessage ? ` error=${res.errorMessage}` : ""}`;
  if (res.errorMessage) return `error=${res.errorMessage}`;
  return null;
};

export const statusLine = (res: WriteResult & { transactionFee?: bigint }): string => {
  const rx = res.receiverContractExecutionStatus;
  return `txStatus=${TX[res.txStatus] ?? res.txStatus} receiver=${rx === undefined ? "n/a" : (RX[rx] ?? rx)} fee=${res.transactionFee ?? 0n}`;
};
