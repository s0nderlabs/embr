// Trade, exit and intent previews against a live (or fixture) Phoenix book, in the exact shapes of
// docs/CONTRACT.md section 3 (TradePreview, ExitPreview, IntentPreview).
//
// Two layers:
// - pure functions over a TradeContext (decoded books + synced series math + rent table), fully
//   deterministic, used by tests, the API (POST /v1/preview) and the UI;
// - loadTradeContext(rpc, ...) which fetches the Series, its GpuIndex, both Phoenix markets, the
//   owner's balances and the rent figures, and syncs the series to `now` the way the program does.
//
// Money rules (DESIGN section 3): Long settles at q * S / (N * U), Short at q * (N * C - S) / (N * U),
// S_final lies in [S + (N - k) * F, S + (N - k) * C]. A daily position pays the same total (paid now
// plus daily), so bestCase / worstCase do not depend on `daily`.
// When ok is false the money fields describe maxFillable, not the full q.
import { decodeMarket, walkBook, type L2Book, type MarketHeader } from "@embr/phoenix";
import type { Address } from "@solana/kit";
import {
  decodeGpuIndex,
  decodeSeries,
  decodeTokenAccount,
  fetchRawMany,
  newestFix,
  ringSlots,
  seriesMathOf,
  syncWindowOf,
  type EmbrRpc,
  type GpuIndexAccount,
  type Series,
} from "./decode";
import { MarketStatus } from "@embr/phoenix";
import { clamp, owed, ringFromSlots, sync, TRADE_LOT, U, type SeriesMath, type Side } from "./math";
import { ata, marketForSide, mintForSide } from "./pda";
import { LAMPORTS_PER_SIGNATURE } from "./tx";
import { getIntentSize, getPositionSize } from "./generated";
import type { ErrorCode, ExitPreview, IntentPreview, TradePreview } from "./types";

// ---------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------

export interface BookSide {
  market: Address | string;
  header: MarketHeader;
  book: L2Book;
  takerFeeBps: bigint;
}

/** Rent-exempt minimums (lamports) for the accounts an action may create. */
export interface RentTable {
  ata: bigint;
  position: bigint;
  intent: bigint;
}

/** Classic rent (6_960 lamports per byte-year x 2 years, +128 bytes overhead). Devnet is cheaper: load it. */
export const CLASSIC_RENT: RentTable = {
  ata: 2_039_280n,
  position: classicRent(getPositionSize()),
  intent: classicRent(getIntentSize()),
};

function classicRent(bytes: number): bigint {
  return BigInt(bytes + 128) * 6_960n;
}

export interface TradeContext {
  /** Series math synced to now (what stream_out will see after its own sync). */
  series: SeriesMath;
  /** Today's index value (newest fix), micro-dollars. Used for dailyPayEstimate. */
  x: bigint;
  long?: BookSide;
  short?: BookSide;
  rent: RentTable;
  /** ATAs the action would create for this wallet (by mint). Missing entries count as existing. */
  missingAtas?: { long?: boolean; short?: boolean; usd?: boolean };
  /** Wallet balances when known. */
  balances?: { usd?: bigint; long?: bigint; short?: bigint };
  /** Unix seconds (intent expiry checks). */
  now?: number;
  networkFeeLamports?: bigint;
}

const s = (v: bigint | number) => v.toString();
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const max0 = (v: bigint) => (v > 0n ? v : 0n);

/** Settlement value bounds of q tokens of `side` given the synced series state. */
export function payoutBounds(st: SeriesMath, side: Side, q: bigint): { worst: bigint; best: bigint } {
  const N = BigInt(st.n);
  const left = BigInt(st.n - st.k);
  const den = N * U;
  if (side === "long") {
    return { worst: (q * (st.s + left * st.floor)) / den, best: (q * (st.s + left * st.cap)) / den };
  }
  return { worst: (q * (BigInt(st.k) * st.cap - st.s)) / den, best: (q * (N * st.cap - st.s - left * st.floor)) / den };
}

/** One day's pay of a daily position of q tokens at index value x (micro-dollars). */
export function dailyPay(st: SeriesMath, side: Side, q: bigint, x: bigint): bigint {
  if (st.k >= st.n) return 0n;
  const c = clamp(x, st.floor, st.cap);
  const den = BigInt(st.n) * U;
  return side === "long" ? (q * (c - st.floor)) / den : (q * (st.cap - c)) / den;
}

// ---------------------------------------------------------------------------------------------
// Trade preview
// ---------------------------------------------------------------------------------------------

export interface TradeRequest {
  side: Side;
  action: "buy" | "sell";
  /** Base units, multiple of TRADE_LOT. */
  q: bigint;
  /** Open a daily Position after the buy (stream_out in the same transaction). */
  daily?: boolean;
  /** Buy: max price per token; sell: min price per token (micro-dollars). */
  limit?: bigint;
}

function emptyTrade(rentLamports: bigint, fee: bigint, error?: ErrorCode): TradePreview {
  const z = "0";
  const p: TradePreview = {
    ok: false,
    venue: "phoenix",
    avgPrice: z,
    worstPrice: z,
    bestPrice: z,
    slippageBps: 0,
    feeUsd: z,
    maxFillable: z,
    cost: z,
    maxLoss: z,
    bestCase: z,
    worstCase: z,
    dailyPayEstimate: z,
    paidNow: z,
    rentLamports: s(rentLamports),
    networkFeeLamports: s(fee),
  };
  if (error) p.error = error;
  return p;
}

/** Taker fee Phoenix charges on `quote` atoms (ceil), 0 on embr markets. */
export function takerFee(quote: bigint, bps: bigint): bigint {
  return bps === 0n ? 0n : (quote * bps + 9_999n) / 10_000n;
}

/** Preview a Phoenix taker trade (buy or sell) of q tokens of one side. */
export function tradePreview(ctx: TradeContext, r: TradeRequest): TradePreview {
  const daily = r.action === "buy" && (r.daily ?? false);
  const atasMissing = r.action === "buy" ? (r.side === "long" ? ctx.missingAtas?.long : ctx.missingAtas?.short) : false;
  const rent = (atasMissing ? ctx.rent.ata : 0n) + (daily ? ctx.rent.position : 0n);
  const fee = ctx.networkFeeLamports ?? LAMPORTS_PER_SIGNATURE;
  const q = r.q;
  if (q <= 0n) return emptyTrade(rent, fee, "ZeroAmount");
  if (q % TRADE_LOT !== 0n) return emptyTrade(rent, fee, "NotTradeLot");
  const bs = r.side === "long" ? ctx.long : ctx.short;
  if (!bs) return emptyTrade(rent, fee, "BadMarket");
  if (bs.header.status !== MarketStatus.Active) return emptyTrade(rent, fee, "BadMarket");
  const st = ctx.series;
  if (r.action === "buy" && st.k >= st.n) return emptyTrade(rent, fee, "MonthFinal");

  const way = r.action === "buy" ? "buy" : "sell";
  // Whole-book depth decides NotEnoughLiquidity; the limit decides SlippageTooHigh.
  const unbounded = walkBook(bs.book, bs.header, way, q);
  const bounded = r.limit !== undefined ? walkBook(bs.book, bs.header, way, q, r.limit) : unbounded;
  // maxFillable = the most that fills now under the same limit (never above the request).
  const deepest = walkBook(bs.book, bs.header, way, totalSize(bs.book, way), r.limit);
  const maxFillable = deepest.filled - (deepest.filled % TRADE_LOT);

  let error: ErrorCode | undefined;
  if (unbounded.filled < q) error = "NotEnoughLiquidity";
  else if (bounded.filled < q) error = "SlippageTooHigh";

  if (r.action === "sell") {
    const held = r.side === "long" ? ctx.balances?.long : ctx.balances?.short;
    if (!error && held !== undefined && held < q) error = "InsufficientFunds";
  }

  // Money fields: the full q when it fills, else maxFillable.
  const fq = error === "NotEnoughLiquidity" || error === "SlippageTooHigh" ? maxFillable : q;
  const w = fq > 0n ? walkBook(bs.book, bs.header, way, fq, r.limit) : null;
  if (!w || w.filled === 0n) {
    const out = emptyTrade(rent, fee, error ?? "NotEnoughLiquidity");
    out.maxFillable = s(maxFillable);
    return out;
  }
  const levels = way === "buy" ? bs.book.asks : bs.book.bids;
  const best = levels[0]!.price;
  const worst = w.worstPrice ?? best;
  const feeUsd = takerFee(w.quote, bs.takerFeeBps);
  const cost = r.action === "buy" ? w.quote + feeUsd : w.quote - feeUsd;
  const { worst: worstPay, best: bestPay } = payoutBounds(st, r.side, w.filled);
  const out: TradePreview = {
    ok: error === undefined,
    venue: "phoenix",
    avgPrice: s((w.quote * U) / w.filled),
    worstPrice: s(worst),
    bestPrice: s(best),
    slippageBps: Number(((worst > best ? worst - best : best - worst) * 10_000n) / best),
    feeUsd: s(feeUsd),
    maxFillable: s(maxFillable),
    cost: s(cost),
    maxLoss: s(r.action === "buy" ? max0(cost - worstPay) : max0(bestPay - cost)),
    bestCase: s(r.action === "buy" ? bestPay - cost : cost - worstPay),
    worstCase: s(r.action === "buy" ? worstPay - cost : cost - bestPay),
    dailyPayEstimate: s(daily ? dailyPay(st, r.side, w.filled, ctx.x) : 0n),
    // stream_out pays series.owed(side, q) straight back (programs/embr series.rs, after sync)
    paidNow: s(daily ? owed(st, r.side, w.filled) : 0n),
    rentLamports: s(rent),
    networkFeeLamports: s(fee),
  };
  if (r.action === "buy" && out.ok && ctx.balances?.usd !== undefined && ctx.balances.usd < cost) {
    out.ok = false;
    out.error = "InsufficientFunds";
  }
  if (error) out.error = error;
  return out;
}

function totalSize(book: L2Book, way: "buy" | "sell"): bigint {
  let t = 0n;
  for (const l of way === "buy" ? book.asks : book.bids) t += l.size;
  return t;
}

/** "Lock my cost": buy Long on Phoenix and open a daily position (stream_out) in one transaction. */
export function lockCostPreview(ctx: TradeContext, q: bigint, opts: { maxPrice?: bigint } = {}): TradePreview {
  return tradePreview(ctx, { side: "long", action: "buy", q, daily: true, limit: opts.maxPrice });
}

/** "Lock my income": buy Short on Phoenix and open a daily position in one transaction. */
export function lockIncomePreview(ctx: TradeContext, q: bigint, opts: { maxPrice?: bigint } = {}): TradePreview {
  return tradePreview(ctx, { side: "short", action: "buy", q, daily: true, limit: opts.maxPrice });
}

// ---------------------------------------------------------------------------------------------
// Exit preview (unstream + Phoenix sell)
// ---------------------------------------------------------------------------------------------

export interface ExitRequest {
  side: Side;
  /** Position size (base units, LOT multiple). Only whole TRADE_LOTs are sold. */
  q: bigint;
  /** Position.paid: tUSD the owner hands back to unstream. */
  paid: bigint;
  closed?: boolean;
  minPrice?: bigint;
  /**
   * Position.owner and Position.rent_payer. Unstream refunds the Position rent to rent_payer, so
   * the user only gets it back when they paid it (an intent executor pays it for positions that
   * execute_intent opened). Omitted: assume the owner paid (positions the user opened).
   */
  owner?: Address | string;
  rentPayer?: Address | string;
}

/** The part of q that can go through Phoenix (whole base lots); the rest stays in the wallet. */
export const sellableQ = (q: bigint) => q - (q % TRADE_LOT);

export function exitPreview(ctx: TradeContext, r: ExitRequest): ExitPreview {
  const fee = ctx.networkFeeLamports ?? LAMPORTS_PER_SIGNATURE;
  // Unstream closes the Position: its rent goes back to rent_payer (negative = refund to the user).
  // exitPositionInstructions also creates the side and tUSD ATAs when missing (the user pays).
  const refunded = r.owner === undefined || r.rentPayer === undefined || String(r.owner) === String(r.rentPayer);
  const sideMissing = r.side === "long" ? ctx.missingAtas?.long : ctx.missingAtas?.short;
  const atas = (sideMissing ? ctx.rent.ata : 0n) + (ctx.missingAtas?.usd ? ctx.rent.ata : 0n);
  const rentBack = atas - (refunded ? ctx.rent.position : 0n);
  const base: ExitPreview = { ok: false, venue: "phoenix", proceeds: "0", repay: s(r.paid), net: s(-r.paid), rentLamports: s(rentBack), networkFeeLamports: s(fee) };
  if (r.closed) return { ...base, error: "PositionClosed" };
  if (ctx.series.k >= ctx.series.n) return { ...base, error: "MonthFinal" };
  const bs = r.side === "long" ? ctx.long : ctx.short;
  if (!bs || bs.header.status !== MarketStatus.Active) return { ...base, error: "BadMarket" };
  const q = sellableQ(r.q);
  if (q === 0n) return { ...base, error: "NotTradeLot" };
  const all = walkBook(bs.book, bs.header, "sell", q);
  const lim = r.minPrice !== undefined ? walkBook(bs.book, bs.header, "sell", q, r.minPrice) : all;
  const w = lim;
  const proceeds = w.quote - takerFee(w.quote, bs.takerFeeBps);
  const out: ExitPreview = { ...base, proceeds: s(proceeds), net: s(proceeds - r.paid) };
  const usd = ctx.balances?.usd;
  if (usd !== undefined && usd < r.paid) {
    out.needsUsd = s(r.paid - usd);
    out.error = "InsufficientFunds";
  } else if (all.filled < q) out.error = "NotEnoughLiquidity";
  else if (lim.filled < q) out.error = "SlippageTooHigh";
  out.ok = out.error === undefined;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Intent preview
// ---------------------------------------------------------------------------------------------

export interface IntentRequest {
  side: Side;
  q: bigint;
  maxPrice: bigint;
  /** Unix seconds. */
  expiry: number;
}

export function intentPreview(ctx: TradeContext, r: IntentRequest): IntentPreview {
  const fee = ctx.networkFeeLamports ?? LAMPORTS_PER_SIGNATURE;
  const sideMissing = r.side === "long" ? ctx.missingAtas?.long : ctx.missingAtas?.short;
  const rent = ctx.rent.intent + (sideMissing ? ctx.rent.ata : 0n);
  const escrow = r.q > 0n && r.maxPrice > 0n ? ceilDiv(r.maxPrice * r.q, U) : 0n;
  const out: IntentPreview = {
    ok: false,
    escrowUsd: s(escrow),
    refundOnExecute: s(escrow),
    refundOnExpiry: s(escrow),
    expiryTs: r.expiry,
    rentLamports: s(rent),
    networkFeeLamports: s(fee),
  };
  let error: ErrorCode | undefined;
  if (r.q <= 0n) error = "ZeroAmount";
  else if (r.q % TRADE_LOT !== 0n) error = "NotTradeLot";
  else if (r.maxPrice <= 0n || r.maxPrice % 10_000n !== 0n) error = "BadParams";
  else if (ctx.now !== undefined && r.expiry <= ctx.now) error = "IntentExpired";
  else if (ctx.series.k >= ctx.series.n) error = "MonthFinal";
  else if (ctx.balances?.usd !== undefined && ctx.balances.usd < escrow) error = "InsufficientFunds";
  // If it executed against today's book, what would come back from the escrow.
  const bs = r.side === "long" ? ctx.long : ctx.short;
  if (bs && r.q > 0n && r.q % TRADE_LOT === 0n) {
    const w = walkBook(bs.book, bs.header, "buy", r.q, r.maxPrice);
    if (w.full) {
      const spent = w.quote + takerFee(w.quote, bs.takerFeeBps);
      out.refundOnExecute = s(max0(escrow - spent));
    } else out.refundOnExecute = "0"; // worst case: it fills at max_price
  } else out.refundOnExecute = "0";
  if (error) out.error = error;
  out.ok = error === undefined;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Loading a context from the chain
// ---------------------------------------------------------------------------------------------

export interface LoadedTradeContext extends TradeContext {
  seriesAccount: Series;
  gpuIndex: GpuIndexAccount;
  seriesAddress: Address | string;
}

/**
 * Fetch everything a preview needs in two RPC round trips: Series, its GpuIndex, both Phoenix
 * markets, the owner's three token accounts, and the rent minimums. The series is synced to `now`
 * (default: wall clock) with the same loop the program runs, so k, S and paid_now match.
 */
export async function loadTradeContext(
  rpc: EmbrRpc,
  seriesAddress: Address | string,
  opts: { owner?: Address | string; now?: number; usdMint?: Address | string; slot?: bigint } = {},
): Promise<LoadedTradeContext> {
  const [sa] = await fetchRawMany(rpc, [seriesAddress]);
  if (!sa) throw new Error(`series ${seriesAddress} does not exist`);
  const series = decodeSeries(sa.data);
  const longMarket = marketForSide(series, "long");
  const shortMarket = marketForSide(series, "short");
  const addrs: string[] = [series.gpuIndex, longMarket ?? series.gpuIndex, shortMarket ?? series.gpuIndex];
  const owner = opts.owner;
  const longMint = mintForSide(series, "long");
  const shortMint = mintForSide(series, "short");
  let usdMint = opts.usdMint;
  if (owner) {
    addrs.push(ata(owner, longMint), ata(owner, shortMint), series.vault);
  }
  const [rentAta, rentPos, rentIntent, slot] = await Promise.all([
    rpc.getMinimumBalanceForRentExemption(165n).send(),
    rpc.getMinimumBalanceForRentExemption(BigInt(getPositionSize())).send(),
    rpc.getMinimumBalanceForRentExemption(BigInt(getIntentSize())).send(),
    opts.slot !== undefined ? Promise.resolve(opts.slot) : rpc.getSlot({ commitment: "confirmed" }).send(),
  ]);
  const raws = await fetchRawMany(rpc, addrs);
  const gpu = decodeGpuIndex(raws[0]!.data);
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const decodeSide = (i: number, m: Address | null): BookSide | undefined => {
    if (!m || !raws[i]) return undefined;
    const d = decodeMarket(raws[i]!.data, { depth: Infinity, slot: BigInt(slot), unixTimestamp: BigInt(now) });
    return { market: m, header: d.header, book: d.book, takerFeeBps: d.market.takerFeeBps };
  };
  let balances: TradeContext["balances"];
  let missingAtas: TradeContext["missingAtas"];
  if (owner) {
    const vault = raws[5] ? decodeTokenAccount(raws[5].data) : null;
    usdMint = usdMint ?? vault?.mint;
    const usdAta = usdMint ? ata(owner, usdMint) : null;
    const [usdRaw] = usdAta ? await fetchRawMany(rpc, [usdAta]) : [null];
    balances = {
      long: raws[3] ? decodeTokenAccount(raws[3].data).amount : 0n,
      short: raws[4] ? decodeTokenAccount(raws[4].data).amount : 0n,
      usd: usdRaw ? decodeTokenAccount(usdRaw.data).amount : 0n,
    };
    missingAtas = { long: !raws[3], short: !raws[4], usd: !usdRaw };
  }
  const synced = sync(seriesMathOf(series), syncWindowOf(series), now, 255, ringFromSlots(ringSlots(gpu))).series;
  const newest = newestFix(gpu);
  return {
    series: synced,
    x: BigInt(newest?.value ?? gpu.lastValue),
    long: decodeSide(1, longMarket),
    short: decodeSide(2, shortMarket),
    rent: { ata: BigInt(rentAta), position: BigInt(rentPos), intent: BigInt(rentIntent) },
    missingAtas,
    balances,
    now,
    seriesAccount: series,
    gpuIndex: gpu,
    seriesAddress,
  };
}
