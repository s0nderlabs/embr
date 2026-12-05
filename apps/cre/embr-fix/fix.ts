// Pure helpers of the embr fix workflow (no CRE imports, unit-tested by fix.test.ts).
//
// The Verda price rule is NOT re-implemented here: the value comes from the same parser the
// keeper uses (packages/sources/src/parsers/verda.ts, docs/METHOD.md): rows whose model is
// exactly the GPU, currency usd, the 8-GPU row else the 1-GPU row, per-GPU price cent rounded
// half up, rows of the same size must agree. That module and its imports are pure (no node
// APIs), so the CRE bundler compiles it into the WASM workflow.
//
// Interim only. The production design (docs/CRE.md section 4) has the workflow fetch the
// keeper's published evidence file, recompute every cloud's day value and the median with the
// same method, check sha256(evidence bytes) == evidence_hash and post {values, held_mask,
// evidence_hash}. Until then this one-page reading is a single-cloud proof of the CRE path.
import { sha256 } from "@noble/hashes/sha2.js";
import { verda } from "../../../packages/sources/src/parsers/verda";
import { GPUS, type GpuId } from "../../../packages/sources/src/types";

export type Extracted = {
  micro: number; // per-GPU on-demand price, on a whole cent, micro-dollars
  rows: number; // instance rows the rule used
  evidence: string; // hex sha256 of the canonical evidence line
};

type Row = {
  model?: unknown;
  instance_type?: unknown;
  price_per_hour?: unknown;
  gpu?: { number_of_gpus?: unknown };
};

export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export const asGpu = (model: string): GpuId => {
  if (!(GPUS as readonly string[]).includes(model)) throw new Error(`unknown gpu model ${model}`);
  return model as GpuId;
};

/** Per-GPU on-demand price for one chip from the body of Verda's instance-types page. */
export const extract = (url: string, body: string, model: string): Extracted => {
  const gpu = asGpu(model);
  const r = verda.parse(body)[gpu];
  if (r.state !== "OK") throw new Error(`verda ${gpu}: ${r.state} ${r.reason}`);
  // Evidence: the rows the rule used (same selection as the parser), rebuildable from the page.
  const rows = JSON.parse(body) as Row[];
  const mine = rows.filter((x) => x && x.model === gpu);
  const size = mine.some((x) => x.gpu?.number_of_gpus === 8) ? 8 : 1;
  const used = mine
    .filter((x) => x.gpu?.number_of_gpus === size)
    .map((x) => `${String(x.instance_type)}:${String(x.price_per_hour)}:${size}`)
    .sort();
  const line = `${url}|${verda.version}|${gpu}|${used.join(",")}|${r.value_u}`;
  return { micro: r.value_u, rows: used.length, evidence: hex(sha256(new TextEncoder().encode(line))) };
};

export const gpuIdBytes = (s: string): number[] => {
  const out = new Array<number>(8).fill(0);
  for (let i = 0; i < Math.min(8, s.length); i++) out[i] = s.charCodeAt(i) & 0x7f;
  return out;
};

export const hexToNums = (h: string): number[] => Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));

// day id = days since 1970-01-01 UTC
export const dayId = (ms: number, offset: number): number => Math.floor(ms / 86_400_000) + offset;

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
