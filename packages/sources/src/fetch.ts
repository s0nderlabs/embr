// Fetch layer: one GET per cloud page, honest user agent, 40 s timeout, one retry.
// Records the sha256 of the exact body bytes and the fetch time, then parses.

import { CLOUD_INFO, USER_AGENT } from "./clouds";
import { sha256Hex } from "./hash";
import { all, fail, safeParse } from "./parse";
import type { CloudId, GpuId, HourReading, PageFetch, ParseResult } from "./types";

export const FETCH_TIMEOUT_MS = 40_000;
export const RETRY_DELAY_MS = 2_000;

export { sha256Hex };

export interface FetchOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  /** injectable for tests */
  fetchImpl?: typeof fetch;
  /** injectable clock (unix seconds) for tests */
  now?: () => number;
}

async function once(url: string, o: Required<Omit<FetchOptions, "retries" | "retryDelayMs">>): Promise<{ status: number; bytes: Uint8Array | null; error: string | null }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs);
  try {
    const res = await o.fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      signal: ctl.signal,
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/json,text/markdown,*/*" },
    });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (res.status < 200 || res.status > 299) return { status: res.status, bytes, error: `http ${res.status}` };
    return { status: res.status, bytes, error: null };
  } catch (e) {
    const msg = ctl.signal.aborted ? `timeout after ${o.timeoutMs} ms` : String((e as Error)?.message ?? e);
    return { status: 0, bytes: null, error: msg.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch one cloud page. Never throws. */
export async function fetchPage(cloud: CloudId, opts: FetchOptions = {}): Promise<PageFetch> {
  const url = CLOUD_INFO[cloud].url;
  const o = {
    timeoutMs: opts.timeoutMs ?? FETCH_TIMEOUT_MS,
    fetchImpl: opts.fetchImpl ?? fetch,
    now: opts.now ?? (() => Math.floor(Date.now() / 1000)),
  };
  const tries = 1 + (opts.retries ?? 1);
  let r = await once(url, o);
  for (let t = 1; t < tries && r.error; t++) {
    await new Promise((ok) => setTimeout(ok, opts.retryDelayMs ?? RETRY_DELAY_MS));
    r = await once(url, o);
  }
  const fetched_at = o.now();
  const body = r.bytes ? new TextDecoder("utf-8").decode(r.bytes) : null;
  return {
    cloud,
    url,
    fetched_at,
    http_status: r.status,
    bytes: r.bytes ? r.bytes.byteLength : 0,
    sha256: r.bytes ? sha256Hex(r.bytes) : "",
    error: r.error,
    body: r.error ? null : body,
  };
}

/** Parse a fetched page. A failed request (or empty body) is FETCH_FAILED for every GPU. */
export function readPage(p: PageFetch): ParseResult {
  if (p.error || p.body === null || p.body.length === 0) return all(fail("FETCH_FAILED", p.error ?? "empty body"));
  return safeParse(CLOUD_INFO[p.cloud].parser, p.body, { at: p.fetched_at });
}

/** The evidence row for one GPU from one page read. */
export function hourReading(p: Pick<PageFetch, "cloud" | "url" | "fetched_at" | "sha256">, r: ParseResult, gpu: GpuId): HourReading {
  return {
    fetched_at: p.fetched_at,
    url: p.url,
    sha256: p.sha256,
    parser: CLOUD_INFO[p.cloud].parser.version,
    state: r[gpu].state,
    value_u: r[gpu].value_u,
  };
}
