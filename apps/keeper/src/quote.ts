// Maker quoting (pure): fair value from the series math, a spread around it, kept inside the
// cone of hard bounds, on the $0.01 tick and on TRADE_LOT sizes. docs/DESIGN.md sections 3 and 8.
import { math } from "@embr/client";

export const TICK = 10_000n;
export const TRADE_LOT = 10_000n;
export const U = 1_000_000n;

export interface Level {
  priceInTicks: bigint;
  lots: bigint;
}
export interface SideQuotes {
  fair: bigint;
  low: bigint;
  high: bigint;
  bids: Level[];
  asks: Level[];
}
export interface QuoteParams {
  spreadBps: number;
  levels: number;
  levelSize: bigint;
  levelStepTicks: bigint;
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** Per-token Short fair value if every remaining day prints x: floor((N*C - S - (N-k)*clamp(x)) / N). */
export function shortFair(st: math.SeriesMath, x: bigint): bigint {
  const n = BigInt(st.n);
  const left = BigInt(st.n - st.k);
  const v = n * st.cap - st.s - left * math.clamp(x, st.floor, st.cap);
  return v < 0n ? 0n : v / n;
}

/**
 * Bids and asks for one side. Bid = fair - half spread rounded DOWN to a tick, ask = fair + half
 * spread rounded UP, at least one tick apart; levels step away by levelStepTicks. Every price is
 * kept inside [low, high] (bids at or above ceil(low), asks at or below floor(high)); a level that
 * would leave the cone, or cross the other side, is dropped. No quotes once the month is final.
 */
export function sideQuotes(fair: bigint, low: bigint, high: bigint, p: QuoteParams): SideQuotes {
  const out: SideQuotes = { fair, low, high, bids: [], asks: [] };
  if (p.levels <= 0 || p.levelSize <= 0n || p.levelSize % TRADE_LOT !== 0n) return out;
  const lots = p.levelSize / TRADE_LOT;
  const half = (fair * BigInt(Math.round(p.spreadBps))) / 20_000n;
  let bid = (fair - half) / TICK;
  let ask = ceilDiv(fair + half, TICK);
  if (ask <= bid) ask = bid + 1n;
  const lowT = ceilDiv(low, TICK);
  const highT = high / TICK;
  if (highT - lowT < 1n) return out; // cone narrower than one tick: nothing worth quoting
  if (bid < lowT) bid = lowT;
  if (ask > highT) ask = highT;
  if (ask <= bid) {
    // pinned against an edge of the cone: keep one tick between them, inside the cone
    if (bid + 1n <= highT) ask = bid + 1n;
    else bid = ask - 1n;
  }
  const step = p.levelStepTicks > 0n ? p.levelStepTicks : 1n;
  for (let i = 0; i < p.levels; i++) {
    const b = bid - BigInt(i) * step;
    const a = ask + BigInt(i) * step;
    if (b >= lowT && b >= 1n) out.bids.push({ priceInTicks: b, lots });
    if (a <= highT) out.asks.push({ priceInTicks: a, lots });
  }
  return out;
}

export interface SeriesQuotes {
  long: SideQuotes;
  short: SideQuotes;
}

/** Quotes for both markets of a series given the latest index value x. Empty once k == N. */
export function seriesQuotes(st: math.SeriesMath, x: bigint, p: QuoteParams): SeriesQuotes {
  const empty = (fair: bigint, low: bigint, high: bigint): SideQuotes => ({ fair, low, high, bids: [], asks: [] });
  if (st.k >= st.n) {
    const lf = math.fairValue(st, x);
    return { long: empty(lf, lf, lf), short: empty(shortFair(st, x), 0n, 0n) };
  }
  const lc = math.coneBounds(st);
  const sc = math.coneBoundsShort(st);
  return {
    long: sideQuotes(math.fairValue(st, x), lc.low, lc.high, p),
    short: sideQuotes(shortFair(st, x), sc.low, sc.high, p),
  };
}

/** tUSD a bid level locks: price * size, in micro-dollars (exact on embr markets). */
export const bidCost = (l: Level): bigint => l.priceInTicks * TICK * l.lots * TRADE_LOT / U;

/** Keep levels in order while the running total fits the budget (asks: tokens, bids: tUSD). */
export function fitLevels(levels: Level[], budget: bigint, cost: (l: Level) => bigint): Level[] {
  const out: Level[] = [];
  let used = 0n;
  for (const l of levels) {
    const c = cost(l);
    if (used + c > budget) {
      // shrink the last level to what is left, on whole lots
      const per = cost({ ...l, lots: 1n });
      const fit = per > 0n ? (budget - used) / per : 0n;
      if (fit > 0n) out.push({ ...l, lots: fit });
      break;
    }
    used += c;
    out.push(l);
  }
  return out;
}
