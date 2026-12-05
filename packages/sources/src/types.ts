// Shared types for embr's cloud readers, daily formula and evidence files.
// Money is always an integer count of micro-dollars (1 USD = 1_000_000).

export const GPUS = ["H100", "H200", "B200"] as const;
export type GpuId = (typeof GPUS)[number];

export const CLOUDS = ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"] as const;
export type CloudId = (typeof CLOUDS)[number];

/**
 * Parser verdict for one GPU on one page.
 * OK: a posted on-demand price was read.
 * NO_ROW: the page has no row for this GPU.
 * NOT_RENTABLE: the row exists but says N/A (or similar): the GPU cannot be rented on demand.
 * LAYOUT_CHANGED: the page no longer looks like the layout this parser knows; refuse rather than guess.
 * BAD_VALUE: a row was found but its price is unreadable or outside the allowed range.
 * FETCH_FAILED: the body is not the page at all (not JSON, parking page, error page, empty).
 */
export type ParseState = "OK" | "NO_ROW" | "NOT_RENTABLE" | "LAYOUT_CHANGED" | "BAD_VALUE" | "FETCH_FAILED";

export interface GpuReading {
  state: ParseState;
  /** micro-dollars per GPU-hour, on a whole cent; 0 unless state is OK */
  value_u: number;
  /** short machine-readable reason, empty when OK */
  reason: string;
}

export type ParseResult = Record<GpuId, GpuReading>;

export interface ParseContext {
  /** fetch time, unix seconds. Used only by pages that list dated price blocks (Nebius). */
  at?: number;
}

export interface CloudParser {
  cloud: CloudId;
  /** parser version id, e.g. "verda/1". A parser change is a new version and a new method hash. */
  version: string;
  parse(body: string, ctx?: ParseContext): ParseResult;
}

/** One page read: what the fetch layer records once per cloud per UTC hour. */
export interface PageFetch {
  cloud: CloudId;
  url: string;
  /** unix seconds */
  fetched_at: number;
  /** HTTP status, 0 if the request never completed */
  http_status: number;
  bytes: number;
  /** sha256 hex of the exact body bytes, "" if no body */
  sha256: string;
  /** set when the request failed (network, timeout, non-2xx) */
  error: string | null;
  body: string | null;
}

/** One hourly reading of one cloud for one GPU, as stored in evidence. */
export interface HourReading {
  fetched_at: number;
  url: string;
  sha256: string;
  parser: string;
  state: ParseState;
  value_u: number;
}

export type CarryState = "FRESH" | "HELD" | "OUT";
export type FixStatus = "FULL" | "DEGRADED" | "DEMO";
