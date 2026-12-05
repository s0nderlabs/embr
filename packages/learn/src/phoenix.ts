// Phoenix "companies in the compute chain" strip for GET /v1/phoenix/compute-chain.
//
// Source: Phoenix's public perp REST API (no key, `security: []` in their OpenAPI),
// base https://perp-api.phoenix.trade (docs: https://docs.phoenix.trade/api).
// Checked live 2026-12-05: NVDA, AMD, CRWV (CoreWeave) and NBIS (Nebius) are all listed
// as equity perps on the `us_equities_extended` calendar.
//
//   GET /v1/markets/stats/latest
//     -> { markets: [{ symbol, timestamp_ms (string), mark_price, oracle_price,
//          prev_day_mark_price, current_funding_rate, eight_hour_funding_rate,
//          annualized_funding_rate, ... }] }
//     Funding fields are already PERCENTS (annualized = 8h rate x 3 x 365).
//     Sign (docs "Funding"): positive = longs pay shorts, negative = shorts pay longs.
//   GET /v1/market/{symbol}/next-market-calendar-transition
//     -> { market, marketCalendarId, utcNextTransition, nextMarketState, currentState }
//     currentState is "open" during US sessions (pre, cash, post, overnight) and
//     "afterHours" while US markets are shut (weekends, holidays). While shut, Phoenix
//     keeps trading and moves its own price from the order book ("impact pricing").
//
// Context only: these are company perps, not a GPU-hour price. Nothing here may be
// presented as a hedge for, or a driver of, embr's index (CONTRACT.md 5.3).

import type { ComputeChainMarket, ComputeChainResponse, FundingPayer, TwoWaysRow } from "./types";
import fallbackFixture from "../fixtures/compute-chain.json";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
export const CACHE_TTL_MS = 60_000;
export const FETCH_TIMEOUT_MS = 5_000;

/** The strip, in display order. Names are ours (plain), symbols are Phoenix's. */
export const COMPUTE_CHAIN: readonly { symbol: string; name: string }[] = [
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "AMD", name: "AMD" },
  { symbol: "CRWV", name: "CoreWeave" },
  { symbol: "NBIS", name: "Nebius" },
];

export const TWO_WAYS: readonly TwoWaysRow[] = [
  {
    venue: "embr",
    title: "The GPU-hour itself",
    line: "Lock or earn the daily rental price of an H100, H200 or B200. Paid daily, fully backed.",
    href: "/trade/H100",
  },
  {
    venue: "phoenix",
    title: "Companies in the chain",
    line: "Perps on NVDA, AMD, CRWV and NBIS on Phoenix. Context only: a company's price is not a GPU-hour price.",
    href: "https://phoenix.trade",
  },
];

export const CREDIT = "Prices from Phoenix.";

// ---------------------------------------------------------------------------
// Raw Phoenix shapes (only the fields we read)

export interface PhoenixMarketStats {
  symbol: string;
  timestamp_ms: string | number;
  mark_price: number;
  prev_day_mark_price: number;
  annualized_funding_rate: number;
}
export interface PhoenixStatsLatest {
  markets: PhoenixMarketStats[];
}
export interface PhoenixTransition {
  market: string;
  utcNextTransition?: string | null;
  nextMarketState?: string | null;
  currentState: string;
}

// ---------------------------------------------------------------------------
// Pure mapping (tested against a saved live sample)

const U = 1_000_000;

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** Fixed 2-decimal signed string with no "-0.00". */
export function pct2(x: number): string {
  const s = x.toFixed(2);
  return s === "-0.00" ? "0.00" : s;
}

/** Dollars (float from Phoenix) to integer micro-dollars as a string. */
export function toMicro(dollars: number): string {
  return String(Math.round(dollars * U));
}

/**
 * $ per day on a $1,000 position at an annualized funding percent, in micro-dollars
 * (unsigned, rounded down). Integer math on hundredths of a percent, so "-3.10" gives
 * exactly 84931 like the client fixture.
 */
export function per1000PerDayMicro(annualPct: number): number {
  const hundredths = Math.round(Math.abs(annualPct) * 100);
  return Math.floor((hundredths * 100_000) / 365);
}

export function payerFor(annualPct: number): FundingPayer {
  if (annualPct > 0) return "longs";
  if (annualPct < 0) return "shorts";
  return "none";
}

function dollarsLabel(micro: number): string {
  if (micro > 0 && micro < 5_000) return "less than $0.01";
  return `about $${(Math.round(micro / 10_000) / 100).toFixed(2)}`;
}

/** Plain-words funding sentence with the right sign (CONTRACT.md 5.3). */
export function fundingSentence(payer: FundingPayer, perDayMicro: number): string {
  if (payer === "none" || perDayMicro === 0) return "Nobody pays funding right now.";
  const who = payer === "longs" ? "Longs pay shorts" : "Shorts pay longs";
  return `${who} ${dollarsLabel(perDayMicro)} a day per $1,000.`;
}

export function mapMarket(stats: PhoenixMarketStats, name: string): ComputeChainMarket {
  const { mark_price: mark, prev_day_mark_price: prev, annualized_funding_rate: fund } = stats;
  if (!finite(mark) || mark <= 0) throw new Error(`phoenix ${stats.symbol}: bad mark_price`);
  if (!finite(fund)) throw new Error(`phoenix ${stats.symbol}: bad annualized_funding_rate`);
  const change = finite(prev) && prev > 0 ? ((mark - prev) / prev) * 100 : 0;
  // Payer, per-day cost and sentence all derive from the 2-decimal figure we show,
  // so the three never disagree on screen.
  const fundingAnnualPct = pct2(fund);
  const shown = Number(fundingAnnualPct);
  const payer = payerFor(shown);
  const perDay = payer === "none" ? 0 : per1000PerDayMicro(shown);
  return {
    symbol: stats.symbol,
    name,
    mark: toMicro(mark),
    change24h: pct2(change),
    fundingAnnualPct,
    per1000PerDay: String(perDay),
    payer,
    sentence: fundingSentence(payer, perDay),
  };
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function whenUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${DAY[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

export function weekendNoteFor(nextTransitionIso: string | null | undefined): string {
  const when = whenUtc(nextTransitionIso);
  const base =
    "US markets are closed, so Phoenix moves these prices from its own order book until they reopen";
  return when ? `${base} (${when}).` : `${base}.`;
}

/**
 * Clock estimate of Phoenix's `us_equities_extended` calendar, used only when Phoenix's own
 * calendar answer is unavailable. US sessions (overnight, pre, cash, post) run continuously
 * from Sunday 20:00 to Friday 20:00 New York time; outside that Phoenix uses impact pricing.
 * Exchange holidays are not modelled, so this can say "open" on a holiday.
 */
export function usSessionLikelyOpen(nowMs: number): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const day = parts.find((p) => p.type === "weekday")?.value;
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  if (day === "Sat") return false;
  if (day === "Fri") return hour < 20;
  if (day === "Sun") return hour >= 20;
  return true;
}

/**
 * Replace the open/closed state with the clock estimate and drop any dated note. Used for
 * stale and fixture answers, whose calendar state may no longer be true. The note stays
 * undated ("until they reopen"), so it never names a time that has already passed.
 */
export function withClockState(data: ComputeChainResponse, nowMs: number): ComputeChainResponse {
  const out = structuredClone(data);
  delete out.weekendNote;
  out.marketOpen = usSessionLikelyOpen(nowMs);
  if (!out.marketOpen) out.weekendNote = weekendNoteFor(null);
  return out;
}

/**
 * Build the strip from one stats snapshot and the per-symbol calendar states.
 * Markets missing from `stats` are skipped; throws only if none of the four are present.
 * If Phoenix gave no calendar state at all, `marketOpen` falls back to the clock estimate and
 * no weekendNote is set: we never tell users markets are closed without Phoenix saying so.
 */
export function buildComputeChain(
  stats: PhoenixStatsLatest,
  transitions: PhoenixTransition[],
  nowMs: number = Date.now(),
): ComputeChainResponse {
  const bySymbol = new Map(stats.markets.map((m) => [m.symbol, m]));
  const markets: ComputeChainMarket[] = [];
  let asOfMs = 0;
  for (const { symbol, name } of COMPUTE_CHAIN) {
    const s = bySymbol.get(symbol);
    if (!s) continue;
    markets.push(mapMarket(s, name));
    asOfMs = Math.max(asOfMs, Number(s.timestamp_ms) || 0);
  }
  if (markets.length === 0) throw new Error("phoenix: none of the compute-chain markets are listed");

  const known = transitions.filter((t) => COMPUTE_CHAIN.some((c) => c.symbol === t.market));
  const out: ComputeChainResponse = {
    asOf: Math.floor(asOfMs / 1000),
    marketOpen: false,
    markets,
    twoWays: TWO_WAYS.map((r) => ({ ...r })),
    credit: CREDIT,
  };
  if (known.length === 0) {
    out.marketOpen = usSessionLikelyOpen(nowMs);
    return out;
  }
  // Open only if every strip market Phoenix reported on is open.
  out.marketOpen = known.every((t) => t.currentState === "open");
  if (!out.marketOpen) {
    const next = known
      .map((t) => t.utcNextTransition)
      .filter((x): x is string => !!x && Date.parse(x) > nowMs)
      .sort()[0];
    out.weekendNote = weekendNoteFor(next);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fetching with a 60 s cache, a failure backoff and a fixture fallback

export type Origin = "live" | "cache" | "stale" | "fixture";
export interface ComputeChainResult {
  data: ComputeChainResponse;
  /** live = fetched now, cache = fetched under 60 s ago, stale = last good answer after a
   *  failed refresh, fixture = bundled Dec 5 2026 snapshot (Phoenix never answered). */
  origin: Origin;
  /** Set when the live fetch failed (origin "stale" or "fixture"). */
  error?: string;
}

export interface ComputeChainOptions {
  fetch?: typeof fetch;
  now?: () => number;
  baseUrl?: string;
  ttlMs?: number;
  /** After a failed refresh, wait this long before calling Phoenix again. Default 60 s. */
  backoffMs?: number;
  timeoutMs?: number;
}

async function getJson<T>(f: typeof fetch, url: string, timeoutMs: number): Promise<T> {
  const res = await f(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchComputeChainLive(opts: ComputeChainOptions = {}): Promise<ComputeChainResponse> {
  const f = opts.fetch ?? fetch;
  const base = opts.baseUrl ?? PHOENIX_API;
  const timeout = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  const [stats, ...transitions] = await Promise.all([
    getJson<PhoenixStatsLatest>(f, `${base}/v1/markets/stats/latest`, timeout),
    ...COMPUTE_CHAIN.map((c) =>
      getJson<PhoenixTransition>(f, `${base}/v1/market/${c.symbol}/next-market-calendar-transition`, timeout)
        // A missing calendar answer only costs us Phoenix's own open/closed label.
        .catch(() => null),
    ),
  ]);
  if (!stats || !Array.isArray(stats.markets)) throw new Error("phoenix: unexpected stats shape");
  return buildComputeChain(
    stats,
    transitions.filter((t): t is PhoenixTransition => !!t && typeof t.currentState === "string"),
    (opts.now ?? Date.now)(),
  );
}

/**
 * The bundled snapshot (prices from Phoenix on Dec 5 2026), served when Phoenix cannot be
 * reached and nothing is cached. Its open/closed state comes from the clock, not the file.
 */
export function computeChainFixture(nowMs: number = Date.now()): ComputeChainResponse {
  return withClockState(fallbackFixture as ComputeChainResponse, nowMs);
}

/**
 * Cached reader. Live data is reused for `ttlMs` (60 s). On a failed refresh the last good
 * answer is served ("stale"); with nothing cached the bundled fixture is served ("fixture").
 * After a failure Phoenix is not called again for `backoffMs` (60 s), so an outage or a 429
 * costs at most one round of 5 calls per minute, and requests in between return at once.
 * Concurrent callers share one in-flight refresh.
 */
export function createComputeChainSource(opts: ComputeChainOptions = {}) {
  const now = opts.now ?? Date.now;
  const ttl = opts.ttlMs ?? CACHE_TTL_MS;
  const backoff = opts.backoffMs ?? CACHE_TTL_MS;
  let cached: { data: ComputeChainResponse; at: number } | null = null;
  let failure: { at: number; error: string } | null = null;
  let inflight: Promise<ComputeChainResult> | null = null;

  function fallback(error: string): ComputeChainResult {
    const t = now();
    if (cached) return { data: withClockState(cached.data, t), origin: "stale", error };
    return { data: computeChainFixture(t), origin: "fixture", error };
  }

  async function refresh(): Promise<ComputeChainResult> {
    try {
      const data = await fetchComputeChainLive(opts);
      cached = { data, at: now() };
      failure = null;
      return { data: structuredClone(data), origin: "live" };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      failure = { at: now(), error };
      return fallback(error);
    }
  }

  return {
    async get(): Promise<ComputeChainResult> {
      const t = now();
      if (cached && t - cached.at < ttl) return { data: structuredClone(cached.data), origin: "cache" };
      if (failure && t - failure.at < backoff) return fallback(failure.error);
      if (!inflight) inflight = refresh().finally(() => (inflight = null));
      return inflight;
    },
    clear() {
      cached = null;
      failure = null;
    },
  };
}

let shared: ReturnType<typeof createComputeChainSource> | null = null;

/**
 * Process-wide cached strip for the API route. `origin` says whether the data is live,
 * cached, stale or the bundled fixture, so the route can log it or label it.
 */
export async function getComputeChain(): Promise<ComputeChainResult> {
  shared ??= createComputeChainSource();
  return shared.get();
}
